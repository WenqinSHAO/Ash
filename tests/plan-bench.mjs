// Fixed local snapshots. No live agent, network calls or project writes.
// node tests/plan-bench.mjs [path/to/saint-louis]
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { ProjectStore } from "../src/store/project.ts";
import { textPage } from "../src/agent/context.ts";
import { calculate, reportHints } from "../src/agent/workspace.ts";
import { planView } from "../src/agent/plan.ts";
import { parseColor } from "../src/core/color.ts";

const store = ProjectStore.readOnly(process.argv[2] ?? "projects/saint-louis");
function replay(project,source,target,find,marker) {
  const status = new Map(project.listProposals().map(p=>[p.id,p.status]));
  const plans = project.listPlans().map(p=>planView(p,status));
  const plan = plans.find(p=>p.subtasks.some((s,i)=>s.id===source && p.steps[i].runId) && p.subtasks.some(s=>s.id===target || s.parentId===target));
  const index = plan.subtasks.findIndex(s=>s.id===target || s.parentId===target);
  const old = plan.steps[plan.subtasks.findIndex(s=>s.id===source)];
  const run = project.getRun(old.runId);
  const history = project.loadChat().messages;
  const hints = reportHints(plan,index,history).join("\n");
  const page = textPage(run.answer,{find});
  assert.ok(page.text.includes(marker));
  assert.ok(!old.summary.slice(0,220).includes(marker));
  assert.ok(!run.answer.slice(0,1000).includes(marker));
  assert.ok(hints.includes(source));
  if (target==="choir") assert.match(hints,/overrun/);
  console.log(source,"→",target,{reportChars:run.answer.length,matchAt:run.answer.toLowerCase().indexOf(find.toLowerCase()),
    hintsBytes:Buffer.byteLength(hints),retrievedChars:page.text.length});
}

for (const [source,target,find,marker] of [
  ["potager-slope","town-ground","Worth noting for the next steps","potager west edge"],
  ["network","ground","st-roy","304.4"],
  ["audit","choir","risk noted for step 3","square-cathedral-e"],
]) {
  replay(store,source,target,find,marker);
}
if (existsSync("projects/appartment/plans.json")) {
  replay(ProjectStore.readOnly("projects/appartment"),"k1-counter","k2-fixtures","Assumptions","1 cm short");
}

// Only the inspected arithmetic and input rows from these exact fixture
// scripts run. Replace their colour encoding with a plain numeric return.
const world = store.loadWorldAtRevision(14);
const colors = ["#ff0000","#00ff00","#0000ff","#ffff00","#ff00ff","#00ffff","#ffffff","#000000","#800000","#008000","#000080","#ff8000"];
const digits = new Map(colors.map((hex,i)=>[parseColor(hex),"+-0123456789"[i]]));
let total=0;
for (const [id,digest] of [
  ["calc1","f5d5598f68f17875b83d139003cb0a656c14a75fe8e75fe13144282ed7561b58"],
  ["calc2","6dd49a853ee68f15ed6060a3c030e7bede5f7651d3596b992f07f306caf7b179"],
]) {
  const obj=world.objects[id];
  assert.equal(createHash("sha256").update(obj.script).digest("hex"),digest);
  const code=obj.script.split("const KC =")[0]+"return rows.map(([x,y,z,L])=>Math.round((z+Hf(x,y)-0.003*L)*1000));";
  const values=await calculate(world,[],code);
  assert.equal(values.length,obj.d);
  for (let i=0;i<obj.d;i++) {
    const encoded=Array.from(obj.voxels.subarray(i*5,i*5+5),c=>digits.get(c)).join("");
    assert.match(encoded,/^[+-]\d{4}$/);
    assert.equal(values[i],Number(encoded));
    total++;
  }
}
assert.equal(total,314);
console.log("Terrain ·",total,"signed millimetre results match the archived voxel tables.");
