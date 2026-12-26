import test from "node:test";
import assert from "node:assert/strict";
import { runScript } from "../src/dsl/sandbox.ts";
import { addObject, createWorld, placeInstance } from "../src/core/model.ts";
import { pickRegion, renderWorld } from "../src/core/render.ts";
import type { SemanticPart } from "../src/core/semantic.ts";
import {
  cameraMetresToWorld,
  describeSelectionForContext,
  findSelection,
  hitsFromPicks,
  picksForSelection,
  resolveSelection,
  type PickCameraMetres,
  type SelectionGroup,
} from "../src/agent/selection.ts";

function cube(name: string, density: number, color: string) {
  return runScript(
    `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "${color}"); return s;`,
    { name, density },
  );
}

/** 100 mm coarse cube at the origin + a 20 mm fine prop centred on top of it (mm world). */
function metricWorld() {
  const world = createWorld({ metersPerUnit: 0.001 });
  const room = cube("room", 20, "#ff0000"); // 50 mm/voxel -> 100 mm cube
  const prop = cube("prop", 100, "#0000ff"); // 10 mm/voxel -> 20 mm cube
  addObject(world, room);
  addObject(world, prop);
  placeInstance(world, { objectId: "room", at: [0, 0, 0], id: "room" });
  placeInstance(world, { objectId: "prop", at: [50, 50, 100], anchor: "ground-center", id: "prop" }); // origin [40,40,100]
  // top view: target [50,50,50] mm, 0.5 px/mm, 100×100 px
  const camera: PickCameraMetres = {
    yaw: 0,
    elevation: 90,
    centerMetres: [0.05, 0.05, 0.05],
    scalePxPerM: 500,
    width: 100,
    height: 100,
  };
  return { world, camera };
}

test("pickRegion: orthographic voxel picking in a mixed-density mm world", () => {
  const { world, camera } = metricWorld();
  const cam = cameraMetresToWorld(camera, 0.001);
  assert.deepEqual(cam.target, [50, 50, 50]);
  assert.ok(Math.abs(cam.scale - 0.5) < 1e-12);

  const center = pickRegion(world, cam, [49, 49, 49, 49], { step: 1 });
  assert.equal(center.length, 1);
  assert.equal(center[0].instanceId, "prop");
  assert.equal(center[0].objectId, "prop");
  assert.deepEqual(center[0].local, [0, 0, 1], "top face of the fine prop");
  assert.deepEqual(center[0].world, [45, 45, 115]);

  const coarse = pickRegion(world, cam, [30, 30, 30, 30], { step: 1 });
  assert.equal(coarse[0].instanceId, "room");
  assert.equal(coarse[0].local[2], 1);
  assert.equal(coarse[0].world[2], 75);

  assert.deepEqual(pickRegion(world, cam, [5, 5, 5, 5], { step: 1 }), []);
  // region over the whole 50×50 px cube: unique visible cells of both instances
  const area = pickRegion(world, cam, [25, 25, 74, 74]);
  const hits = hitsFromPicks(area);
  assert.deepEqual(
    hits.map((h) => [h.instanceId, h.voxelCount]),
    [
      ["prop", 4],
      ["room", 4],
    ],
  );
  // zRange in world units (mm): only keep the coarse cube's top layer (world z 50..100)
  const clipped = pickRegion(world, cam, [25, 25, 74, 74], { zRange: [0, 80] });
  assert.equal(clipped.every((p) => p.instanceId === "room"), true);
});

test("resolveSelection: pin, area, instances, object and validation", () => {
  const { world, camera } = metricWorld();

  // pin
  const pin = resolveSelection(world, { kind: "pin", camera, pixel: [49, 49] }, 1, 7);
  assert.equal(pin.id, "sel-1");
  assert.equal(pin.kind, "pin");
  assert.equal(pin.label, "pin 1");
  assert.equal(pin.color, "#e6c07a");
  assert.equal(pin.revision, 7);
  assert.equal(pin.pin!.instanceId, "prop");
  assert.deepEqual(pin.pin!.localVoxel, [0, 0, 1]);
  assert.ok(Math.abs(pin.pin!.worldMetres[0] - 0.045) < 1e-9);
  assert.ok(Math.abs(pin.pin!.worldMetres[2] - 0.115) < 1e-9);
  assert.deepEqual(pin.snappedParts, [], "snapped-ready model");

  // area
  const area = resolveSelection(world, { kind: "area", camera, rect: [25, 25, 74, 74] }, 2, 7);
  assert.equal(area.label, "area 2");
  assert.equal(area.color, "#7fb7c9");
  assert.equal(area.hits!.length, 2);
  assert.match(area.summary, /^Area · /);
  assert.ok(area.boundsMetres);
  assert.ok(Math.abs(area.boundsMetres!.min[0] - 0) < 1e-9);
  assert.ok(Math.abs(area.boundsMetres!.max[0] - 0.1) < 1e-9);
  assert.ok(Math.abs(area.boundsMetres!.min[2] - 0.05) < 1e-9);
  assert.ok(Math.abs(area.boundsMetres!.max[2] - 0.12) < 1e-9);
  const pickedAgain = picksForSelection(world, area);
  assert.equal(pickedAgain.length, 8);

  // area with zRange (metres) keeps only the coarse cube
  const areaClipped = resolveSelection(world, { kind: "area", camera, rect: [25, 25, 74, 74], zRange: [0, 0.08] }, 3, 7);
  assert.deepEqual(areaClipped.hits!.map((h) => h.instanceId), ["room"]);

  // instances + object
  const inst = resolveSelection(world, { kind: "instances", instanceIds: ["prop", "room"] }, 4, 7);
  assert.equal(inst.label, "prop +1");
  assert.equal(inst.summary, "Instances: prop, room");
  const singleInst = resolveSelection(world, { kind: "instances", instanceIds: ["prop"] }, 6, 7);
  assert.equal(singleInst.label, "prop", "single instance selection is labelled with the instance name");
  const obj = resolveSelection(world, { kind: "object", objectIds: ["room"] }, 5, 7);
  assert.equal(obj.label, "room");
  assert.ok(Math.abs(inst.boundsMetres!.max[2] - 0.12) < 1e-9);
  assert.equal(obj.summary, "Objects: room");
  assert.equal(obj.boundsMetres, undefined);

  // findSelection by id, label, number
  const groups: SelectionGroup[] = [pin, area, inst, obj];
  assert.equal(findSelection(groups, "sel-2")!.id, "sel-2");
  assert.equal(findSelection(groups, "area 2")!.id, "sel-2");
  assert.equal(findSelection(groups, "4")!.id, "sel-4");
  assert.equal(findSelection(groups, "nope"), undefined);

  const text = describeSelectionForContext(area);
  assert.match(text, /sel-2 · label "area 2" · area/);
  assert.match(text, /instance "prop".*local bounds/);

  // validation errors
  assert.throws(() => resolveSelection(world, { kind: "pin", camera, pixel: [5, 5] }, 1, 7), /No opaque voxel/);
  assert.throws(() => resolveSelection(world, { kind: "area", camera, rect: [5, 5, 5, 5] }, 1, 7), /too small/);
  assert.throws(() => resolveSelection(world, { kind: "instances", instanceIds: ["nope"] }, 1, 7), /does not exist/);
  assert.throws(() => resolveSelection(world, { kind: "object", objectIds: ["nope"] }, 1, 7), /does not exist/);
  assert.throws(() => resolveSelection(world, { kind: "area", camera: { ...camera, scalePxPerM: 0 }, rect: [25, 25, 74, 74] }, 1, 7), /scale/);
  assert.throws(() => resolveSelection(world, { kind: "wat" }, 1, 7), /selection kind/);
});

test("pick camera matches the canonical ortho renderer", () => {
  const { world } = metricWorld();
  // Render the world from an explicit camera, then pick through the same camera
  // parameters returned in render metadata.
  const img = renderWorld(world, { camera: { preset: "iso" }, size: [200, 150], exactFit: true });
  const meta = img.meta;
  assert.ok(meta.opaquePixels > 0);
  const mpu = 0.001;
  const camera: PickCameraMetres = {
    yaw: meta.yaw,
    elevation: meta.elevation,
    centerMetres: [meta.target[0] * mpu, meta.target[1] * mpu, meta.target[2] * mpu],
    scalePxPerM: meta.scale / mpu,
    width: img.width,
    height: img.height,
  };
  // Find an opaque pixel in the rendered image and pick at it.
  let opaquePixel: [number, number] | null = null;
  for (let y = 0; y < img.height && !opaquePixel; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.pixels[y * img.width + x] !== 0) {
        opaquePixel = [x, y];
        break;
      }
    }
  }
  assert.ok(opaquePixel);
  const picks = pickRegion(world, cameraMetresToWorld(camera, mpu), [
    opaquePixel![0],
    opaquePixel![1],
    opaquePixel![0],
    opaquePixel![1],
  ]);
  assert.equal(picks.length, 1);
  assert.ok(picks[0].instanceId === "room" || picks[0].instanceId === "prop");
});

test("semantic parts: snapping (door over room), part selection and context", () => {
  const world = createWorld({ metersPerUnit: 0.001 });
  const roomBase = cube("room", 20, "#ff0000");
  const roomParts: SemanticPart[] = [
    { id: "room:main", kind: "room", label: "Main room", boxes: [[0, 0, 0, 1, 1, 1]], source: "agent" },
    { id: "hatch:top", kind: "door", label: "Top hatch", parentId: "room:main", boxes: [[0, 0, 1, 1, 1, 1]], source: "agent" },
  ];
  const room = { ...roomBase, parts: roomParts };
  const prop = cube("prop", 100, "#0000ff");
  addObject(world, room);
  addObject(world, prop);
  placeInstance(world, { objectId: "room", at: [0, 0, 0], id: "room" });
  placeInstance(world, { objectId: "prop", at: [50, 50, 100], anchor: "ground-center", id: "prop" });
  const camera: PickCameraMetres = {
    yaw: 0,
    elevation: 90,
    centerMetres: [0.05, 0.05, 0.05],
    scalePxPerM: 500,
    width: 100,
    height: 100,
  };

  // pin on the coarse cube's top cell: snapped to the smallest containing part (hatch, not room)
  const pin = resolveSelection(world, { kind: "pin", camera, pixel: [30, 30] }, 1, 3);
  assert.equal(pin.snappedParts!.length, 1);
  assert.equal(pin.snappedParts![0].partId, "hatch:top");
  assert.equal(pin.snappedParts![0].kind, "door");
  assert.equal(pin.snappedParts![0].instanceId, "room");
  assert.match(pin.summary, /semantic: door "Top hatch" \(hatch:top\) on room/);
  assert.match(describeSelectionForContext(pin), /semantic: door "Top hatch"/);

  // pin on the fine prop (no annotations) has no snap
  const propPin = resolveSelection(world, { kind: "pin", camera, pixel: [49, 49] }, 2, 3);
  assert.deepEqual(propPin.snappedParts, []);

  // area around one top cell (excluding the overlapping fine prop) snaps as well
  const area = resolveSelection(world, { kind: "area", camera, rect: [25, 25, 44, 44] }, 3, 3);
  assert.equal(area.snappedParts![0].partId, "hatch:top");

  // area covering the coarse cube AND the unannotated prop: hatch covers 4/8 picks = 50% < 60% → no snap
  const mixed = resolveSelection(world, { kind: "area", camera, rect: [25, 25, 74, 74] }, 4, 3);
  assert.deepEqual(mixed.snappedParts, []);

  // explicit semantic part selection
  const partSel = resolveSelection(world, { kind: "part", objectId: "room", partId: "hatch:top" }, 5, 3);
  assert.equal(partSel.kind, "part");
  assert.equal(partSel.label, "Top hatch");
  assert.deepEqual(partSel.snappedParts!.map((p) => p.partId), ["hatch:top"]);
  assert.ok(partSel.boundsMetres);
  assert.ok(Math.abs(partSel.boundsMetres!.min[2] - 0.05) < 1e-9);
  assert.ok(Math.abs(partSel.boundsMetres!.max[2] - 0.1) < 1e-9);
  assert.ok(Math.abs(partSel.boundsMetres!.max[0] - 0.1) < 1e-9);
  assert.match(partSel.summary, /^Part · door "Top hatch" \(hatch:top\) on room/);
  assert.match(describeSelectionForContext(partSel), /semantic: door "Top hatch"/);

  assert.throws(
    () => resolveSelection(world, { kind: "part", objectId: "prop", partId: "x" }, 1, 3),
    /semantic part "x" not found/,
  );
  assert.throws(
    () => resolveSelection(world, { kind: "part", objectId: "nope", partId: "x" }, 1, 3),
    /does not exist/,
  );
});

test("semantic parts are instance-scoped when selected on one placement", () => {
  const world = createWorld({ metersPerUnit: 0.001 });
  const roomBase = cube("room", 20, "#ff0000");
  const roomParts: SemanticPart[] = [
    { id: "room:main", kind: "room", label: "Main room", boxes: [[0, 0, 0, 1, 1, 1]], source: "agent" },
    { id: "hatch:top", kind: "door", label: "Top hatch", parentId: "room:main", boxes: [[0, 0, 1, 1, 1, 1]], source: "agent" },
  ];
  const room = { ...roomBase, parts: roomParts };
  const other = cube("other", 20, "#00ff00");
  addObject(world, room);
  addObject(world, other);
  placeInstance(world, { objectId: "room", at: [0, 0, 0], id: "room#1" });
  placeInstance(world, { objectId: "room", at: [200, 0, 0], id: "room#2" });
  placeInstance(world, { objectId: "other", at: [0, 200, 0], id: "other#1" });

  // selecting the hatch on room#2 bounds only that placement
  const one = resolveSelection(world, { kind: "part", objectId: "room", partId: "hatch:top", instanceId: "room#2" }, 1, 3);
  assert.ok(one.boundsMetres);
  assert.ok(Math.abs(one.boundsMetres!.min[0] - 0.2) < 1e-9);
  assert.ok(Math.abs(one.boundsMetres!.max[0] - 0.3) < 1e-9);
  assert.ok(Math.abs(one.boundsMetres!.min[2] - 0.05) < 1e-9);
  assert.equal(one.snappedParts![0].instanceId, "room#2");
  assert.match(one.summary, /on room \(instance room#2\)/);
  assert.match(describeSelectionForContext(one), /on room\/room#2/);
  assert.deepEqual((one.raw as { instanceId?: string }).instanceId, "room#2");

  // without instanceId the part spans all placements of the object
  const all = resolveSelection(world, { kind: "part", objectId: "room", partId: "hatch:top" }, 2, 3);
  assert.ok(Math.abs(all.boundsMetres!.min[0] - 0) < 1e-9);
  assert.ok(Math.abs(all.boundsMetres!.max[0] - 0.3) < 1e-9);
  assert.equal(all.snappedParts![0].instanceId, undefined);
  assert.match(all.summary, /on room ·/);

  // snapping a pin on room#2 records the instance in the snapped part ref
  const camera2: PickCameraMetres = {
    yaw: 0,
    elevation: 90,
    centerMetres: [0.225, 0.025, 0.05],
    scalePxPerM: 500,
    width: 100,
    height: 100,
  };
  const pin2 = resolveSelection(world, { kind: "pin", camera: camera2, pixel: [49, 49] }, 3, 3);
  assert.equal(pin2.snappedParts![0].partId, "hatch:top");
  assert.equal(pin2.snappedParts![0].instanceId, "room#2");
  assert.match(describeSelectionForContext(pin2), /on room\/room#2/);

  assert.throws(
    () => resolveSelection(world, { kind: "part", objectId: "room", partId: "hatch:top", instanceId: "nope" }, 1, 3),
    /instance "nope" does not exist/,
  );
  assert.throws(
    () => resolveSelection(world, { kind: "part", objectId: "room", partId: "hatch:top", instanceId: "other#1" }, 1, 3),
    /not a placement of object "room"/,
  );
});

test("visible geometry stays selected through clipping and selection replay", () => {
  const { world, camera } = metricWorld();
  const clipped = { ...camera, clipMetres: [0, 0.1] };
  const pin = resolveSelection(world, { kind: "pin", camera: clipped, pixel: [49, 49] }, 1, 1);
  assert.equal(pin.pin?.instanceId, "room");
  assert.equal(picksForSelection(world, pin)[0].instanceId, "room");
  const area = resolveSelection(world, { kind: "area", camera: clipped, rect: [46, 46, 53, 53] }, 2, 1);
  assert.deepEqual(area.hits?.map(h => h.instanceId), ["room"]);
  assert.ok(picksForSelection(world, area).every(p => p.instanceId === "room"));
  assert.throws(() => resolveSelection(world, { kind: "area", camera: clipped, rect: [46, 46, 53, 53], zRange: [0.1, 1] }, 1, 1), /No opaque/);
});

test("kilometre-scale auto-fit preserves the same extent across resolutions", () => {
  const { world } = metricWorld();
  placeInstance(world, { id: "far", objectId: "room", at: [1200000, 0, 0] });
  const a = renderWorld(world, { size: [400, 300], exactFit: true, camera: "top" });
  const b = renderWorld(world, { size: [800, 600], exactFit: true, camera: "top" });
  assert.equal(a.meta.scale * 2, b.meta.scale);
  assert.ok(a.meta.scale * 1200000 <= 360);
});
