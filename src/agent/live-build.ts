// One controller per Studio scene request. No project, client or image bytes
// travel in state/activity JSON. Studio fetches the latest preview on demand.
import type {OpenAITool} from "./tools.ts";

export type Guidance = {id:string; text:string; state:"queued"|"sent"|"delivered"; call?:number};
export type PublicUpdate = {call:number; text:string; toolIndex?:number};

// Keep communication metadata out of the underlying tools, SDK and trials.
const captioned=new Set([
  "render_view","view_image","read_reference","compare_reference","reference_geometry",
  "query_map","align_map","compare_map","inspect_object","inspect_selection","query_scene","measure","profile","probe",
  "bash","calculate","run_script","patch_script","build_object","edit_scene","validate_scene",
]);
export const progressPrompt=`The player can steer the build while watching. Speak to them through the optional progress field on a tool call. Write one short public sentence in their language. Skip routine calls.
Before editing from a sketch or reference, use progress at the first visual check to explain how you interpret the drawing, what looks different and any consequential guess the player could correct now. Be specific about an unclear stroke, missing view or ambiguous depth when relevant. Never invent a mismatch.
When changing course or verifying a result, point out what to look for. Put the caption on render_view or view_image itself when showing a view. Only the latest hint stays visible. For a batch of views, give one shared check on the last preview. Describe an upcoming view as a check until you have seen it. No private reasoning, code, paths or tool names. Follow later player guidance within the current scope.`;

export function withProgress(tools:OpenAITool[]):OpenAITool[]{
  return tools.map(tool=>{
    const fn=tool.function, params=fn.parameters;
    if(!captioned.has(fn.name))return tool;
    const preview=fn.name==="render_view" || fn.name==="view_image";
    const progress={type:"string",maxLength:220,description:preview?
      "Caption for this preview. Point out the feature, mismatch or assumption to check.":
      "Public visual check, mismatch or uncertainty. Skip routine work."};
    return {...tool,function:{...fn,parameters:{...params,properties:{progress,...params.properties as object}}}};
  });
}

function publicLine(value:unknown){
  if(typeof value!=="string" || value.length>220 ||
     /[\p{Cc}\p{Zl}\p{Zp}`]|\/(work|scene|ash|tmp)\//u.test(value))return;
  return value.trim() || undefined;
}

const actions:Record<string,string>={
  bash:"Ran a workspace command", read_reference:"Opened a reference", view_image:"Opened a workspace image",
  query_map:"Checked map data", read_history:"Read project history", read_artifact:"Read earlier findings",
  render_view:"Rendered a view", validate_scene:"Ran scene checks", annotate_parts:"Updated part labels",
  edit_scene:"Edited the draft", run_script:"Built a draft model", build_object:"Built a draft model",
  submit_proposal:"Saved a proposal", query_scene:"Inspected the scene", save_artifact:"Saved findings"
};

export class LiveBuild {
  #controller=new AbortController();
  get signal(){return this.#controller.signal}
  get stopping(){return this.signal.aborted}
  closed=false;
  canGuide:boolean;
  #cancel:()=>void;
  guidance:Guidance[]=[];
  get pending(){return this.guidance.some(g=>g.state==="queued")}
  caption="";
  lastAction="";
  updates:PublicUpdate[]=[];
  phase="Starting";
  preview?:{index:number;label:string;stale:boolean;caption?:string};
  #png?:Buffer;

  constructor(canGuide:boolean,cancel:()=>void){
    this.canGuide=canGuide;
    this.#cancel=cancel;
  }

  stop(){
    if(this.closed || this.stopping)return;
    this.#controller.abort();
    this.#cancel();
  }

  enqueue(id:string,text:string){
    const previous=this.guidance.find(g=>g.id===id);
    if(previous)return previous.text===text;
    if(!this.canGuide || this.closed || this.stopping || this.guidance.length>=20 ||
       !/^[\w-]{1,80}$/.test(id) || !text.trim() || text.length>1200)return false;
    this.guidance.push({id,text,state:"queued"});
    return true;
  }

  send(call:number){
    const batch=this.guidance.filter(g=>g.state==="queued");
    for(const g of batch){g.state="sent";g.call=call}
    return batch;
  }

  delivered(call:number){
    for(const g of this.guidance)if(g.call===call)g.state="delivered";
  }

  // Only explicit public fields or the legacy single-line marker. Do not
  // infer a caption from a command, tool result or other intermediate text.
  progress(name:string,args:Record<string,unknown>,legacy:string,call:number,toolIndex:number){
    const text=captioned.has(name)?publicLine(args.progress):undefined;
    delete args.progress;
    const line=text ?? publicLine(legacy.trim().match(/^UPDATE: ([^\r\n]{1,220})$/u)?.[1]);
    if(!line)return;
    // The latest public hint belongs to the run. Only another hint replaces it.
    if(line===this.caption)return {line,changed:false};
    this.caption=line;
    this.updates.push({call,text:line,...(text?{toolIndex}:{})});
    return {line,changed:true};
  }

  recordAction(name:string,failed:boolean){
    this.lastAction=failed?"An action failed · see Activity":Object.hasOwn(actions,name)?actions[name]:"";
  }

  image(index:number,label:string,url:string,caption?:string){
    if(!url.startsWith("data:image/png;base64,") || url.length>4*1024*1024)return;
    this.#png=Buffer.from(url.slice(22),"base64");
    this.preview={index,label,stale:false,caption};
  }

  png(index:number){return this.preview?.index===index?this.#png:undefined}

  toJSON(){
    return {stopping:this.stopping,closed:this.closed,canGuide:this.canGuide,
      guidance:this.guidance,caption:this.caption,lastAction:this.lastAction,phase:this.phase,preview:this.preview};
  }
}
