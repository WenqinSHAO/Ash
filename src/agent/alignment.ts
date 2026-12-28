import {resolveCorrections,type PairCorrection} from "./pair-corrections.ts";
import type {ProjectStore,RunRecord} from "../store/project.ts";
import {authoredLandmarks,candidateLandmarks,shortText,type Landmark} from "./landmarks.ts";
import type {World} from "../core/model.ts";
import type {Mark} from "./annotations.ts";

export type AlignmentOffer={
  landmarks?:Landmark[];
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
  corrections?:PairCorrection[];
  mark?:string;
  pairs?:{letter:string;mark?:string;at?:number[];drawing?:Landmark["drawing"];source:string;target:Landmark["target"]}[];
  invitation?:{runId:string;index:number;reason:string;question?:string;uncertainty?:string;
    mark?:string;focus?:unknown;landmark?:{letter:string;at?:number[];drawing?:Landmark["drawing"];source:string;note:string;target:Landmark["target"]}};
};

export function alignmentOffer(args:Record<string,unknown>,store:ProjectStore,seen:Set<string>,world:World,feedback?:AlignmentFeedback):AlignmentOffer {
  const ref=args.ref;
  if(typeof ref!=="string" || !seen.has(ref))throw Error("Read the requested reference before presenting a match.");
  const offer:AlignmentOffer={ref};
  if(args.landmarks!==undefined)offer.landmarks=authoredLandmarks(args.landmarks,world,store.loadAnnotations().marks.filter(m=>m.ref===ref),feedback?.ref===ref?feedback:undefined);
  if(args.mark!==undefined) {
    const m=store.loadAnnotations().marks.find(m=>m.ref===ref && m.id===args.mark);
    if(!m)throw Error("Unknown mark for this image.");
    offer.mark={id:m.id,points:m.points,shape:m.shape,label:m.label};
  }
  for(const field of ["question","uncertainty"] as const) {
    const value=args[field];
    if(value===undefined)continue;
    if(typeof value!=="string")throw Error("Keep "+field+" under 240 characters.");
    offer[field]=shortText(value,240);
  }
  return offer;
}

export function matchesOfferedMark(offer:AlignmentOffer,marks:Mark[]) {
  const m=offer.mark;
  return !m || marks.some(r=>r.ref===offer.ref && r.id===m.id && r.label===m.label &&
    r.shape===m.shape && JSON.stringify(r.points)===JSON.stringify(m.points));
}

// Read older presentations in place. The same derivation and checks apply
// when rendering a view and when resolving a follow-up about a letter.
export function reviewPresentation(store:ProjectStore,run:RunRecord) {
  const p=run.presentation;
  if(!p || p.snapshot!==store.snapshotId())return;
  const book=store.loadAnnotations();
  for(const view of p.views) {
    if(view.registration && view.registration.version!==book.version)delete view.registration;
    const a=view.alignment;
    if(!a)continue;
    if(!matchesOfferedMark(a,book.marks) || a.landmarks?.some(l=>l.mark &&
      !matchesOfferedMark({ref:a.ref,mark:l.mark},book.marks)))throw Error("The referenced mark changed. Ask for a new comparison.");
    if(!a.landmarks && !run.request.alignment?.corrections && run.comparison?.ref===a.ref && run.comparison.version===book.version)
      a.landmarks=candidateLandmarks(a.mark?.id,store.loadCurrentWorld(),book.marks.filter(m=>m.ref===a.ref),run.answer??"");
  }
  return p;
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
  if(input.corrections!==undefined && input.runId!==undefined && input.version!==store.loadAnnotations().version)
    throw Error("Pair evidence changed. Reopen this comparison before correcting it.");
  if(input.mark!==undefined) {
    const book=store.loadAnnotations();
    const m=book.marks.find(m=>m.id===input.mark && m.ref===ref);
    if(!m || book.version!==input.version || input.runId!==undefined)throw Error("Mark changed. Reopen this reference.");
    result.mark=m.id;
    const link=candidateLandmarks(m.id,store.loadCurrentWorld(),[m],"")[0];
    if(link)result.pairs=[{letter:"A",source:link.source,target:link.target,mark:m.id}];
  }
  if(input.corrections!==undefined && input.runId===undefined)
    result.corrections=resolveCorrections(input.corrections,result.pairs?.length??0,store.loadCurrentWorld(),store.info().currentRevision);
  if(input.runId!==undefined) {
    const {index,runId}=input;
    if(typeof runId!=="string" || typeof index!=="number" || !Number.isInteger(index))throw Error("Invalid alignment view.");
    const run=store.getRun(runId);
    const presentation=run && reviewPresentation(store,run),view=presentation?.views[index];
    const a=view?.alignment;
    if(presentation?.snapshot!==snapshot || !view || a?.ref!==ref)throw Error("This alignment view no longer matches.");
    const letter=input.letter;
    const link=typeof letter==="string" && /^[A-L]$/.test(letter) ? a.landmarks?.[letter.charCodeAt(0)-65]:undefined;
    if(letter!==undefined && !link)throw Error("Reopen the comparison to refresh its landmarks.");
    if(input.corrections!==undefined) {
      result.corrections=resolveCorrections(input.corrections,a.landmarks?.length??0,store.loadCurrentWorld(),presentation.revision);
    }
    const mark=link?link.mark:a.mark;
    if(a.landmarks && (result.corrections || (link && a.landmarks.length>1))) {
      // A remark can relate two letters even when only one is highlighted.
      const pairs=a.landmarks.map((l,i)=>({letter:String.fromCharCode(65+i),mark:l.mark?.id,at:l.at,drawing:l.drawing,source:l.source,target:l.target}));
      if(result.corrections || Buffer.byteLength(JSON.stringify(pairs))<=1400)result.pairs=pairs;
    }
    result.invitation={runId,index,reason:view.reason,...(a.question?{question:a.question}:{}),
      ...(a.uncertainty?{uncertainty:a.uncertainty}:{}),...(mark?{mark:mark.id}:{}),
      ...(link?{landmark:{letter:String(letter),at:link.at,drawing:link.drawing,source:link.source,note:link.note,target:link.target}}:{}),
      ...(view.highlight?{focus:view.highlight.raw}:{})};
  }
  return result;
}

export function alignmentContext(feedback:AlignmentFeedback,snapshot:string) {
  return [
    "ALIGNMENT FEEDBACK · "+feedback.ref+". R1 etc are temporary reference picks in 0–1000 XY, top left origin. Scene #1 etc are separate selections.",
    feedback.pairs?"Lettered pairs are displayed correspondences. Candidate means a heuristic lead, Ash means model-proposed, Linked means a saved scene link.":"",
    feedback.corrections?"USER PAIR CORRECTIONS. Interpret all corrections together. newPair entries introduce user-supplied features, including partial ones to complete by inference. They supersede the corresponding earlier hypotheses for this review only. Omitted sides and untouched pairs are unconfirmed. A concept revises identity. A scene drawing indicates the proposed counterpart, or the intended site if missing. Area bounds and visible samples may include unrelated objects. A wrong pair rejects the old match. Never force a replacement. Recheck shared assumptions and dependent features. Account for each corrected letter, state what remains uncertain and present a revised view with supported matches. In present_alignment landmarks use pair for a correction letter to reuse its drawings. Supply an explicit target on any missing side. Do not copy rejected matches. No registration from rough picks.":"",
    "The invitation is Ash's earlier hypothesis. The user's words determine which links or differences are intended. Never treat a rough gesture as surveyed geometry.",
    feedback.snapshot===snapshot?"":"Earlier snapshot. Recheck all scene identities and placements.",
    JSON.stringify(feedback)
  ].filter(Boolean).join("\n");
}
