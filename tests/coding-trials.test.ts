import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test,{type TestContext} from "node:test";
import {runAgentTurn} from "../src/agent/harness.ts";
import {acceptAllRemaining} from "../src/agent/review.ts";
import {startAppServer} from "../src/app/server.ts";
import {capWidths,stretchWidths,widthError,trials,prepareTrials,scoreTrial,trialReport} from "../src/eval/coding.ts";
import {ProjectStore} from "../src/store/project.ts";

function fixture(t:TestContext) {
  const temp=mkdtempSync(join(tmpdir(),"ash-trials-"));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const root=join(temp,"comparison");
  prepareTrials(root);
  return root;
}

test("all paired trials start with identical assets and score the edit, excluding unchanged pixels",t=>{
  const root=fixture(t);
  assert.throws(()=>prepareTrials(root),/already exists/);
  for(const [id,trial] of Object.entries(trials)){
    const a=ProjectStore.open(join(root,"baseline",id)), b=ProjectStore.open(join(root,"workspace",id));
    const sdk=ProjectStore.open(join(root,"sdk",id));
    const seed=a.loadCurrentWorld();
    assert.deepEqual(seed,sdk.loadCurrentWorld());
    assert.deepEqual(a.readReferenceBytes(a.listReferences()[0]),sdk.readReferenceBytes(sdk.listReferences()[0]));
    assert.deepEqual(seed,b.loadCurrentWorld());
    assert.deepEqual(a.readReferenceBytes(a.listReferences()[0]),b.readReferenceBytes(b.listReferences()[0]));
    assert.equal(scoreTrial(trial,seed,1).view,0);
    assert.equal(scoreTrial(trial,trial.world(1),2).view,0);
    if(id==="arcade")assert.equal(scoreTrial(trial,seed,1).visible,0);
    for(const n of [1,2] as const) {
      const result=scoreTrial(trial,trial.world(n),n);
      assert.equal(result.view,100);
      assert.equal(result.oblique,100);
      assert.equal(result.issues,0);
      if(id==="arcade")assert.equal(result.visible,4);
    }
  }
});

test("trajectory report scores the submitted draft before and after acceptance",async t=>{
  const root=fixture(t);
  const store=ProjectStore.open(join(root,"baseline","arcade"));
  const ops=trials.arcade.world(1).instances.slice(1).map(i=>({op:"move",instanceId:i.id,at:[i.origin[0]/1000+0.4,2,0]}));
  const calls=[["edit_scene",{ops}],["submit_proposal",{summary:"Move signs"}]] as const;
  let i=0;
  const result=await runAgentTurn({store,userText:trials.arcade.prompts[0],referenceIds:["ref-0001"],client:{
    model:"fixture",backend:"test",async chat(){
      const call=calls[i++];
      return {content:"",finish:call?"tool_calls":"stop",toolCalls:call?[{id:String(i),type:"function",
        function:{name:call[0],arguments:JSON.stringify(call[1])}}]:[]};
    }
  }});
  assert.equal(result.error,undefined);
  assert.equal(trialReport(root)[0].view,100);
  assert(acceptAllRemaining(store,result.proposalId!).ok);
  const [row]=trialReport(root);
  assert.equal(row.view,100);
  assert.equal(row.oblique,100);
  assert.equal(row.visible,4);
  assert.equal(row.round,1);
  assert.equal(row.review,"accepted");
  assert.equal(row.ref,true);
});

for(const arm of ["workspace","sdk"] as const)test(arm+" launcher serves only local Studio requests and switches trial prompts with projects",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=fixture(t);
  const mode=arm==="sdk"?"sdk":true;
  const app=await startAppServer({projectDir:join(root,arm,"arcade"),port:0,backend:"codex",
    codingWorkspace:mode,trialPrompts:Object.fromEntries(Object.entries(trials).map(([id,t])=>[id,t.prompts])),
    makeClient(){throw Error("No model calls expected")}});
  try {
    const url=new URL("/api/state",app.url);
    assert.equal((await fetch(url,{headers:{origin:"https://example.org"}})).status,403);
    const state=await (await fetch(url)).json();
    assert.equal(state.codingWorkspace,mode);
    assert.equal(state.webEnabled,false);
    assert.deepEqual(state.trialPrompts,trials.arcade.prompts);
    assert.equal((await fetch(new URL("/api/projects/open",app.url),{method:"POST",
      headers:{origin:url.origin,"content-type":"application/json"},body:JSON.stringify({id:"tea"})})).status,200);
    assert.deepEqual((await (await fetch(url)).json()).trialPrompts,trials.tea.prompts);
  } finally {await app.close()}
});

test("dome follow-up compares layer widths against the accepted shape independently of the ideal",()=>{
  const profile=capWidths(trials.dome.world(1));
  assert.equal(profile.length,20);
  assert.equal(profile[0],31);
  assert.equal(widthError(capWidths(trials.dome.world(2)),stretchWidths(profile,25)),0.44);
  assert.equal(widthError([1,2],stretchWidths([1,2],3)),undefined);
  assert.equal(widthError([1,2,3],stretchWidths([1,3],3)),0);
});


test("dome silhouette can be exact while local cap occupancy differs",()=>{
  const t=trials.dome,w=t.world(1);
  const a=scoreTrial(t,w,1);
  assert.equal(a.capIoUPct,100);
  assert.equal(a.idealWidthVox,0);
  const cap=w.objects.cap;
  // Add cells behind the 31 wide base, outside the disc.
  for(let x=0;x<8;x++)cap.voxels[x]=cap.voxels[15+15*31];
  const b=scoreTrial(t,w,1);
  assert.equal(b.idealWidthVox,0);
  assert.equal(b.view,100);
  assert(b.capIoUPct!<100);
  cap.density=20;
  assert.equal(scoreTrial(t,w,1).capIoUPct,undefined);
});
