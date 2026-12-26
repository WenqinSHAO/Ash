import { addObject, createWorld, localToWorldOffset, makeObjectVersion, placeInstance,
  type AABB, type Instance, type World, YAW_VALUES } from "../core/model.ts";
import { validateScene } from "../core/validation.ts";
import type { Vec3 } from "../core/camera.ts";

// Reference implementation works in integer millimetres. Expand every solid
// voxel into its own box, rotate its centre, and compare the Cartesian product.
function expand(world: World, inst: Instance): AABB[] {
  const obj = world.objects[inst.objectId];
  const boxes = [];
  const step = 1000 / obj.density;
  for (let z = 0; z < obj.h; z++) for (let y = 0; y < obj.d; y++) for (let x = 0; x < obj.w; x++) {
    if (!obj.voxels[x + obj.w * (y + obj.d*z)]) continue;
    const [u,v] = localToWorldOffset(x+0.5,y+0.5,obj.w,obj.d,inst.yaw);
    const min = [u-0.5,v-0.5,z].map((n,i) => n*step + inst.origin[i]) as Vec3;
    boxes.push({ min, max: min.map(v => v + step) as Vec3 });
  }
  return boxes;
}

function envelope(boxes: AABB[]): AABB {
  return {
    min: [0,1,2].map(i => Math.min(...boxes.map(b => b.min[i]))) as Vec3,
    max: [0,1,2].map(i => Math.max(...boxes.map(b => b.max[i]))) as Vec3,
  };
}
function overlaps(a: AABB, b: AABB) {
  return a.min.every((v,i) => v < b.max[i] && b.min[i] < a.max[i]);
}

export function evaluateValidation(samples = 500) {
  let seed = 937;
  const rand = (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * limit);
  };
  const boxes = { falsePositives: 0, falseNegatives: 0 };
  const occupied = { falsePositives: 0, falseNegatives: 0 };
  let collisions = 0;
  for (let n = 0; n < samples; n++) {
    const world = createWorld({ metersPerUnit: 0.001 });
    for (const name of ["a", "b"]) {
      const voxels = Uint32Array.from({ length: 60 }, () => rand(8) === 0 ? 1 : 0);
      voxels[0] = voxels[59] = 1;
      const density = [5,10,20,40][rand(4)];
      addObject(world, makeObjectVersion({ name, w: 5, d: 4, h: 3, density,
        voxels, seed: 0, dslVersion: "fixture", script: "" }));
      placeInstance(world, { objectId: name, id: name, yaw: YAW_VALUES[rand(4)],
        at: [0,1,2].map(() => (rand(25)-12)*10) as Vec3 });
    }
    const [a,b] = world.instances.map(i => expand(world,i));
    const expected = a.some(x => b.some(y => overlaps(x,y)));
    if (expected) collisions++;
    const report = validateScene(world,world,{ scope: "scene" });
    if (!report.complete) throw new Error(report.reason);
    if (overlaps(envelope(a),envelope(b)) !== expected) boxes[expected ? "falseNegatives" : "falsePositives"]++;
    if ((report.counts.existing > 0) !== expected) occupied[expected ? "falseNegatives" : "falsePositives"]++;
  }
  return { samples, collisions, boxes, occupied };
}

// One moved instance in an otherwise unchanged line of touching placements.
export function evaluateIncremental(count = 1000) {
  const world = createWorld({ metersPerUnit: 0.001 });
  addObject(world, makeObjectVersion({ name: "unit", w: 1, d: 1, h: 1, density: 1,
    voxels: Uint32Array.of(1), seed: 0, script: "", dslVersion: "fixture" }));
  for (let i = 0; i < count; i++) placeInstance(world, { objectId: "unit", at: [i*1000,0,0] });
  const instances = world.instances.slice();
  instances[0] = { ...instances[0], origin: [100,0,0] };
  const draft = { ...world, instances };
  const partial = validateScene(world, draft);
  const full = validateScene(world, draft, { scope: "scene" });
  if (!partial.complete || !full.complete) throw new Error("Incomplete comparison");
  return { count, full: full.work, partial: partial.work, introduced: partial.counts.introduced,
    sameFindings: JSON.stringify(partial.issues) === JSON.stringify(full.issues) };
}
