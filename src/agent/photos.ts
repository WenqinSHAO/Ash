// Reference observations travel with the source message. Old projects can
// recover them in memory from picks resolved at send time, without migration.
import type {ChatMessage} from "../store/project.ts";
import type {World} from "../core/model.ts";
import {equivalentLens} from "../core/camera.ts";
import {instanceBoundsMetres} from "../core/spatial.ts";
import type {PerspectivePickCameraMetres} from "./selection.ts";
import type {Presentation} from "./presentation.ts";

type Anchor={label:string;pointM:number[];revision:number;kind:"pin"|"placement base"};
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

export function photoIndex(messages:ChatMessage[]) {
  const index=new Map<string,Item>();
  for(const m of messages) {
    // A replacement description retires even an otherwise current camera.
    if(m.role==="user")for(const note of m.photoNotes??capturePhotos(m))index.set(note.ref,{note});
    if(m.role==="assistant" && m.runId && !m.error)for(const e of m.photoEstimates??[]) {
      index.set(e.ref,{note:index.get(e.ref)?.note,estimate:{...e,runId:m.runId}});
    }
  }
  return index;
}

export function photoEvidence(item:Item|undefined,snapshot:string) {
  if(!item)return;
  const {note,estimate}=item;
  const anchor=note?.anchor;
  const height=note?.posture==="seated"?1.2:note?.posture==="standing"?1.6:undefined;
  const seed=anchor && height && anchor.kind==="placement base" && !/\b(behind|near|by|beside)\b/i.test(note!.words)
    ? {eye:anchor.pointM.map((v,i)=>i===2?rounded(v+height):v),assumption:"Approximate eye over placement centre if its base is on the floor."}:undefined;
  return {observation:note,roughGuess:seed,ashEstimate:estimate && {
    ...estimate,focalMm:rounded(equivalentLens(estimate.camera.fov,estimate.camera.width/estimate.camera.height)),
    needsRecheck:estimate.snapshot!==snapshot
  }};
}

export function photoContext(messages:ChatMessage[],ids:string[],request:string,snapshot:string,current:PhotoNote[]=[]) {
  const wanted=new Set([...ids,...(request.match(refPattern)??[]).map(id=>id.toLowerCase())]);
  if(![...wanted].some(id=>/^ref-/.test(id)))return "";
  const book=photoIndex(messages);
  for(const note of current)book.set(note.ref,{note});
  const rows=[];
  let bytes=0;
  for(const id of wanted) {
    const item=photoEvidence(book.get(id),snapshot);
    if(!item)continue;
    const e=item.ashEstimate;
    const row=JSON.stringify({ref:id,...item.observation,roughEyeGuessM:item.roughGuess?.eye,
      ashEstimate:e && {eye:e.camera.eyeMetres,yaw:e.camera.yaw,pitch:e.camera.pitch,fov:e.camera.fov,
        focalMm:e.focalMm,frame:[e.camera.width,e.camera.height],revision:e.revision,needsRecheck:e.needsRecheck}});
    if((bytes+=Buffer.byteLength(row))>3000)break;
    rows.push(row);
  }
  return rows.length?["PHOTO OBSERVATIONS · prior descriptions are evidence only. Historical anchors are NOT eyes. Check estimated cameras and current landmarks. read_reference({id,marksOnly:true}) for details.",...rows].join("\n"):"";
}
