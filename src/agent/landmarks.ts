import type {AlignmentFeedback} from "./alignment.ts";
import {correctionBounds,type PairCorrection} from "./pair-corrections.ts";
import type {World,AABB} from "../core/model.ts";
import type {Mark,Target} from "./annotations.ts";
import {compareMarks,linkedBounds} from "./comparison.ts";


export type Landmark={
  letter?:string;
  alternative?:{target:Target;bounds:AABB};
  next?:string;
  drawing?:Pick<PairCorrection,"reference"|"scene"|"concept"|"verdict"|"note"> & {
    disputed?:Target;
    subset?:AABB;
    superseded?:string;
  };
  mark?:Pick<Mark,"id"|"points"|"label"|"shape">;
  at?:number[];
  target:Target;
  bounds?:AABB;
  source:"Ash"|"Candidate"|"Linked"|"Review";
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
function proposedTarget(entry:Record<string,unknown>,world:World) {
  const {instanceId,groupId,worldMetres,partId}=entry;
  const inst=world.instances.find(p=>p.id===instanceId);
  if([instanceId,groupId,worldMetres].filter(v=>v!==undefined).length!==1 ||
     (partId!==undefined && (!inst || typeof partId!=="string" || !partId)) ||
     (groupId!==undefined && (typeof groupId!=="string" || !groupId)) ||
     (worldMetres!==undefined && (!Array.isArray(worldMetres) || worldMetres.length!==3 || !worldMetres.every(Number.isFinite))) ||
     (instanceId!==undefined && !inst))throw Error("Use one placement (optional part), group or world point per landmark.");
  const target:Target=inst ? {instanceIds:[inst.id],...(partId?{objectId:inst.objectId,partId}:{})} :
    groupId?{groupId}:{worldMetres};
  if(!linkedBounds(world,target))throw Error("Unknown scene target for landmark.");
  return target;
}

function referenceSide(mark:unknown,at:unknown,marks:Mark[]) {
  if(mark===undefined && at===undefined)return {};
  const m=marks.find(r=>r.id===mark && r.points.length);
  if(mark!==undefined ? !m || at!==undefined :
    !Array.isArray(at) || at.length!==2 || !at.every(n=>Number.isFinite(n) && n>=0 && n<=1000))
    throw Error("Use a drawn mark or at:[x,y] in 0–1000.");
  return {mark:m && {id:m.id,label:m.label,shape:m.shape,points:m.points},at:at as number[]|undefined};
}

function sameTarget(a:Target,b:Target) {
  return a.groupId===b.groupId && a.objectId===b.objectId && a.partId===b.partId &&
    JSON.stringify(a.instanceIds)===JSON.stringify(b.instanceIds) && a.worldMetres?.join()===b.worldMetres?.join();
}

function repeatsDispute(world:World,target:Target,disputed:Target) {
  if(sameTarget(target,disputed))return true;
  // Switching from a part to its host can still highlight the whole disputed
  // footprint. Compare XY when both targets are regions, never for pins.
  if(target.worldMetres || disputed.worldMetres)return false;
  const a=linkedBounds(world,target),b=linkedBounds(world,disputed);
  return !!a && !!b && [0,1].every(i=>Math.abs(a.min[i]-b.min[i])<.001 && Math.abs(a.max[i]-b.max[i])<.001);
}

type Prior=NonNullable<AlignmentFeedback["pairs"]>[number];

// A comparison is a revision of the user's lettered worksheet. The model
// supplies observations and fills open sides. It cannot replace direct input.
function reviewed(letter:string,prior:Prior|undefined,edit:PairCorrection|undefined,
    entry:Record<string,unknown>|undefined,world:World,marks:Mark[]):Landmark {
  const previous=prior?.drawing;
  const verdict=edit ? edit.verdict : previous?.verdict;
  const reference=edit?.reference ?? previous?.reference;
  const ref=reference ? {} : prior?.mark || prior?.at ? referenceSide(prior.mark,prior.at,marks) :
    referenceSide(entry?.mark,entry?.at,marks);
  const scene=edit?.scene ?? (verdict==="wrong" || verdict==="missing" ? undefined : previous?.scene);
  const challenge=edit && (edit.note || edit.concept || edit.verdict || edit.scene);
  const disputed=challenge && prior && Object.keys(prior.target).length ? prior.target : previous?.disputed;
  const drawing={reference,scene,concept:edit?.concept??previous?.concept,note:edit?.note??previous?.note,
    verdict,disputed,superseded:reference ? prior?.mark??previous?.superseded : undefined};
  const link:Landmark={letter,...ref,drawing,target:{},source:"Review",
    note:typeof entry?.note==="string"?shortText(entry.note,170):""};
  if(typeof entry?.next==="string")link.next=shortText(entry.next,170);
  if(scene) {
    const {objectId,partId,instanceIds,groupId}=scene;
    link.target={objectId,partId,instanceIds,groupId,worldMetres:scene.kind==="pin"?scene.pointsMetres![0]:undefined};
    link.bounds=correctionBounds([{letter,scene}]);
  }
  const supplied=entry && ["instanceId","groupId","partId","worldMetres"].some(k=>entry[k]!==undefined);
  if(entry?.sceneXY!==undefined && !supplied)throw Error("Give a scene target for the subset.");
  const target=supplied ? proposedTarget(entry,world) : !edit && !scene ? prior?.target : undefined;
  if(target && verdict!=="missing") {
    const full=linkedBounds(world,target);
    if(!full)return link;
    let subset=!supplied ? previous?.subset : undefined;
    const xy=entry?.sceneXY;
    if(xy!==undefined) {
      if(!Array.isArray(xy) || xy.length!==4 || !xy.every(Number.isFinite))
        throw Error("Use sceneXY [minX,minY,maxX,maxY] in metres.");
      const [x,y,a,b]=xy;
      if(x>=a || y>=b || x<full.min[0] || y<full.min[1] || a>full.max[0] || b>full.max[1])
        throw Error("Keep the rectangle within the scene target bounds.");
      if(x>full.min[0] || y>full.min[1] || a<full.max[0] || b<full.max[1])
        subset={min:[x,y,full.min[2]],max:[a,b,full.max[2]]};
    }
    const bounds=subset??full;
    if(!subset && disputed && repeatsDispute(world,target,disputed))return link;
    if(scene) {
      if(!sameTarget(target,link.target) || subset)link.alternative={target,bounds};
    } else {
      link.target=target;
      link.bounds=bounds;
      link.drawing!.subset=subset;
    }
  }
  return link;
}

export function authoredLandmarks(raw:unknown,world:World,marks:Mark[],feedback?:AlignmentFeedback):Landmark[] {
  if(!Array.isArray(raw) || (!raw.length && !feedback?.corrections) || raw.length>12)throw Error("Give 1–12 landmarks.");
  const prior=new Map(feedback?.pairs?.map(p=>[p.letter,p]));
  const edits=new Map(feedback?.corrections?.map(c=>[c.letter,c]));
  const letters=new Set([...prior.keys(),...edits.keys()]);
  const entries=new Map<string,Record<string,unknown>>();
  const other:Landmark[]=[];
  for(const entry of raw) {
    const {pair,mark,at,note}=entry??{};
    const letter=pair??(mark && feedback?.pairs?.find(p=>p.mark===mark || p.drawing?.superseded===mark)?.letter);
    if(letter!==undefined) {
      if(!letters.has(letter) || entries.has(letter))throw Error("Unknown or repeated comparison letter.");
      entries.set(letter,entry);
      continue;
    }
    const ref=referenceSide(mark,at,marks);
    if(!ref.mark && !ref.at)throw Error("Use a pair letter, mark or at:[x,y] for each landmark.");
    const target=proposedTarget(entry,world);
    other.push({...ref,target,bounds:linkedBounds(world,target),source:"Ash",note:typeof note==="string"?shortText(note,170):""});
  }
  if(!edits.size)return other;
  const result=[...letters].sort().map(id=>reviewed(id,prior.get(id),edits.get(id),entries.get(id),world,marks));
  // An extra saved mark must not bring a disputed target back under a new ID.
  for(const extra of other) {
    if(result.some(l=>l.drawing?.disputed && repeatsDispute(world,extra.target,l.drawing.disputed)))continue;
    const letter=[..."ABCDEFGHIJKL"].find(id=>!letters.has(id));
    if(!letter)break;
    letters.add(letter);
    result.push({...extra,letter});
  }
  return result.sort((a,b)=>a.letter!.localeCompare(b.letter!));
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
