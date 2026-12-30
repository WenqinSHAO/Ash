import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {CodexClient} from "../src/agent/codex.ts";
import {runAgentTurn} from "../src/agent/harness.ts";
import {ProjectStore} from "../src/store/project.ts";
import {encodePng, makeImage} from "../src/core/png.ts";

// Exercise the stdio boundary without login, network, or a local Codex installation.
function fixture(t:TestContext,mode="ok") {
  const dir=mkdtempSync(join(tmpdir(),"ash-fake-cli-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const executable=join(dir,"fake.mjs");
  writeFileSync(executable,`#!/usr/bin/env node
import {createInterface} from "node:readline";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const mode=${JSON.stringify(mode)};
const send=data=>console.log(JSON.stringify(data));
const ids={threadId:"thread",turnId:"turn"};
const notify=(method,p)=>send({method,params:{...ids,...p}});
assert.deepEqual(process.argv.slice(2),["app-server","--stdio"]);
if(mode.startsWith("ds-")){
  assert.equal(process.env.DEEPSEEK_API_KEY,"sk-local-fixture");
  assert.equal(process.env.OPENAI_API_KEY,undefined);
  assert.equal(process.env.CODEX_HOME,process.cwd());
  const config=readFileSync("config.toml","utf8");
  assert(config.includes('env_key = "DEEPSEEK_API_KEY"') && !config.includes("sk-local-fixture"));
  assert(config.includes('base_url = "https://api.deepseek.com/"'));
  assert(JSON.parse(readFileSync("models.json","utf8")).models[0].input_modalities.includes("image"));
} else assert.equal(process.env.DEEPSEEK_API_KEY,undefined);
let ref, reminded=false;
for await(const line of createInterface({input:process.stdin})) {
  const {id,method,params:p,result:r}=JSON.parse(line);
  const reply=result=>send({id,result});
  if(mode==="hang")continue;
  if(method==="initialize") {
    assert(p.capabilities.experimentalApi);
    reply({});
  } else if(method==="initialized")continue;
  else if(method==="account/read")reply({account:mode==="login"?null:{type:"chatgpt"},requiresOpenaiAuth:true});
  else if(method==="thread/start") {
    assert(p.isolatedDynamicTools && p.ephemeral && p.baseInstructions && p.developerInstructions);
    assert.deepEqual(p.environments,[]);
    assert.equal(p.approvalPolicy,"never");
    assert.equal(p.sandbox,"read-only");
    assert.equal(p.cwd,process.cwd());
    assert.equal(p.allowProviderModelFallback,false);
    if(mode.startsWith("ds-")){
      assert.equal(p.model,"deepseek-flash");
      assert.equal(p.modelProvider,"deepseek");
      reply({thread:{id:"thread"},isolatedDynamicTools:true,model:p.model,modelProvider:mode==="ds-wrong"?"openai":"deepseek"});
      continue;
    }
    assert.equal(p.model,"gpt-6.3-astra");
    assert(!p.dynamicTools.some(t=>["web_search","web_fetch","load_map","add_reference"].includes(t.name)));
    assert.equal(p.dynamicTools.some(t=>t.name==="bash"),mode==="coding");
    if(mode==="coding") {
      assert(!p.dynamicTools.some(t=>["run_script","calculate","patch_script"].includes(t.name)));
      assert(p.dynamicTools.some(t=>t.name==="build_object"));
      assert(p.developerInstructions.includes("/work"));
    }
    if(mode==="ok")assert(p.dynamicTools.find(t=>t.name==="read_reference").inputSchema.properties);
    reply({thread:{id:"thread"},isolatedDynamicTools:mode!=="unsafe",model:mode==="fallback"?"other":p.model});
  } else if(method==="turn/start") {
    assert.equal(p.effort,"high");
    assert.equal(p.threadId,"thread");
    if(mode==="ds-401"){
      reply({turn:{id:"turn"}});
      notify("error",{error:{message:"401 sk-local-fixture"},willRetry:false});
      continue;
    }
    if(mode==="plan"){
      assert.equal(p.input.length,1);
      if(!reminded){
        reply({turn:{id:"turn"}});
        notify("item/completed",{item:{type:"agentMessage",phase:"final_answer",text:"A plan would help."}});
        notify("turn/completed",{turn:{id:"turn",status:"completed"}});
        reminded=true;
      } else {
        assert.match(p.input[0].text,/^A plan card/);
        reply({turn:{id:"next"}});
        send({id:43,method:"item/tool/call",params:{threadId:"thread",turnId:"next",callId:"plan",tool:"plan_tasks",
          arguments:{goal:"Check front",subtasks:[{title:"Survey",instruction:"Measure it."},{title:"Compare",instruction:"Check the render."}]}}});
      }
      continue;
    }
    if(mode==="retry" || mode==="limit"){
      reply({turn:{id:"turn"}});
      notify("account/rateLimits/updated",{rateLimits:{primary:{usedPercent:72,windowDurationMins:300,resetsAt:999999999},credits:"private"}});
      notify("error",{willRetry:mode==="retry",error:{message:"secret message",additionalDetails:"private data",
        codexErrorInfo:mode==="limit"?"usageLimitExceeded":{responseStreamDisconnected:{httpStatusCode:503}}}});
      continue;
    }
    if(mode==="failed"){
      reply({turn:{id:"turn"}});
      notify("turn/completed",{turn:{id:"turn",status:"failed",error:{message:"unavailable"}}});
      continue;
    }
    if(mode==="coding"){
      reply({turn:{id:"turn"}});
      send({id:44,method:"item/tool/call",params:{...ids,callId:"shell",tool:"bash",
        arguments:{command:"pwd && git status --short && test -r /scene/scene.json"}}});
      continue;
    }
    if(mode==="ok"){
      assert.equal(p.input[0].type,"text");
      ref=p.input[1].url;
      assert(ref.startsWith("data:image/png;base64,"));
      assert.equal(p.input[1].detail,"high");
    }
    // A server request can arrive before the acknowledgment.
    send({id:42,method:"item/tool/call",params:{...ids,callId:"call",tool:mode==="foreign"?"shell":"read_reference",arguments:{id:"ref-0002"}}});
    reply({turn:{id:"turn"}});
  } else if(id===44) {
    assert(r.success && r.contentItems[0].text.trim()==="/work");
    notify("item/completed",{item:{type:"agentMessage",phase:"final_answer",text:"Workspace ready."}});
    notify("turn/completed",{turn:{id:"turn",status:"completed"}});
  } else if(id===42) {
    assert(r.success && r.contentItems[0].type==="inputText");
    assert.equal(r.contentItems[1].type,"inputImage");
    assert(r.contentItems[1].imageUrl.startsWith("data:image/png;base64,"));
    assert.notEqual(r.contentItems[1].imageUrl,ref);
    notify("thread/tokenUsage/updated",{tokenUsage:{total:{inputTokens:123,outputTokens:20,totalTokens:143}}});
    notify("item/completed",{item:{type:"agentMessage",phase:"final_answer",text:"Two images."}});
    notify("item/completed",{item:{type:"agentMessage",phase:"commentary",text:"IGNORE"}});
    notify("item/completed",{threadId:"other",item:{type:"agentMessage",text:"IGNORE"}});
    notify("turn/completed",{turn:{id:"turn",status:"completed"}});
  } else throw Error("Unexpected RPC");
}
`,{mode:0o755});
  const client=new CodexClient({executable,deepseek:mode.startsWith("ds-"),model:"gpt-6.3-astra",idleMs:mode==="hang"?100:mode==="retry"?800:5000});
  t.after(()=>client.close());
  return {client,dir};
}

test("Codex app-server routes Bash into the project checkout with native host tools disabled",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const {client,dir}=fixture(t,"coding");
  const store=ProjectStore.open(join(dir,"project"),{createIfMissing:true});
  const result=await runAgentTurn({store,client,codingWorkspace:true,userText:"Check my workspace."});
  assert.equal(result.error,undefined);
  assert.equal(result.answer,"Workspace ready.");
  assert.deepEqual(result.run.toolCalls.map(t=>t.name),["bash"]);
});

test("Codex delivers attachment and tool image through one isolated Ash session",async t=>{
  const {client,dir}=fixture(t);
  const store=ProjectStore.open(join(dir,"project"),{createIfMissing:true});
  for(const color of [0xff0000ff,0xffff0000])
    store.addReference({bytes:encodePng(makeImage(12,9,color)),mime:"image/png",kind:"upload"});
  const result=await runAgentTurn({store,client,referenceIds:["ref-0001"],userText:"Look at the pair."});
  assert.equal(result.error,undefined);
  assert.equal(result.answer,"Two images.");
  assert.deepEqual(result.run.toolCalls.map(t=>t.name),["read_reference"]);
  assert.deepEqual(result.run.modelCalls?.map(c=>c.images),[1,1]);
  assert.equal(result.run.modelCalls?.at(-1)?.usage?.total_tokens,143);
  assert.deepEqual(store.loadChat().messages.at(-1)?.provider,{backend:"codex-app-server",model:"gpt-6.3-astra",effort:"high"});
  assert.equal(result.proposalId,undefined);
});

test("Codex plan reminder starts a follow-up turn and saves the card before closing",async t=>{
  const {client,dir}=fixture(t,"plan");
  const store=ProjectStore.open(join(dir,"project"),{createIfMissing:true});
  const result=await runAgentTurn({store,client,userText:"Propose a plan to check the cathedral."});
  assert.equal(result.error,undefined);
  assert.equal(store.listPlans()[0].status,"pending_approval");
  assert.deepEqual(result.run.toolCalls.map(t=>t.name),["plan_tasks"]);
  assert.equal(result.proposalId,undefined);
});

for (const [mode,message] of Object.entries({
  login:/codex login/,unsafe:/isolated Ash tools/,fallback:/unexpected model/,
  foreign:/out-of-scope/,failed:/unavailable/,hang:/stopped responding/
})) test("Codex fails closed on "+mode,async t=>{
  const {client}=fixture(t,mode);
  await assert.rejects(client.chat([{role:"system",content:"Ash"},{role:"user",content:"Inspect."}],[]),message);
});

test("Codex preserves safe retry and usage diagnostics on inactivity",async t=>{
  const {client,dir}=fixture(t,"retry");
  const store=ProjectStore.open(join(dir,"project"),{createIfMissing:true});
  const result=await runAgentTurn({store,client,userText:"Inspect."});
  assert.match(result.error!,/timed out.*responseStreamDisconnected.*503/);
  const diag=store.getRun(result.runId)!.diagnostics!;
  assert.equal(diag.failure,"idle");
  assert.equal(diag.retries,1);
  assert.equal(diag.idleMs,800);
  assert.equal(diag.limits?.primary?.usedPercent,72);
  assert.doesNotMatch(JSON.stringify(result.run),/secret message|private data|"private"/);
});

test("Codex terminal limit event fails immediately with a distinct error",async t=>{
  const {client}=fixture(t,"limit");
  await assert.rejects(client.chat([{role:"system",content:"Ash"},{role:"user",content:"Inspect."}],[]),/usageLimitExceeded/);
  assert.equal(client.diagnostics.failure,"provider");
  assert.equal(client.diagnostics.providerCode,"usageLimitExceeded");
});

test("DeepSeek via Codex isolates API credentials, rejects fallback and sanitizes provider auth failures",async t=>{
  const saved=process.env.DEEPSEEK_API_KEY;
  try {
    process.env.DEEPSEEK_API_KEY="sk-local-fixture";
    for(const mode of ["ds-wrong","ds-401"]) {
      const {client}=fixture(t,mode);
      assert.equal(client.backend,"codex-deepseek");
      await assert.rejects(client.chat([{role:"system",content:"Ash"},{role:"user",content:"Inspect."}],[]),
        (error:Error)=>!error.message.includes("sk-local-fixture") &&
          error.message.includes(mode==="ds-wrong"?"did not select DeepSeek":"(401)"));
    }
  } finally {
    if(saved===undefined)delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY=saved;
  }
});
