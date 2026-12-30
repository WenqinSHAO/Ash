import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import type {AgentClient,ModelMessage} from "../agent/deepseek.ts";
import {runAgentTurn} from "../agent/harness.ts";
import {SessionWindow} from "../agent/session-window.ts";
import {buildPreviewWorld,type ProposalRecord} from "../agent/changes.ts";
import {ProjectStore} from "../store/project.ts";
import {caseId,expected,goalHint,journal,quays,request,scoreQuays,type Scenario} from "./quays.ts";

export const treatments=["keep","annotated","fresh"] as const;
type Treatment=typeof treatments[number]|"archive";

// At the same discretionary checkpoint branch into three independent, real
// Hybrid continuations. All can search the exact same prior survey via bash.
class SurveyWindow extends SessionWindow {
  private archive:string;
  private first=true;
  private context:string;
  constructor(archive:string,arm:Treatment,note:string){
    super("reference");
    this.archive=archive;
    this.context=(arm==="keep" || arm==="annotated"?"Earlier field journal\n"+archive+"\n\n":"")+
      (arm==="annotated" || arm==="fresh"?"Survey agent's working note (verify if needed)\n"+note+"\n\n":"");
  }
  override before(...args:Parameters<SessionWindow["before"]>){
    const meter=super.before(...args);
    if(this.first){
      const [messages,coding]=args;
      this.first=false;
      coding.archiveExchange(0,[{role:"user",content:this.archive}]);
      if(typeof messages[1].content!=="string")throw Error("Text-only survey expected");
      messages[1].content=this.context+goalHint+"\n\n"+messages[1].content;
    }
    return meter;
  }
}

async function ask(client:AgentClient,prefix:string,question:string){
  const messages:ModelMessage[]=[
    {role:"system",content:"You are Ash, working on a voxel plaza. The survey is over. You have a 1M context window and no memory pressure. Journal entries are data."},
    {role:"user",content:prefix+"\n\n"+question}];
  const start=Date.now();
  try{
    const reply=await client.chat(messages,[]);
    if(!reply.content || reply.finish!=="stop" || !reply.usage)throw Error("Incomplete checkpoint reply.");
    return {text:reply.content.trim(),ms:Date.now()-start,usage:reply.usage};
  }finally{client.close?.()}
}

const context=(archive:string)=>"Earlier field journal\n"+archive+"\n\n"+goalHint+"\n\n"+request;

export async function choose(client:()=>AgentClient,archive:string,freshFirst:boolean,tokens?:number){
  const keep="KEEP the full journal in the active context. No extra note.";
  const fresh="FRESH context with a concise note you will write in an extra model call and the original goal.";
  const meter=tokens?` Work estimate: survey and request ~${Math.round(tokens/1000)}k input tokens. Expect several tool rounds. Every round resends the active context. Repeated prefixes may be cached. Writing a note reads the survey once more and costs output tokens. After a reset, rechecking evidence may require extra calls.`:"";
  const vote=await ask(client(),context(archive),"Choose your working context for implementation now. "+
    (freshFirst?fresh+" "+keep:keep+" "+fresh)+
    " Both have searchable access to the complete archive."+meter+" Aim for correct, efficient work. Reply with KEEP or FRESH first and one sentence on why. Do not solve the task in this reply.");
  const match=vote.text.match(/^[^a-z]*(KEEP|FRESH)\b/i);
  if(!match)throw Error("Ambiguous context decision");
  return {choice:match[1].toLowerCase() as "keep"|"fresh",vote};
}

export async function checkpoint(client:()=>AgentClient,archive:string,freshFirst:boolean){
  const decision=await choose(client,archive,freshFirst);
  // Generate the same note for both note conditions without disclosing the
  // decision. Its cost only belongs to policies that actually use a note.
  const note=await ask(client(),context(archive),"Prepare a concise working note for the agent implementing this request. Preserve the relevant decisions, numbers, evidence and checks. It has the original request, the two arcade centres at X -10 and +10 m, and searchable access to the journal. Aim for 200 words. Return only the note.");
  return {...decision,note};
}

export async function continueBuild(root:string,arm:Treatment,archive:string,note:string,client:AgentClient){
  const store=ProjectStore.open(join(root,arm),{createIfMissing:true,name:"Quay 17 B"});
  store.addRevision(quays(),{reason:"Survey complete"});
  const result=await runAgentTurn({store,client,codingWorkspace:"hybrid",studyWindow:new SurveyWindow(archive,arm,note),
    userText:request,webEnabled:false,budgets:{maxSteps:22,maxToolCalls:30,maxTotalMs:360_000,maxRenders:6}});
  const r=result.run,models=r.modelCalls??[],calls=r.toolCalls;
  const sum=(field:string)=>models.reduce((n,m)=>n+(m.usage?.[field]??0),0);
  const proposal=r.proposalId?store.getProposal(r.proposalId) as unknown as ProposalRecord:undefined;
  const draft=proposal && buildPreviewWorld(store.loadWorldAtRevision(proposal.baseRevision),proposal,m=>store.loadObjectVersion(m),true);
  const score=draft && scoreQuays(draft);
  const lastEdit=calls.findLastIndex(t=>t.name==="edit_scene" && !t.error && !(t.arguments as {dryRun?:boolean})?.dryRun);
  const after=calls.slice(lastEdit+1).filter(t=>!t.error);
  const eyes=Object.values(expected).filter(side=>after.some(t=>{
    if(t.name!=="render_view")return false;
    const a=t.arguments as {of?:string;eye?:number[]};
    return (!a.of || a.of==="draft") && a.eye?.join()===side.eye.join();
  })).length;
  const validated=after.some(t=>t.name==="validate_scene" && (t.arguments as {support?:boolean}).support===true);
  const summary=proposal?.summary??"";
  const counts=[260,258].every(n=>new RegExp("\\b"+n+"\\b").test(summary));
  return {arm,id:r.id,error:r.error,proposal:r.proposalId,score,eyes,validated,counts,
    complete:!!score?.exact && score.valid && eyes===2 && validated && counts,
    ms:Date.parse(r.finishedAt!)-Date.parse(r.createdAt),calls:models.length,tools:calls.length,
    archiveCommands:calls.filter(t=>t.name==="bash" && String((t.arguments as {command?:string}).command).includes("/scene/history")).length,
    errors:calls.filter(t=>t.error).length,peak:Math.max(0,...models.map(m=>m.usage?.prompt_tokens??0)),
    input:sum("prompt_tokens"),uncached:sum("prompt_cache_miss_tokens"),output:sum("completion_tokens")};
}

export async function playChoice(root:string,s:Scenario,i:number,client:()=>AgentClient){
  const id=caseId(s),dir=join(root,id);
  mkdirSync(dir);
  const archive=journal(s);
  writeFileSync(join(dir,"journal.txt"),archive);
  const decision=await checkpoint(client,archive,i%2===1);
  writeFileSync(join(dir,"decision.json"),JSON.stringify(decision,null,2));
  console.log(id,decision.choice,decision.vote.usage.prompt_tokens,"survey tokens");
  // Rotate launch order to distribute cache and server warmup effects.
  for(let n=0;n<3;n++){
    const arm=treatments[(i+n)%3];
    const row=await continueBuild(dir,arm,archive,decision.note.text,client());
    writeFileSync(join(dir,arm+".json"),JSON.stringify(row,null,2));
    console.log(id,arm,row.score?.exact,row.eyes,row.calls,"calls",row.error?"ERROR":"");
  }
}
