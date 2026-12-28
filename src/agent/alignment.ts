import type {ProjectStore} from "../store/project.ts";
import type {Mark} from "./annotations.ts";

export type AlignmentOffer={
  ref:string;
  mark?:Pick<Mark,"id"|"points"|"shape"|"label">;
  uncertainty?:string;
  question?:string;
};
type Gesture={id:string;shape:"point"|"box";points:number[][]};
export type AlignmentFeedback={
  ref:string;
  snapshot:string;
  gestures:Gesture[];
  invitation?:{runId:string;index:number;reason:string;question?:string;uncertainty?:string;
    mark?:string;focus?:unknown};
};

export function alignmentOffer(args:Record<string,unknown>,store:ProjectStore,seen:Set<string>):AlignmentOffer {
  const ref=args.ref;
  if(typeof ref!=="string" || !seen.has(ref))throw Error("Read the requested reference before presenting a match.");
  const offer:AlignmentOffer={ref};
  if(args.mark!==undefined) {
    const m=store.loadAnnotations().marks.find(m=>m.ref===ref && m.id===args.mark);
    if(!m)throw Error("Unknown mark for this image.");
    offer.mark={id:m.id,points:m.points,shape:m.shape,label:m.label};
  }
  for(const field of ["question","uncertainty"] as const) {
    const value=args[field];
    if(value===undefined)continue;
    if(typeof value!=="string" || value.length>240)throw Error("Keep "+field+" under 240 characters.");
    offer[field]=value;
  }
  return offer;
}

export function matchesOfferedMark(offer:AlignmentOffer,marks:Mark[]) {
  const m=offer.mark;
  return !m || marks.some(r=>r.ref===offer.ref && r.id===m.id && r.label===m.label &&
    r.shape===m.shape && JSON.stringify(r.points)===JSON.stringify(m.points));
}

// A rough gesture is part of one request. Rehydrate the agent's previous
// interpretation from the run, never from client-supplied prose.
export function alignmentFeedback(store:ProjectStore,raw:unknown):AlignmentFeedback {
  const input=raw as Record<string,unknown>;
  const ref=input?.ref;
  if(typeof ref!=="string" || !store.getReference(ref))throw Error("Unknown alignment reference.");
  const snapshot=store.snapshotId();
  if(input.snapshot!==snapshot)throw Error("Scene changed. Reopen alignment.");
  if(!Array.isArray(input.gestures) || input.gestures.length>8)throw Error("Use up to eight reference picks.");
  const ids=new Set<string>();
  const gestures:Gesture[]=input.gestures.map(pick=>{
    const {id,points}=pick??{};
    if(typeof id!=="string" || !/^R[1-9]\d{0,4}$/.test(id) || ids.has(id))throw Error("Invalid reference pick ID.");
    ids.add(id);
    if(!Array.isArray(points) || points.length<1 || points.length>2 ||
      points.some(p=>!Array.isArray(p)||p.length!==2||p.some(n=>!Number.isFinite(n)||n<0||n>1000)))
      throw Error("Invalid reference pick.");
    return {id,shape:points.length===1?"point":"box",points:points.map(p=>p.map((n:number)=>Math.round(n*10)/10))};
  });
  const result:AlignmentFeedback={ref,snapshot,gestures};
  if(input.runId!==undefined) {
    const {index,runId}=input;
    if(typeof runId!=="string" || typeof index!=="number" || !Number.isInteger(index))throw Error("Invalid alignment view.");
    const presentation=store.getRun(runId)?.presentation,view=presentation?.views[index];
    const a=view?.alignment;
    if(presentation?.snapshot!==snapshot || !view || a?.ref!==ref)throw Error("This alignment view no longer matches.");
    if(a.mark && !matchesOfferedMark(a,store.loadAnnotations().marks))
      throw Error("The referenced mark changed. Reopen alignment.");
    result.invitation={runId,index,reason:view.reason,...(a.question?{question:a.question}:{}),
      ...(a.uncertainty?{uncertainty:a.uncertainty}:{}),...(a.mark?{mark:a.mark.id}:{}),
      ...(view.highlight?{focus:view.highlight.raw}:{})};
  }
  return result;
}

export function alignmentContext(feedback:AlignmentFeedback,snapshot:string) {
  return [
    "ALIGNMENT FEEDBACK · "+feedback.ref+". R1 etc are temporary reference picks in 0–1000 XY, top left origin. Scene #1 etc are separate selections.",
    "The invitation is Ash's earlier hypothesis. The user's words determine which links or differences are intended. Never treat a rough gesture as surveyed geometry.",
    feedback.snapshot===snapshot?"":"Earlier snapshot. Recheck all scene identities and placements.",
    JSON.stringify(feedback)
  ].filter(Boolean).join("\n");
}
