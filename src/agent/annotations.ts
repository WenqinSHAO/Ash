// Reference evidence lives outside scene revisions. A moved target must never
// silently move the original observation or acquire the user's endorsement.
import { createHash } from "node:crypto";
import type { World } from "../core/model.ts";
import type { ProjectStore } from "../store/project.ts";
import type { sceneFocus } from "./scene-focus.ts";

type Args = Record<string,unknown>;
export type Target = {
  instanceIds?:string[]; objectId?:string; partId?:string; groupId?:string;
  worldMetres?:number[];
};
export const shapes = ["whole","point","line","arrow","box","polygon"] as const;
export const intents = ["observe","match","layout","appearance","inspire","invent"] as const;
export interface Mark {
  id:string;
  ref:string;
  shape:typeof shapes[number];
  points:number[][];
  label:string;
  note:string;
  intent:typeof intents[number];
  target?:Target;
  peer?:string;
  // Only a user can declare an overhead control point or a design exception.
  planSize?:[number,number];
  decision?:"track"|"intentional";
  source:"user"|"suggested"|"confirmed";
  runId?:string;
  signature?:string;
}
export interface Annotations { version:number; marks:Mark[] }

function record(x:unknown):x is Args {
  return !!x && typeof x==="object" && !Array.isArray(x);
}

function parseTarget(value:unknown):Target {
  if (!record(value) || !Object.keys(value).length ||
      Object.keys(value).some(k=>!["instanceIds","objectId","partId","groupId","worldMetres"].includes(k))) {
    throw Error("Choose an existing scene target.");
  }
  const {instanceIds,objectId,partId,groupId,worldMetres}=value;
  if (instanceIds!==undefined && (!Array.isArray(instanceIds) || !instanceIds.length || instanceIds.length>32 ||
      !instanceIds.every(id=>typeof id==="string" && id.length>0))) throw Error("Choose 1–32 placements.");
  for (const id of [objectId,partId,groupId]) if (id!==undefined && (typeof id!=="string" || !id)) throw Error("Invalid target ID.");
  if (partId && !objectId) throw Error("A part needs its model ID.");
  if (worldMetres!==undefined && (!Array.isArray(worldMetres) || worldMetres.length!==3 ||
      !worldMetres.every(n=>Number.isFinite(n) && Math.abs(n)<=1e7))) throw Error("Use three XYZ coordinates in metres.");
  return value as Target;
}

function signature(world:World,target:Target) {
  const {instanceIds=[],objectId,partId,groupId}=target;
  const group=groupId ? world.groups?.find(g=>g.id===groupId) : undefined;
  const model=objectId && Object.hasOwn(world.objects,objectId) ? world.objects[objectId] : undefined;
  const part=partId ? model?.parts?.find(p=>p.id===partId) : undefined;
  if ((objectId && !model) || (partId && !part) || (groupId && !group)) return;
  const hosts=[];
  // A collection's membership can stay fixed while its placements move.
  if(group?.kind==="collection") {
    const ids=new Set(group.instanceIds);
    for(const i of world.instances) if(ids.has(i.id)) hosts.push([i,world.objects[i.objectId]?.hash]);
  }
  for(const id of instanceIds) {
    const inst=world.instances.find(i=>i.id===id);
    if (!inst || (objectId && inst.objectId!==objectId)) return;
    hosts.push([inst,world.objects[inst.objectId]?.hash]);
  }
  return createHash("sha256").update(JSON.stringify([hosts,model?.hash,part,group])).digest("hex");
}

export function evidence(m:Mark,world:World) {
  const {signature:original,runId,...fields}=m;
  if (!m.target) return {...fields,link:undefined};
  const current=signature(world,m.target);
  return {...fields,link:!current ? "missing" : current!==original ? "changed" : "current"};
}

function parseMark(raw:Args,book:Annotations,world:World,ref:string,id:string):Mark {
  const {label,note="",shape="whole",intent="observe",points=[],peer}=raw;
  if (typeof label!=="string" || !label.trim() || label.trim().length>80 || typeof note!=="string" || note.length>480) {
    throw Error("Use a label of 1–80 characters and a note of up to 480.");
  }
  if (!shapes.some(x=>x===shape) || !intents.some(x=>x===intent)) throw Error("Unknown shape or intention.");
  if (!Array.isArray(points) || points.length>24 || !points.every(p=>Array.isArray(p) && p.length===2 &&
      p.every(n=>Number.isFinite(n) && n>=0 && n<=1000))) throw Error("Use image coordinates [x,y] from 0 to 1000.");
  const coords=points.map(p=>p.map((n:number)=>Math.round(n*10)/10));
  if ((shape==="polygon" ? coords.length<3 : coords.length!==(shape==="whole"?0:shape==="point"?1:2)) ||
      new Set(coords.map(p=>p.join())).size!==coords.length ||
      (shape==="box" && coords[0].some((n:number,i:number)=>n===coords[1][i])) ||
      (shape==="polygon" && !coords.reduce((area,p,i)=> {
        const q=coords[(i+1)%coords.length];
        return area+p[0]*q[1]-p[1]*q[0];
      },0))) throw Error("Draw a complete, non-empty shape with distinct vertices.");
  if (peer!==undefined && !book.marks.some(m=>m.id===peer && m.ref!==ref)) throw Error("Link to a mark on another reference.");
  const target=raw.target===undefined ? undefined : parseTarget(raw.target);
  const stamp=target && signature(world,target);
  if (target && !stamp) throw Error("Scene target no longer matches. Choose a current target or unlink it.");
  return {id,ref,shape:shape as Mark["shape"],points:coords,label:label.trim(),note:note.trim(),
    intent:intent as Mark["intent"],source:"user",...(target ? {target,signature:stamp} : {}),...(typeof peer==="string"?{peer}:{})};
}

// Agent calls can only append suggestions. Validate the entire batch before writing.
export function changeMarks(store:ProjectStore,world:World,args:Args,runId?:string) {
  const book=store.loadAnnotations();
  const {ref,id,action}=args;
  if (typeof ref!=="string" || !store.getReference(ref)) throw Error("Unknown reference.");
  const prior=book.marks.find(m=>m.id===id && m.ref===ref);
  const saved:Mark[]=[];
  if (runId) {
    if (!Array.isArray(args.marks) || !args.marks.length || args.marks.length>12) throw Error("Suggest 1–12 marks.");
    if (book.marks.filter(m=>m.runId===runId).length+args.marks.length>24) throw Error("Limit of 24 suggestions per turn.");
    for(const item of args.marks) {
      if (!record(item)) throw Error("Expected an annotation.");
      const next=parseMark(item,book,world,ref,"mark-"+(++book.version));
      if (book.marks.some(m=>m.ref===ref && m.label===next.label && m.shape===next.shape &&
          JSON.stringify(m.points)===JSON.stringify(next.points))) throw Error("This mark already exists. Reuse it.");
      next.source="suggested";
      next.runId=runId;
      book.marks.push(next);
      saved.push(next);
    }
  } else {
    if (id!==undefined && !prior) throw Error("Unknown mark.");
    book.version++;
    if (action==="remove" && prior) {
      book.marks=book.marks.filter(m=>m!==prior);
      for(const m of book.marks) if(m.peer===prior.id) delete m.peer;
    } else if (action==="confirm" && prior?.source==="suggested") {
      if (prior.target && signature(world,prior.target)!==prior.signature) throw Error("Check this changed link before confirming.");
      prior.source="confirmed";
      saved.push(prior);
    } else if (action==="save") {
      const next=parseMark(args,book,world,ref,prior?.id ?? "mark-"+book.version);
      if (args.planSize!==undefined) {
        const size=args.planSize;
        if(!Array.isArray(size) || size.length!==2 || !size.every(n=>Number.isInteger(n) && n>0 && n<=100000) ||
          next.shape!=="point" || !next.target?.worldMetres) throw Error("Plan anchors require a point with world coordinates.");
        next.planSize=[size[0],size[1]];
      }
      if(args.decision!==undefined) {
        if(args.decision!=="track" && args.decision!=="intentional") throw Error("Unknown comparison decision.");
        next.decision=args.decision;
      }
      if (prior) {
        if(prior.runId) next.runId=prior.runId;
        if(prior.target && JSON.stringify(next.target)===JSON.stringify(prior.target) &&
            prior.signature!==next.signature && args.relink!==true) throw Error("Review and explicitly refresh this changed link.");
        book.marks[book.marks.indexOf(prior)]=next;
      } else book.marks.push(next);
      saved.push(next);
    } else throw Error("Unknown mark action.");
  }
  if (book.marks.filter(m=>m.ref===ref).length>128) throw Error("Limit of 128 marks per reference.");
  store.saveAnnotations(book);
  return saved.map(m=>m.id);
}

export const coordinates="Image XY range 0–1000 on each axis, origin top left, y down. World XYZ in metres.";
export function markPage(book:Annotations,world:World,ref:string,offset=0) {
  if (!Number.isInteger(offset) || offset<0) throw Error("Expected a non-negative mark offset.");
  const items=book.marks.filter(m=>m.ref===ref);
  const marks=items.slice(offset,offset+5).map(m=>evidence(m,world));
  return {coordinates,marks,total:items.length,...(offset+marks.length<items.length?{nextOffset:offset+marks.length}:{})};
}

function normalize(s:string) {
  return " "+s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()+" ";
}

export function searchMarks(book:Annotations,query:string,ref?:string,offset=0) {
  const needle=normalize(query).trim();
  if (!needle || needle.length>120 || !Number.isInteger(offset) || offset<0) throw Error("Choose a short search and a non-negative offset.");
  const exact=/^mark-\d+$/.test(query);
  const hits=book.marks.filter(m=>(!ref || ref===m.ref) &&
    (exact ? m.id===query : normalize([m.ref,m.id,m.label,m.note,JSON.stringify(m.target)].join(" ")).includes(needle)));
  const marks=hits.slice(offset,offset+12).map(({id,ref,label,source,intent})=>({id,ref,label,source,intent}));
  return {marks,total:hits.length,...(offset+marks.length<hits.length?{nextOffset:offset+marks.length}:{})};
}

export function markContext(book:Annotations,world:World,focus:ReturnType<typeof sceneFocus>,refs:string[],text:string) {
  if (!book.marks.length) return "";
  const ids=new Set(text.match(/\b(?:mark|ref)-\d+\b/g) ?? []);
  const request=normalize(text);
  const scores=new Map<string,number>();
  for (const m of book.marks) {
    const t=m.target, label=normalize(m.label);
    const rank=ids.has(m.id) ? 100 :
      (t?.instanceIds?.some(id=>focus.placements.has(id)) || (!t?.instanceIds && t?.objectId && focus.models.has(t.objectId)) ||
        (t?.groupId && focus.groupIds.has(t.groupId))) ? 80 :
      label.length>=5 && request.includes(label) ? 70 :
      refs.includes(m.ref) || ids.has(m.ref) ? 60 : 0;
    if (rank) scores.set(m.id,rank+(m.shape==="whole" && rank<100 ? 2:0)-(m.source==="suggested" && rank<100 ? 15:0));
  }
  // One hop in either direction. A chain of references must never flood a turn.
  const primary=new Set(scores.keys());
  for(const m of book.marks) if(m.peer) {
    if(primary.has(m.id) && !primary.has(m.peer)) scores.set(m.peer,ids.has(m.id)?90:20);
    if(primary.has(m.peer) && !primary.has(m.id)) scores.set(m.id,ids.has(m.peer)?90:20);
  }
  if (!scores.size) return "";
  const rows:string[]=[];
  let bytes=0;
  for(const m of book.marks.filter(m=>scores.has(m.id)).sort((a,b)=>scores.get(b.id)!-scores.get(a.id)!)) {
    const row=JSON.stringify(evidence(m,world));
    const size=Buffer.byteLength(row)+1;
    if (size+bytes>5600 || rows.length===12) continue;
    rows.push(row);
    bytes+=size;
  }
  return ["REFERENCE MARKS ("+rows.length+"/"+scores.size+" relevant, read_reference with marksOnly for more). "+coordinates,
    "Suggested marks are unconfirmed hypotheses. Recheck changed or missing links. Track means investigate. Intentional means preserve that difference. Respect scope and current requests.",
    ...rows].join("\n");
}

// Validate the user's unsaved draft and the optional model patch through the
// same geometry checks as Save. The agent cannot change identity or authority.
export function correctionDraft(book:Annotations,world:World,input:Args,patch?:Args) {
  const prior=book.marks.find(m=>m.id===input.id && m.ref===input.ref);
  if(!prior) throw Error("Choose an existing mark.");
  if(patch && (!Object.keys(patch).length || Object.keys(patch).some(k=>!["label","note","shape","points"].includes(k))))
    throw Error("Only change the label, note or geometry.");
  const mark=parseMark({...input,...patch},book,world,prior.ref,prior.id);
  if(prior.planSize && mark.shape!=="point")throw Error("Keep an alignment point as a point.");
  if(prior.target && JSON.stringify(mark.target)===JSON.stringify(prior.target) &&
      prior.signature!==mark.signature && input.relink!==true)throw Error("Review the changed scene link before asking for a correction.");
  const {signature:_,...draft}=mark;
  return {...draft,source:prior.source,decision:prior.decision};
}
