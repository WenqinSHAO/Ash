// Compare whole-survey invalidation with per-model rows on real pairs of
// Saint-Louis revisions. Only historical metadata is read. No agent code runs.
// Reconstruct a controlled survey of placement bounds, never assume that
// the original agent's mixed observations had independent dependencies.
import assert from "node:assert/strict";
import { readProjects } from "../src/eval/history.ts";
import { ProjectStore } from "../src/store/project.ts";
import { planWorkspace } from "../src/agent/workspace.ts";
import { instanceBoundsMetres } from "../src/core/spatial.ts";

const root=process.argv[2] ?? "projects/saint-louis";
const through="2026-12-29T22:14:06.090Z";
const store=ProjectStore.readOnly(root);
const [project]=readProjects(root);
const stages=new Map();
const pages={proposal:{partial:0,all:0,none:0},timeline:{partial:0,all:0,none:0}};
const totals={comparisons:0,rows:0,reusable:0,blocked:0};
const revisions=new Map();
function revision(n) {
  if(!revisions.has(n))revisions.set(n,store.getRevision(n));
  return revisions.get(n);
}
function target(run) {
  if(run.proposalId)return ["proposal",store.getProposal(run.proposalId).baseRevision];
  // An estimate only. A recorded creation time cannot establish undo history.
  for(let n=store.info().currentRevision;n>=1;n--) {
    if(revision(n).createdAt<=run.createdAt)return ["timeline",n];
  }
  throw Error("Run predates available revisions.");
}
function bounds(world,id) {
  const boxes=world.instances.filter(i=>i.objectId===id).map(i=>instanceBoundsMetres(world.objects[id],i,world));
  if(!boxes.length)return {count:0};
  return {count:boxes.length,
    min:[0,1,2].map(k=>Math.min(...boxes.map(b=>b.min[k]))),
    max:[0,1,2].map(k=>Math.max(...boxes.map(b=>b.max[k])))};
}
function compare(before,after,models) {
  let records=[];
  const plan={id:"check",subtasks:[{id:"survey"},{id:"verify"}],steps:[{status:"done"},{status:"pending"}]};
  const workspace=(r,index)=>planWorkspace({
    info:()=>({currentRevision:r.number}),snapshotId:()=>r.snapshotId,getRevision:revision,
    planArtifacts:()=>[...records],savePlanArtifacts:(_,list)=>{records=list}
  },plan,index,r.world,"test");
  const save=workspace(before,0);
  const rows=Object.fromEntries(models.map(id=>[id,bounds(before.world,id)]));
  const rowModels=Object.fromEntries(models.map(id=>[id,[id]]));
  save.execute("save_artifact",{id:"shared",summary:"Placement bounds",rows,models});
  save.execute("save_artifact",{id:"independent",summary:"Placement bounds",rows,rowModels});
  const check=workspace(after,1);
  const baseline=check.execute("read_artifact",{id:"shared"});
  const changed=baseline.geometryChanges?.count ?? 0;
  if(!changed)return "none";
  assert.throws(()=>check.input("shared",after.world),/stale/);
  const fresh=[],stale=[];
  let offset=0;
  do {
    const page=check.execute("read_artifact",{id:"independent",offset});
    fresh.push(...page.freshKeys);
    stale.push(...page.staleKeys);
    offset=page.nextOffset;
  }while(offset!==undefined);
  assert.equal(stale.length,changed);
  assert.equal(fresh.length+stale.length,models.length);
  for(const id of stale)assert.throws(()=>check.input("independent",after.world,[id]),/stale/);
  if(fresh.length) {
    const selected=check.input("independent",after.world,fresh);
    assert.deepEqual(selected.rows,Object.fromEntries(fresh.map(id=>[id,bounds(after.world,id)])));
  }
  totals.comparisons++;
  totals.rows+=models.length;
  totals.reusable+=fresh.length;
  totals.blocked+=stale.length;
  return fresh.length ? "partial" : "all";
}
for(const run of project.runs) {
  if(run.createdAt>through)continue;
  for(const t of run.toolCalls) {
    if(t.name!=="read_artifact" || t.error || !t.arguments?.id)continue;
    const page=JSON.parse(t.resultText);
    if(!page.stale || !page.models?.length)continue;
    const [source,n]=target(run);
    const key=JSON.stringify([page.id,page.revision,n,page.models]);
    if(!stages.has(key))stages.set(key,compare(revision(page.revision),revision(n),page.models));
    pages[source][stages.get(key)]++;
  }
}
console.log("Recorded stale reads with named models",pages);
console.log("Synthetic placement bounds on distinct survey/revision pairs",totals);
