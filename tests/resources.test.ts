import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {hybridSettings,usageSummary} from "../src/agent/resources.ts";
import {evaluateProject} from "../src/eval/project.ts";
import {runAgentTurn} from "../src/agent/harness.ts";
import {ProjectStore} from "../src/store/project.ts";
import {SessionWindow} from "../src/agent/session-window.ts";
import type {CodingWorkspace} from "../src/agent/coding-workspace.ts";
import type {ModelMessage} from "../src/agent/deepseek.ts";

test("Flash defaults, conservative custom endpoints, overrides and incomplete billing",()=>{
  assert.equal(hybridSettings("deepseek-flash",{}).studioWindowTokens,1_000_000);
  assert.equal(hybridSettings("other",{}).studioWindowTokens,256000);
  assert.equal(hybridSettings("deepseek-flash",{DEEPSEEK_BASE_URL:"http://localhost:9000"}).studioFlashPricing,false);
  assert.deepEqual(hybridSettings("deepseek-flash",{ASH_CONTEXT_TOKENS:"96000",ASH_RUN_MINUTES:"45"}),
    {studioWindowTokens:96000,studioFlashPricing:true,studioMaxMs:2700000});
  assert.throws(()=>hybridSettings("other",{ASH_RUN_MINUTES:"0"}));
  assert.throws(()=>hybridSettings("other",{ASH_CONTEXT_TOKENS:"100"}));
  const call={ms:180,images:1,usage:{prompt_tokens:2e6,prompt_cache_miss_tokens:1e6,prompt_cache_hit_tokens:1e6,completion_tokens:1e6}};
  const summary=usageSummary([call],true);
  assert.equal(summary.peakPromptTokens,2e6);
  assert.equal(summary.estimatedUSD?.high,1.506);
  assert.equal(summary.estimatedUSD?.low,.753);
  assert.equal(usageSummary([call,{ms:100,images:0}],true).estimatedUSD,undefined);
  assert.equal(usageSummary([call]).estimatedUSD,undefined);
});

test("Studio warns once at 80%, closes at 85%, and keeps the original study threshold",()=>{
  const coding={archiveExchange(){}} as unknown as CodingWorkspace;
  const messages:ModelMessage[]=[{role:"system",content:"goal"}];
  const w=new SessionWindow("pressure",1_000_000);
  w.start(messages,[]);
  const before=(prompt_tokens:number)=>w.before(messages,coding,[{ms:1,images:0,usage:{prompt_tokens}}],false,"",false);
  assert.equal(before(799900),"");
  assert.match(before(800000),/85%/);
  assert.equal(before(830000),"");
  assert.equal(w.closing,false);
  assert.match(before(850000),/short continuation/);
  assert.equal(w.closing,true);
  assert.equal(w.warnings,1);
  const study=new SessionWindow("handoff");
  study.start(messages,[]);
  for(const prompt_tokens of [27300,28000]){
    study.before(messages,coding,[{ms:1,images:0,usage:{prompt_tokens}}],false,"",false);
    assert.equal(study.closing,prompt_tokens===28000);
  }
});

test("Hybrid verifies and submits beyond 48 replies, 64 tools, 16 builds and 12 renders without quota prompts",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-extended-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=ProjectStore.open(dir,{createIfMissing:true});
  const actions:[string,object][]=[
    ["bash",{command:`echo 'const s=stack();s.box([0,0,0],[1,1,1],"#00f");return s;' > cube.js`}],
    ["build_object",{file:"cube.js",name:"cube"}],
    ["edit_scene",{ops:[{op:"place",id:"first",objectId:"cube",at:[1,2,0]}]}],
  ];
  for(let i=0;i<16;i++)actions.push(["build_object",{file:"cube.js",objectId:"cube"}]);
  for(let i=0;i<13;i++)actions.push(["render_view",{view:"front",of:"draft",size:[128,128]}]);
  for(let i=0;i<35;i++)actions.push(["validate_scene",{}]);
  actions.push(["submit_proposal",{summary:"Cube"}]);
  let i=0;
  const result=await runAgentTurn({store,userText:"Place a blue cube.",codingWorkspace:"hybrid",
    ...hybridSettings("deepseek-flash",{}),client:{backend:"deepseek-thin",model:"deepseek-flash",
      async chat(messages,tools,remainingMs){
        assert(remainingMs && remainingMs<=1200000);
        assert.doesNotMatch(JSON.stringify(messages.at(-1)),/Global budget|Infinity|regular tool calls/);
        const next=actions[i++];
        if(!next)assert.equal(tools.length,0);
        return {content:next?"":"Ready",toolCalls:next?[{id:"t"+i,type:"function",
          function:{name:next[0],arguments:JSON.stringify(next[1])}}]:[],finish:next?"tool_calls":"stop",
          usage:{prompt_tokens:1000,prompt_cache_hit_tokens:950,prompt_cache_miss_tokens:50,completion_tokens:10}};
      }}});
  assert.equal(result.error,undefined);
  assert.deepEqual(result.run.toolCalls.filter(t=>t.error).map(t=>t.error),[]);
  assert.equal(result.run.toolBudget?.limit,null);
  assert.equal(result.run.toolBudget?.used,68);
  assert.equal(result.run.resources?.calls,68);
  assert.equal(result.run.imagePolicy,"batched");
  assert.equal(result.answer,"Cube");
  assert.equal(result.run.resources?.output,680);
  assert.equal(result.run.resources?.warnings,0);
  assert.equal(result.run.resources?.handoffCalls,0);
  assert(result.run.resources?.estimatedUSD);
  assert(result.proposalId);
  const report=evaluateProject(dir,true).history![0];
  assert.equal(report.resources?.output.total,680);
  assert.equal(report.images.deduplicated,12);
  assert.equal(report.images.rewrittenCalls,0);
  assert.equal(report.images.sentPerCall.reported,68);
  assert.equal(report.images.uncachedWithoutRewrite?.reported,68);
  assert.equal(report.images.renderFailures,0);
  assert.equal(report.resources?.cached.total,68*950);
  assert.equal(report.resources?.estimatedUSD.high.reported,1);
  assert.equal(report.resources?.noteCalls.total,0);
  assert.equal(report.interface,"hybrid");
  assert.deepEqual(store.sceneDraftKeys(),[]);
  assert.equal(store.info().currentRevision,1);
});
