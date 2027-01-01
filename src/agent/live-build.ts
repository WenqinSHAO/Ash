// One controller per Studio scene request. No project, client or image bytes
// travel in state/activity JSON. Studio fetches the latest preview on demand.
export type Guidance = {id:string; text:string; state:"queued"|"sent"|"delivered"; call?:number};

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
  updates:{call:number;text:string}[]=[];
  phase="Starting";
  preview?:{index:number;label:string;stale:boolean};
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
    if(batch.length)this.caption="";
    return batch;
  }

  delivered(call:number){
    for(const g of this.guidance)if(g.call===call)g.state="delivered";
  }

  // Only an explicitly marked public update, never arbitrary intermediate
  // content, provider reasoning, a tool argument or a tool result.
  update(content:string,call:number){
    const line=content.trim().match(/^UPDATE: ([^\r\n]{1,220})$/u)?.[1];
    if(!line || line===this.caption)return;
    this.caption=line;
    this.updates.push({call,text:line});
    return line;
  }

  recordAction(name:string,failed:boolean){
    this.lastAction=failed?"An action failed · see Activity":Object.hasOwn(actions,name)?actions[name]:"";
  }

  image(index:number,label:string,url:string){
    if(!url.startsWith("data:image/png;base64,") || url.length>4*1024*1024)return;
    this.#png=Buffer.from(url.slice(22),"base64");
    this.preview={index,label,stale:false};
  }

  png(index:number){return this.preview?.index===index?this.#png:undefined}

  toJSON(){
    return {stopping:this.stopping,closed:this.closed,canGuide:this.canGuide,
      guidance:this.guidance,caption:this.caption,lastAction:this.lastAction,phase:this.phase,preview:this.preview};
  }
}
