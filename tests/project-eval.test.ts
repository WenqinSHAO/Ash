import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { addObject, makeObjectVersion, placeInstance } from "../src/core/model.ts";
import { evaluateProject } from "../src/eval/project.ts";
import { ProjectStore, type RunRecord } from "../src/store/project.ts";

test("project evaluation is read-only and distinguishes missing usage from zero", () => {
  const dir = mkdtempSync(join(tmpdir(),"ash-project-eval-"));
  try {
    assert.throws(() => evaluateProject(dir), /No Ash project/);
    assert.deepEqual(readdirSync(dir),[]);
    const store = ProjectStore.open(dir,{createIfMissing:true});
    assert.equal(evaluateProject(dir).simulation,null);
    const w = store.loadCurrentWorld();
    addObject(w, makeObjectVersion({ name:"box", w:1, d:1, h:1, density:1,
      voxels:Uint32Array.of(1), script:"", seed:0, dslVersion:"fixture" }));
    placeInstance(w,{objectId:"box",at:[1000,0,0]});
    placeInstance(w,{objectId:"box",at:[0,0,0]});
    store.addRevision(w,{reason:"fixture"});
    const old: RunRecord = { id:"old", createdAt:"fixture", backend:"mock", model:"fixture",
      request:{text:"private prompt",referenceIds:[]}, status:"ok", steps:1, toolCalls:[], proposalId:"a" };
    store.saveRun(old);
    store.saveProposal({id:"a", status:"rejected", supersededBy:"b"});
    store.saveProposal({id:"b", status:"accepted"});
    store.saveRun({...old,id:"revised",proposalId:"b",modelCalls:[{ ms:5, images:0,
      usage:{prompt_tokens:100,prompt_cache_hit_tokens:0} },{ ms:9, images:0 }]});
    store.saveRun({...old,id:"other",request:{...old.request,objectEditId:"box"}});
    store.saveRun({...old,id:"new",proposalId:undefined,
      toolCalls:[{index:49,name:"submit_proposal",arguments:{},ms:0,error:"Error: tool call budget reached"}],
      modelCalls:[{ms:1,images:0,usage:{prompt_tokens:81,prompt_cache_miss_tokens:30}},
        {ms:2,images:0,usage:{prompt_tokens:122,prompt_cache_miss_tokens:4}}],
      sceneContext:{ version:"focus-v1", overviewBytes:100, models:1, placements:2, groups:0 }});
    store.saveProposal({id:"c",status:"pending",recoveredFromRunId:"new"});
    // A normal app open would recreate this directory.
    rmSync(join(dir,"renders"),{recursive:true});
    const inventory = () => readdirSync(dir,{recursive:true,encoding:"utf8"}).map(file =>
      [file,statSync(join(dir,file),{bigint:true}).mtimeNs]);
    const before = inventory();
    assert.equal(evaluateProject(dir).history,undefined);
    const result = evaluateProject(dir,true);
    assert.equal(result.simulation?.sameDeltaCounts,true);
    assert.equal(result.simulation?.changes.complete && result.simulation.changes.counts.introduced,1);
    assert.equal(result.history!.length,2);
    const restored = result.history!.find(h => h.context === "focus-v1")!;
    assert.equal(restored.firstPromptTokens.median,81);
    assert.equal(restored.peakPromptTokens.median,122);
    assert.equal(restored.uncachedTokensPerRun.total,34);
    assert.equal(restored.outcomes.pending,1);
    assert.equal(restored.outcomes.noProposal,0);
    assert.equal(restored.budget.blockedSubmissions,1);
    assert.equal(restored.budget.recovered,1);
    const legacy = result.history!.find(h => h.context === "unversioned")!;
    assert.equal(legacy.runs,2);
    assert.equal(legacy.outcomes.accepted,1);
    assert.equal(legacy.outcomes.superseded,1);
    assert.equal(legacy.outcomes.rejected,0);
    assert.equal(legacy.modelCallsPerRun.reported,1);
    assert.deepEqual(legacy.perCall.promptTokens,{reported:1,total:100,median:100});
    assert.equal(legacy.perCall.completionTokens.total,null);
    assert.equal(legacy.perCall.cacheHitTokens.total,0);
    assert.equal(legacy.perCall.ms.median,7);
    assert.equal(legacy.firstPromptTokens.median,100);
    assert.equal(legacy.peakPromptTokens.reported,0);
    assert.equal(legacy.uncachedTokensPerRun.reported,0);
    assert.ok(!JSON.stringify(result).includes("private prompt"));
    assert.deepEqual(inventory(),before);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
