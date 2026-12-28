// Explicit, billable smoke test. Never run by npm test or on a user's project.
import assert from "node:assert/strict";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {CodexClient} from "../src/agent/codex.ts";
import {runAgentTurn} from "../src/agent/harness.ts";
import {ProjectStore} from "../src/store/project.ts";
import {addObject, placeInstance} from "../src/core/model.ts";
import {runScript} from "../src/dsl/sandbox.ts";
import {encodePng, makeImage} from "../src/core/png.ts";
import {parseColor} from "../src/core/color.ts";

const dir=mkdtempSync(join(tmpdir(),"ash-vision-"));
try {
  const store=ProjectStore.open(dir,{createIfMissing:true});
  const world=store.loadCurrentWorld();
  addObject(world,runScript('const s=stack({w:4,d:4,h:4});s.box([0,0,0],[3,3,3],"#0000ff");return s;', {name:"sample",density:4}));
  placeInstance(world,{id:"sample",objectId:"sample",at:[0,0,0]});
  store.addRevision(world,{reason:"fixture"});
  const ref=store.addReference({bytes:encodePng(makeImage(128,128,parseColor("#ff0000"))),mime:"image/png",kind:"upload",filename:"swatch.png"});
  const result=await runAgentTurn({store,client:new CodexClient({totalMs:120000}),referenceIds:[ref.id],
    budgets:{maxToolCalls:4,maxSteps:5},
    userText:"Read only. Call render_view once for a top view of the accepted scene. Compare the attached swatch with the rendered object, ignoring the background. Return only two basic color names, swatch first and object second."});
  assert.equal(result.error,undefined);
  assert.deepEqual(result.run.toolCalls.map(t=>t.name),["render_view"]);
  assert.match(result.answer,/red.*blue/is);
  console.log(result.run.model,result.run.effort,"· attachment and render_view ·",result.answer);
} finally {
  rmSync(dir,{recursive:true,force:true});
}
