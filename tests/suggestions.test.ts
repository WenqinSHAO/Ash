import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { addObject, createWorld, makeObjectVersion, placeInstance } from "../src/core/model.ts";
import { ProjectStore } from "../src/store/project.ts";
import { TurnSession } from "../src/agent/session.ts";
import { resolveSelection } from "../src/agent/selection.ts";
import { type ProposalRecord, buildPreviewWorld } from "../src/agent/changes.ts";
import { runAgentTurn } from "../src/agent/harness.ts";
import { acceptAllRemaining, rejectAllRemaining, rejectChanges } from "../src/agent/review.ts";
import { declinedSuggestions, suggestGroups } from "../src/agent/suggestions.ts";
import { evaluateSuggestions } from "../src/eval/suggestions.ts";
import { evaluateProject } from "../src/eval/project.ts";

function fixture() {
  const w = createWorld({metersPerUnit:0.001});
  const shell = makeObjectVersion({name:"shell",w:10,d:8,h:4,voxels:new Uint32Array(320).fill(1),
    density:2,seed:0,script:"",dslVersion:"fixture"});
  shell.parts = [
    {id:"outer",label:"Outer bay",kind:"area",source:"script",boxes:[[0,0,0,7,6,3]]},
    {id:"inner",label:"Inner bay",kind:"area",source:"script",boxes:[[0,0,0,3,3,3]]},
    {id:"spare",label:"Empty bay (1 × 2 m)",kind:"area",source:"script",boxes:[[8,0,0,9,3,3]]},
    {id:"gap",label:"Two islands",kind:"area",source:"script",boxes:[[0,0,0,0,0,0],[9,7,0,9,7,0]]},
  ];
  addObject(w,shell);
  addObject(w,makeObjectVersion({name:"unit",w:1,d:1,h:1,voxels:Uint32Array.of(1),
    density:4,seed:0,script:"",dslVersion:"fixture"}));
  placeInstance(w,{id:"host",objectId:"shell",at:[-2000,0,0],yaw:90});
  for (const [i,y] of [0,500,1800].entries()) placeInstance(w,{id:"u"+i,objectId:"unit",at:[0,y,0]});
  return w;
}

function temporary(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(),"ash-suggestions-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store = ProjectStore.open(dir,{createIfMissing:true});
  const world = fixture();
  store.upsertPartsForObject(world.objects.shell,world.objects.shell.parts!);
  store.addRevision(world,{reason:"fixture"});
  const session = new TurnSession({store,runId:"test",baseRevision:2,baseWorld:store.loadCurrentWorld(),locked:new Map()});
  return {dir,store,session};
}

test("semantic candidates transform local boxes, exclude partial placements and avoid filling disconnected parts", () => {
  const w = fixture();
  const candidates = suggestGroups(w,{text:"Organize the inner bay and empty bay, also Two islands."});
  assert.equal(candidates.length,3);
  assert.equal(candidates[0].label,"Inner bay");
  assert.deepEqual(candidates[0].bounds,{min:[0,0,0],max:[2,2,2]});
  assert.deepEqual(candidates[0].instanceIds,["u0","u1"]);
  assert.deepEqual(candidates.find(c=>c.label.startsWith("Empty bay"))?.instanceIds,[]);
  assert.equal(suggestGroups(w).length,2);
  assert.equal(w.groups,undefined);
});

test("stable candidates can be queried and promoted into a nested proposal, accepted and undone", async t => {
  const {store,session,dir} = temporary(t);
  const page = JSON.parse((await session.execute("query_scene",{suggestGroups:true})).text);
  const [outer,inner] = page.candidates;
  const members = await session.execute("query_scene",{candidateId:inner.candidateId});
  assert.deepEqual(JSON.parse(members.text).rows.map((r:{id:string})=>r.id),["u0","u1"]);
  assert.ok((await session.execute("query_scene",{listGroups:true,candidateId:inner.candidateId})).error);
  const promote = [{id:"inner",candidateId:inner.candidateId},{id:"outer",candidateId:outer.candidateId}];
  const result = await session.execute("organize_scene",{promote});
  assert.ok(!result.error,result.text);
  assert.equal(session.suggestions().length,0);
  assert.equal(session.groups[0].parentId,"outer");
  assert.equal(store.loadCurrentWorld().groups,undefined);
  await session.execute("submit_proposal",{summary:"Group the bays."});
  const p = session.submitted!;
  const after = buildPreviewWorld(store.loadCurrentWorld(),p,m=>store.loadObjectVersion(m),true);
  assert.deepEqual(after.groups,session.groups);
  assert.equal(p.changes[0].promotions?.length,2);
  assert.equal(acceptAllRemaining(store,p.id).ok,true);
  assert.deepEqual(store.loadCurrentWorld().groups,after.groups);
  assert.equal((store.getProposal(p.id) as ProposalRecord).changes[0].decision?.scope,"batch");
  store.undo();
  assert.equal(store.loadCurrentWorld().groups,undefined);
  assert.equal(evaluateProject(dir,true).pastEdits?.trials,0);
});

test("draft edits invalidate handles, failed promotions are atomic and dry runs cannot change suggestions", async t => {
  const {session} = temporary(t);
  const [outer,inner] = session.suggestions();
  const ops = [{op:"move",instanceId:"u0",anchor:"origin",at:[0,2.4,0]}];
  await session.execute("edit_scene",{ops,dryRun:true});
  assert.deepEqual(session.suggestions(),[outer,inner]);
  await session.execute("edit_scene",{ops});
  const fresh = session.suggestions()[0];
  const failed = await session.execute("organize_scene",{promote:[
    {id:"fresh",candidateId:fresh.candidateId},{id:"old",candidateId:inner.candidateId},
  ]});
  assert.match(failed.text,/stale/);
  assert.deepEqual(session.groups,[]);
  assert.ok((await session.execute("query_scene",{candidateId:outer.candidateId})).error);
  assert.ok((await session.execute("organize_scene",{promote:[
    {id:"fresh",candidateId:fresh.candidateId},{id:"more",candidateId:fresh.candidateId}
  ]})).error);
  assert.deepEqual(session.groups,[]);
});

test("new rows, equal translations and user selections supply independent evidence", async t => {
  const {session} = temporary(t);
  const row = await session.execute("edit_scene",{ops:[{op:"place",count:5,spacing:[0,0.3,0],at:[10,0,0],objectId:"unit"}]});
  const {candidates,created} = JSON.parse(row.text);
  assert.deepEqual(candidates[0].evidence,["row","built"]);
  const move = await session.execute("edit_scene",{ops:[
    {op:"move",instanceId:"u0",anchor:"origin",at:[1,0,0]},
    {op:"move",instanceId:"u1",anchor:"origin",at:[1,0.5,0]},
    {op:"move",instanceId:"u2",anchor:"origin",at:[2,1.8,0]},
  ]});
  assert.deepEqual(JSON.parse(move.text).candidates[0].evidence,["translated"]);
  const w = session.currentWorld();
  const selected = resolveSelection(w,{kind:"instances",instanceIds:["u1","u0"]},1,2);
  const combined = suggestGroups(w,{initial:session.baseWorld,selections:[selected]});
  assert.deepEqual(combined[0].instanceIds,["u0","u1"]);
  assert.deepEqual(combined[0].evidence,["selection","translated","selectedMember"]);
  assert.ok(!suggestGroups(w,{selections:[selected],modelRefs:["unit"]}).some(c=>c.evidence.includes("selection")));
  assert.ok(combined.some(c=>c.instanceIds.length===created.length && c.evidence.includes("built")));
});

test("the agent can promote a prompt hint and only direct isolated rejections suppress recurrence", async t => {
  const {store,dir} = temporary(t);
  let candidateId = "", step = 0;
  const result = await runAgentTurn({store,userText:"Organize the inner bay.",client:{
    model:"mock",backend:"mock",
    async chat(messages) {
      if (!step) candidateId = String(messages[1].content).match(/"candidateId":"([a-f0-9]+)"/)?.[1] ?? "";
      const next = [
        ["query_scene",{candidateId}],
        ["organize_scene",{promote:[{id:"inner",candidateId,purpose:"Frame this work area"}]}],
        ["submit_proposal",{summary:"Organize the inner bay."}],
      ][step++];
      if (!next) return {content:"Done",toolCalls:[],finish:"stop"};
      return {content:"",finish:"tool_calls",toolCalls:[{id:"t"+step,type:"function",
        function:{name:String(next[0]),arguments:JSON.stringify(next[1])}}]};
    },
  }});
  assert.ok(result.proposalId);
  assert.equal(JSON.parse(result.run.toolCalls[0].resultText!).total,2);
  const p = store.getProposal(result.proposalId) as ProposalRecord;
  assert.equal(rejectChanges(store,p.id,[p.changes[0].id]).ok,true);
  const declined = declinedSuggestions([store.getProposal(p.id) as ProposalRecord]);
  assert.ok(declined.has(candidateId));
  const w = store.loadCurrentWorld();
  assert.equal(suggestGroups(w,{declined}).length,1);
  assert.equal(suggestGroups(w,{declined,text:"Inner bay"})[0].candidateId,candidateId);
  assert.equal(evaluateProject(dir,true).history![0].promotions.groupRejected,1);
  store.saveProposal({...p,id:"batch"});
  assert.ok(rejectAllRemaining(store,"batch").ok);
  assert.equal(declinedSuggestions([store.getProposal("batch") as ProposalRecord]).size,0);
});

test("suggestions are scored against ambiguous requests as well as named and construction targets", () => {
  const r = evaluateSuggestions();
  assert.equal(r.trials,20);
  assert.equal(r.combined.exact,16);
  assert.equal(r.prompt.empty,8);
  assert.ok(r.prompt.hintBytes>0);
  assert.ok(r.combined.exact>r.construction.exact && r.combined.exact>r.selection.exact);
});

test("annotations can surface new regions and nest them under same-batch authored parents", async t => {
  const {session} = temporary(t);
  const added = await session.execute("annotate_parts",{objectId:"shell",parts:[
    { id:"new", kind:"area", label:"Frame", boxes:[[0,0,0,4,4,3]] },
  ]});
  const candidate = JSON.parse(added.text).candidates[0];
  assert.equal(candidate.label,"Frame");
  const staged = await session.execute("organize_scene",{
    upsert:[{id:"zone",kind:"region",label:"Zone",bounds:{min:[-10,-10,-10],max:[10,10,10]}}],
    promote:[{candidateId:candidate.candidateId,id:"frame"}],
  });
  assert.equal(JSON.parse(staged.text).promoted[0].parentId,"zone");
  assert.ok(!session.suggestions().some(c=>c.candidateId===candidate.candidateId));
});

test("history predicts with the pre-edit request and excludes later annotations and the resulting transforms", async t => {
  const {store,dir,session} = temporary(t);
  const move = await session.execute("edit_scene",{ops:["u0","u1"].map((instanceId,i) =>
    ({op:"move",instanceId,anchor:"origin",at:[1,i*0.5,0]}))});
  assert.ok(JSON.parse(move.text).candidates.some((c:{evidence:string[]})=>c.evidence.includes("translated")));
  await session.execute("submit_proposal",{summary:"Move together."});
  assert.ok(acceptAllRemaining(store,session.submitted!.id).ok);
  store.saveRun({ id:"test",backend:"mock",model:"test",createdAt:"2026-01-02",finishedAt:"2026-01-03",
    status:"ok",steps:1,toolCalls:[],proposalId:session.submitted!.id,request:{text:"Inner bay",referenceIds:[]} });
  const shell = fixture().objects.shell;
  store.upsertPartsForObject(shell,shell.parts!,{runId:"test"});
  const result = evaluateProject(dir,true).pastEdits!;
  assert.equal(result.trials,1);
  assert.equal(result.combined.empty,1);
  assert.equal(result.combined.relevant,2);
  store.saveRun({ id:"prior",backend:"mock",model:"test",createdAt:"2025-12-30",finishedAt:"2026-01-01",
    status:"ok",steps:1,toolCalls:[],request:{text:"Create bays",referenceIds:[]} });
  store.upsertPartsForObject(shell,shell.parts!,{runId:"prior"});
  assert.equal(evaluateProject(dir,true).pastEdits!.prompt.exact,1);
});

test("suggestions page deterministically without inferring assemblies from arbitrary batches", async t => {
  const {session} = temporary(t);
  const ops = Array.from({length:10},(_,i)=>({op:"place",count:4,objectId:"unit",
    at:[10,i*0.7+i*i,0],spacing:[1,0,0]}));
  const result = await session.execute("edit_scene",{ops});
  assert.equal(JSON.parse(result.text).candidates.length,2);
  const first = JSON.parse((await session.execute("query_scene",{suggestGroups:true})).text);
  const rest = JSON.parse((await session.execute("query_scene",{suggestGroups:true,offset:first.nextOffset})).text);
  assert.equal(first.candidates.length,8);
  assert.equal(first.total,12);
  assert.equal(rest.nextOffset,undefined);
  assert.deepEqual([...first.candidates,...rest.candidates].map(c=>c.candidateId),
    session.suggestions().map(c=>c.candidateId));
  assert.equal(session.groups.length,0);
});
