import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {street} from "../src/eval/field-study.ts";
import {runTurnStudy,turnReport,turnTotals} from "../src/eval/turn-study.ts";
import {ProjectStore,worldSnapshot} from "../src/store/project.ts";
import type {AgentClient} from "../src/agent/deepseek.ts";

test("turn experiment resets model context, can retrieve survey history and never accepts a draft",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-turns-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,"test");
  const starts:string[]=[];
  const client=():AgentClient=>{
    let step=0;
    const ops=[-2.4,0,2.4,4.8].map((x,i)=>({op:"move",instanceId:"sign-"+(i+1),at:[x,1.3,0]}));
    return {backend:"test",model:"fixture",async chat(messages){
      if(!step){
        assert.equal(messages.length,2);
        assert.match(String(messages[0].content),/previewEdits/);
        starts.push(String(messages[1].content));
        if(starts.length===1)return {content:"Observed 258 of 336 at Y=1.3.",finish:"stop",toolCalls:[]};
      }
      const calls:[string,object][]=[["edit_scene",{ops}],["submit_proposal",{summary:"Move signs"}]];
      if(starts.length===2){
        calls.unshift(["read_history",{}]);
        if(step===1)assert.match(String(messages.at(-1)?.content),/Observed 258/);
      }
      const next=calls[step++];
      return {content:next?"":"Ready",toolCalls:next?[{id:"t"+step,type:"function",
        function:{name:String(next[0]),arguments:JSON.stringify(next[1])}}]:[],finish:next?"tool_calls":"stop",
        requestBytes:1000+step,usage:{prompt_tokens:1000+step}};
    }};
  };
  const rows=await runTurnStudy(root,client,true);
  assert.equal(starts.length,3);
  // The exact scene model name "sign" makes this a targeted follow-up.
  assert.doesNotMatch(starts[1],/Observed 258/);
  assert.doesNotMatch(starts[2],/Observed 258/);
  assert.deepEqual(rows.map(r=>r.phase),["both","survey","apply"]);
  assert.deepEqual(rows.map(r=>r.review),["pending","none","pending"]);
  for(const row of [rows[0],rows[2]]){
    assert.equal(row.optimal,true);
    assert.equal(row.issues,0);
    assert.equal(row.peakPromptTokens,row.arm==="split"?1004:1003);
    assert.equal(row.mode,"hybrid");
  }
  const totals=turnTotals(rows);
  assert.deepEqual(totals.map(r=>r.modelCalls),[3,5]);
  assert.equal(totals[1].peakPromptTokens,1004);
  assert.equal(totals[1].uncached,undefined);
  assert.equal(rows[0].historyBytes,0);
  assert.equal(rows[2].historyBytes,0);
  assert.equal(rows[2].historyReads,1);
  for(const arm of ["combined","split"]){
    const store=ProjectStore.readOnly(join(root,arm));
    assert.equal(store.info().currentRevision,2);
    assert.deepEqual(worldSnapshot(store.loadWorldAtRevision(2)),worldSnapshot(street.world(1)));
  }
  assert.deepEqual(turnReport(root),rows);
  await assert.rejects(runTurnStudy(root,client),/EEXIST/);
  assert.equal(starts.length,3);
});
