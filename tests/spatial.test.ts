import test from "node:test";
import assert from "node:assert/strict";
import { addObject, createWorld, placeInstance } from "../src/core/model.ts";
import { measure, probe } from "../src/core/spatial.ts";
import { runScript } from "../src/dsl/sandbox.ts";

function scene() {
  const world = createWorld({ metersPerUnit: 0.001 });
  addObject(world, runScript(`
    const s = stack({w:3,d:2,h:1});
    s.box([0,0,0],[0,0,0],"#ff0000");
    s.box([2,1,0],[2,1,0],"#0000ff");
    return s;`, { name: "pair", density: 2 }));
  // The occupied cells in metres are x=[0.5,1) y=[0,0.5) and x=[0,0.5) y=[1,1.5).
  for (const [id, z] of [["far", -2000], ["near", 0], ["tie", 0]] as const) {
    placeInstance(world, { id, objectId: "pair", at: [0,0,z], yaw: 90 });
  }
  return world;
}

test("measure distinguishes point distance, rotated box size and axis gaps", () => {
  const world = scene();
  const single = measure(world, "near");
  assert.ok("size" in single);
  assert.deepEqual(single.size, [1,1.5,0.5]);
  assert.equal(measure(world, "near", "far").distance, 1.5);
  assert.equal(measure(world, [0,0,0], [3,0,4]).distance, 5);
  assert.equal(measure(world, "near", [4,5.5,0]).distance, 5);
  assert.deepEqual(measure(world, "near", "tie").overlap, [1,1.5,0.5]);
  assert.throws(() => measure(world, "pair"), /Unknown instance/);
  assert.throws(() => measure(createWorld(), [0,0,0]), /metric/);
});

test("probe reports first occupied surface, exact range, normalized ray and local voxel", () => {
  const world = scene();
  const hit = probe(world, [0.25,1.25,2], [0,0,-10], 1.5);
  assert.deepEqual(hit, {
    hit: true, instanceId: "near", objectId: "pair", localVoxel: [2,1,0],
    distance: 1.5, position: [0.25,1.25,0.5], normal: [0,0,1],
  });
  assert.equal(probe(world, [0.25,1.25,2], [0,0,-1], 1.49).hit, false);
  assert.equal(probe(world, [0.25,0.25,2], [0,0,-1], 10).hit, false);
  assert.equal(probe(world, [1,0.25,2], [0,0,-1], 10).hit, false);
  const angled = probe(world, [-0.5,0.25,0.25], [8,1,0], 2);
  assert.ok(angled.hit);
  assert.deepEqual(angled.localVoxel, [0,0,0]);
  assert.deepEqual(angled.normal, [-1,0,0]);
  assert.ok(Math.abs(angled.distance - Math.hypot(1,0.125)) < 1e-10);
  const inside = probe(world, [0.75,0.25,0.25], [1,0,0], 2);
  assert.ok(inside.hit);
  assert.equal(inside.distance, 0);
  assert.equal(inside.normal, null);
  assert.throws(() => probe(world, [0,0,0], [0,0,0], 1), /nonzero/);
  assert.throws(() => probe(world, [0,0,0], [1,0,0], Infinity), /maxDistance/);
});
