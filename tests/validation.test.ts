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
