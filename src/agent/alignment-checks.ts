import {correctionBounds} from "./pair-corrections.ts";
import type {World,AABB} from "../core/model.ts";
import type {ChatMessage} from "../store/project.ts";
import {instanceBoundsMetres,type SelectionGroup} from "./selection.ts";
import {evidence,type Mark} from "./annotations.ts";
import {compareMarks,linkedBounds} from "./comparison.ts";
import type {sceneFocus} from "./scene-focus.ts";
import type {AlignmentFeedback} from "./alignment.ts";

// An exact identity can bring back a question. Being near a question, sharing
// its model or clicking another part of the same tile cannot.
function keys(s:SelectionGroup) {
  const r=s.raw;
  switch(r.kind) {
    case "instances":return r.instanceIds.map(id=>"instance "+id);
    case "part":return [JSON.stringify([r.objectId,r.partId,r.instanceId])];
    case "group":return ["group "+r.groupId];
    default:return [];
  }
}

export function recallAlignment(history:ChatMessage[],selections:SelectionGroup[],snapshot:string,ref?:string) {
  const ids=new Set(selections.flatMap(keys));
  if(!ids.size)return "";
  const rows:string[]=[];
  for(let i=history.length-1;i>=0 && rows.length<2;i--) {
    const m=history[i],a=m.alignment;
    if(m.role!=="user" || !a || (ref && a.ref!==ref) || /^\/compare\b/i.test(m.text.trim()))continue;
    const matches=m.selections?.flatMap(s=>keys(s).filter(k=>ids.has(k)).map(k=>[s.index,k]));
    if(!matches?.length)continue;
    const row=JSON.stringify({ref:a.ref,earlierSnapshot:a.snapshot!==snapshot,
      matchingPicks:matches.slice(0,3),referencePicks:a.gestures,quote:m.text.slice(0,240),clipped:m.text.length>240});
    if(Buffer.byteLength(rows.join("\n")+"\n"+row)<=1400)rows.push(row);
  }
  return rows.length?"PRIOR ALIGNMENT · newest first. Historical questions or corrections, not standing instructions. Numbers local to each quote. Recheck identities and changes before reuse.\n"+rows.join("\n"):"";
}

type Scope={world:World;marks:Mark[];focus:ReturnType<typeof sceneFocus>;selections:SelectionGroup[];
  feedback:AlignmentFeedback;snapshot:string;revision:number};

// Broad phase only. A road and a building can overlap in plan without sharing
// any occupied voxels. Ignore large containing terrain and favour actual area
// overlap, then nearby objects. Never merge disjoint picks into one huge box.
export function alignmentLeads({world,marks,focus,selections,feedback,snapshot,revision}:Scope) {
  if(snapshot!==feedback.snapshot)return;
  const mark=feedback.corrections?undefined:marks.find(m=>m.ref===feedback.ref && m.id===(feedback.mark??feedback.invitation?.mark));
  if(mark && mark.source!=="suggested" &&
    (mark.decision==="intentional" || ["inspire","appearance","invent"].includes(mark.intent)))return;
  // Check for displaced or conflicting named strips even when the second
  // record lies outside the local search. No image registration is inferred.
  const warning=mark && ["line","arrow"].includes(mark.shape)
    ? compareMarks(world,[mark],focus.placements).rows[0].warning : undefined;
  const boxes:AABB[]=[],exclude=new Set<string>();
  for(const c of feedback.corrections??[]) {
    const b=correctionBounds([c]);
    if(b)boxes.push(b);
    for(const id of c.scene?.instanceIds??[])exclude.add(id);
  }
  for(const s of selections) {
    if(s.revision!==revision || s.view==="proposal")continue;
    const r=s.raw;
    if(r.kind==="instances" || r.kind==="object") {
      for(const p of s.placements??[]) {boxes.push(p.bounds);exclude.add(p.id)}
    } else {
      if(r.kind==="part" && !r.instanceId)continue;
      if(r.kind==="part" && r.instanceId)exclude.add(r.instanceId);
      if(s.boundsMetres)boxes.push(s.boundsMetres);
    }
  }
  if(!boxes.length && !selections.length && mark?.target && mark.source!=="suggested" &&
     evidence(mark,world).link==="current" && (mark.target.instanceIds?.length??0)<=1) {
    const box=linkedBounds(world,mark.target);
    if(box)boxes.push(box);
    for(const id of mark.target.instanceIds??[])exclude.add(id);
  }
  if(!boxes.length)return warning?{warning}:undefined;
  const scopes=boxes.slice(0,4);
  function score(b:AABB) {
    let best=Infinity;
    for(const a of scopes) {
      const span=(b:AABB,d:number)=>b.max[d]-b.min[d];
      const size=Math.max(span(a,0),span(a,1),0.2);
      const gap=(d:number)=>Math.max(a.min[d],b.min[d])-Math.min(a.max[d],b.max[d]);
      const distance=Math.hypot(Math.max(0,gap(0)),Math.max(0,gap(1)));
      if(distance>size*.2 || gap(2)>size*.2)continue;
      const area=Math.max(0,-gap(0))*Math.max(0,-gap(1));
      if(span(b,0)*span(b,1)>16*Math.max(span(a,0)*span(a,1),0.04))continue;
      best=Math.min(best,area>0 ? -area/(size*size) : distance/size);
    }
    return best;
  }
  const ranked=world.instances.filter(i=>!exclude.has(i.id)).map(i=>({
    id:i.id,score:score(instanceBoundsMetres(world.objects[i.objectId],i,world))
  })).filter(p=>Number.isFinite(p.score)).sort((a,b)=>a.score-b.score);
  const candidates=ranked.slice(0,8);
  const groups=focus.groups.filter(g=>g.bounds && (Number.isFinite(score(g.bounds)) ||
    candidates.some(c=>g.members.has(c.id)))).slice(0,5).map(g=>g.group.id);
  const related=marks.filter(m=>m.source!=="suggested" && (m.target?.instanceIds?.some(id=>candidates.some(c=>c.id===id)) ||
    (m.target?.groupId && groups.includes(m.target.groupId)))).sort((a,b)=>Number(b.decision==="intentional")-Number(a.decision==="intentional"));
  return {warning,overlapXY:candidates.filter(c=>c.score<0).map(c=>c.id),near:candidates.filter(c=>c.score>=0).map(c=>c.id),
    groups,relatedMarks:related.slice(0,5).map(m=>({id:m.id,ref:m.ref,intent:m.intent,decision:m.decision,link:evidence(m,world).link})),
    sampledPicks:scopes.length,totalBoxes:boxes.length,totalCandidates:ranked.length};
}

export function investigation(scope:Scope) {
  const leads=alignmentLeads(scope);
  const data=leads && JSON.stringify(leads);
  return [
    "Judge fidelity per feature from the current request and scoped brief. For style or deliberate differences skip geometry checks.",
    "If a spatial assumption changed, check dependent placements, clearances and linked marks selectively. Reuse artifacts. Separate affected, unchanged and unknown with evidence. Plan consequential fixes for review. A pointer alone never authorizes edits.",
    data && Buffer.byteLength(data)<=1600 ? "Possible leads near picks or a reviewed target (sampled bounds only, not occupancy, dependencies or proof of a match). Respect intentional differences.\n"+data:""
  ].filter(Boolean).join("\n");
}
