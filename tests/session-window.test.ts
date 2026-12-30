import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {plaza,scorePlaza,playPlaza} from "../src/eval/plaza.ts";
import {ProjectStore} from "../src/store/project.ts";
import {SessionWindow} from "../src/agent/session-window.ts";
import type {OpenAITool} from "../src/agent/tools.ts";
import {runAgentTurn} from "../src/agent/harness.ts";

test("plaza checks protected geometry, cross-task alignment and solid sections",()=>{
  const target=plaza(true);
  assert(scorePlaza(target).pass);
  assert(!scorePlaza(plaza()).pass);
  target.instances.find(i=>i.objectId==="urn")!.origin[1]--;
  assert(!scorePlaza(target).layout);
  const hollow=plaza(true);
  hollow.objects.cap.voxels[15*31+15]=0;
  const score=scorePlaza(hollow);
  assert.equal(score.cap.diff,0);
  assert.equal(score.cap.valid,false);
  assert(!score.pass);
});

for(const mode of ["reference","recovery","handoff"] as const)test("plaza "+mode+" keeps one draft and budget",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-window-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const target=plaza(true);
  const ops=[-2.4,0,2.4,4.8].map((x,i)=>({op:"move",instanceId:"sign-"+(i+1),at:[x,1.3,0]}));
  const actions:[string,object][]=[
    ["bash",{command:"echo saved > state; echo ARCHIVE_SENTINEL"}],
    ["edit_scene",{ops:[...ops,{op:"move",instanceId:"urn-1",at:[8,1.3,0]}]}],
    ...(mode==="handoff"?[["handoff",{note:"Signs placed. Check files."}] as [string,object]]:[]),
    ["bash",{command:`set -e
grep saved state
grep ARCHIVE_SENTINEL /scene/history/001.json
cat > cap.js <<'BODY'
${target.objects.cap.script}
BODY
cat > urn.js <<'BODY'
${target.objects.urn.script}
BODY`}],
    ["build_object",{file:"cap.js",objectId:"cap"}],
    ...(mode==="handoff"?[["handoff",{note:"Cap staged."}] as [string,object]]:[]),
    ["build_object",{file:"urn.js",objectId:"urn"}],
    ["submit_proposal",{summary:"Finished plaza"}]
  ];
  let step=0;
  const row=await playPlaza(dir,mode,{model:"fixture",backend:"test",async chat(messages,tools){
    const names=(tools as OpenAITool[]).map(t=>t.function.name);
    const next=actions[step++];
    if(mode==="handoff" && step===3)assert.deepEqual(names,["handoff"]);
    if(step===4 && mode==="handoff")assert.match(String(messages.at(-1)?.content),/Signs placed/);
    if(next?.[0]==="bash" && step>1){
      assert.equal(JSON.stringify(messages).includes("ARCHIVE_SENTINEL"),mode==="reference");
      assert.match(JSON.stringify(messages),new RegExp((73-step)+" replies"));
    }
    return {content:next?"":"Ready",toolCalls:next?[{id:"t"+step,type:"function",
      function:{name:next[0],arguments:JSON.stringify(next[1])}}]:[],finish:next?"tool_calls":"stop",
      usage:{prompt_tokens:step===2?28500:7500}};
  }},()=>{});
  assert.equal(row.error,undefined);
  assert.equal(row.errors,0);
  assert.equal(row.calls,actions.length+1);
  assert(row.score?.pass);
  assert.deepEqual(row.events.map(e=>e.reason),mode==="handoff"?["pressure","voluntary"]:mode==="recovery"?["recovery"]:[]);
  assert(row.events.every(e=>e.draft));
  const store=ProjectStore.readOnly(join(dir,mode));
  assert.equal(store.info().currentRevision,2);
  assert.equal(store.loadChat().messages.length,2);
  assert.equal(store.listProposals().length,1);
});

test("handing off repeatedly cannot reset the tool budget",{skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-limits-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=ProjectStore.open(join(dir,"test"),{createIfMissing:true});
  const result=await runAgentTurn({store,userText:"Work here. No plan.",codingWorkspace:"hybrid",studyWindow:new SessionWindow("handoff"),
    budgets:{maxToolCalls:2,maxSteps:6},client:{model:"fixture",backend:"test",async chat(){
      return {content:"",finish:"tool_calls",toolCalls:[{id:"h",type:"function",function:{name:"handoff",arguments:'{"note":"again"}'}}]};
    }}});
  assert.equal(result.run.toolBudget?.used,2);
  assert(result.error);
  assert.equal(result.run.steps,3);
});

test("oversized tool output stays available after an emergency handoff",{skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-closure-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=ProjectStore.open(join(dir,"test"),{createIfMissing:true});
  const window=new SessionWindow("handoff");
  let step=0;
  const result=await runAgentTurn({store,userText:"Investigate only. No plan.",codingWorkspace:"hybrid",studyWindow:window,
    client:{model:"fixture",backend:"test",async chat(messages,tools){
      step++;
      if(step===2){
        assert.deepEqual((tools as OpenAITool[]).map(t=>t.function.name),["handoff"]);
        assert.doesNotMatch(JSON.stringify(messages),/x{100}/);
        return {content:"Inspect the archive."+"y".repeat(4000)+"NOTE_END",finish:"stop",toolCalls:[]};
      }
      if(step===3){
        const continuation=String(messages.at(-1)?.content);
        assert.match(continuation,/Inspect the archive/);
        assert.match(continuation,/history\/002.json/);
        assert.doesNotMatch(continuation,/NOTE_END/);
      }
      if(step===4)return {content:"Done",finish:"stop",toolCalls:[]};
      const command=step===1?"printf '%018000d' 0 | tr 0 x":"grep -q 'xxxxxxxx' /scene/history/001.json && grep -q NOTE_END /scene/history/002.json";
      return {content:"",finish:"tool_calls",usage:{prompt_tokens:step===1?26000:8100},toolCalls:[
        {id:"c"+step,type:"function",function:{name:"bash",arguments:JSON.stringify({command})}}]};
    }}});
  assert.equal(result.error,undefined);
  assert.deepEqual(window.events.map(e=>e.reason),["pressure"]);
  assert.equal(result.run.toolCalls.length,2);
  assert.equal(result.run.toolCalls[1].error,undefined);
});
