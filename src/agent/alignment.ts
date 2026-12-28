import {resolveCorrections,type PairCorrection} from "./pair-corrections.ts";
import type {ProjectStore,RunRecord} from "../store/project.ts";
import {authoredLandmarks,candidateLandmarks,shortText,type Landmark} from "./landmarks.ts";
import type {World} from "../core/model.ts";
import type {Annotations,Mark} from "./annotations.ts";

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
  const review=feedback?.ref===ref && feedback.corrections ? feedback : undefined;
  if(args.landmarks!==undefined || review)
    offer.landmarks=authoredLandmarks(args.landmarks??[],world,store.loadAnnotations().marks.filter(m=>m.ref===ref),review);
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
  const feedback=run.request.alignment;
  const priorCalls=run.toolCalls.filter(t=>t.name==="present_alignment" && !t.error)
    .map(t=>t.arguments as Record<string,unknown>);
  for(const view of p.views) {
    if(view.registration && view.registration.version!==book.version)delete view.registration;
    const a=view.alignment;
    if(!a)continue;
    if(!matchesOfferedMark(a,book.marks) || a.landmarks?.some(l=>l.mark &&
      !matchesOfferedMark({ref:a.ref,mark:l.mark},book.marks)))throw Error("The referenced mark changed. Ask for a new comparison.");
    // Older runs flattened user drawings into model targets and lost the
    // input letters. Recover the actual call by view order, never by geometry.
    if(feedback?.corrections && feedback.ref===a.ref && !a.landmarks?.some(l=>l.letter)) {
      if(run.comparison?.version!==book.version)throw Error("Marks changed. Ask for a new comparison.");
      const index=priorCalls.findIndex(c=>c.ref===a.ref && typeof c.title==="string" && shortText(c.title,72)===view.title);
      const call=index>=0 ? priorCalls.splice(index,1)[0] : undefined;
      const raw=Array.isArray(call?.landmarks)?call.landmarks:[];
      a.landmarks=authoredLandmarks(raw,store.loadCurrentWorld(),book.marks.filter(m=>m.ref===a.ref),feedback);
    }
    if(!a.landmarks && !run.request.alignment?.corrections && run.comparison?.ref===a.ref && run.comparison.version===book.version)
      a.landmarks=candidateLandmarks(a.mark?.id,store.loadCurrentWorld(),book.marks.filter(m=>m.ref===a.ref),run.answer??"");
  }
  return p;
}

// A rough gesture is part of one request. Rehydrate the agent's previous
// interpretation from the run, never from client-supplied prose.
export function alignmentFeedback(store:ProjectStore,raw:unknown,comparing=false):AlignmentFeedback {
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
    result.corrections=resolveCorrections(input.corrections,result.pairs?.map(p=>p.letter)??[],store.loadCurrentWorld(),store.info().currentRevision);
  if(input.runId!==undefined) {
    const {index,runId}=input;
    if(typeof runId!=="string" || typeof index!=="number" || !Number.isInteger(index))throw Error("Invalid alignment view.");
    const run=store.getRun(runId);
    const presentation=run && reviewPresentation(store,run),view=presentation?.views[index];
    const a=view?.alignment;
    if(presentation?.snapshot!==snapshot || !view || a?.ref!==ref)throw Error("This alignment view no longer matches.");
    const original=run?.request.alignment;
    if(comparing && input.corrections===undefined && original?.corrections && original.ref===ref) {
      if(original.snapshot!==snapshot || run?.comparison?.version!==store.loadAnnotations().version)
        throw Error("Evidence changed. Start a fresh comparison.");
      return {...original,gestures:gestures.length?gestures:original.gestures};
    }
    const letter=input.letter;
    const ids=a.landmarks?.map((l,i)=>l.letter??String.fromCharCode(65+i))??[];
    const link=typeof letter==="string" ? a.landmarks?.[ids.indexOf(letter)]:undefined;
    if(letter!==undefined && !link)throw Error("Reopen the comparison to refresh its landmarks.");
    if(input.corrections!==undefined) {
      result.corrections=resolveCorrections(input.corrections,ids,store.loadCurrentWorld(),presentation.revision);
    }
    const mark=link?link.mark:a.mark;
    if(a.landmarks && (result.corrections || (link && a.landmarks.length>1))) {
      // A remark can relate two letters even when only one is highlighted.
      const pairs=a.landmarks.map((l,i)=>({letter:ids[i],mark:l.mark?.id,at:l.at,drawing:l.drawing,source:l.source,target:l.target}));
      if(result.corrections || Buffer.byteLength(JSON.stringify(pairs))<=1400)result.pairs=pairs;
    }
    result.invitation={runId,index,reason:view.reason,...(a.question?{question:a.question}:{}),
      ...(a.uncertainty?{uncertainty:a.uncertainty}:{}),...(mark?{mark:mark.id}:{}),
      ...(link?{landmark:{letter:String(letter),at:link.at,drawing:link.drawing,source:link.source,note:link.note,target:link.target}}:{}),
      ...(view.highlight?{focus:view.highlight.raw}:{})};
  }
  return result;
}

// Hide superseded matches from automatic retrieval and tools for this
// comparison. Original reference shapes are supplied alongside the user edits.
export function reviewEvidence(book:Annotations,feedback?:AlignmentFeedback) {
  if(!feedback?.corrections)return book;
  const ids=new Set(feedback.pairs?.flatMap(p=>[p.mark,p.drawing?.superseded]));
  return {...book,marks:book.marks.filter(m=>m.ref!==feedback.ref || !ids.has(m.id))};
}

export function alignmentContext(feedback:AlignmentFeedback,snapshot:string,marks:Mark[]=[]) {
  if(feedback.corrections) {
    const edits=new Map(feedback.corrections.map(c=>[c.letter,c]));
    const prior=new Map(feedback.pairs?.map(p=>[p.letter,p]));
    const rows=[...new Set([...prior.keys(),...edits.keys()])].sort().map(letter=>{
      const c=edits.get(letter),p=prior.get(letter),d=p?.drawing;
      const m=p?.mark && marks.find(m=>m.ref===feedback.ref && m.id===p.mark);
      const verdict=c?c.verdict:d?.verdict;
      const scene=c?.scene??(verdict==="wrong" || verdict==="missing"?undefined:d?.scene);
      return {letter,review:!!c,newPair:c?.newPair,verdict,concept:c?.concept??d?.concept,
        priorName:m && !c?.concept && !c?.note && !verdict && !scene?m.label:undefined,
        userNote:c?.note??d?.note,reference:c?.reference??d?.reference??
          (m?{shape:m.shape,points:m.points}:p?.at?{shape:"point",points:[p.at]}:p?.mark),
        userScene:scene,priorTarget:!scene && p && Object.keys(p.target).length?p.target:undefined};
    });
    return [
      "USER PAIR CORRECTIONS · "+feedback.ref+". Re-evaluate the alignment using these rows together. XY on the image is 0–1000 from top left. Scene coordinates are metres. R picks are extra image hints.",
      "Keep these letters throughout. A userScene or redrawn reference is primary evidence of intended correspondence, not surveyed calibration. A missing feature may have an intended site. priorName and priorTarget are unconfirmed old guesses. Recheck it, especially when challenged. Untouched rows are context only.",
      "In present_alignment use pair for each reviewed letter, note for your finding, next for the concrete change or check. Give a different target only as a justified alternative or to fill an open side. If only a subset matches, provide sceneXY within its target. Otherwise leave it unresolved. Do not silently restore rejected links.",
      JSON.stringify({rows,gestures:feedback.gestures},(_,v)=>typeof v==="number"?Math.round(v*1000)/1000:v)
    ].join("\n");
  }
  return [
    "ALIGNMENT FEEDBACK · "+feedback.ref+". R1 etc are temporary reference picks in 0–1000 XY, top left origin. Scene #1 etc are separate selections.",
    feedback.pairs?"Lettered pairs are displayed correspondences. Candidate means a heuristic lead, Ash means model-proposed, Linked means a saved scene link.":"",
    "The invitation is Ash's earlier hypothesis. The user's words determine which links or differences are intended. Never treat a rough gesture as surveyed geometry.",
    feedback.snapshot===snapshot?"":"Earlier snapshot. Recheck all scene identities and placements.",
    JSON.stringify(feedback)
  ].filter(Boolean).join("\n");
}
