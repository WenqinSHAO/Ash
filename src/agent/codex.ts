// One ephemeral Codex app-server thread per Ash request. The server owns
// model history. Each chat() yields one dynamic tool call to Ash's existing
// executor, then the next chat() supplies its result over the same RPC.
import {spawn, type ChildProcessWithoutNullStreams} from "node:child_process";
import {createInterface} from "node:readline";
import {mkdtempSync, rm} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import type {AgentClient, ModelMessage, ModelReply, ProviderDiagnostics} from "./deepseek.ts";
import {deepSeekKeyProblem} from "./deepseek.ts";
import {CODEX_DEEPSEEK_MODEL,deepSeekHome,deepSeekProviderError} from "./codex-deepseek.ts";
import type {OpenAITool} from "./tools.ts";

type Id=string|number;
type Event={id?:Id;method?:string;params?:Record<string,unknown>;result?:Record<string,unknown>;error?:{message?:string}};
type Options={deepseek?:boolean;model?:string;executable?:string;idleMs?:number;totalMs?:number};
export const CODEX_EFFORT="high";
export function configuredCodexModel() {
  return process.env.ASH_CODEX_MODEL?.trim() || "gpt-6.3-astra";
}

function parts(content:unknown) {
  const values=Array.isArray(content)?content:[{type:"text",text:content}];
  return values.map(p=>{
    if(p?.type==="text" && typeof p.text==="string")return {text:p.text as string};
    const url=p?.image_url?.url;
    if(p?.type==="image_url" && typeof url==="string" && url.startsWith("data:image/"))return {url};
    throw Error("Expected Ash text or an inline image for Codex.");
  });
}

export function dynamicTools(tools:unknown[]) {
  return (tools as OpenAITool[]).map(({function:f})=>({
    type:"function",name:f.name,description:f.description,inputSchema:f.parameters,
  }));
}

// Limit diagnostics to known categories and numbers. Provider messages may
// contain input text, local paths or credential information.
function errorCode(error:unknown) {
  const info=(error as {codexErrorInfo?:unknown})?.codexErrorInfo;
  const code=typeof info==="string" ? info : info && typeof info==="object" ? Object.keys(info)[0] : "";
  if(!code || !/^(?:contextWindowExceeded|sessionBudgetExceeded|usageLimitExceeded|rateLimitExceeded|(?:apiKey|project|organization|gateway)SpendLimitExceeded|serverOverloaded|modelNotFound|unauthorized|badRequest|internalServerError|httpConnectionFailed|responseStreamConnectionFailed|responseStreamDisconnected|responseTooManyFailedAttempts|policyCapacityUnavailable|inferenceHookDenied|misalignmentPolicyViolation|cyberPolicy|bioPolicy)$/.test(code))
    return "unknown";
  const status=typeof info==="object" ? (info as Record<string,{httpStatusCode?:number}>)[code]?.httpStatusCode : undefined;
  return status && Number.isInteger(status) ? code+" (HTTP "+status+")" : code;
}

function recordLimits(diagnostics:ProviderDiagnostics,limits:unknown) {
  for(const key of ["primary","secondary"] as const) {
    const w=(limits as ProviderDiagnostics["limits"])?.[key];
    if(!w || !Number.isFinite(w.usedPercent))continue;
    (diagnostics.limits??={})[key]={
      usedPercent:w.usedPercent,
      ...(Number.isInteger(w.resetsAt)?{resetsAt:w.resetsAt}:{}),
      ...(Number.isInteger(w.windowDurationMins)?{windowDurationMins:w.windowDurationMins}:{}),
    };
  }
}

// Only retain protocol events used by the adapter. In particular, never
// record reasoning, raw model output, stderr, or partial streamed messages.
class AppServer {
  readonly cwd:string;
  private child:ChildProcessWithoutNullStreams;
  private queue:Event[]=[];
  private wake?:()=>void;
  private failure?:Error;
  private idle?:NodeJS.Timeout;
  private readonly idleMs:number;
  private readonly diagnostics:ProviderDiagnostics;
  private total:NodeJS.Timeout;
  private serial=0;
  bytes=0;

  private readonly deepseek:boolean;
  constructor(options:Options,diagnostics:ProviderDiagnostics) {
    this.deepseek=!!options.deepseek;
    if(this.deepseek) {
      const problem=deepSeekKeyProblem();
      if(problem)throw Error(problem);
    }
    this.diagnostics=diagnostics;
    this.idleMs=options.idleMs??300_000;
    this.cwd=mkdtempSync(join(tmpdir(),"ash-codex-"));
    const env:NodeJS.ProcessEnv=this.deepseek?deepSeekHome(this.cwd):{...process.env,CODEX_SQLITE_HOME:this.cwd};
    if(!this.deepseek)delete env.DEEPSEEK_API_KEY;
    this.child=spawn(options.executable || process.env.ASH_CODEX_BIN || "codex",["app-server","--stdio"],{
      cwd:this.cwd,env,stdio:"pipe",windowsHide:true
    });
    this.total=setTimeout(()=>this.close("Codex reached the turn time limit.","deadline"),options.totalMs??1_200_000);
    this.child.on("error",()=>this.close("Cannot start Codex. Install the Codex CLI or set ASH_CODEX_BIN.","transport"));
    this.child.on("close",()=>{
      this.close("Codex app server exited unexpectedly.","transport");
      rm(this.cwd,{recursive:true,force:true,maxRetries:2},err=>{
        if(err)console.warn("Could not remove temporary Codex directory",this.cwd);
      });
    });
    this.child.stdin.on("error",()=>this.close("Codex app server closed its input.","transport"));
    this.child.stderr.resume();
    createInterface({input:this.child.stdout}).on("line",line=>{
      if(this.failure)return;
      let event:Event;
      try {event=JSON.parse(line)} catch {this.close("Invalid JSON from Codex app server.");return}
      if(!event || typeof event!=="object"){this.close("Invalid event from Codex app server.");return}
      if(event.method==="account/rateLimits/updated") {
        recordLimits(diagnostics,event.params?.rateLimits);
        return;
      }
      this.idle?.refresh();
      if(event.id===undefined && !["error","turn/completed","item/completed","thread/tokenUsage/updated"].includes(event.method??""))return;
      if(event.method==="item/completed" && (event.params?.item as {type?:string})?.type!=="agentMessage")return;
      if(event.id!==undefined && event.method && event.method!=="item/tool/call") {
        this.send({id:event.id,error:{code:-32601,message:"Only Ash dynamic tools are supported."}});
        return;
      }
      this.queue.push(event);
      this.wake?.();
    });
  }

  close(reason="Codex request closed.",failure?:ProviderDiagnostics["failure"]) {
    if(this.failure)return;
    if(failure)this.diagnostics.failure=failure;
    this.failure=Error(reason);
    clearTimeout(this.idle);
    clearTimeout(this.total);
    this.wake?.();
    if(this.child.exitCode!==null || this.child.signalCode!==null)return;
    this.child.stdin.end();
    this.child.kill();
    const kill=setTimeout(()=>this.child.kill("SIGKILL"),1500);
    kill.unref();
    this.child.once("close",()=>clearTimeout(kill));
  }

  send(payload:unknown) {
    if(this.failure)throw this.failure;
    const line=JSON.stringify(payload)+"\n";
    this.bytes+=Buffer.byteLength(line);
    this.child.stdin.write(line);
  }

  async next(responseId?:number) {
    for(;;) {
      const index=responseId===undefined ? 0 : this.queue.findIndex(e=>!e.method && e.id===responseId);
      if(index>=0 && this.queue.length)return this.queue.splice(index,1)[0];
      if(this.failure)throw this.failure;
      // Count silence only while awaiting the server, excluding Ash tool execution.
      this.idle=setTimeout(()=>{
        const d=this.diagnostics;
        d.idleMs=this.idleMs;
        this.close("Codex stopped responding. Ash timed out after "+this.idleMs/1000+" s without a response"+
          (d.lastTool?" after "+d.lastTool:"")+". "+(d.lastRetry?"Last reported retry: "+d.lastRetry+".":"Ash received no structured provider error."),"idle");
      },this.idleMs);
      await new Promise<void>(resolve=>{this.wake=resolve});
      clearTimeout(this.idle);
      this.idle=undefined;
      this.wake=undefined;
    }
  }

  async request(method:string,params:unknown) {
    const id=++this.serial;
    this.send({id,method,params});
    const response=await this.next(id);
    if(response.error && this.deepseek)throw deepSeekProviderError(response.error,method);
    if(response.error)throw Error("Codex "+method+": "+String(response.error.message??"request failed").slice(0,350));
    return response.result??{};
  }
}

export class CodexClient implements AgentClient {
  readonly backend:string;
  readonly diagnostics:ProviderDiagnostics={};
  readonly nativeTools=true;
  readonly effort=CODEX_EFFORT;
  model:string;
  private options:Options;
  private rpc?:AppServer;
  private threadId="";
  private turnId="";
  private pending?:{id:Id;callId:string};
  private registered=new Set<string>();
  private usage:Record<string,number>={};

  constructor(options:Options={}) {
    this.options=options;
    this.backend=options.deepseek?"codex-deepseek":"codex-app-server";
    this.model=options.deepseek?CODEX_DEEPSEEK_MODEL:options.model || configuredCodexModel();
  }

  close() {
    this.rpc?.close();
    this.rpc=undefined;
    this.pending=undefined;
    this.usage={};
  }

  private async start(messages:ModelMessage[],tools:unknown[]) {
    const rpc=this.rpc=new AppServer(this.options,this.diagnostics);
    await rpc.request("initialize",{clientInfo:{name:"ash_studio",title:"Ash Studio",version:"0.1.0"},capabilities:{experimentalApi:true}});
    rpc.send({method:"initialized"});
    const account=this.options.deepseek?{requiresOpenaiAuth:false,account:null}:await rpc.request("account/read",{refreshToken:false});
    if(!account.account && account.requiresOpenaiAuth!==false) {
      this.diagnostics.failure="authorization";
      throw Error("Run codex login before using Codex in Ash.");
    }
    const definitions=dynamicTools(tools);
    this.registered=new Set(definitions.map(d=>d.name));
    const started=await rpc.request("thread/start",{
      cwd:rpc.cwd,ephemeral:true,isolatedDynamicTools:true,environments:[],sandbox:"read-only",approvalPolicy:"never",
      model:this.model,allowProviderModelFallback:false,
      ...(this.options.deepseek?{modelProvider:"deepseek"}:{}),
      // Isolated app-server threads require both instruction fields.
      baseInstructions:this.registered.has("bash")
        ? "You are a coding agent building voxel scenes in Ash. Work in the supplied Bash environment and return your answer to the user in the final message."
        : "You are Ash, the voxel studio assistant. Use only the supplied Ash tools. Return your answer to the user in the final message.",
      developerInstructions:String(messages[0].content),dynamicTools:definitions,
    });
    if(started.isolatedDynamicTools!==true)throw Error("Codex did not enable isolated Ash tools. Update the Codex CLI.");
    this.threadId=(started.thread as {id:string})?.id;
    if(!this.threadId)throw Error("Missing Codex thread ID.");
    if(this.options.deepseek && (started.modelProvider!=="deepseek" || started.model!==this.model))
      throw Error("Codex did not select DeepSeek Flash. No request sent.");
    if(started.model!==this.model)throw Error("Codex selected an unexpected model. Check ASH_CODEX_MODEL and your account access.");
  }

  async chat(messages:ModelMessage[],tools:unknown[]):Promise<ModelReply> {
    try {return await this.exchange(messages,tools)}
    catch(e){this.diagnostics.failure??="protocol";this.close();throw e}
  }

  private async exchange(messages:ModelMessage[],tools:unknown[]):Promise<ModelReply> {
    const previous=this.rpc?.bytes??0;
    if(!this.rpc)await this.start(messages,tools);
    const rpc=this.rpc!;
    const last=messages.at(-1)!;
    const content=parts(last.content);
    if(this.pending) {
      if(last.role!=="tool" || last.tool_call_id!==this.pending.callId)throw Error("Mismatched Ash tool result.");
      const contentItems=content.map(p=>p.url?{type:"inputImage",imageUrl:p.url}:{type:"inputText",text:p.text});
      rpc.send({id:this.pending.id,result:{success:!content[0]?.text?.startsWith("Error:"),contentItems}});
      this.pending=undefined;
    } else {
      if(last.role!=="user")throw Error("Expected an Ash request to start a Codex turn.");
      const input=content.map(p=>p.url?{type:"image",url:p.url,detail:"high"}:{type:"text",text:p.text,text_elements:[]});
      const result=await rpc.request("turn/start",{threadId:this.threadId,input,effort:this.effort});
      this.turnId=(result.turn as {id:string})?.id;
      if(!this.turnId)throw Error("Missing Codex turn ID.");
    }
    const metrics:Pick<ModelReply,"usage"|"requestBytes">={requestBytes:rpc.bytes-previous};
    let answer="";
    for(;;) {
      const {id,method,params:p={}}=await rpc.next();
      if(method==="item/tool/call" && id!==undefined) {
        const name=p.tool;
        if(p.threadId!==this.threadId || p.turnId!==this.turnId || p.namespace!=null ||
           typeof name!=="string" || !this.registered.has(name) || typeof p.callId!=="string")
          throw Error("Codex requested an unknown or out-of-scope tool.");
        if(!(tools as OpenAITool[]).some(t=>t.function.name===name))
          throw Error("Codex requested "+name+" after the available tools changed. Check the step budget.");
        this.diagnostics.lastTool=name;
        this.pending={id,callId:p.callId};
        return {...metrics,content:"",finish:"tool_calls",toolCalls:[
          {id:p.callId,type:"function",function:{name,arguments:JSON.stringify(p.arguments??{})}}
        ]};
      }
      if(p.threadId!==this.threadId)continue;
      if(method==="turn/completed") {
        const turn=p.turn as {id:string;status:string;error?:{message:string}};
        if(turn.id!==this.turnId)continue;
        if(turn.status!=="completed") {
          const code=errorCode(turn.error);
          this.diagnostics.failure="provider";
          this.diagnostics.providerCode=code;
          if(this.options.deepseek)throw deepSeekProviderError(turn.error,code);
          throw Error("Codex: "+(code==="unknown" ? (turn.error?.message??turn.status).slice(0,400) : code));
        }
        if(!answer?.trim())throw Error("Codex completed without a final answer.");
        return {...metrics,content:answer,finish:"stop",toolCalls:[]};
      }
      if(p.turnId!==this.turnId)continue;
      if(method==="error") {
        const code=errorCode(p.error);
        if(p.willRetry===true) {
          this.diagnostics.retries=(this.diagnostics.retries??0)+1;
          this.diagnostics.lastRetry=code;
          continue;
        }
        this.diagnostics.failure="provider";
        this.diagnostics.providerCode=code;
        if(this.options.deepseek)throw deepSeekProviderError(p.error,code);
        throw Error("Codex reported a turn error: "+code);
      }
      if(method==="item/completed") {
        const item=p.item as {phase?:string;text:string};
        if(!item.phase || item.phase==="final_answer")answer=item.text;
      }
      if(method==="thread/tokenUsage/updated") {
        const total=(p.tokenUsage as {total:Record<string,number>})?.total;
        if(!total)continue;
        const usage=metrics.usage??={};
        for(const [key,field] of Object.entries({prompt_tokens:"inputTokens",completion_tokens:"outputTokens",total_tokens:"totalTokens",prompt_cache_hit_tokens:"cachedInputTokens"})) {
          if(typeof total[field]==="number")usage[key]=(usage[key]??0)+Math.max(0,total[field]-(this.usage[field]??0));
        }
        this.usage=total;
      }
    }
  }
}
