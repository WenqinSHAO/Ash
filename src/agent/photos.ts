// Reference observations travel with the source message. Old projects can
// recover them in memory from picks resolved at send time, without migration.
import type {ChatMessage,SavedView} from "../store/project.ts";
import type {World} from "../core/model.ts";
import {equivalentLens} from "../core/camera.ts";
import {instanceBoundsMetres} from "../core/spatial.ts";
import type {PerspectivePickCameraMetres} from "./selection.ts";
import type {Presentation} from "./presentation.ts";

type Anchor={spot?:string;label:string;pointM:number[];revision:number;kind:"pin"|"placement base"};
export type PhotoNote={
  ref:string; words:string; anchor?:Anchor;
  posture?:"seated"|"standing"; light?:"daytime"|"night"; framing?:"wide angle"|"close-up";
};
export type PhotoEstimate={
  ref:string; camera:PerspectivePickCameraMetres; snapshot:string; revision:number;
  reason:string; uncertainty:string; index:number;
};
type Item={note?:PhotoNote;estimate?:PhotoEstimate & {runId:string}};
const rounded=(n:number)=>Math.round(n*10000)/10000;
const refPattern=/\bref-\d+\b/gi;

function origin(words:string,m:ChatMessage,world?:World,revision?:number):Anchor|undefined {
  // A destination pin is not a camera. Never resolve a pin by attachment order.
  const source=words.split(/\b(?:towards?|facing|looking|looking at|aimed at)\b/i)[0];
  const pins=[...source.matchAll(/\bpin\s*#?\s*(\d+)\b/gi)];
  if(pins.length) {
    if(pins.length!==1 || !/\b(?:from|at|near|by|on)\b/i.test(source))return;
    const pick=m.selections?.find(s=>s.index===Number(pins[0][1]) && s.kind==="pin" && s.view!=="proposal");
    if(pick?.pin)return {label:"pin "+pick.index,kind:"pin",revision:pick.revision,pointM:pick.pin.worldMetres.map(rounded)};
    return;
  }
  const id=source.match(/\b(?:from|at|on|by|near|behind|beside)\s+(?:the\s+)?(?:\d+\s+)?([\w-]+#\d+)\b/i)?.[1];
  if(!id)return;
  const pick=m.selections?.find(s=>s.view!=="proposal" && s.raw.kind==="instances" &&
    s.raw.instanceIds.length===1 && s.raw.instanceIds[0]===id);
  const inst=world?.instances.find(i=>i.id===id);
  const box=pick?.boundsMetres ?? (inst && world && instanceBoundsMetres(world.objects[inst.objectId],inst,world));
  const rev=pick?.revision??revision;
  if(!box || rev===undefined)return;
  return {label:id,kind:"placement base",revision:rev,
    pointM:box.min.map((v,k)=>rounded(k===2?v:(v+box.max[k])/2))};
}

export function capturePhotos(m:ChatMessage,world?:World,revision?:number):PhotoNote[] {
  if(m.role!=="user" || m.planSubtaskId || m.planId || m.revisesPlanId || m.revisesProposalId ||
      m.alignment?.corrections || /^\/(?:compare|map-audit)\b/i.test(m.text))return [];
  const text=m.text,refs=m.referenceIds??[],out:PhotoNote[]=[];
  function add(ref:string,clause:string) {
    const words=clause.trim().split(/,?\s+(?:can|could|would) you\b|,?\s+please\b/i)[0].slice(0,320);
    const task=/^(?:(?:please )?(?:show|make|give|render|create|use|check|add|try|take) |(?:is|was) (?:it|this|that) )/i;
    const uncertain=/\b(?:not taken|wasn't taken|never taken|not from|isn't from|could be|possibly|perhaps|maybe)\b|\?/i;
    if(!words || task.test(words) || uncertain.test(words))return;
    // Keep an excerpt as evidence. Avoid treating mere references, task
    // instructions and generic "look at ref" requests as observations.
    const camera=/\b(?:taken|shot (?:at|from|by|on|near|in)|photographed|captured|took (?:this|the photo|it))\b|^(?:(?:is|was)\s+)?(?:from|facing|looking towards?|take\b.*?\b(?:at pin|from))\s+|\b(?:photo|picture|image)s?\s+(?:is |are |was |were )?from\b/i;
    const framing=/^(?:(?:is|was|gives|shows)\s+)?(?:a\s+)?(?:wide[- ]angle|close[- ]?up)\b/i;
    if(!camera.test(words) && !framing.test(words) && !/\bI (?:was |am )?(?:standing|sitting|seated)\b/i.test(words))return;
    if(/^(?:is |was )?from (?:google|the web|www\.|https?:|osm\b)/i.test(words))return;
    const note:PhotoNote={ref,words,anchor:origin(words,m,world,revision)};
    if(/\b(sitting|seated)\b/i.test(words))note.posture="seated";
    else if(/\bstanding\b/i.test(words))note.posture="standing";
    if(/\b(day\s*time|daylight)\b/i.test(words))note.light="daytime";
    else if(/\bnight(?:time)?\b/i.test(words))note.light="night";
    if(/\bwide[- ]angle\b/i.test(words))note.framing="wide angle";
    else if(/\bclose[- ]?up\b/i.test(words))note.framing="close-up";
    out.push(note);
  }
  const mentioned=[...text.matchAll(refPattern)];
  if(!mentioned.length) {
    const ids=m.alignment?[m.alignment.ref]:refs;
    if(ids.length===1 || /\b(?:both|these two|all (?:these|the))\s+(?:photo|picture|image)s?\b/i.test(text))
      for(const id of ids)add(id,text.split(/[;\n]|[.!](?=\s|$)|,\s*please\b/i)[0]);
  } else {
    for(const [i,match] of mentioned.entries()) {
      const after=text.slice(match.index+match[0].length,mentioned[i+1]?.index);
      const clause=after.split(/[;\n]|[.!](?=\s|$)|,\s*please\b/i)[0].replace(/^\s*[:—,]\s*/,"");
      if(/^(?:\s*(?:and|to|till|through|with)\s*)?$/i.test(clause))continue;
      add(match[0].toLowerCase(),clause);
    }
  }
  return out;
}

export function photoEstimates(p?:Presentation):PhotoEstimate[] {
  return p?.views.flatMap((v,index)=>v.photoMatch && v.alignment?.uncertainty && v.camera.projection==="perspective" ?
    [{ref:v.alignment.ref,index,camera:v.camera,reason:v.reason,uncertainty:v.alignment.uncertainty,
      revision:p.revision,snapshot:p.snapshot}]:[])??[];
}

// Reserve names even after a later description replaces the source. Deriving
// the initial name from the first linked ref keeps legacy places readable
// without writing projects on open. The same pin number on a later turn is new.
function photoBook(messages:ChatMessage[]) {
  const index=new Map<string,Item>(), places=new Map<string,Anchor>();
  function bind(notes:PhotoNote[]) {
    const pins=new Map<string,Anchor>();
    return notes.map(note=>{
      const a=note.anchor;
      if (!a) {
        const source=note.words.split(/\b(?:towards?|facing|looking|aimed at)\b/i)[0];
        const ids=[...source.matchAll(/\b(?:from|at|near|by)\s+(spot-\d+(?:-\d+)?)\b/gi)];
        const known=ids.length===1 && places.get(ids[0][1].toLowerCase());
        return known ? {...note,anchor:known} : note;
      }
      if(a.kind!=="pin")return note;
      if(a.spot) {
        places.set(a.spot,a);
        return note;
      }
      const shared=pins.get(a.label);
      if(shared)return {...note,anchor:shared};
      const base=note.ref.replace(/^ref-/,"spot-");
      let spot=base;
      for(let i=2; places.has(spot); i++)spot=base+"-"+i;
      const anchor={...a,spot};
      places.set(spot,anchor);
      pins.set(a.label,anchor);
      return {...note,anchor};
    });
  }
  for(const m of messages) {
    // A replacement description retires even an otherwise current camera.
    if(m.role==="user")for(const note of bind(m.photoNotes??capturePhotos(m)))index.set(note.ref,{note});
    if(m.role==="assistant" && m.runId && !m.error)for(const e of m.photoEstimates??[]) {
      index.set(e.ref,{note:index.get(e.ref)?.note,estimate:{...e,runId:m.runId}});
    }
  }
  return {index,bind};
}

export function photoIndex(messages:ChatMessage[]) {
  return photoBook(messages).index;
}

export function namePhotoPlaces(messages:ChatMessage[], notes:PhotoNote[]) {
  return notes.length ? photoBook(messages).bind(notes) : notes;
}

export function photoEvidence(item:Item|undefined,snapshot:string,location?:SavedView) {
  const pinnedCamera=location?.photoLocation && location.camera.projection==="perspective" ?
    {camera:location.camera,revision:location.revision} : undefined;
  if(!item && !pinnedCamera)return;
  const {note,estimate}=item??{};
  const anchor=note?.anchor;
  const height=note?.posture==="seated"?1.2:note?.posture==="standing"?1.6:undefined;
  const seed=anchor && height && anchor.kind==="placement base" && !/\b(behind|near|by|beside)\b/i.test(note!.words)
    ? {eye:anchor.pointM.map((v,i)=>i===2?rounded(v+height):v),assumption:"Approximate eye over placement centre if its base is on the floor."}:undefined;
  return {observation:note,roughGuess:seed,pinnedCamera,ashEstimate:estimate && {
    ...estimate,
    offsetXYM:anchor?.kind==="pin" ? rounded(Math.hypot(estimate.camera.eyeMetres[0]-anchor.pointM[0],
      estimate.camera.eyeMetres[1]-anchor.pointM[1])) : undefined,
    focalMm:rounded(equivalentLens(estimate.camera.fov,estimate.camera.width/estimate.camera.height)),
    needsRecheck:estimate.snapshot!==snapshot
  }};
}

export function photoContext(messages:ChatMessage[],ids:string[],request:string,snapshot:string,current:PhotoNote[]=[],views:()=>SavedView[]=()=>[]) {
  const wanted=new Set([...ids,...(request.match(refPattern)??[]).map(id=>id.toLowerCase())]);
  const spots=new Set((request.match(/\bspot-\d+(?:-\d+)?\b/gi)??[]).map(id=>id.toLowerCase()));
  if(!spots.size && ![...wanted].some(id=>/^ref-/.test(id)))return "";
  const book=photoIndex(messages);
  for(const note of current)book.set(note.ref,{note});
  if(spots.size)for(const [id,item] of book) {
    if(item.note?.anchor?.spot && spots.has(item.note.anchor.spot))wanted.add(id);
  }
  const pinned=new Map(views().filter(v=>v.photoLocation).map(v=>[v.referenceId,v]));
  const rows=[];
  let bytes=0;
  for(const id of wanted) {
    const item=photoEvidence(book.get(id),snapshot,pinned.get(id));
    if(!item)continue;
    const e=item.pinnedCamera ? undefined : item.ashEstimate;
    const row=JSON.stringify({ref:id,...item.observation,roughEyeGuessM:item.roughGuess?.eye,
      pinnedCamera:item.pinnedCamera,ashEstimate:e && {eye:e.camera.eyeMetres,yaw:e.camera.yaw,pitch:e.camera.pitch,fov:e.camera.fov,
        focalMm:e.focalMm,frame:[e.camera.width,e.camera.height],revision:e.revision,needsRecheck:e.needsRecheck}});
    if((bytes+=Buffer.byteLength(row))>3000)break;
    rows.push(row);
  }
  return rows.length?["PHOTO OBSERVATIONS · prior descriptions are evidence only. Historical anchors are NOT eyes. Use the player’s pinnedCamera when present. Otherwise start at the prior estimate. Unless the user fixes the viewpoint or pins a camera, vary eye XY and height near the spot to match parallax and occlusions. Keep the original pin. Report any important shift and uncertainty. Check current landmarks. read_reference({id,marksOnly:true}) for details.",...rows].join("\n"):"";
}
