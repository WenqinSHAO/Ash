import {isDeepStrictEqual} from "node:util";
import {join} from "node:path";
import {buildPreviewWorld,type ProposalRecord} from "../agent/changes.ts";
import {SessionWindow,type WindowMode} from "../agent/session-window.ts";
import {runAgentTurn} from "../agent/harness.ts";
import type {AgentClient} from "../agent/deepseek.ts";
import {validateScene} from "../core/validation.ts";
import type {World} from "../core/model.ts";
import {encodePng} from "../core/png.ts";
import {ProjectStore,worldSnapshot} from "../store/project.ts";
import {frame,layerWidths,widthError} from "./coding.ts";
import {street,streetVisibility,shapes} from "./field-study.ts";

export const plazaRequest=`Finish this market square in one proposal, no plan.
From eye [0,6,1.6] m find the largest common ground-centre Y on the 0.1 m grid from 0.9 to 2.0 m where each blue arcade window is at least 75% clear. Count rays from the eye to every blue pane voxel centre (14 × 24 each) that reach the building before a sign. Move all four signs there, changing only Y. Report the worst count and next grid failure.
Replace the boxy copper cap with the stepped bell silhouette in ref-0001 (31 × 31 × 20 voxels at density 10). Replace the orange box urn with the stepped garden urn in ref-0002 (25 × 25 × 29 at density 20). Both references are straight-on details. Match each layer width, use solid circular horizontal sections, retain the original colours and make both editable. Align the urn's ground-centre Y with the chosen sign row. Preserve all other placement coordinates, identities, models and yaw.
Verify the actual draft from the pedestrian eye and check both profiles from the front and an oblique angle. Validate support and collisions. Submit one combined proposal.`;

export function plaza(target=false){
  const w=street.world(target?2:1),parts=shapes.world(target?2:0);
  Object.assign(w.objects,parts.objects);
  for(const i of parts.instances){
    if(i.objectId!=="urn")i.origin[0]-=9500;
    else if(target)i.origin[1]+=1300;
    w.instances.push(i);
  }
  return w;
}

export function scorePlaza(w:World){
  const target=plaza(true),base=plaza();
  const actual=worldSnapshot(w),goal=worldSnapshot(target);
  const profile=(id:"cap"|"urn")=>{
    const a=w.objects[id],b=target.objects[id];
    delete actual.objects[id];delete goal.objects[id];
    if(!a || !a.script || a.density!==b.density || a.w!==b.w || a.d!==b.d || a.h!==b.h)return {valid:false};
    const widths=layerWidths(b),diff=widthError(layerWidths(a),widths);
    const color=base.objects[id].voxels.find(Boolean);
    let valid=true;
    for(let z=0;z<a.h;z++){
      // Both common circle rasterisations fit the supplied silhouette.
      const options=new Set([widths[z]/2,(widths[z]-1)/2]);
      for(let y=0;y<a.d;y++)for(let x=0;x<a.w;x++){
        const d=Math.hypot(x-(a.w-1)/2,y-(a.d-1)/2);
        for(const r of options)if(a.voxels[x+a.w*(y+a.d*z)]!==(d<=r?color:0))options.delete(r);
      }
      if(!options.size)valid=false;
    }
    return {valid,diff};
  };
  const cap=profile("cap"),urn=profile("urn");
  for(const snap of [actual,goal])snap.instances.sort((a,b)=>a.id.localeCompare(b.id));
  const layout=isDeepStrictEqual(actual,goal);
  const check=validateScene(base,w,{scope:"scene",support:true});
  const counts=streetVisibility(w);
  return {layout,counts,cap,urn,issues:check.complete?check.issues.length:"incomplete",
    pass:layout && cap.valid && urn.valid && check.complete && !check.issues.length && Math.min(...counts)>=252};
}

export async function playPlaza(root:string,mode:WindowMode,client:AgentClient,log:(msg:string)=>void){
  const store=ProjectStore.open(join(root,mode),{createIfMissing:true,name:"Plaza · "+mode});
  store.addRevision(plaza(),{reason:"Matched plaza"});
  for(const round of [1,2] as const)store.addReference({kind:"upload",title:round===1?"Tower front":"Urn front",
    mime:"image/png",bytes:encodePng(frame(shapes,shapes.world(round),false,round))});
  const window=new SessionWindow(mode);
  const result=await runAgentTurn({store,client,codingWorkspace:"hybrid",studyWindow:window,
    userText:plazaRequest,referenceIds:["ref-0001","ref-0002"],webEnabled:false,
    budgets:{maxSteps:72,maxToolCalls:90,maxTotalMs:12*60_000,maxRenders:18},
    onActivity:e=>{if(e.kind==="tool" || e.kind==="error")log(mode+" · session "+(1+window.events.length)+" · "+e.label.split(/\s/)[0])}});
  const r=result.run,models=r.modelCalls??[];
  const sum=(field:string)=>models.reduce((n,m)=>n+(m.usage?.[field]??0),0);
  const proposal=r.proposalId?store.getProposal(r.proposalId) as unknown as ProposalRecord:undefined;
  const draft=proposal && buildPreviewWorld(store.loadWorldAtRevision(proposal.baseRevision),proposal,m=>store.loadObjectVersion(m),true);
  return {mode,id:r.id,error:r.error,proposal:r.proposalId,score:draft && scorePlaza(draft),events:window.events,
    seconds:Math.round((Date.parse(r.finishedAt!)-Date.parse(r.createdAt))/1000),calls:models.length,
    tools:r.toolCalls.length,errors:r.toolCalls.filter(t=>t.error).length,
    peak:Math.max(0,...models.map(m=>m.usage?.prompt_tokens??0)),input:sum("prompt_tokens"),
    uncached:sum("prompt_cache_miss_tokens"),output:sum("completion_tokens")};
}
