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

test("Studio Hybrid renews under pressure, retaining the actual draft, reviewed brief, revision identity and checkout",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-hybrid-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=ProjectStore.open(dir,{createIfMissing:true});
  store.addRevision(plaza(),{reason:"player moved the street"});
  const base=store.snapshotId();
  store.addRevision(plaza(true),{reason:"undo this"});
  store.undo();
  store.saveBrief({version:2,entries:[{id:"yes",scope:"project",text:"Keep the street clear."}],
    suggestions:[{id:"no",scope:"project",text:"UNCONFIRMED"}]});
  store.appendChatMessage({role:"user",id:"past",text:"Look for the market",createdAt:"before"});
  const actions:[string,object][]=[
    ["edit_scene",{ops:[{op:"move",instanceId:"sign-1",at:[-2.4,1.3,0]}]}],
    ["bash",{command:"echo CHECK > saved && echo ARCHIVE_MARKER"}],
    ["note",{}],
    ["bash",{command:`set -eu
grep CHECK saved
grep ARCHIVE_MARKER /scene/history/002.json
grep 'Keep the street clear' /scene/brief.json
! grep UNCONFIRMED /scene/brief.json
grep 'Look for the market' /scene/chat.jsonl
grep '${base}' /scene/revisions.jsonl | grep '"status":"base"'
grep 'undo this' /scene/revisions.jsonl | grep '"status":"redo"'
node --input-type=module -e "import {world,previewEdits} from '/scene/ash.mjs'; if(!world.instances.some(i=>i.id==='sign-1') || !previewEdits) process.exit(1)"`}],
    ["submit_proposal",{summary:"Move sign"}],
  ];
  let step=0;
  const result=await runAgentTurn({store,userText:"Move one sign.",codingWorkspace:"hybrid",studioWindowTokens:32000,
    client:{model:"fixture",backend:"test",async chat(messages,tools){
      const next=actions[step++];
      assert(!(tools as OpenAITool[]).some(t=>t.function.name==="handoff"));
      if(next?.[0]==="note"){
        assert.deepEqual(tools,[]);
        assert.equal(messages.at(-1)?.role,"user");
        assert.match(String(messages.at(-1)?.content),/short continuation/);
        return {content:"Inspect saved before review.",finish:"stop",toolCalls:[]};
      }
      if(step===4){
        assert.match(JSON.stringify(messages),/Inspect saved/);
        assert.doesNotMatch(JSON.stringify(messages),/ARCHIVE_MARKER/);
      }
      return {content:next?"":"Ready",toolCalls:next?[{id:"t"+step,type:"function",
        function:{name:next[0],arguments:JSON.stringify(next[1])}}]:[],finish:next?"tool_calls":"stop",
        usage:{prompt_tokens:step===2?28500:7500}};
    }}});
  assert.equal(result.error,undefined);
  assert.deepEqual(result.run.contextRenewals,[{afterCall:3,reason:"pressure",draft:true}]);
  assert.deepEqual(result.run.toolCalls.map(c=>c.error),[undefined,undefined,undefined,undefined]);
  assert.equal(result.run.toolBudget?.used,4);
  assert.equal(store.snapshotId(),base);
  assert.equal(store.listProposals().length,1);
  assert.equal(store.loadChat().messages.length,3);
});

test("a failed note recovers without executing a hallucinated tool or resetting the budget",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-note-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=ProjectStore.open(dir,{createIfMissing:true});
  let step=0;
  const result=await runAgentTurn({store,userText:"Examine the scene.",codingWorkspace:"hybrid",studioWindowTokens:32000,
    client:{model:"fixture",backend:"test",async chat(messages,tools){
      step++;
      if(step===2)assert.equal(tools.length,0);
      if(step===3){
        assert.match(JSON.stringify(messages),/Recover from/);
        assert.match(JSON.stringify(messages),/001.json/);
        return {content:"Ready",finish:"stop",toolCalls:[]};
      }
      return {content:"",finish:"tool_calls",usage:{prompt_tokens:31000},toolCalls:[{id:"t"+step,type:"function",
        function:{name:"bash",arguments:JSON.stringify({command:step===1?"echo test":"touch bad"})}}]};
    }}});
  assert.equal(result.error,undefined);
  assert.deepEqual(result.run.contextRenewals,[{afterCall:2,reason:"recovery",draft:false}]);
  assert.equal(result.run.toolCalls.length,1);
  assert(!existsSync(join(dir,"coding/bad")));
});

test("approved work can find the preceding survey and gets deadline reminders independent of context pressure",
  {skip:!existsSync("/usr/bin/bwrap")}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-survey-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=ProjectStore.open(dir,{createIfMissing:true});
  const base=store.snapshotId();
  await runAgentTurn({store,userText:"Survey the site",client:{model:"fixture",backend:"test",
    async chat(){return {content:"AUDIT_DATA",finish:"stop",toolCalls:[]}}}});
  const report=store.loadChat().messages.at(-1)!;
  assert.equal(report.baseSnapshot,base);
  store.addRevision(plaza(),{reason:"Different scene inputs"});
  store.appendChatMessage({role:"user",id:"request",text:"Plan the work",createdAt:"now"});
  store.appendChatMessage({role:"assistant",id:"reply",text:"Planned",createdAt:"now",planId:"site",runId:"planner"});
  store.appendChatMessage({role:"assistant",id:"stopped",text:"Failed",error:"Ash reached the request time limit.",
    createdAt:"now",planId:"site",planSubtaskId:"survey",runId:"prior-attempt"});
  store.savePlan({id:"site",runId:"planner",goal:"Survey",status:"approved",createdAt:"now",updatedAt:"now",
    request:{text:"Plan the work",referenceIds:[]},steps:[{status:"running",previousRuns:["prior-attempt"]}],
    subtasks:[{id:"survey",title:"Measure",instruction:"Check the site"}]});
  const start=Date.now();
  let elapsed=0;
  t.mock.method(Date,"now",()=>start+elapsed);
  const prompts:string[]=[];
  const result=await runAgentTurn({store,userText:"Run",codingWorkspace:"hybrid",studioWindowTokens:256000,
    studioMaxMs:1200000,planStep:{planId:"site",index:0},client:{model:"fixture",backend:"test",
      async chat(messages){
        prompts.push(String(messages.at(-1)!.content));
        const elapsedMs=[600000,610000,900000,1080000][prompts.length-1];
        if(!elapsedMs)return {content:"Checked",finish:"stop",toolCalls:[]};
        elapsed=elapsedMs;
        return {content:"",finish:"tool_calls",toolCalls:[{id:"t"+prompts.length,type:"function",
          function:{name:"read_artifact",arguments:"{}"}}]};
      }}});
  assert.equal(result.error,undefined);
  assert(prompts[0].includes("/scene/chat.jsonl message "+report.id));
  assert(prompts[0].includes("accepted base "+base+", now "+store.snapshotId()));
  assert(!prompts[0].includes("AUDIT_DATA"));
  assert.match(prompts[0],/Retry after a deadline.*untracked files/);
  assert.match(prompts[0],/1200 seconds/);
  assert.match(prompts[1],/600 seconds.*save_artifact.*refine_step/);
  assert.doesNotMatch(prompts[2],/Request time remaining/);
  assert.match(prompts[3],/300 seconds/);
  assert.match(prompts[4],/120 seconds.*Close out/);
});

test("Studio archives oversized first results after renewal, retaining pointers through a second handoff",()=>{
  const window=new SessionWindow("pressure",32000);
  const messages=[{role:"system",content:"Test"},{role:"user",content:"Survey"}];
  const archive=new Map<number,unknown>();
  const coding={archiveExchange(index:number,batch:unknown){archive.set(index,batch)}} as Parameters<SessionWindow["before"]>[1];
  const usage:NonNullable<import("../src/store/project.ts").RunRecord["modelCalls"]>=[];
  const exchange=(prompt_tokens:number,text:string)=>{
    usage.push({ms:1,images:0,usage:{prompt_tokens}});
    if(text)messages.push({role:"tool",content:text});
    return window.before(messages,coding,usage,true,"",false);
  };
  window.start(messages,[]);
  exchange(28000,"small");
  assert.ok(window.closing);
  window.handoff("first",1);
  exchange(29000,"");
  const huge="x".repeat(90000);
  exchange(7500,huge);
  assert.ok(window.closing);
  assert.ok(JSON.stringify(archive.get(3)).includes(huge));
  assert.ok(!JSON.stringify(messages).includes(huge));
  assert.match(messages.at(-1)!.content,/003.json/);
  window.handoff("second",1);
  exchange(7600,"");
  assert.match(messages.at(-1)!.content,/003.json/);
  assert.equal(window.events.length,2);
  exchange(7500,"ordinary first batch");
  assert.equal(window.closing,false);
  assert.equal(messages.at(-1)?.content,"ordinary first batch");
  exchange(28100,"small");
  window.handoff("large seed",1);
  exchange(28200,"");
  exchange(28100,"tiny result");
  exchange(28200,"another small batch");
  assert.equal(window.closing,false);
  assert.equal(window.events.length,3);
  assert.ok(window.peakEstimate>42000);
});
