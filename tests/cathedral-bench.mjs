// Fixed local replay. Read only data, never execute a stored script or contact a provider.
import assert from "node:assert/strict";
import { ProjectStore } from "../src/store/project.ts";
import { planView } from "../src/agent/plan.ts";
import { stepReport,reportHints } from "../src/agent/workspace.ts";
import { TurnSession } from "../src/agent/session.ts";
import { procedureRuntime } from "../src/agent/procedures.ts";

const store=ProjectStore.readOnly(process.argv[2] ?? "projects/saint-louis");
const raw=store.listPlans().find(p=>p.id==="plan-my5rn51v-c4e2");
const plan=planView(raw,new Map(store.listProposals().map(p=>[p.id,p.status])));
const verify=plan.subtasks.findIndex(t=>t.id==="verify");
const world=store.loadWorldAtRevision(34);
const read=stepReport(store,plan,verify,{step:"dome"},world);
assert.ok(read.drift.examples.includes("cathedral-dome#1"));
const original=store.getRun(plan.steps[3].runId);
assert.notEqual(read.runId,original.id);
assert.equal(read.runId,store.getProposal(plan.steps[3].proposalId).runId);
assert.equal(read.status,"accepted");
assert.ok(!read.text.includes(original.proposalId));
const hints=reportHints(plan,4,store.loadChat().messages).join("\n");
assert.ok(!hints.includes(original.proposalId));
console.log("Dome source",original.id,"→",read.runId);

const session=new TurnSession({store,runId:"replay",baseWorld:world,baseRevision:34,locked:new Map()});
const validate=async args=>JSON.parse((await session.execute("validate_scene",args)).text);
const empty=await validate({scope:"changes"});
assert.equal(empty.status,"not_checked");
assert.ok(!empty.counts);
const check=await validate({scope:"targets",models:["cathedral-facade","cathedral-choir","cathedral-dome"],
  sinceRevision:28,support:true});
assert.equal(check.status,"checked");
assert.equal(check.coverage.placements,3);
assert.deepEqual(check.counts,{introduced:4,existing:2,resolved:0});
assert.deepEqual(check.issues.filter(i=>i.status==="introduced").map(i=>i.ids.find(id=>id!=="cathedral-choir#1")).sort(),
  ["cathedral-dome#1","ground-c0r0#1","square-cathedral-e#1","square-cathedral-w#1"]);
console.log("r28 → r34",empty.status,check.coverage,check.counts,check.work);

const run=store.getRun("run-my5yn7n2-1d1c");
const rings=run.toolCalls.filter(t=>t.name==="calculate").map(t=>
  t.arguments.code.match(/const ring\s*=\s*(\[\[.*?\]\])/s)?.[1]).filter(Boolean);
assert.equal(rings.length,7);
assert.equal(new Set(rings).size,1);
const points=JSON.parse(rings[0]);
assert.equal(points.length,97);
assert.ok(points.every(p=>p.length===2 && p.every(Number.isFinite)));
const runtime=procedureRuntime(new TurnSession({store:{procedures:()=>[]},runId:"scratch",
  baseRevision:34,baseWorld:world,locked:new Map()}));
const first=await runtime.execute("calculate",{params:{points},code:"return params.points",compact:true});
assert.ok(first.resultId && !first.value);
const reuse='scene.result('+JSON.stringify(first.resultId)+')';
for(let n=0;n<6;n++) {
  const result=await runtime.execute("calculate",{code:'return '+reuse+'['+n+']'});
  assert.deepEqual(result.value,points[n]);
}
const bytes=s=>Buffer.byteLength(s);
console.log("Footprint operand bytes for seven uses",{repeated:7*bytes(rings[0]),reused:bytes(rings[0])+6*bytes(reuse)});
const scripts=world.objects;
let full=0, paged=0;
for (const id of ["cathedral-facade","cathedral-choir","cathedral-dome"]) {
  const text=(await session.execute("read_object_script",{objectId:id})).text;
  paged+=bytes(text);
  full+=bytes((await session.execute("read_object_script",{objectId:id,full:true})).text);
  let page=text, recovered="";
  if (!page.includes("--- script excerpt ---")) continue;
  for (;;) {
    const [head,body]=page.split("\n--- script excerpt ---\n");
    recovered+=body;
    const offset=JSON.parse(head).nextOffset;
    if (!offset) break;
    page=(await session.execute("read_object_script",{objectId:id,offset})).text;
  }
  assert.equal(recovered,scripts[id].script);
}
console.log("First read of three scripts, bytes",{full,paged});

// Later projects also have the north elevation rebuild and a full map audit.
const north=store.getPlan("plan-my7ikmvn-8a3c");
if(north) {
  const {reviewCamera}=await import("../src/agent/review-camera.ts");
  for(const step of north.steps.slice(-5,-1)) {
    const p=store.getProposal(step.proposalId);
    const before=store.loadWorldAtRevision(p.baseRevision),after=store.loadWorldAtRevision(p.baseRevision+1);
    const angles=store.getRun(p.runId).toolCalls.filter(t=>t.name==="render_view"&&!t.error)
      .map(t=>JSON.parse(t.resultText)).filter(m=>m.of==="draft"&&m.yaw!==undefined)
      .map(({yaw,elevation})=>({yaw,elevation}));
    const camera=reviewCamera(before,after,p.focusBounds,angles);
    assert.ok(camera && Math.abs(camera.yaw-180)<50);
    console.log("North front r"+(p.baseRevision+1),camera);
  }
}
const audit=store.loadChat().messages.find(m=>m.runId==="run-my7lrihf-7fc3"&&m.mapPreview)?.mapPreview;
if(audit) {
  const {register}=await import("../src/agent/geography.ts");
  const {anchors,errorsM}=audit.frame;
  const checks=anchors.flatMap((a,i)=>a.check?[i]:[]);
  const report=errors=>({rms:Math.sqrt(errors.reduce((s,n)=>s+n*n,0)/errors.length),max:Math.max(...errors)});
  const baseline=report(checks.map(i=>errorsM[i]));
  const spread=report(checks.map(i=>register(anchors.map((a,j)=>({...a,check:i===j}))).errorsM[i]));
  console.log("Audit holdouts",checks.length,{baseline,spread});
  assert.ok(spread.rms<baseline.rms && spread.max>baseline.max);
}
