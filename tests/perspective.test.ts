import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  DEFAULT_PERSPECTIVE_FOV,
  perspectiveBasis,
  perspectiveRayDirection,
  resolvePerspectiveCamera,
} from "../src/core/camera.ts";
import {
  WALK_PRESETS,
  bodyCollides,
  buildNavGrid,
  findWalkStart,
  moveWalk,
  navFloorHeight,
  navGroundHeight,
  navSolidAt,
  worldSolidAtMetres,
} from "../src/core/navigate.ts";
import { addObject, createWorld, placeInstance } from "../src/core/model.ts";
import { pickPerspective, pickRegion, renderWorld, type RenderOptions } from "../src/core/render.ts";
import { picksForSelection, resolveSelection, validateSelectionCameraMetres } from "../src/agent/selection.ts";
import { parseColor } from "../src/core/color.ts";
import { runScript } from "../src/dsl/sandbox.ts";

function dot(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function near(a: number, b: number, eps = 1e-6): void {
  assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
}

test("perspective camera: basis conventions, ray directions and validation", () => {
  const level = perspectiveBasis(0, 0);
  assert.deepEqual(level.forward.map((v) => Math.round(v * 1e6) / 1e6 + 0), [0, -1, 0]);
  assert.deepEqual(level.right.map((v) => v + 0), [1, 0, 0]);
  assert.deepEqual(level.up.map((v) => v + 0), [0, 0, 1]);
  const up = perspectiveBasis(0, 90);
  near(up.forward[2], 1);
  near(up.forward[0], 0);
  const left = perspectiveBasis(90, 0);
  near(left.forward[0], -1);
  assert.deepEqual(left.right.map((v) => Math.round(v * 1e6) / 1e6 + 0), [0, -1, 0]);

  // centre ray is the forward vector; top-centre ray makes fov/2 with forward
  const fov = 70;
  const centre = perspectiveRayDirection(level, fov, 4 / 3, 0, 0);
  near(dot(centre, level.forward), 1);
  const top = perspectiveRayDirection(level, fov, 4 / 3, 0, 1);
  near(dot(top, level.forward), Math.cos(((fov / 2) * Math.PI) / 180), 1e-9);
  near(dot(top, level.up), Math.sin(((fov / 2) * Math.PI) / 180), 1e-9);
  const right = perspectiveRayDirection(level, fov, 4 / 3, 1, 0);
  near(dot(right, level.right), Math.sin(Math.atan(Math.tan(((fov / 2) * Math.PI) / 180) * (4 / 3))), 1e-9);

  near(resolvePerspectiveCamera({ eye: [1, 2, 3], yaw: 45 }).fov, DEFAULT_PERSPECTIVE_FOV);
  assert.throws(() => resolvePerspectiveCamera({ eye: [1, 2, 3], yaw: 0, pitch: 91 }), /pitch/);
  assert.throws(() => resolvePerspectiveCamera({ eye: [1, 2, 3], yaw: 0, fov: 5 }), /fov/);
  assert.throws(() => resolvePerspectiveCamera({ eye: [1, 2, 3], yaw: 0, near: 2, far: 1 }), /far/);
});

function cubeWorld() {
  const world = createWorld({ metersPerUnit: 0.001 });
  const red = runScript(
    `const s = stack({ w: 10, d: 10, h: 10 }); s.box([0,0,0],[9,9,9], "#ff0000"); return s;`,
    { name: "red", id: "red", density: 10 },
  );
  const blue = runScript(
    `const s = stack({ w: 10, d: 10, h: 10 }); s.box([0,0,0],[9,9,9], "#0000ff"); return s;`,
    { name: "blue", id: "blue", density: 10 },
  );
  addObject(world, red);
  addObject(world, blue);
  placeInstance(world, { objectId: "red", at: [0, 0, 0], id: "red#1" });
  return world;
}

test("perspective render: eye/FOV rays, nearest hit, near clipping and metadata", () => {
  const world = cubeWorld();
  const mpu = 0.001;
  // 1 m cube at [0..1]^3; eye at x=.5, y=3, z=.5 looking north (yaw 0)
  const eyeM: [number, number, number] = [0.5, 3, 0.5];
  const eyeWorld: [number, number, number] = [eyeM[0] / mpu, eyeM[1] / mpu, eyeM[2] / mpu];
  const img = renderWorld(world, {
    perspective: { eye: eyeWorld, yaw: 0, pitch: 0, fov: 70, near: 0.02 / mpu, far: 50 / mpu },
    size: [100, 100],
  });
  assert.equal(img.meta.projection, "perspective");
  assert.deepEqual(img.meta.perspective?.eye, eyeWorld);
  assert.equal(img.meta.perspective?.fov, 70);
  const centre = img.pixels[50 * 100 + 50];
  assert.equal(centre, parseColor("#ff0000"));
  assert.ok(img.meta.opaquePixels > 400, `cube should cover a reasonable area (${img.meta.opaquePixels})`);
  assert.ok(img.meta.opaquePixels < 5000, "cube should not fill the frame");
  // corner ray misses
  assert.equal(img.pixels[0], 0);
  assert.equal(img.meta.yaw, 0);

  // A closer blue cube occludes the red one.
  placeInstance(world, { objectId: "blue", at: [0, 0, 0], id: "blue#1" });
  // move red to y=1..2 and put blue in front at y=2..3? place by origin shift: blue at y=1.5m, red stays 0..1
  const red2 = createWorld({ metersPerUnit: 0.001 });
  addObject(red2, runScript(`const s = stack({ w: 10, d: 10, h: 10 }); s.box([0,0,0],[9,9,9], "#ff0000"); return s;`, { name: "red", id: "red", density: 10 }));
  addObject(red2, runScript(`const s = stack({ w: 10, d: 10, h: 10 }); s.box([0,0,0],[9,9,9], "#0000ff"); return s;`, { name: "blue", id: "blue", density: 10 }));
  placeInstance(red2, { objectId: "red", at: [0, 0, 0], id: "red#1" });
  placeInstance(red2, { objectId: "blue", at: [0, 1500, 0], id: "blue#1" });
  const img2 = renderWorld(red2, {
    perspective: { eye: eyeWorld, yaw: 0, pitch: 0, fov: 70, near: 0.02 / mpu },
    size: [100, 100],
  });
  assert.equal(img2.pixels[50 * 100 + 50], parseColor("#0000ff"), "nearest object wins in perspective");

  // Near clipping: an eye close to the cube sees it when near is small, and
  // nothing when near clips past the whole cube.
  const closeEye: [number, number, number] = [0.5 / mpu, 1.25 / mpu, 0.5 / mpu];
  const closeView = renderWorld(world, {
    perspective: { eye: closeEye, yaw: 0, pitch: 0, fov: 70, near: 0.02 / mpu },
    size: [60, 60],
  });
  assert.ok(closeView.meta.opaquePixels > 0);
  const clipped = renderWorld(world, {
    perspective: { eye: closeEye, yaw: 0, pitch: 0, fov: 70, near: 1.5 / mpu },
    size: [60, 60],
  });
  assert.equal(clipped.meta.opaquePixels, 0, "near plane beyond the cube rejects it");
});

function walkWorld() {
  const world = createWorld({ metersPerUnit: 0.001 });
  const floor = runScript(
    `const s = stack({ w: 30, d: 30, h: 1 }); s.box([0,0,0],[29,29,0], "#888888"); return s;`,
    { name: "floor", id: "floor", density: 10 },
  );
  // wall along x=1.5..1.6 m, y=0..2.4 m, z=0.1..2.1 m (grid 1×24×20 half-decimetre? use density 10 -> .1m voxels)
  const wall = runScript(
    `const s = stack({ w: 1, d: 24, h: 20 }); s.box([0,0,0],[0,23,19], "#ccaa88"); return s;`,
    { name: "wall", id: "wall", density: 10 },
  );
  // table slab: 0.8×0.8×0.1 m at z=0.7..0.8 (x 0.6..1.4, y 0.6..1.4)
  const slab = runScript(
    `const s = stack({ w: 8, d: 8, h: 1 }); s.box([0,0,0],[7,7,0], "#996633"); return s;`,
    { name: "slab", id: "slab", density: 10 },
  );
  // low step: 0.4×0.4×0.2 m at x=2.2..2.6, y=0.2..0.6, z=0..0.2 (on floor? start floor at z 0..0.1, step should sit .1..0.3 -> object height 2 vox plus offset z .1 => model 2 vox high placed at z .1m)
  const step = runScript(
    `const s = stack({ w: 4, d: 4, h: 2 }); s.box([0,0,0],[3,3,1], "#5588cc"); return s;`,
    { name: "step", id: "step", density: 10 },
  );
  addObject(world, floor);
  addObject(world, wall);
  addObject(world, slab);
  addObject(world, step);
  placeInstance(world, { objectId: "floor", at: [0, 0, 0], id: "floor#1" });
  placeInstance(world, { objectId: "wall", at: [1500, 0, 100], id: "wall#1" });
  // slab origin at z=700mm -> occupies 0.7..0.8m
  placeInstance(world, { objectId: "slab", at: [600, 600, 700], id: "slab#1" });
  placeInstance(world, { objectId: "step", at: [2200, 200, 100], id: "step#1" });
  return world;
}

test("navigation grid: occupancy, floor height and world queries in a metric apartment-like scene", () => {
  const world = walkWorld();
  assert.equal(worldSolidAtMetres(world, 0.5, 0.5, 0.05), true);
  assert.equal(worldSolidAtMetres(world, 0.5, 0.5, 0.5), false);
  assert.equal(worldSolidAtMetres(world, 1.55, 0.5, 1.0), true);
  assert.equal(worldSolidAtMetres(world, 1.0, 1.0, 0.75), true);
  const grid = buildNavGrid(world, { cellMetres: 0.1, paddingMetres: 0.5 });
  assert.equal(grid.cellMetres, 0.1);
  assert.ok(grid.dims[0] > 30 && grid.dims[1] > 30);
  assert.equal(navSolidAt(grid, 0.5, 0.5, 0.05), true);
  assert.equal(navSolidAt(grid, 0.5, 0.5, 0.5), false);
  assert.equal(navSolidAt(grid, 1.55, 0.5, 1.0), true, "wall is occupied");
  assert.equal(navSolidAt(grid, 1.0, 1.0, 0.75), true, "table slab occupied");
  near(navFloorHeight(grid, 0.5, 0.5, 0.35)!, 0.1);
  near(navFloorHeight(grid, 1.0, 1.0, 1.0)!, 0.8);
  near(navFloorHeight(grid, 0.5, 0.5, 0.35)!, 0.1);
  assert.equal(navFloorHeight(grid, -5, 0.5, 0.35), null, "outside grid has no floor");
  assert.throws(() => buildNavGrid(createWorld({ metersPerUnit: 0.001 })), /no placed instances/);
  assert.throws(() => buildNavGrid({ palette: [], objects: {}, instances: [] }), /metric world/);
});

test("walk navigation: body collision, low eye heights, wall sliding, step-up and start search", () => {
  const world = walkWorld();
  const grid = buildNavGrid(world, { cellMetres: 0.1, paddingMetres: 0.5 });
  const adult = WALK_PRESETS.find((p) => p.id === "adult")!;
  const child = WALK_PRESETS.find((p) => p.id === "child")!;
  const cat = WALK_PRESETS.find((p) => p.id === "cat")!;
  const lie = WALK_PRESETS.find((p) => p.id === "lie")!;
  assert.deepEqual(
    [adult.eyeHeightM, child.eyeHeightM, cat.eyeHeightM, lie.eyeHeightM],
    [1.65, 1.1, 0.28, 0.22],
  );

  // wall at x=1.5..1.6, y=0..2.4 blocks an adult at floor level
  assert.equal(bodyCollides(grid, 1.35, 0.5, 0.1, adult), true);
  assert.equal(bodyCollides(grid, 0.3, 0.5, 0.1, adult), false);
  // table slab at z=0.7..0.8: adult body hits it; cat/lie/child? child height 1.2 hits; cat/lie pass under
  assert.equal(bodyCollides(grid, 1.0, 1.0, 0.1, adult), true);
  assert.equal(bodyCollides(grid, 1.0, 1.0, 0.1, child), true);
  assert.equal(bodyCollides(grid, 1.0, 1.0, 0.1, cat), false);
  assert.equal(bodyCollides(grid, 1.0, 1.0, 0.1, lie), false);

  // wall blocks x movement but slides along y (approaching from the open side)
  const pos = { x: 1.25, y: 2.2, footZ: 0.1 };
  const blocked = moveWalk(grid, pos, 0.4, 0, adult);
  assert.equal(blocked.moved, false);
  assert.equal(blocked.blocked, true);
  const slide = moveWalk(grid, pos, 0.4, -0.4, adult);
  assert.equal(slide.moved, true);
  assert.equal(slide.blocked, true);
  near(slide.x, 1.25);
  near(slide.y, 1.8);

  // floor following stays on floor and climbs a 0.2 m step (within step height 0.25)
  const beforeStep = { x: 2.0, y: 0.4, footZ: 0.1 };
  const onStep = moveWalk(grid, beforeStep, 0.4, 0, adult);
  assert.equal(onStep.moved, true);
  assert.equal(onStep.blocked, false);
  assert.ok(onStep.footZ > 0.25 && onStep.footZ <= 0.35, `stepped up to footZ=${onStep.footZ}`);

  // start search near the middle finds a free floor cell and eye height
  const start = findWalkStart(grid, { x: 0.3, y: 0.3 }, adult);
  assert.ok(start);
  assert.ok(start!.footZ >= 0.1 && start!.footZ <= 0.2);
  assert.ok(Math.abs(start!.eyeZ - (start!.footZ + 1.65)) < 1e-9);
  // preferring the table centre still starts on the ground floor nearby, not on the tabletop
  const nearTable = findWalkStart(grid, { x: 1.0, y: 1.0 }, adult);
  assert.ok(nearTable);
  assert.ok(nearTable!.footZ <= 0.2, `start near table should be on the floor, got footZ=${nearTable!.footZ}`);
  // prefer inside the wall: finds a nearby free spot instead
  const nearWall = findWalkStart(grid, { x: 1.55, y: 0.5 }, adult);
  assert.ok(nearWall);
  assert.ok(!bodyCollides(grid, nearWall!.x, nearWall!.y, nearWall!.footZ, adult));
});

test("perspective picking and selection cameras: pin/area picks match the rendered view", () => {
  const world = cubeWorld();
  const mpu = 0.001;
  const camera = {
    eye: [0.5 / mpu, 3 / mpu, 0.5 / mpu] as [number, number, number],
    yaw: 0,
    pitch: 0,
    fov: 70,
    near: 0.03 / mpu,
    far: 50 / mpu,
    width: 100,
    height: 100,
  };
  const centre = pickPerspective(world, camera, [50, 50, 50, 50], { step: 1 });
  assert.equal(centre.length, 1);
  assert.equal(centre[0].instanceId, "red#1");
  assert.equal(centre[0].objectId, "red");
  const corner = pickPerspective(world, camera, [0, 0, 0, 0], { step: 1 });
  assert.deepEqual(corner, [], "corner ray misses the cube");
  const region = pickPerspective(world, camera, [35, 35, 65, 65], { step: 1 });
  assert.ok(region.length > 1, "area pick returns multiple visible voxels");
  assert.ok(region.every((p) => p.instanceId === "red#1"));

  // A nearer object occludes the red cube in perspective picking too.
  const world2 = cubeWorld();
  placeInstance(world2, { objectId: "blue", at: [0, 1500, 0], id: "blue#1" });
  const nearest = pickPerspective(world2, camera, [50, 50, 50, 50], { step: 1 });
  assert.equal(nearest[0].instanceId, "blue#1");

  // Selection seeds can carry perspective cameras and re-pick identically.
  const cameraM = { projection: "perspective" as const, eyeMetres: [0.5, 3, 0.5] as [number, number, number], yaw: 0, pitch: 0, fov: 70, width: 100, height: 100 };
  assert.equal((validateSelectionCameraMetres(cameraM) as { projection?: string }).projection, "perspective");
  const pin = resolveSelection(world, { kind: "pin", camera: cameraM, pixel: [50, 50] }, 1, 1);
  assert.equal(pin.kind, "pin");
  assert.equal(pin.pin!.instanceId, "red#1");
  assert.equal(pin.pin!.localVoxel.length, 3);
  assert.equal((pin.raw as { camera: { projection?: string } }).camera.projection, "perspective");
  const pinPicks = picksForSelection(world, pin);
  assert.equal(pinPicks.length, 1);
  assert.equal(pinPicks[0].instanceId, "red#1");

  const area = resolveSelection(world, { kind: "area", camera: cameraM, rect: [35, 35, 65, 65] }, 2, 1);
  assert.equal(area.kind, "area");
  assert.equal(area.hits![0].instanceId, "red#1");
  assert.ok(area.hits![0].voxelCount > 1);
  assert.equal((area.raw as { camera: { projection?: string } }).camera.projection, "perspective");
  assert.equal(picksForSelection(world, area).length, region.length);

  assert.throws(
    () => resolveSelection(world, { kind: "pin", camera: { projection: "perspective", eyeMetres: [0, 0, 0], yaw: 0, pitch: 95, fov: 70, width: 10, height: 10 }, pixel: [1, 1] }, 1, 1),
    /pitch/,
  );
  assert.throws(
    () => resolveSelection(world, { kind: "pin", camera: { projection: "perspective", eyeMetres: [0, 0, 0], yaw: 0, pitch: 0, fov: 5, width: 10, height: 10 }, pixel: [1, 1] }, 1, 1),
    /fov/,
  );
});

test("local walk windows cover thin rotated floors under a roof in a sparse city", () => {
  const world = createWorld({ metersPerUnit: 0.001 });
  const slab = runScript('const s=stack({w:160,d:120,h:1});s.box([0,0,0],[159,119,0],"#ff0000");return s;', {name:"slab", density:80});
  addObject(world, slab);
  for (const [id, x, z] of [["floor", -1000, 0], ["roof", -1000, 2500], ["distant", 1000000, 0]] as const) {
    placeInstance(world, { id, objectId: "slab", at: [x, 0, z], yaw: 90 });
  }
  assert.throws(() => buildNavGrid(world), /too large/);
  const local = buildNavGrid(world, { center: [0, 1, 2] });
  assert.equal(local.local, true);
  assert.ok(local.bits.length <= 1_000_000);
  assert.ok(navSolidAt(local, 0, 1, 0.005));
  assert.equal(navSolidAt(local, 0.6, 1, 0.005), false);
  assert.equal(navFloorHeight(local, 0, 1, 0.03), null);
  const start = findWalkStart(local, {x: 0, y: 1}, WALK_PRESETS[0]);
  assert.ok(start);
  near(start.footZ, 0.05);
  const next = buildNavGrid(world, { center: [1, 1, 2] });
  near(navFloorHeight(next, start.x, start.y, 0.25)!, start.footZ);
});

test("walk start finds the exposed top of thick ground, including unaligned bitset layers", () => {
  const grid = buildNavGrid(walkWorld(), { cellMetres: 0.05, paddingMetres: 0.5 });
  near(navGroundHeight(grid)!, 0.1);
  // Three cells per layer, two solid layers, one empty, then a ceiling.
  near(navGroundHeight({ min: [0,0,0], dims: [3,1,4], cellMetres: 0.5, bits: Uint8Array.of(63, 14) })!, 1);
});

test("tiled frames match the original renderer and picks agree across tile boundaries", () => {
  // Golden pixels from the pre-tiling renderer at 899406f. The odd dimensions
  // exercise partial tiles on the right and bottom edges.
  const world = walkWorld();
  const width = 109, height = 87;
  const cases: [RenderOptions, string][] = [
    [
      { camera: { yaw: 32, elevation: 42, scale: 0.023, target: [1400, 1700, 550] }, clip: [0, 1150] },
      "f143da045ba6d13db1166803b475814f92539e75e85cb4ce6fec14dd398b71eb",
    ],
    [
      { perspective: { eye: [500, 1980, 1200], yaw: -35, pitch: -18, fov: 76, near: 30, far: 5000 } },
      "78f8fe2a18eff585a33b31bc721243f4ed613e9850e6fe6fcc1b4dab54e33f27",
    ],
  ];
  for (const [options, expected] of cases) {
    const { pixels, meta } = renderWorld(world, { ...options, size: [width, height] });
    const bytes = Buffer.alloc(pixels.length * 4);
    pixels.forEach((value, i) => bytes.writeUInt32LE(value, i * 4));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected);
    for (const x of [0, 15, 16, 31, 32, 63, 64, 95, 96, 108]) {
      for (const y of [0, 15, 16, 31, 32, 47, 48, 63, 64, 86]) {
        const rect: [number, number, number, number] = [x, y, x, y];
        const picks = options.perspective
          ? pickPerspective(world, { ...options.perspective, width, height }, rect)
          : pickRegion(world, { ...meta, width, height }, rect, { zRange: options.clip });
        assert.equal(picks[0]?.color ?? 0, pixels[y * width + x], `pixel ${x},${y}`);
      }
    }
  }
});
