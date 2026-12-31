// A checkpoint contains private geometry, never recorded calls to replay.
// Use the same typed changes and strict validation as proposal review.
import {hashVoxels} from "../core/model.ts";
import type {ProjectStore,RunRecord} from "../store/project.ts";
import {buildPreviewWorld, lockKey, type LockMap, type ProposalChange} from "./changes.ts";
import type {TurnSession} from "./session.ts";
import type {PlanRecord} from "./plan.ts";

export interface StepDraft {
  // Ordinary scene builds use a separate scene-<message> storage key.
  sceneRequest?:RunRecord["request"] & {lighting?:import("../core/lighting.ts").Lighting};
  planId:string;
  stepId:string;
  runId:string;
  snapshot:string;
  revision:number;
  changes:Omit<ProposalChange,"id"|"status"|"previews">[];
}

// Check the binding when offering recovery AND when the action arrives.
// A revision number alone can be reused after undo and a divergent edit.
export function readStepDraft(store:ProjectStore,plan:PlanRecord,index:number,runId:string,
  snapshot:string,locks:LockMap):StepDraft {
  const draft=store.loadStepDraft(plan.id);
  if (!draft || plan.status!=="approved" || draft.planId!==plan.id || draft.stepId!==plan.subtasks[index]?.id ||
      draft.runId!==runId || !draft.changes.length) throw Error("The saved draft no longer belongs to this step.");
  return validateDraft(draft,snapshot,locks);
}

export function readSceneDraft(store:ProjectStore,id:string,runId:string,snapshot:string,locks:LockMap){
  if(!/^scene-[a-zA-Z0-9_-]+$/.test(id))throw Error("Invalid scene draft.");
  const draft=store.loadStepDraft(id);
  if(!draft?.sceneRequest || draft.planId!==id || draft.runId!==runId || !draft.changes.length)
    throw Error("The private draft has changed.");
  validateDraft(draft,snapshot,locks);
  return {...draft,sceneRequest:draft.sceneRequest};
}

function validateDraft(draft:StepDraft,snapshot:string,locks:LockMap){
  if (draft.snapshot!==snapshot) throw Error("The scene changed since this draft. Retry from the accepted scene.");
  for (const change of draft.changes) {
    if (locks.has(lockKey(change.lock))) throw Error("Resolve the pending review for "+change.lock.id+" before resuming.");
  }
  return draft;
}

export function restoreStepDraft(session:TurnSession,draft:StepDraft) {
  const changes:ProposalChange[]=draft.changes.map((c,i)=>({...c,id:"draft-"+i,status:"pending",previews:{}}));
  const world=buildPreviewWorld(session.baseWorld,{changes},meta=>{
    const obj=session.store.loadDraftObject(draft.planId,meta);
    if (obj.voxels.length!==obj.w*obj.d*obj.h || hashVoxels(obj.w,obj.d,obj.h,obj.voxels)!==meta.hash)
      throw Error("Damaged draft object "+obj.id+". Retry from the accepted scene.");
    return obj;
  },true);
  // Keep initialWorld on the accepted side. Restored edits still need review,
  // and a partial build must not be eligible for a read-only step split.
  session.objects=world.objects;
  session.instances=world.instances;
  session.groups=world.groups??[];
}

export function checkpointStep(session:TurnSession,plan:PlanRecord,index:number,snapshot:string) {
  return checkpointDraft(session,{planId:plan.id,stepId:plan.subtasks[index].id},snapshot);
}

export function checkpointDraft(session:TurnSession,owner:Pick<StepDraft,"planId"|"stepId"|"sceneRequest">,snapshot:string) {
  const changes=session.diffChanges();
  if (!changes.length) {
    session.store.clearStepDraft(owner.planId);
    return;
  }
  session.store.saveStepDraft({...owner,runId:session.runId,
    snapshot,revision:session.baseRevision,changes},session.objects);
  return changes.length;
}
