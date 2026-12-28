import type {World,AABB} from "../core/model.ts";
import type {Mark,Target} from "./annotations.ts";
import {compareMarks,linkedBounds} from "./comparison.ts";


export type Landmark={
  mark?:Pick<Mark,"id"|"points"|"label"|"shape">;
  at?:number[];
  target:Target;
  bounds:AABB;
  source:"Ash"|"Candidate"|"Linked";
  note:string;
};

export function shortText(s:string,n:number) {
  const clean=s.trim();
  return clean.length>n?clean.slice(0,n-1).trimEnd()+"…":clean;
}

function resolve(world:World,target:Target,mark:Mark|undefined,at:number[]|undefined,
  source:Landmark["source"],note:string):Landmark|undefined {
  const bounds=linkedBounds(world,target);
  if(!bounds)return;
  return {mark:mark && {id:mark.id,label:mark.label,shape:mark.shape,points:mark.points},
    at,target,bounds,source,note:shortText(note,170)};
}

// The model can refer to an existing mark or point directly into a photograph.
// A selected scene identity must resolve on the accepted snapshot.
export function authoredLandmarks(raw:unknown,world:World,marks:Mark[]) {
  if(!Array.isArray(raw) || !raw.length || raw.length>6)throw Error("Give 1–6 landmarks.");
  return raw.map((entry,i)=>{
    const {mark,at,instanceId,groupId,partId,worldMetres,note}=entry??{};
    const point=(p:unknown,n:number)=>Array.isArray(p) && p.length===n && p.every(Number.isFinite);
    const m=marks.find(r=>r.id===mark && r.points.length);
    if(mark!==undefined ? !m || at!==undefined : !point(at,2) || at.some((v:number)=>v<0 || v>1000))
      throw Error("Landmark "+(i+1)+" needs a drawn mark on this reference or at:[x,y] in 0–1000.");
    const inst=world.instances.find(p=>p.id===instanceId);
    if([instanceId,groupId,worldMetres].filter(v=>v!==undefined).length!==1 ||
       (partId!==undefined && (!inst || typeof partId!=="string" || !partId)) ||
       (groupId!==undefined && (typeof groupId!=="string" || !groupId)) ||
       (worldMetres!==undefined && !point(worldMetres,3)) || (instanceId!==undefined && !inst))
      throw Error("Use one placement (optional part), group or world point per landmark.");
    const target:Target=inst ? {instanceIds:[inst.id],...(partId?{objectId:inst.objectId,partId}:{})} :
      groupId?{groupId}:{worldMetres};
    const link=resolve(world,target,m,at,"Ash",typeof note==="string"?note:"");
    if(!link)throw Error("Unknown scene target for landmark "+(i+1));
    return link;
  });
}

// Earlier runs may have shared a camera and cited marks only in prose.
// Reconstruct *candidates* from that frozen comparison, never from new marks.
// Never use names as a substitute for an explicit link that has gone stale.
export function candidateLandmarks(primary:string|undefined,world:World,marks:Mark[],answer:string) {
  const ids=new Set([primary,...(answer.match(/\bmark-\d+\b/g)??[])]);
  const selected=marks.filter(m=>ids.has(m.id) && (m.target || (m.points.length && m.decision!=="intentional" &&
    !["inspire","appearance","invent"].includes(m.intent))));
  if(!selected.length)return [];
  const {rows}=compareMarks(world,selected);
  const links:Landmark[]=[];
  const priority=(id:string|undefined)=>id===primary?0:rows.find(r=>r.id===id)?.warning?1:
    selected.find(m=>m.id===id)?.target?2:3;
  for(const id of [...ids].sort((a,b)=>priority(a)-priority(b))) {
    const row=rows.find(r=>r.id===id);
    if(!row || row.status==="changed" || row.status==="missing")continue;
    const target=row.target??row.candidates[0]?.target;
    if(!target || links.some(l=>JSON.stringify(l.target)===JSON.stringify(target)))continue;
    const link=resolve(world,target,selected.find(m=>m.id===id),undefined,
      row.target && row.source!=="suggested"?"Linked":"Candidate",row.warning??"");
    if(link)links.push(link);
    if(links.length===6)break;
  }
  return links;
}
