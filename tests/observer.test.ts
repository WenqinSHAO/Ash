import test from "node:test";
import assert from "node:assert/strict";
import {checkHints,observe,type ObservationInput} from "../src/agent/observer.ts";
import {cases,deterministic,replay,score,supplementPhotos} from "../src/eval/intent.ts";
import type {AgentClient,ModelReply} from "../src/agent/deepseek.ts";

const input:ObservationInput={
  source:"private-id",text:"Always use warm lighting. Use blue instead. Taken from pin 3.",
  scopes:["project","group:hall"],refs:["ref-0001"],
  standing:[{id:"warm",scope:"project",text:"Always use warm lighting.",source:"private-note"}]
};
const rule={scope:"project",quote:"Use blue instead.",replaceId:"warm"};
const photo={ref:"ref-0001",kind:"origin",quote:"from pin 3"};
const client=(reply:Partial<ModelReply>):AgentClient=>({
  model:"fake",backend:"fake",async chat(){return {finish:"stop",toolCalls:[],content:"",...reply}}
});

test("observation exposes no tools or private metadata, and keeps only source-backed data",async()=>{
  const fake=client({});
  fake.chat=async(messages,tools)=>{
    assert.deepEqual(tools,[]);
    assert.equal(messages.length,2);
    assert.doesNotMatch(JSON.stringify(messages),/private-/);
    const raw={source:"forged",rules:[{...rule,save:true}],references:[{...photo,xyz:[1,2,3]}]};
    return {content:"```json\n"+JSON.stringify(raw)+"\n```",finish:"stop",toolCalls:[],usage:{completion_tokens:10}};
  };
  const result=await observe(fake,{...input,source:"private-id"});
  assert.deepEqual(result,{source:input.source,hints:{rules:[rule],references:[photo]},rejected:0,usage:{completion_tokens:10}});
});

test("reject unsupported associations, duplicate fields, invented text and cross-scope replacements",()=>{
  const rules=[rule,rule,{scope:"project",quote:input.standing[0].text},{...rule,scope:"model:x"},
    {...rule,scope:"group:hall"},{...rule,replaceId:"gone"},{...rule,quote:"Use green."},null];
  const references=[photo,photo,{...photo,ref:"ref-0002"},{...photo,kind:"yaw"},{...photo,quote:"from pin 1"},{...photo,quote:" "}];
  assert.deepEqual(checkHints(input,{rules,references}),{source:input.source,hints:{rules:[rule],references:[photo]},rejected:12});
});

test("malformed, unfinished, tool-using and oversized observations never produce partial hints",async()=>{
  const content=JSON.stringify({rules:[rule],references:[]});
  for(const reply of [{content:"{}"},{content:"broken"},{content,finish:"length"},
    {content,toolCalls:[{id:"1",type:"function" as const,function:{name:"save",arguments:"{}"}}]},
    {content:JSON.stringify({rules:Array(9).fill(rule),references:[]})}]){
    await assert.rejects(observe(client(reply),input));
  }
});

test("the native control offers only the standing instruction tool and records its request without executing it",async()=>{
  const fake=client({});
  fake.chat=async(_,tools)=>{
    assert.deepEqual(tools.map(t=>(t as {function:{name:string}}).function.name),["remember_instruction"]);
    return {finish:"tool_calls",content:"",toolCalls:[{id:"1",type:"function",function:{name:"remember_instruction",arguments:JSON.stringify(rule)}}]};
  };
  assert.deepEqual((await replay(fake,input,"native")).hints.rules,[rule]);
});

test("photo supplementation preserves pin identity and ignores rules, grading checks both phrase and reference",()=>{
  const c=cases.find(c=>c.input.source==="pin-order")!;
  const base=deterministic(c.input);
  const added=supplementPhotos(base,{rules:[rule],references:[{...photo,kind:"origin",quote:"pin 1"}]});
  assert.deepEqual(added,base);
  assert.equal(score(c,added).matched.length,2);
  assert.equal(score(c,{rules:[],references:[{...photo,kind:"origin",quote:"pin 1"}]}).extra.length,1);
  assert.equal(supplementPhotos({rules:[],references:[]},base).references.length,2);
});

test("the offline review escapes model text and includes every synthetic case",async()=>{
  const {intentReview}=await import("../src/eval/intent-review.ts");
  const html=intentReview([{arm:"observer",id:cases[0].input.source,hints:{rules:[{scope:"project",quote:"<script>"}],references:[]},
    failed:false,rejected:0,matched:[],extra:[],missed:[]}],[]);
  assert.doesNotMatch(html,/<script>/);
  assert.match(html,/&lt;script&gt;/);
  assert.equal(html.split("<details>").length-1,cases.length);
});
