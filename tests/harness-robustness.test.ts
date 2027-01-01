import { prepareReview, previousDraft } from "../src/agent/revision.ts";
import { reviewItems } from "../src/agent/review-items.ts";
import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ProjectStore} from "../src/store/project.ts";
import {evaluateProject} from "../src/eval/project.ts";
import {LiveBuild} from "../src/agent/live-build.ts";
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
  assert.deepEqual(result.run.skippedTools?.map(r=>r.id),["1-4","1-5"]);
  assert.equal(agent.seen.length,1);
  assert.equal(result.answer,"Cube ready");
  assert.equal(result.run.proposalReply,"summary");
  assert.equal(store.loadChat().messages.at(-1)?.text,"Cube ready");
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


test("guidance supersedes an in-flight submission before any action runs and stays in the same draft",async t=>{
  const store=project(t), live=new LiveBuild(true,()=>{});
  const agent=script([build,place],[submit],[move,submit],"Ready");
  const chat=agent.client.chat;
  agent.client.chat=async(messages,tools)=>{
    const reply=await chat(messages,tools);
    if(agent.seen.length===2){
      assert.ok(live.enqueue("A","Move three metres"));
      assert.ok(live.enqueue("A","Move three metres"));
      assert.equal(live.enqueue("A","Something else"),false);
    }
    return reply;
  };
  const result=await runAgentTurn({store,userText:"Place a cube",live,client:agent.client});
  assert.ok(result.proposalId);
  assert.deepEqual(result.run.toolCalls.map(t=>t.name),["run_script","edit_scene","edit_scene","submit_proposal"]);
  assert.equal((JSON.stringify(agent.seen[2]).match(/Move three metres/g)??[]).length,1);
  assert.equal(agent.seen[2].at(-1)?.role,"user");
  assert.deepEqual(result.run.guidance,[{id:"A",text:"Move three metres",call:3,state:"delivered"}]);
  assert.deepEqual(store.loadChat().messages.at(-1)?.guidance,result.run.guidance);
  assert.equal(store.loadCurrentWorld().instances.length,0);
  assert.equal(live.enqueue("B","too late"),false);
});

test("Stop cancels a shell, skips the rest of the batch and resumes with delivered guidance",linux,async t=>{
  const store=project(t), live=new LiveBuild(true,()=>{});
  const agent=script([tool("bash",{command:"echo '"+source+"' > cube.js"}),tool("build_object",{file:"cube.js",name:"cube"}),place,
    tool("bash",{command:"touch sleeping && sleep 17"}),submit]);
  live.enqueue("one","Keep the cube blue");
  const timer=setInterval(()=>{
    if(existsSync(join(store.root,"coding","sleeping")))live.stop();
  },20);
  t.after(()=>clearInterval(timer));
  const result=await runAgentTurn({store,...hybrid,live,userText:"Build a cube",client:agent.client});
  assert.equal(result.run.interrupted,true);
  assert.equal(result.run.resources?.stop,"user");
  assert.ok(result.run.resources!.elapsedMs<14000);
  assert.match(result.answer,/Stopped by you.*saved privately/);
  assert.equal(result.proposalId,undefined);
  assert.equal(result.run.toolCalls.length,4);
  const resumed=script([submit]);
  const next=await runAgentTurn({store,...hybrid,userText:"Build a cube",client:resumed.client,
    resumeScene:{id:store.sceneDraftKeys()[0],runId:result.runId}});
  assert.ok(next.proposalId);
  assert.match(JSON.stringify(resumed.seen[0]),/Keep the cube blue/);
  assert.equal(store.loadCurrentWorld().instances.length,0);
});

test("guidance remains available through forced context renewal, separate from the model's continuation",linux,async t=>{
  const store=project(t),live=new LiveBuild(true,()=>{});
  live.enqueue("one","Keep the roof red");
  const agent=script([tool("bash",{command:"pwd"})],"Saved my work","Checked");
  const chat=agent.client.chat;
  agent.client.chat=async(messages,tools)=>{
    const reply=await chat(messages,tools);
    return {...reply,usage:{prompt_tokens:agent.seen.length===1?28000:4000}};
  };
  const result=await runAgentTurn({store,...hybrid,live,userText:"Check the scene",client:agent.client});
  assert.equal(result.run.contextRenewals?.length,1);
  assert.equal((JSON.stringify(agent.seen[2]).match(/Keep the roof red/g)??[]).length,1);
  assert.match(JSON.stringify(agent.seen[2]),/Saved my work/);
});

test("Stop during the report cannot undo a saved proposal",async t=>{
  const store=project(t),live=new LiveBuild(true,()=>{});
  const agent=script([build,place,submit],"Finished");
  const chat=agent.client.chat;
  agent.client.chat=async(messages,tools)=>{
    if(!tools.length){
      assert.equal(live.enqueue("after","Too late"),false);
      live.stop();
      throw Error("cancelled");
    }
    return chat(messages,tools);
  };
  const result=await runAgentTurn({store,live,userText:"Place a cube",client:agent.client});
  assert.ok(result.proposalId);
  assert.equal(result.run.interrupted,undefined);
  assert.equal(result.run.status,"ok");
  assert.match(result.answer,/Cube ready/);
});

test("guidance between tools preserves completed work and pairs skipped calls before asking again",async t=>{
  const store=project(t),live=new LiveBuild(true,()=>{});
  const agent=script([build,tool(place.name,{...place.args,progress:"This edit was skipped."}),submit],[place,submit],"Ready");
  const chat=agent.client.chat;
  agent.client.chat=async(messages,tools)=>{
    const reply=await chat(messages,tools);
    if(agent.seen.length===1)reply.content="UPDATE: Testing the shape.";
    else if(agent.seen.length===2)reply.content="unmarked intermediate text";
    return reply;
  };
  let queued=false;
  const result=await runAgentTurn({store,live,userText:"Place a cube",client:agent.client,onActivity(entry){
    if(entry.kind==="tool" && !queued){
      queued=live.enqueue("mid-batch","Leave the shape as it is.");
    }
  }});
  assert.ok(result.proposalId);
  assert.deepEqual(result.run.toolCalls.map(c=>c.name),["run_script","edit_scene","submit_proposal"]);
  const partial=agent.seen[1].filter(m=>m.role==="tool");
  assert.deepEqual(partial.map(m=>m.tool_call_id),["1-0","1-1","1-2"]);
  assert.ok(partial.slice(1).every(m=>String(m.content).startsWith("Skipped.")));
  assert.match(String(agent.seen[1].at(-1)?.content),/Leave the shape/);
  assert.deepEqual(result.run.updates,[{call:1,text:"Testing the shape."}]);
  const history=evaluateProject(store.root,true).history![0];
  assert.equal(history.publicUpdates,1);
  assert.equal(history.guidanceDelivered,1);
  assert.equal(history.playerStops,0);
});

test("legacy reporting still pairs skipped edits and closes its menu",async t=>{
  const agent=script([build,place,submit,move],"Reported.");
  const result=await runAgentTurn({store:project(t),userText:"Build a cube",client:agent.client});
  assert.equal(result.answer,"Reported.");
  assert.deepEqual(agent.menus[1],[]);
  const skipped=agent.seen[1].at(-1)!;
  assert.equal(skipped.tool_call_id,"1-3");
  assert.match(String(skipped.content),/Skipped/);
});

test("direct Hybrid can repair a failed submission before closing",linux,async t=>{
  const agent=script([submit],[tool("bash",{command:"echo '"+source+"' > cube.js"}),
    tool("build_object",{file:"cube.js",name:"cube"}),place,submit]);
  const result=await runAgentTurn({store:project(t),...hybrid,userText:"Build a cube",client:agent.client});
  assert.ok(result.run.toolCalls[0].error);
  assert.ok(result.proposalId);
  assert.equal(result.answer,"Cube ready");
  assert.equal(agent.seen.length,2);
});

test("live progress stays with the correct preview and never changes the dispatched args",async t=>{
  const store=project(t),live=new LiveBuild(true,()=>{});
  const first="The sketch bends here. I’ll compare the front.";
  const next="I can’t tell how far back the curve goes.";
  const view={view:"front",of:"draft"};
  const agent=script([build,place],[tool("render_view",{...view,progress:first})],
    [tool("query_scene",{progress:next}),tool("query_scene",{progress:next})],[submit],"Ready");
  const chat=agent.client.chat;
  let menu:OpenAITool[]=[];
  agent.client.chat=async(messages,tools)=>{
    if(!menu.length)menu=tools as OpenAITool[];
    const reply=await chat(messages,tools);
    if(agent.seen.length===2)reply.content="UPDATE: This legacy update must not win.";
    return reply;
  };
  const result=await runAgentTurn({store,live,userText:"Build a cube",client:agent.client});
  assert.ok(result.proposalId);
  const schema=(name:string)=>menu.find(t=>t.function.name===name)!.function.parameters;
  assert.ok(Object.hasOwn(schema("render_view").properties as object,"progress"));
  assert(!(schema("render_view").required as string[]|undefined)?.includes("progress"));
  assert(!("progress" in (schema("submit_proposal").properties as object)));
  assert.match(String(agent.seen[0][0].content),/sketch or reference/);
  assert.deepEqual(result.run.toolCalls[2].arguments,view);
  assert.equal(result.run.toolCalls[2].error,undefined);
  assert.equal(live.preview?.caption,first);
  assert.equal(live.caption,next);
  assert.deepEqual(result.run.updates,[{call:2,toolIndex:3,text:first},{call:3,toolIndex:4,text:next}]);
  const report=evaluateProject(store.root,true).history![0];
  assert.equal(report.progress.enabledRuns,1);
  assert.equal(report.progress.structuredUpdates,2);
  assert.equal(report.progress.firstUpdateCall.median,2);
});

test("ignored progress is silent and varying captions cannot bypass the retry stop",linux,async t=>{
  const live=new LiveBuild(true,()=>{});
  const fail=(progress:unknown)=>[tool("bash",{command:"exit 2",progress})];
  const agent=script(fail("Line one\nLine two"),fail({text:"Hidden"}),fail("x".repeat(221)));
  const result=await runAgentTurn({store:project(t),...hybrid,live,userText:"Test a cube",client:agent.client});
  assert.equal(result.run.resources?.stop,"repeated-failure");
  assert.equal(result.run.updates,undefined);
  for(const action of result.run.toolCalls)assert.deepEqual(action.arguments,{command:"exit 2"});
});

test("live progress only comes from dispatched calls and does not leak into non-live schemas",async t=>{
  const live=new LiveBuild(true,()=>{});
  const agent=script([build,place,submit,tool("render_view",{progress:"Skipped."})],"Ready");
  const result=await runAgentTurn({store:project(t),live,userText:"Build a cube",client:agent.client});
  assert.ok(result.proposalId);
  assert.equal(result.run.updates,undefined);
  const offline=script("Ready");
  let schema="";
  const chat=offline.client.chat;
  offline.client.chat=async(messages,tools)=>{schema=JSON.stringify(tools);return chat(messages,tools)};
  await runAgentTurn({store:project(t),userText:"Describe the scene",client:offline.client});
  assert.doesNotMatch(schema,/"progress":/);
});

test("the latest hint survives silent views, ordinary actions and guidance until replaced",async t=>{
  const store=project(t),live=new LiveBuild(true,()=>{});
  const assumption="I’ve mirrored the left outline because the right side is missing.";
  const check="Checking the depth from above.";
  const sketch=prepareSketch({frame:encodePng(makeImage(256,256,0xffeeeeee)).toString("base64"),
    strokes:[[[100,500],[500,100]]]}, {width:256,height:256},store.snapshotId(),"accepted");
  const agent=script([build,place],[tool("render_view",{view:"front",progress:assumption})],
    [tool("render_view",{view:"top"}),tool("query_scene",{})],
    [tool("render_view",{view:"top",progress:check})],[submit],"Ready");
  const chat=agent.client.chat;
  const hints:string[]=[];
  agent.client.chat=async(messages,tools)=>{
    hints.push(live.caption);
    if(hints.length===4)assert.equal(live.preview?.caption,undefined);
    return chat(messages,tools);
  };
  const result=await runAgentTurn({store,live,userText:"Build a cube",sketch,client:agent.client,
    onActivity(entry){
      if(entry.kind==="tool" && entry.label==="query_scene")live.enqueue("side","Keep the back flat.");
    }});
  assert.ok(result.proposalId);
  assert.equal(live.guidance[0].state,"delivered");
  assert.match(JSON.stringify(agent.seen[0]),/first inspection call/);
  assert.deepEqual(hints,["","",assumption,assumption,check,check]);
  assert.equal(live.caption,check);
  assert.equal(live.preview?.index,6);
  assert.equal(live.preview?.caption,check);
  assert.deepEqual(result.run.updates?.map(u=>u.toolIndex),[3,6]);
});

test("visual review protects silent and kept edits and binds findings to the checked draft",linux,async t=>{
  const store=project(t),original=await pending(store);
  for(const c of original.changes)assert.ok(acceptChange(store,original.id,c.id).ok);
  const placeMore=tool("edit_scene",{ops:["a","b","c"].map((id,i)=>({op:"place",id,objectId:"cube",at:[i+1,0,0]}))});
  const first=await runAgentTurn({store,userText:"Add a row",client:script([placeMore,submit]).client});
  const p=store.getProposal(first.proposalId!) as unknown as ProposalRecord;
  const items=reviewItems(p,store.loadCurrentWorld());
  const camera={width:160,height:120,yaw:45,elevation:35,centerMetres:[1,0,0],scalePxPerM:50};
  const sceneMark={strokes:[[[0,5],[200,200]]],frame:encodePng(makeImage(160,120,0xffcccccc)).toString("base64")};
  const row={view:"only",camera,item:items[0].id,intent:"check",text:"A bit further",sceneMark};
  const parse=(rows:unknown)=>prepareReview(p,rows,"test",()=>false);
  assert.throws(()=>parse([row,row]),/once/);
  assert.throws(()=>parse([{...row,item:"missing"}]),/pending/);
  assert.throws(()=>parse([{...row,ref:"missing"}]),/reference/);
  assert.throws(()=>parse([{...row,sceneMark:{...sceneMark,strokes:[]}}]),/stroke/);
  const batch=parse([row,{view:"all",camera,item:items[1].id,intent:"keep",text:"Spacing works"}]);
  const options={store,...hybrid,revisingProposalId:p.id,reviewBatch:batch,userText:batch.text};
  const adjust=(instanceId:string,x:number)=>tool("edit_scene",{ops:[{op:"move",instanceId,at:[x,0,0]}]});
  const outcomes=items.slice(0,2).map((i,k)=>({item:i.id,unresolved:k===0,finding:k?"Spacing preserved":"Needs another angle"}));
  const offer=tool("submit_proposal",{summary:"Revised row",outcomes});
  const render=tool("render_view",{of:"draft",camera:row.item});
  const bad=script([adjust("b",5),offer],[adjust("b",2),adjust("c",5),offer],Error("interrupted"));
  const stopped=await runAgentTurn({...options,client:bad.client});
  assert.equal(stopped.run.status,"error");
  assert.match(JSON.stringify(bad.seen),/Protected target instance:b/);
  assert.match(JSON.stringify(bad.seen),/Protected target instance:c/);
  assert.deepEqual(store.getProposal(p.id),p);
  const good=script([adjust("a",7),submit,render],[adjust("a",6),offer],[render],[offer]);
  const result=await runAgentTurn({...options,client:good.client});
  assert.match(JSON.stringify(good.seen[0]),/Spacing works/);
  assert.match(JSON.stringify(good.seen[0]),/review-1.png/);
  assert.match(JSON.stringify(good.seen),/one outcome per reviewed/);
  assert.match(JSON.stringify(good.seen),/Inspect the final draft/);
  assert.ok(result.proposalId,result.error);
  const revised=store.getProposal(result.proposalId) as unknown as ProposalRecord;
  assert.equal(revised.supersedes,p.id);
  assert.equal(revised.reviewViews?.length,1);
  assert.equal(revised.revision?.outcomes[0].unresolved,true);
  assert.deepEqual(revised.revision?.outcomes.map(n=>n.changed),[true,false]);
  assert.equal(revised.revision?.outcomes[0].checked,true);
  assert.equal(revised.revision?.outcomes[1].checked,false);
  assert.equal(revised.changes[0].instance!.origin[0]-p.changes[0].instance!.origin[0],5000);
  assert.deepEqual(revised.changes.slice(1).map(c=>c.instance),p.changes.slice(1).map(c=>c.instance));
  const old=previousDraft(store,revised,store.loadCurrentWorld());
  assert.deepEqual(old.instances.find(i=>i.id==="a"),p.changes[0].instance);
  assert.equal(revised.revision?.outcomes[0].strokeMidpoints?.length,1);
  // Dropping one addition renumbers the following edits. Recheck by stable key.
  const next=await runAgentTurn({...options,revisingProposalId:revised.id,
    client:script([tool("edit_scene",{ops:[{op:"remove",instanceId:"a"}]}),render],[offer]).client});
  assert.ok(next.proposalId,next.error);
  const final=store.getProposal(next.proposalId) as unknown as ProposalRecord;
  assert.equal(final.revision?.outcomes[0].next,undefined);
  assert.equal(final.revision?.outcomes[1].next,"c1");
  assert.equal(final.changes[0].lock.id,"b");
  assert.ok(acceptChange(store,final.id,"c1").ok);
  assert.throws(()=>previousDraft(store,final,store.loadCurrentWorld()),/changed/);
  assert.equal(store.loadCurrentWorld().instances.length,2);
});

test("reworking a shared model cannot indirectly change a protected placement",async t=>{
  const store=project(t),original=await pending(store);
  for(const c of original.changes)assert.ok(acceptChange(store,original.id,c.id).ok);
  const recolour=(colour:string)=>tool("run_script",{objectId:"cube",code:source.replace("#00f",colour)});
  const first=await runAgentTurn({store,userText:"Recolour and move",client:script([recolour("#0f0"),move,submit]).client});
  const p=store.getProposal(first.proposalId!) as unknown as ProposalRecord;
  const camera={width:160,height:120,yaw:45,elevation:35,centerMetres:[1,0,0],scalePxPerM:50};
  const notes=p.changes.map(c=>({item:c.id,text:"",intent:c.lock.type==="object"?"rework":"keep",view:"all",camera}));
  const reviewBatch=prepareReview(p,notes,"test",()=>false);
  const bad=script([recolour("#f00"),submit],Error("interrupted"));
  await runAgentTurn({store,revisingProposalId:p.id,reviewBatch,userText:reviewBatch.text,client:bad.client});
  assert.match(JSON.stringify(bad.seen),/Shared model would change protected placement one/);
  assert.deepEqual(store.getProposal(p.id),p);
});
