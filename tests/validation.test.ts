import { previewPlacement } from "../src/app/placements.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { addObject, createWorld, placeInstance } from "../src/core/model.ts";
import { validateScene } from "../src/core/validation.ts";
import { runScript } from "../src/dsl/sandbox.ts";
import { evaluateIncremental, evaluateValidation } from "../src/eval/validation.ts";

test("occupied intersections agree with exhaustive boxes and ignore face contact", () => {
  const { collisions, boxes, occupied } = evaluateValidation();
  assert.ok(collisions > 0 && boxes.falsePositives > 0);
  assert.deepEqual(occupied, { falsePositives: 0, falseNegatives: 0 });
  const line = evaluateIncremental();
  assert.ok(line.sameFindings);
  assert.equal(line.introduced, 1);
  assert.ok(line.partial.pairs < line.full.pairs / 100);
});

function checked(...args: Parameters<typeof validateScene>) {
  const result = validateScene(...args);
  assert.ok(result.complete);
  return result;
}

function table() {
  const w = createWorld({ metersPerUnit: 0.001 });
  addObject(w, runScript('const s=stack({w:4,d:2,h:1});s.box([0,0,0],[3,1,0],"#123456");return s;',
    { name: "slab", density: 2 }));
  addObject(w, runScript('const s=stack({w:1,d:1,h:1});s.box([0,0,0],[0,0,0],"#654321");return s;',
    { name: "piece", density: 10 }));
  placeInstance(w, { id: "lower", objectId: "slab", at: [-500,0,0], yaw: 90 });
  placeInstance(w, { id: "upper", objectId: "piece", at: [100,25,500] });
  return w;
}

test("support follows removed, moved and rebuilt platforms, including alternative supports", () => {
  const w = table();
  const next = table();
  next.instances.shift();
  const removed = checked(w, next, { support: true });
  assert.deepEqual(removed.issues, [{ status: "introduced", kind: "unsupported", ids: ["upper"] }]);
  assert.equal(checked(next, w, { support: true }).counts.resolved, 1);
  assert.equal(checked(w, next, { support: true, groundZ: 0.5 }).counts.introduced, 0);
  const replaced = table();
  replaced.objects.slab = { ...replaced.objects.slab, density: 4 };
  assert.equal(checked(w, replaced, { support: true }).counts.introduced, 1);
  placeInstance(next, { objectId: "slab", at: [0,0,0] });
  assert.equal(checked(w, next, { support: true }).counts.introduced, 0);
});

test("duplicate and box clearance are advisory, distinct from occupied intersections", () => {
  const w = table(), next = table();
  placeInstance(next, { id: "copy", objectId: "piece", at: [100,25,500] });
  assert.equal(checked(w,next).issues[0].kind, "duplicate");
  next.instances[2].origin[0] = 205;
  assert.equal(checked(w,next).counts.introduced, 0);
  const check = checked(w,next,{ clearance: 0.01 });
  assert.equal(check.issues[0].kind, "box_clearance");
  assert.ok(Math.abs(check.issues[0].gap! - 0.005) < 1e-10);
  next.instances[2].origin[0] = 199;
  const collision = checked(w,next).issues[0];
  assert.equal(collision.kind, "intersection");
  assert.ok(collision.point![0] > 0.199 && collision.point![0] < 0.2);
});

test("whole scene classifies untouched issues as existing and pages findings", () => {
  const w = table();
  for (let i = 0; i < 7; i++) placeInstance(w, { id: "copy"+i, objectId: "piece", at: [100,25,500] });
  const scene = checked(w, w, { scope: "scene" });
  assert.equal(scene.counts.existing, 28);
  assert.equal(scene.issues.length, 20);
  assert.equal(checked(w, w, { scope: "scene", offset: scene.nextOffset }).issues.length, 8);
  assert.equal(checked(w, w).issues.length, 0);
  const draft = structuredClone(w);
  placeInstance(draft, { id: "latest", objectId: "piece", at: [100,25,500] });
  const page = checked(w, draft, { scope: "scene" });
  assert.equal(page.counts.introduced, 8);
  assert.ok(page.issues.slice(0,8).every(issue => issue.status === "introduced"));
});

test("incomplete scans never report a clean result", () => {
  const w = table();
  for (let i = 0; i < 320; i++) placeInstance(w, { id: "copy"+i, objectId: "piece", at: [100,25,500] });
  const report = validateScene(w,w,{ scope: "scene", support: true });
  assert.equal(report.complete, false);
  assert.ok(!("counts" in report));
});

test("snap to an exposed shelf across densities, leave typed gaps and empty space alone", () => {
  const w = table();
  const move = (deltaMetres:number[], snapMetres=0)=>previewPlacement(w,
    {instanceId:"upper",action:"move",deltaMetres,snapMetres,slide:true});
  const gap = move([.05,0,.012]);
  assert.equal(gap.issues[0].kind,"unsupported");
  assert.ok(gap.patches[0].unsupported);
  assert.equal(gap.snapped,false);
  for (const z of [.012,-.015]) {
    const land = move([.05,0,z],.02);
    assert.ok(land.snapped);
    assert.deepEqual(land.deltaMetres,[.05,0,0]);
    assert.deepEqual(land.supports,["lower"]);
    assert.equal(land.patches.length,1);
    assert.deepEqual(land.patches[0].min,[.15,.025,.5]);
    assert.deepEqual(land.patches[0].max,[.25,.125,.5]);
    assert.deepEqual(land.issues,[]);
  }
  assert.equal(move([.05,0,.031],1).snapped,false);
  assert.equal(move([.4,0,.01],.02).snapped,false); // edge only
  assert.deepEqual(move([0,0,.01],.02).deltaMetres,[0,0,0]);
  assert.deepEqual(w.instances[1].origin,[100,25,500]);
});

test("lateral alignment needs occupied opposing faces and a safe final pose", () => {
  const w = table();
  placeInstance(w,{id:"stop",objectId:"piece",at:[300,25,500]});
  const slide = (x:number, slide=true)=>previewPlacement(w,
    {instanceId:"upper",action:"move",deltaMetres:[x,0,0],slide,snapMetres:.02});
  assert.equal(slide(.09,false).snapped,false);
  for (const x of [.09,.11]) {
    const p = slide(x);
    assert.equal(p.snapped,true);
    assert.deepEqual(p.deltaMetres,[.1,0,0]);
    assert.deepEqual(p.touches,["stop"]);
    assert.equal(p.patches.filter(r=>r.axis===0).length,1);
  }
  w.groups = [{kind:"region",id:"zone",label:"Zone",keepClear:true,bounds:{min:[.295,0,.5],max:[.31,.2,.6]}}];
  assert.equal(slide(.09).snapped,false);
  assert.equal(slide(.09).issues.length,0);
  assert.equal(slide(.11).issues.find(i=>i.kind==="intersection")!.other,"stop");
});

test("only feet are marked on an interior floor, gaps in that floor stay empty", () => {
  const w = createWorld({metersPerUnit:.001});
  addObject(w,runScript('const s=stack({w:5,d:1,h:3});s.box([0,0,0],[1,0,0],"#123456");s.box([0,0,1],[0,0,2],"#123456");return s;', {name:"shell",density:10}));
  addObject(w,runScript('const s=stack({w:3,d:1,h:2});s.box([0,0,0],[0,0,1],"#123456");s.box([2,0,0],[2,0,1],"#123456");s.box([1,0,1],[1,0,1],"#123456");return s;', {name:"seat",density:10}));
  placeInstance(w,{id:"room",objectId:"shell",at:[0,0,0]});
  placeInstance(w,{id:"chair",objectId:"seat",at:[600,0,0],yaw:180});
  const move = (x:number)=>previewPlacement(w,{instanceId:"chair",action:"move",deltaMetres:[x,0,.11],snapMetres:.02});
  const supported = move(-.5);
  assert.deepEqual(supported.supports,["room"]);
  assert.deepEqual(supported.touches,["room"]);
  const feet = supported.patches.filter(p=>p.axis===2);
  assert.equal(feet.length,1);
  assert.deepEqual(feet[0].max,[.2,.1,.1]);
  const gap = move(-.4);
  assert.equal(gap.snapped,false);
  assert.equal(gap.patches.filter(p=>p.unsupported).length,2);
});

test("target scope ignores unrelated edits, catches neighbours and protected volumes on either side",()=>{
  const base=table(),draft=table();
  const volume={id:"protected",kind:"region" as const,label:"Clear",keepClear:true,
    bounds:{min:[0,0,.5] as [number,number,number],max:[1,1,1] as [number,number,number]}};
  draft.groups=[volume];
  placeInstance(draft,{id:"intruder",objectId:"piece",at:[150,25,500]});
  for (const id of ["far1","far2"]) placeInstance(draft,{id,objectId:"piece",at:[5000,0,500]});
  const options={scope:"targets" as const,instanceIds:["upper"]};
  const issues=checked(base,draft,options);
  assert.deepEqual(issues.issues.map(i=>i.kind).sort(),["intersection","keep_clear"]);
  assert.equal(issues.counts.introduced,2);
  assert.equal(checked(draft,base,options).counts.resolved,2);
  const removed=table();
  removed.instances.shift();
  const support=checked(base,removed,{scope:"targets",instanceIds:["lower"],support:true});
  assert.equal(support.issues[0].kind,"unsupported");
});
