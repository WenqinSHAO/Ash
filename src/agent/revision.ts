import { partContainsVoxel } from "../core/semantic.ts";
import { buildPreviewWorld, lockKey, type ProposalChange, type ProposalRecord } from "./changes.ts";
import { reviewGroups } from "./review-items.ts";
import { pickWithSelectionCamera, validateSelectionCameraMetres, type SelectionCameraMetres } from "./selection.ts";
import { prepareSketch, type Sketch } from "./sketch.ts";
import type { ProjectStore } from "../store/project.ts";
import type { World } from "../core/model.ts";

type Mark = { strokes:Sketch["strokes"]; path:string };
export interface ReviewNote {
  item:string;
  targets:string[];
  intent:"rework"|"keep"|"check";
  text:string;
  view:"accepted"|"only"|"all"|"previous";
  camera:SelectionCameraMetres;
  ref?:string;
  instruction?:{id:string; scope:string; text:string};
  sceneMark?:Mark;
  strokeMidpoints?:({instance:string; object:string; local:number[]; parts:string[]}|null)[];
  refMark?:Mark;
}
export interface Revision {
  snapshot:string;
  pending:string[];
  outcomes:(ReviewNote & { changed:boolean; checked?:boolean; unresolved:boolean; finding:string; next?:string })[];
}
export type ReviewBatch = {notes:ReviewNote[]; images:Buffer[]; text:string};

export function prepareReview(p:ProposalRecord, input:unknown, key:string, hasRef:(id:string)=>boolean):ReviewBatch {
  if (!Array.isArray(input) || !input.length || input.length>24) throw Error("Send 1–24 comments together.");
  const groups=reviewGroups(p).filter(g=>g[0].status==="pending");
  const images:Buffer[]=[];
  const seen=new Set<string>();
  const notes=input.map((entry):ReviewNote=>{
    const {item,intent,text,view,ref,camera:raw,sceneMark,refMark}=entry ?? {};
    const group=groups.find(g=>g[0].id===item);
    if (!group || seen.has(item)) throw Error("Choose each pending edit once.");
    seen.add(item);
    if (!["keep","rework","check"].includes(intent) || typeof text!=="string" || text.length>1200 ||
        !["accepted","only","all","previous"].includes(view) || (view==="previous" && !p.revision))
      throw Error("Invalid review comment or view. Use up to 1,200 characters per edit.");
    if (ref!==undefined && (typeof ref!=="string" || !hasRef(ref)) || refMark && !ref)
      throw Error("Choose a saved reference for a photo mark.");
    const camera=validateSelectionCameraMetres(raw);
    if([camera.width,camera.height].some(v=>v<64 || v>1024))throw Error("Choose a Studio review frame.");
    function mark(value:unknown,photo=false) {
      if (!value) return;
      if (images.length>=12) throw Error("Send up to 12 marked images together.");
      const size=photo ? value as {width:number;height:number} : camera;
      if (![size.width,size.height].every(n=>Number.isInteger(n) && n>0 && n<=8192)) throw Error("Invalid frame size.");
      const {strokes,png}=prepareSketch(value,size,key,view==="accepted"?"accepted":"proposal");
      images.push(png);
      return {strokes,path:"review-"+images.length+".png"};
    }
    return {item,targets:group.map(c=>lockKey(c.lock)),intent,text:text.trim(),view,camera,ref,
      sceneMark:mark(sceneMark),refMark:mark(refMark,true)};
  });
  return {notes,images,text:notes.map(n=>n.intent.toUpperCase()+" · "+n.targets.join(", ")+
    (n.text?" — "+n.text:"")+(n.sceneMark?" [scene drawing]":"")+(n.ref?" ["+n.ref+(n.refMark?" drawing":"")+"]":"")).join("\n")};
}

export function previousDraft(store:ProjectStore,p:ProposalRecord,base:World) {
  const prior=p.supersedes && store.getProposal(p.supersedes) as ProposalRecord|null;
  if(!p.revision || !prior || prior.supersededBy!==p.id || store.snapshotId()!==p.revision.snapshot ||
      p.changes.some(c=>c.status!=="pending")) throw Error("The comparison changed. Reopen this proposal.");
  const changes=prior.changes.filter(c=>p.revision!.pending.includes(c.id)).map(c=>({...c,status:"pending" as const}));
  return buildPreviewWorld(base,{changes},m=>store.loadObjectVersion(m),true);
}

// A hit is context only. A line through the sky or across a neighbour must
// never broaden the player's scope.
export function locateMarks(store:ProjectStore,p:ProposalRecord,base:World,draft:World,notes:ReviewNote[]) {
  let previous:World|undefined;
  const groups=reviewGroups(p);
  for(const n of notes) {
    if(!n.sceneMark)continue;
    const world=n.view==="accepted"?base:n.view==="all"?draft:n.view==="previous"?
      (previous??=previousDraft(store,p,base)):
      buildPreviewWorld(base,{changes:groups.find(g=>g[0].id===n.item)!},m=>store.loadObjectVersion(m),true);
    n.strokeMidpoints=n.sceneMark.strokes.map(line=>{
      const [x,y]=line[Math.floor(line.length/2)];
      const u=Math.round(x*(n.camera.width-1)/1000),v=Math.round(y*(n.camera.height-1)/1000);
      const hit=pickWithSelectionCamera(world,n.camera,[u,v,u,v],{step:1})[0];
      if(!hit)return null;
      const parts=world.objects[hit.objectId].parts?.filter(part=>partContainsVoxel(part,hit.local)).slice(0,4).map(part=>part.id) ?? [];
      return {instance:hit.instanceId,object:hit.objectId,local:hit.local,parts};
    });
  }
}

export function reviewInstructions(notes:ReviewNote[]) {
  return [
    "PLAYER REVIEW of the pending draft. Notes below are separate. Decide which need work together. Keep means preserve exactly. Check means investigate and use judgment. Silence means preserve, never approval.",
    "Reuse the loaded draft, scripts, checks and workspace. Only change the listed rework/check targets. Keep stable IDs. A model edit affects every copy. If another target must change, explain the dependency and ask first.",
    "Orange strokes are 2D guidance in [0,1000] from top left, y down. Strokes on reference images, including agreed drawings, are in reference space. Follow the selected design instruction when provided. Scene camera is in metres. Stroke midpoint hits are hints only. Null or empty space can still express an intended silhouette. Only = accepted plus this edit. All = pending draft. Previous = preceding proposal. Marked images follow in note order (scene, then reference when present).",
    JSON.stringify(notes),
    "Recheck the final draft with render_view of draft in a separate call before submitting. Use camera equal to each item ID (e.g. c1) for the corresponding player angle and check depth where it matters. For each item give one short finding in outcomes, covering what changed or stayed, evidence and any uncertainty. Set unresolved true for remaining gaps. If nothing needs editing, answer each point directly and leave the proposal pending."
  ].join("\n");
}

// IDs like c2 are local to a proposal. Compare the submitted draft to its
// starting draft by stable operation targets, then resolve the new review IDs.
export function reconcile(p:ProposalRecord, notes:ReviewNote[], input:unknown,
    delta:Pick<ProposalChange,"lock">[], initial:World, snapshot:string):Revision {
  const editable=new Set(notes.filter(n=>n.intent!=="keep").flatMap(n=>n.targets));
  const changed=new Set(delta.map(c=>lockKey(c.lock)));
  for (const key of changed) {
    if (!editable.has(key)) throw Error("Protected target "+key+" changed. Restore it to the pending draft or ask for a broader review.");
  }
  const protectedInstances=new Set(p.changes.filter(c=>c.status==="pending" && c.lock.type==="instance" &&
    !editable.has(lockKey(c.lock))).map(c=>c.lock.id));
  for(const inst of initial.instances) {
    if(changed.has("object:"+inst.objectId) && protectedInstances.has(inst.id))
      throw Error("Shared model would change protected placement "+inst.id+". Ask the player first.");
  }
  if (!changed.size) throw Error("No changes since review. Reply directly and leave the pending proposal in place.");
  if (!Array.isArray(input) || input.length!==notes.length)
    throw Error("Provide one outcome per reviewed item: "+notes.map(n=>n.item).join(", "));
  const pending=p.changes.filter(c=>c.status==="pending").map(c=>c.id);
  const outcomes=notes.map(n=>{
    const answer=input.find(a=>a?.item===n.item);
    if (typeof answer?.finding!=="string" || !answer.finding.trim() || answer.finding.length>320 ||
        typeof answer.unresolved!=="boolean") throw Error("For "+n.item+" give finding (1–320 characters) and unresolved (boolean).");
    return {...n,changed:n.targets.some(k=>changed.has(k)),unresolved:answer.unresolved,finding:answer.finding.trim()};
  });
  return {snapshot,pending,outcomes};
}

export function linkOutcomes(revision:Revision,p:ProposalRecord) {
  const groups=reviewGroups(p);
  for(const n of revision.outcomes) {
    n.next=groups.find(g=>g.some(c=>n.targets.includes(lockKey(c.lock))))?.[0].id;
  }
}
