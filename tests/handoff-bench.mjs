// Offline payload replay. Each historical attempt gets its own empty plan and
// model dependencies are omitted. No reconstruction of past worlds, model calls,
// saved program execution or writes to project directories.
import assert from "node:assert/strict";
import { auditHistory,readProjects } from "../src/eval/history.ts";
import { planWorkspace } from "../src/agent/workspace.ts";
import { createWorld } from "../src/core/model.ts";

const through="2026-12-29T22:14:06.090Z";
const accepted=createWorld();
const plan={id:"plan",subtasks:[{id:"survey",instruction:"Measure the target."},
  {id:"use",instruction:"Check the measured target."}],steps:[{status:"done"},{status:"pending"}]};

function replay(call,provisional) {
  let records=[];
  const store={info:()=>({currentRevision:1}), snapshotId:()=>"base",
    planArtifacts:()=>structuredClone(records),
    savePlanArtifacts:(_,items)=>{records=structuredClone(items)}};
  const writer=planWorkspace(store,plan,0,accepted,"source");
  const {id,summary,rows}=call.arguments;
  let saved;
  try {
    saved=writer.execute("save_artifact",{id,summary,rows},provisional ? createWorld() : undefined).saved;
  } catch(e) {
    // Oversized rows still require a model decision about how to split them.
    if(!/^Row .* is \d+ bytes/.test(e.message))throw e;
    assert.equal(records.length,0);
    return;
  }
  assert.ok(saved.summary.length<=240);
  const reader=planWorkspace(store,plan,1,accepted,"later");
  const bytes=Buffer.byteLength(reader.context());
  const received={};
  let offset=0, pages=0;
  do {
    const page=reader.execute("read_artifact",{id,offset});
    assert.equal(page.runId,"source");
    assert.equal(page.summary,summary);
    assert.equal(page.stale,provisional);
    assert.ok(page.nextOffset===undefined || page.nextOffset>offset);
    for(const [key,value] of Object.entries(page.rows))Object.defineProperty(received,key,{value,enumerable:true});
    offset=page.nextOffset;
    pages++;
  } while(offset!==undefined);
  assert.deepEqual(received,rows);
  if(provisional)assert.throws(()=>reader.input(id,accepted),/Draft observation/);
  else assert.deepEqual(reader.input(id,accepted).rows,rows);
  return {bytes,pages};
}

const counts={failures:0,longSummary:0,draft:0,roundTrips:0,blockedDraftInputs:0,oversized:0,otherFailures:0,
  maxWorkspaceBytes:0,maxPages:0};
const projects=readProjects(process.argv[2] ?? "projects").map(p=>({...p,runs:p.runs.filter(r=>r.createdAt<=through)}));
const {artifactReads,calculationInputs}=auditHistory(projects);
console.log("Recorded usage through",through,{artifactReads,calculationInputs});
for(const project of projects) {
  for(const run of project.runs) {
    for(const call of run.toolCalls) {
      if(call.name!=="save_artifact" || !call.error)continue;
      counts.failures++;
      const provisional=call.error.startsWith("Error: Save measurements from the accepted scene");
      if(provisional)counts.draft++;
      else if(/^Error: (Use a short ID and summary|Summary has )/.test(call.error))counts.longSummary++;
      else {counts.otherFailures++;continue;}
      const result=replay(call,provisional);
      if(!result){counts.oversized++;continue;}
      counts.roundTrips++;
      if(provisional)counts.blockedDraftInputs++;
      counts.maxWorkspaceBytes=Math.max(counts.maxWorkspaceBytes,result.bytes);
      counts.maxPages=Math.max(counts.maxPages,result.pages);
    }
  }
}
console.log("Isolated payload replay through",through,counts);
