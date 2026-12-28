import {unionAABB,type World,type AABB} from "../core/model.ts";
import {resolveSelection} from "./selection.ts";


type ReferenceDrawing={shape:"point"|"box"|"line"|"polygon";points:number[][]};
type SceneDrawing={
  kind:"group"|"part"|"instances"|"pin"|"area"|"line"|"polygon";
  boundsMetres?:AABB;
  pointsMetres?:number[][];
  instanceIds?:string[];
  objectId?:string;
  partId?:string;
  groupId?:string;
  sampleInstances?:string[];
  totalInstances?:number;
};
export type PairCorrection={
  letter:string;
  newPair?:true;
  verdict?:"wrong"|"missing"|"unsure";
  concept?:string;
  note?:string;
  reference?:ReferenceDrawing;
  scene?:SceneDrawing;
};

function drawing(value:unknown):ReferenceDrawing {
  const {shape,points}=(value??{}) as ReferenceDrawing;
  const count=shape==="polygon"?3:shape==="point"?1:2;
  if(!["point","box","line","polygon"].includes(shape) || !Array.isArray(points) ||
     points.length<count || points.length>(shape==="polygon"?12:count) ||
     points.some(p=>!Array.isArray(p)||p.length!==2||p.some(n=>!Number.isFinite(n)||n<0||n>1000)))
    throw Error("Use a reference point, box, line or 3–12 vertex outline.");
  const coords=points.map(p=>p.map(n=>Math.round(n*10)/10));
  if(new Set(coords.map(p=>p.join())).size!==coords.length ||
     (shape==="box" && coords[0].some((v,i)=>v===coords[1][i])) ||
     (shape==="polygon" && !coords.reduce((area,[x,y],i)=>{
       const q=coords[(i+1)%coords.length];
       return area+x*q[1]-y*q[0];
     },0)))throw Error("Draw distinct points and a nonempty shape.");
  return {shape,points:coords};
}

// Coordinates, IDs and bounds are reconstructed on the accepted snapshot.
// Never trust browser-computed hits or turn a screen rectangle into a new group.
function sceneDrawing(value:unknown,world:World,revision:number):SceneDrawing {
  const data=value as Record<string,unknown>;
  const kind=data?.kind;
  if(kind==="line" || kind==="polygon") {
    const pins=data.pins;
    if(!Array.isArray(pins) || (kind==="line"?pins.length!==2:pins.length<3 || pins.length>12) ||
      pins.some(p=>p?.kind!=="pin"))throw Error("Use two scene pins for a line or 3–12 for an outline.");
    const hits=pins.map(p=>resolveSelection(world,p,1,revision).pin!);
    const pointsMetres=hits.map(p=>p.worldMetres);
    if(new Set(pointsMetres.map(p=>p.join())).size!==hits.length)throw Error("Choose distinct scene vertices.");
    return {kind,pointsMetres,sampleInstances:[...new Set(hits.map(p=>p.instanceId))]};
  }
  if(!["pin","area","group","instances","part"].includes(String(kind)) ||
    (kind==="instances" && (!Array.isArray(data.instanceIds) || data.instanceIds.length>16)))
    throw Error("Pick a part, group, pin, area or up to 16 placements.");
  const s=resolveSelection(world,data,1,revision),r=s.raw;
  if(!s.boundsMetres)throw Error("Select visible scene geometry.");
  const boundsMetres=s.boundsMetres;
  switch(r.kind) {
    case "area":return {kind:r.kind,boundsMetres,sampleInstances:s.hits!.slice(0,6).map(h=>h.instanceId),totalInstances:s.hits!.length};
    case "pin":return {kind:r.kind,pointsMetres:[s.pin!.worldMetres],instanceIds:[s.pin!.instanceId]};
    case "group":return {kind:r.kind,groupId:r.groupId,boundsMetres};
    case "instances":return {kind:r.kind,instanceIds:r.instanceIds,boundsMetres};
    case "part":return {kind:r.kind,objectId:r.objectId,partId:r.partId,instanceIds:r.instanceId?[r.instanceId]:undefined,boundsMetres};
    default:throw Error("Select a placed target.");
  }
}

export function resolveCorrections(raw:unknown,originalCount:number,world:World,revision:number) {
  if(!Array.isArray(raw) || !raw.length || raw.length>12)throw Error("Use one correction per displayed pair.");
  const seen=new Set<string>();
  const result:PairCorrection[]=[];
  for(const entry of raw) {
    const {letter,concept,note,verdict,reference,scene,newPair}=entry??{};
    if(typeof letter!=="string" || !/^[A-L]$/.test(letter) || seen.has(letter) ||
       (letter.charCodeAt(0)-65>=originalCount)!==(newPair===true))
      throw Error("Invalid or repeated pair letter. Reopen the comparison.");
    seen.add(letter);
    const row:PairCorrection={letter};
    if(verdict!==undefined) {
      if(!["wrong","missing","unsure"].includes(verdict))throw Error("Invalid pair verdict.");
      row.verdict=verdict;
    }
    for(const [key,value,max] of [["concept",concept,100],["note",note,400]] as const) {
      if(value===undefined)continue;
      if(typeof value!=="string" || !value.trim() || value.length>max)throw Error("Check "+letter+" "+key+" (up to "+max+" characters).");
      row[key]=value.trim();
    }
    if(reference!==undefined)row.reference=drawing(reference);
    if(scene!==undefined)row.scene=sceneDrawing(scene,world,revision);
    if(Object.keys(row).length===1)throw Error("Empty correction for "+letter+".");
    if(newPair===true)row.newPair=true;
    result.push(row);
  }
  return result.sort((a,b)=>a.letter.localeCompare(b.letter));
}

// Seed the scene overview with the places the user actually marked.
// This is framing only, never a calibration or a claim of occupied volume.
export function correctionBounds(rows:PairCorrection[]) {
  return unionAABB(rows.flatMap(r=>{
    const scene=r.scene;
    if(scene?.boundsMetres)return [scene.boundsMetres];
    return (scene?.pointsMetres??[]).map(p=>({min:p,max:p} as AABB));
  }))??undefined;
}
