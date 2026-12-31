import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ProjectStore} from "../src/store/project.ts";
import {evaluateProject} from "../src/eval/project.ts";
import {runAgentTurn} from "../src/agent/harness.ts";
import {acceptChange} from "../src/agent/review.ts";
import {installRefinement} from "../src/agent/plan.ts";
import {prepareSketch} from "../src/agent/sketch.ts";
import {encodePng,makeImage} from "../src/core/png.ts";
import type {AgentClient,ModelMessage} from "../src/agent/deepseek.ts";
import type {OpenAITool} from "../src/agent/tools.ts";
import type {ProposalRecord} from "../src/agent/changes.ts";

function project(t:TestContext){
  const root=mkdtempSync(join(tmpdir(),"ash-finish-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return ProjectStore.open(root,{createIfMissing:true});
}
const tool=<T extends object>(name:string,args:T)=>({name,args});
const source='const s=stack();s.box([0,0,0],[1,1,1],"#00f");return s;';
const build=tool("run_script",{name:"cube",code:source});
const place=tool("edit_scene",{ops:[{op:"place",objectId:"cube",id:"one",at:[0,0,0]}]});
const move=tool("edit_scene",{ops:[{op:"move",instanceId:"one",at:[3,0,0]}]});
const submit=tool("submit_proposal",{summary:"Cube ready"});
const hybrid={codingWorkspace:"hybrid" as const,studioWindowTokens:32000};
const linux={skip:!existsSync("/usr/bin/bwrap")};

function script(...responses:(ReturnType<typeof tool>[]|string|Error)[]){
  const seen:ModelMessage[][]=[],menus:string[][]=[];
  const client:AgentClient={backend:"test",model:"fixture",async chat(messages,tools){
    seen.push(structuredClone(messages));
    menus.push((tools as OpenAITool[]).map(t=>t.function.name));
    const r=responses.shift()??"Finished";
    if(r instanceof Error)throw r;
    if(typeof r==="string")return {content:r,finish:"stop",toolCalls:[]};
    return {content:"",finish:"tool_calls",toolCalls:r.map((c,i)=>({type:"function",id:seen.length+"-"+i,
      function:{name:c.name,arguments:JSON.stringify(c.args)}}))};
  }};
  return {client,seen,menus};
}
async function pending(store:ProjectStore) {
  const turn=await runAgentTurn({store,userText:"Place a cube",client:script([build,place,submit]).client});
  assert.ok(turn.proposalId);
  return store.getProposal(turn.proposalId) as unknown as ProposalRecord;
}

test("a review question needs no replacement, an unfinished correction leaves the original pending",linux,async t=>{
  const store=project(t),p=await pending(store);
  const review={store,...hybrid,revisingProposalId:p.id};
  const question=script("Blue.");
  const answer=await runAgentTurn({...review,userText:"What colour?",client:question.client});
  assert.equal(answer.answer,"Blue.");
  assert.equal(answer.error,undefined);
  assert.equal(question.seen.length,1);
  const edit=script([move],"Done","Done");
  const failed=await runAgentTurn({...review,userText:"Move it",client:edit.client});
  assert.equal(failed.run.status,"error");
  assert.match(failed.answer,/unfinished/i);
  assert.ok(failed.answer.includes(p.id));
  assert.equal(failed.proposalId,undefined);
  assert.deepEqual(store.getProposal(p.id),p);
  assert.equal(store.loadChat().messages.at(-1)?.error,failed.error);
  assert.equal(store.sceneDraftKeys().length,0);
  assert.deepEqual(edit.menus[2],["submit_proposal"]);
});

test("one reminder can recover a correction after partial acceptance",linux,async t=>{
  const store=project(t),p=await pending(store);
  assert.ok(acceptChange(store,p.id,p.changes.find(c=>c.kind==="add_object")!.id).ok);
  const edit=script([move],"Done",[submit]);
  const result=await runAgentTurn({store,...hybrid,revisingProposalId:p.id,userText:"Move it",client:edit.client});
  assert.ok(result.proposalId);
  assert.equal(result.error,undefined);
  assert.equal(store.getProposal(p.id)?.supersededBy,result.proposalId);
  assert.equal(store.loadCurrentWorld().instances.length,0);
  const revised=store.getProposal(result.proposalId) as unknown as ProposalRecord;
  assert.equal(revised.changes.length,1);
  assert.equal(revised.changes[0].kind,"add_instance");
});

test("submission closes a batch, including shell commands and subsequent edits",linux,async t=>{
  const store=project(t);
  const agent=script([tool("bash",{command:"echo '"+source+"' > cube.js"}),tool("build_object",{file:"cube.js",name:"cube"}),place,
    submit,tool("bash",{command:"touch marker"}),move]);
  const result=await runAgentTurn({store,...hybrid,userText:"Build a cube",client:agent.client});
  assert.ok(result.proposalId);
  assert.equal(result.error,undefined);
  assert.equal(existsSync(join(store.root,"coding","marker")),false);
  assert.equal(result.run.toolBudget?.used,4);
  assert.equal(result.run.toolCalls.length,4);
  const stats=evaluateProject(store.root,true).history![0];
  assert.equal(stats.skippedAfterSubmission,2);
  assert.equal(stats.toolCounts.bash,1);
  const replies=agent.seen[1].filter(m=>m.role==="tool").slice(-2);
  assert.deepEqual(replies.map(r=>r.tool_call_id),["1-4","1-5"]);
  assert.ok(replies.every(r=>/skipped/i.test(String(r.content))));
  assert.deepEqual(agent.menus[1],[]);
  assert.equal(store.loadCurrentWorld().instances.length,0);
});

test("only successful submission is terminal, and a failed optional report is distinct from a failed build",async t=>{
  const store=project(t);
  const before=await runAgentTurn({store,userText:"Build",client:script(new Error("provider timeout")).client});
  assert.equal(before.run.status,"error");
  assert.equal(before.proposalId,undefined);
  const agent=script([submit,build,place,submit],new Error("provider timeout"));
  const after=await runAgentTurn({store,userText:"Build",client:agent.client});
  assert.ok(after.proposalId);
  assert.equal(after.run.status,"ok");
  assert.equal(after.error,undefined);
  assert.equal(after.run.modelCalls?.length,2);
  assert.match(store.getRun(after.runId)?.reportWarning??"",/provider timeout/);
  assert.equal(store.loadChat().messages.at(-1)?.proposalId,after.proposalId);
  assert.match(after.answer,/Cube ready/);
  const stats=evaluateProject(store.root,true).history![0];
  assert.equal(stats.reportWarnings,1);
  assert.equal(stats.errors,1);
  assert.equal(stats.modelCallsPerRun.total,3);
});

test("the first staged model is inspectable in an initially empty Hybrid library",linux,async t=>{
  const store=project(t),inspect=tool("inspect_object",{objectId:"cube"});
  const agent=script([inspect,tool("bash",{command:"echo '"+source+"' > cube.js"}),tool("build_object",{file:"cube.js",name:"cube"})],
    [inspect,submit]);
  const result=await runAgentTurn({store,...hybrid,userText:"Make a cube",client:agent.client});
  assert.ok(result.proposalId);
  assert.ok(agent.menus[0].includes("inspect_object"));
  assert.match(result.run.toolCalls[0].error!,/not found in the draft/);
  assert.equal(result.run.toolCalls[3].error,undefined);
  assert.match(result.run.toolCalls[3].resultText!,/cube/);
});

const viewport={yaw:37,elevation:45,centerMetres:[0,0,0] as [number,number,number],scalePxPerM:100,width:256,height:256};
const planTool=tool("plan_tasks",{goal:"Shape the arch",subtasks:[
  {title:"Measure",instruction:"Use the sketch"},{title:"Build",instruction:"Follow the orange outline"}]});
test("approved and split steps keep the original marked frame through plan revisions and camera and snapshot changes",async t=>{
  const store=project(t),base=store.snapshotId();
  const sketch=prepareSketch({frame:encodePng(makeImage(256,256,0xffcccccc)).toString("base64"),
    strokes:[[[100,200],[600,350]]]},viewport,"original-key","accepted");
  const start=await runAgentTurn({store,userText:"Plan first. Use this arch shape.",sketch,viewport,client:script([planTool]).client});
  const rev=await runAgentTurn({store,userText:"Revise the checks",revisingPlanId:start.run.planId,client:script([planTool]).client});
  const plan=store.getPlan(rev.run.planId!)!;
  plan.status="approved";
  plan.steps[0]={status:"running"};
  store.savePlan(plan);
  store.addRevision(store.loadCurrentWorld(),{reason:"New snapshot"});
  const opts={store,planStep:{planId:plan.id,index:0},userText:plan.request.text,viewport:{...viewport,yaw:110}};
  const split=script([tool("refine_step",{reason:"Two measurements",subtasks:planTool.args.subtasks})]);
  const first=await runAgentTurn({...opts,client:split.client});
  assert.ok(first.refinement);
  installRefinement(plan,0,first.refinement);
  store.savePlan(plan);
  const child=script("Read it.");
  await runAgentTurn({...opts,client:child.client});
  for(const agent of [split,child]){
    const input=JSON.stringify(agent.seen[0]);
    assert.ok(input.includes(sketch.png.toString("base64")));
    assert.match(input,/100,200/);
    assert.ok(input.includes(base));
    assert.match(input,/original-key/);
    assert.match(input,/original camera/i);
    assert.match(input,/yaw\\?":37/);
    assert.match(input,/yaw\\?":110/);
  }
  assert.equal(store.loadChat().messages.filter(m=>m.sketch).length,1);
});

test("older plan runs can recover a scoped After sketch without mistaking it for the accepted scene",async t=>{
  const store=project(t),original=await pending(store);
  const reviewChangeIds=[original.changes[0].id];
  const sketch=prepareSketch({frame:encodePng(makeImage(256,256,0xffeeeeee)).toString("base64"),
    strokes:[[[0,0],[900,100]]]},viewport,"after-key","proposal");
  const start=await runAgentTurn({store,userText:"Plan first. Match the sketch.",sketch,viewport,
    revisingProposalId:original.id,reviewChangeIds,client:script([planTool]).client});
  const plan=store.getPlan(start.run.planId!)!;
  assert.equal(plan.request.sketch?.proposalId,original.id);
  delete plan.request.sketch;
  const old=start.run;
  const {path,sceneKey,view,strokes}=old.request.sketch!;
  old.request.sketch={path,sceneKey,view,strokes};
  store.saveRun(old);
  plan.status="approved";
  store.savePlan(plan);
  const builder=script("Read it.");
  const step=await runAgentTurn({store,client:builder.client,userText:"Run",planStep:{planId:plan.id,index:0}});
  assert.equal(step.run.request.sketch?.sourceCamera?.yaw,37);
  assert.equal(step.run.request.sketch?.proposalId,original.id);
  assert.deepEqual(step.run.request.sketch?.reviewChangeIds,reviewChangeIds);
  assert.match(JSON.stringify(builder.seen[0]),/After proposal preview/);
  assert.throws(()=>store.readSketch("renders/../sketch.png"),/unavailable/);
  assert.throws(()=>store.readSketch("renders/missing/sketch.png"),/unavailable/);
});

test("ordinary text cannot silently discard edits or replace them with a plan",async t=>{
  const store=project(t);
  const result=await runAgentTurn({store,userText:"Create a cube",client:script([build],[planTool],"Done").client});
  assert.equal(result.run.status,"error");
  assert.match(result.answer,/unfinished edits/);
  assert.equal(store.listPlans().length,0);
  assert.equal(store.listProposals().length,0);
  assert.equal(store.sceneDraftKeys().length,0);
});
