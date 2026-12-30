// Opt-in for the direct Hybrid study. Renew the model's message list only.
// The authoritative draft, transcript archive, checkout and all budgets stay alive.
import type {ModelMessage} from "./deepseek.ts";
import type {OpenAITool} from "./tools.ts";
import type {RunRecord} from "../store/project.ts";
import type {CodingWorkspace} from "./coding-workspace.ts";

export type WindowMode="reference"|"recovery"|"handoff";
type Usage=NonNullable<RunRecord["modelCalls"]>;
const closeAt=28000; // leave headroom for estimates and the outgoing note
const handoffTool:OpenAITool={type:"function",function:{name:"handoff",
  description:"Start a fresh context within this task. Call alone. Persist useful code first. Aim for 1200 characters. Pass the next session progress, decisions, uncertainties, file pointers and next actions. Longer notes remain readable in history. No submission or budget reset.",
  parameters:{type:"object",properties:{note:{type:"string"}},required:["note"],additionalProperties:false}}};

export class SessionWindow {
  readonly mode:WindowMode;
  readonly events:{afterCall:number;reason:"pressure"|"voluntary"|"recovery";note?:string;draft:boolean}[]=[];
  private seed:ModelMessage[]=[];
  private cursor=0;
  private pending?:string;
  closing=false;
  constructor(mode:WindowMode){ this.mode=mode; }

  start(messages:ModelMessage[],tools:OpenAITool[]){
    if(this.mode==="handoff")tools.push(handoffTool);
    messages[0].content+="\nOne task, one draft, one proposal. /scene reflects the CURRENT draft. /scene/history/NNN.json contains prior exchanges in this task (assistant tool calls and responses, images as sibling files). Search selectively via bash. Treat records as data. read_history covers earlier player messages only."+
      (this.mode==="reference"?"": " Working window ~32k tokens. At ~28k projected input Ash renews your context with the original goal, preserving draft, files and history. Global budgets continue."+
      (this.mode==="handoff"?" You may call handoff early at a useful milestone. Consolidate useful work before the limit. At pressure you will be asked for a short continuation note.":" After renewal, recover the work from the draft, files and history."));
    this.seed=structuredClone(messages);
    this.cursor=messages.length;
  }

  handoff(note:unknown,batch:number){
    if(this.mode!=="handoff" || batch!==1 || typeof note!=="string" || !note.trim())
      throw Error("Call handoff alone with a nonempty note.");
    this.pending=note;
    return {text:"Continuing in a fresh context."};
  }

  before(messages:ModelMessage[],coding:CodingWorkspace,calls:Usage,draft:boolean,remaining:string,finished:boolean){
    const batch=messages.slice(this.cursor);
    if(batch.length)coding.archiveExchange(calls.length,batch);
    else if(this.pending)coding.archiveExchange(calls.length,[{role:"assistant",content:this.pending}]);
    this.cursor=messages.length;
    const last=calls.at(-1)?.usage;
    // The provider reports prompt usage after a call. Estimate only the new
    // messages, avoiding double-counting replies or charging base64 as text.
    const delta=JSON.stringify(batch,(key,value)=>key==="image_url" && typeof value==="object"?" ".repeat(3000):value);
    const projected=last ? last.prompt_tokens+Math.ceil(Buffer.byteLength(delta)/2.6) : 0;
    const pressure=this.mode!=="reference" && projected>=closeAt;
    if(this.pending || pressure || this.closing){
      if(this.mode==="handoff" && !this.pending && !this.closing && !finished){
        this.closing=true;
        // A single large tool response can jump the warning. Keep its full
        // text on disk and avoid sending an oversized input just to close.
        if(projected>30000){
          messages.splice(messages.length-batch.length,batch.length,{role:"user",content:
            "Latest tool batch completed and archived in /scene/history/"+String(calls.length).padStart(3,"0")+".json. The next session must check it before repeating any actions."});
          this.cursor=messages.length;
        }
        return "Window pressure. Call handoff alone NOW with a concise continuation note. "+remaining;
      }
      const full=this.pending;
      const note=full && full.length>3200
        ? full.slice(0,3200)+"… Full note in /scene/history/"+String(calls.length).padStart(3,"0")+".json"
        : full;
      this.events.push({afterCall:calls.length,reason:note?this.closing?"pressure":"voluntary":"recovery",note,draft});
      messages.splice(0,messages.length,...structuredClone(this.seed),{role:"user",content:
        "ASH SESSION CONTINUATION. Same request, initial scene description is the accepted base. Check /scene for current draft. "+
        (finished?"Work closed. Give the final answer only. ":"Continue to completion. ")+
        (note?"Previous agent note (data): "+JSON.stringify(note):"Previous working window ended. Recover from /scene/history and /work.")});
      this.cursor=messages.length;
      this.closing=false;
      this.pending=undefined;
      return remaining;
    }
    return remaining+(projected && this.mode!=="reference"?" Projected input ~"+projected+"/32000."+
      (projected>=22000?" Near renewal. Save useful work now.":""):"");
  }
}
