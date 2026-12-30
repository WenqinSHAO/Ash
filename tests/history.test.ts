import test from "node:test";
import assert from "node:assert/strict";
import {auditHistory, readProjects} from "../src/eval/history.ts";
import {mkdtempSync,writeFileSync,mkdirSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("history audit distinguishes attempts, reach and reuse across turns and projects",()=>{
  const tool=(name:string,args:unknown,error?:string)=>({name,arguments:args,index:0,ms:0,error});
  const run={id:"one",createdAt:"2026-01-01",model:"m",backend:"b",status:"ok" as const,
    toolCalls:[tool("calculate",{code:"scene.probe();scene.probe()"}),tool("calculate",{use:"height@1"}),
      tool("calculate","bad JSON","invalid"),tool("old_tool",{})]};
  const data=auditHistory([{name:"a",runs:[run,{...run,id:"two",toolCalls:[
      tool("calculate",{use:"height@1"},"stale"),tool("calculate",{uses:["height@1"]})]}],
    procedures:[{id:"height@1",kind:"value",planId:"p",runId:"one"}],
    proposals:[{status:"rejected",supersededBy:"b"},{status:"accepted"}]},
    {name:"b",runs:[{...run,id:"three"}],procedures:[],proposals:[]}]);
  assert.equal(data.calls,10);
  assert.deepEqual(data.outcomes,{superseded:1,accepted:1});
  assert.deepEqual(data.tools[0],{name:"calculate",calls:8,runs:3,errors:3,runsWithError:3,runsWithLaterSuccess:1});
  assert.equal(data.tools.find(t=>t.name==="old_tool")?.calls,2);
  assert.equal(data.tools.find(t=>t.name==="apply_batch")?.calls,0);
  assert.equal(data.calculationSourcesMentioning.probe,2);
  assert.equal(data.procedures[0].successfulReferences,2);
  assert.equal(data.procedures[0].otherRuns,1);
});

test("calculator history distinguishes ambiguous errors and counts follow-ups within runs only",()=>{
  const calc=(error?:string)=>({name:"calculate",arguments:{},index:0,ms:0,error});
  const help=(topic?:string,error?:string)=>({...calc(error),name:"procedures",arguments:{action:"api",topic}});
  const run={id:"one",createdAt:"now",model:"m",backend:"b",status:"ok" as const};
  const data=auditHistory([{name:"a",procedures:[],proposals:[],runs:[
    {...run,toolCalls:[calc("Undefined field x"),help(),help("slice"),calc("Cannot read properties of undefined"),
      calc(),calc("Invalid query or 1,024 query limit exceeded"),help()]},
    {...run,id:"two",toolCalls:[calc("1,024 scene query limit exceeded"),help("bad","Unknown"),calc()]}
  ]}]).calculator;
  assert.deepEqual(data.help,{index:2,example:1,failed:1,followingCalculations:1,followingErrors:1});
  assert.deepEqual(data.categories.missingField,{errors:2,withNext:2,nextSameCategory:1});
  assert.deepEqual(data.categories.queryLimit,{errors:1,withNext:1,nextSameCategory:0});
  assert.deepEqual(data.categories.legacyAmbiguous,{errors:1,withNext:0,nextSameCategory:0});
});

test("count a method lookup once per run and distinguish early inspection from later reads",()=>{
  const read={name:"procedures",arguments:{action:"read",id:"repeat:1"},index:0,ms:0};
  const save={name:"calculate",arguments:{saveAs:"survey"},index:1,ms:0};
  const run={id:"one",createdAt:"now",model:"m",backend:"b",status:"ok" as const,
    sceneContext:{version:"test",overviewBytes:0,models:0,placements:0,groups:0,calculationLead:"repeat:1"}};
  const data=auditHistory([{name:"a",procedures:[],proposals:[],runs:[
    {...run,toolCalls:[read,read,save]},
    {...run,id:"two",toolCalls:[{...read,error:"failed"},save,read,{...save,error:"failed"}]}
  ]}]).calculator;
  assert.deepEqual(data.reuse,{starts:2,readAtStart:1,readLater:1,scratchReads:2,saves:2,savesAfterRead:1});
});

test("refinement metrics separate regression checks, explicit decisions and real reuse",()=>{
  const tool=(action:string,resultText="",error?:string)=>({name:"procedures",index:0,ms:0,
    arguments:{action,id:"survey@1"},resultText,error});
  const data=auditHistory([{name:"a",proposals:[],procedures:[{id:"survey@2",kind:"value",parent:"survey@1",
    cases:[{secret:123}],runId:"r"}],runs:[{id:"r",createdAt:"now",model:"m",backend:"b",status:"ok",
    toolCalls:[tool("refine",'{"revisionId":"pending"}'),tool("save_revision"),tool("test"),
      tool("refine","","invalid"),tool("refine",'{"procedure":{"id":"survey@3"}}')]}]}]);
  assert.deepEqual(data.calculator.refinement,{patches:3,rewrites:0,tests:1,errors:1,changedPreviews:1,explicitSaves:1,matchingSaves:1});
  assert.equal(data.procedures[0].testCount,2);
  assert.equal(data.procedures[0].successfulReferences,0);
  assert.doesNotMatch(JSON.stringify(data),/secret/);
});

test("history audit does not initialise projects or disclose prompts or bodies",()=>{
  const root=mkdtempSync(join(tmpdir(),"ash-history-"));
  try {
    writeFileSync(join(root,"project.json"),"{}");
    mkdirSync(join(root,"runs"));
    writeFileSync(join(root,"runs","r.json"),JSON.stringify({id:"r",createdAt:"now",model:"m",backend:"b",
      status:"ok",request:{text:"private prompt"},toolCalls:[{name:"calculate",arguments:{code:"throw Error('private code')"}},
        {name:"run_script",arguments:{code:"s.set();s.set();s.box()"}},
        {name:"run_script",arguments:{code:"s.ellipse()"},error:"invalid"}]}));
    const report=auditHistory(readProjects(root));
    assert.equal(report.runs,1);
    assert.equal(report.successfulScriptsWithSource,1);
    assert.equal(report.scriptSourcesMentioning.set,1);
    assert.equal(report.scriptSourcesMentioning.box,1);
    assert.equal(report.scriptSourcesMentioning.ellipse,0);
    assert.doesNotMatch(JSON.stringify(report),/private/);
    assert.deepEqual(readdirSync(root).sort(),["project.json","runs"]);
  } finally {rmSync(root,{recursive:true,force:true})}
});

test("history separates provisional and stale evidence from fresh pages and clipped records",()=>{
  const pages=['{"stale":true}','{"stale":false}','{"stale":true,"provisional":true}','{"stale":false,"rows":'];
  const report=auditHistory([{name:"a",procedures:[],proposals:[],runs:[{
    id:"one",createdAt:"now",model:"m",backend:"b",status:"ok",toolCalls:[
      ...pages.map((resultText,index)=>({index,name:"read_artifact",arguments:{id:"survey"},resultText,ms:0})),
      {index:4,name:"read_artifact",arguments:{step:"audit"},ms:0},
      {index:5,name:"calculate",arguments:{input:"survey"},ms:0,error:"stale"},
      {index:6,name:"calculate",arguments:{input:"updated",inputKeys:["seat"]},ms:0},
      {index:7,name:"read_artifact",arguments:{id:""},resultText:'{"artifacts":[]}',ms:0},
      {index:8,name:"read_artifact",arguments:{id:"updated"},resultText:'{"stale":true,"freshCount":1}',ms:0},
    ]}]}]);
  assert.deepEqual(report.artifactReads,{fresh:1,partial:1,stale:1,provisional:1,unclassified:1});
  assert.deepEqual(report.calculationInputs,{attempts:2,successes:1,selectedAttempts:1,selectedSuccesses:1});
});
