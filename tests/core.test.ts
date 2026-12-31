import { reviewCamera } from "../src/agent/review-camera.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mix, parseColor, ramp, shade, toHex } from "../src/core/color.ts";
import {
  instanceAABB,
  instanceScale,
  localToWorldOffset,
  placeInstance,
  createWorld,
  addObject,
  worldToLocalPoint,
  worldToLocalVector,
  type Yaw,
} from "../src/core/model.ts";
import { renderObject, renderWorld } from "../src/core/render.ts";
import { composeSheet, encodePng, makeImage } from "../src/core/png.ts";
import { runScript, ScriptError, DSL_VERSION } from "../src/dsl/sandbox.ts";

function obj(script: string, name = "test"): ReturnType<typeof runScript> {
  return runScript(script, { name });
}

test("colour parsing and helpers", () => {
  assert.equal(toHex(parseColor("#abc")), "#aabbcc");
  assert.equal(toHex(parseColor("#102030")), "#102030");
  assert.equal(parseColor("transparent"), 0);
  assert.equal(parseColor(null), 0);
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(shade("#808080", 1), "#ffffff");
  assert.equal(shade("#808080", -1), "#000000");
  assert.equal(ramp(["#000000", "#ffffff"], 0.5), "#808080");
  assert.equal(ramp(["#000000", "#ff0000", "#ffffff"], 0.5), "#ff0000");
  assert.throws(() => parseColor("#ff000080"), /semi-transparent/);
  assert.throws(() => parseColor("red"), /invalid colour/);
});

test("builder trims to the opaque bounding box and keeps provenance", () => {
  const o = obj(`
    const s = stack({ w: 8, d: 8, h: 8 });
    s.box([2, 3, 4], [4, 5, 6], "#ff0000");
    return s;
  `, "box");
  assert.deepEqual([o.w, o.d, o.h], [3, 3, 3]);
  assert.equal(o.stats.voxels, 27);
  assert.equal(o.stats.colors, 1);
  assert.equal(o.dslVersion, DSL_VERSION);
  assert.equal(o.id, "box");
  assert.ok(o.script.includes("s.box"));
  assert.ok(o.hash.length === 16);
});

test("builder rejects negative coordinates and empty stacks", () => {
  assert.throws(
    () => obj(`const s = stack(); s.set(-1, 0, 0, "#fff"); return s;`),
    /coordinates must be >= 0/,
  );
  assert.throws(() => obj(`const s = stack(); return s;`), /stack is empty/);
});

test("shapes: box hollow, ellipsoid, cone, cylinder, stamp, mirror, polygon", () => {
  const o = obj(`
    const s = stack({ w: 16, d: 16, h: 16 });
    s.box([0,0,0],[2,2,2], "#111111", { hollow: true });
    return s;
  `, "hollow");
  assert.equal(o.stats.voxels, 26); // 27 minus centre voxel

  const e = obj(`
    const s = stack();
    s.ellipsoid([4, 4, 4], [2, 2, 2], "#222222");
    return s;
  `, "ellipsoid");
  assert.ok(e.w === 5 && e.d === 5 && e.h === 5);

  const c = obj(`
    const s = stack();
    s.cone([4, 4], { z0: 0, z1: 4, r0: 3, r1: 1, color: "#333333" });
    return s;
  `, "cone");
  assert.equal(c.h, 5);

  const cyl = obj(`
    const s = stack();
    s.cylinder([5, 5], { z0: 0, z1: 2, r: 2, color: "#444444" });
    return s;
  `, "cyl");
  assert.equal(cyl.h, 3);

  const st = obj(`
    const s = stack();
    s.stamp(0, 0, 0, [".#.", "###", ".#."], { "#": "#ff0000" });
    return s;
  `, "stamp");
  assert.deepEqual([st.w, st.d, st.h], [3, 3, 1]);
  assert.equal(st.stats.voxels, 5);

  const m = obj(`
    const s = stack();
    s.box([0, 0, 0], [0, 0, 0], "#ff0000");
    s.box([1, 1, 0], [1, 1, 0], "#0000ff");
    s.mirrorX();
    return s;
  `, "mirror");
  // Mirroring fills the empty reflected cells: 4 voxels across a 2×2 layer.
  assert.deepEqual([m.w, m.d, m.h], [2, 2, 1]);
  assert.equal(m.stats.voxels, 4);

  const p = obj(`
    const s = stack();
    s.polygon([[2, 1], [0, 5], [4, 5]], 0, "#abcdef");
    return s;
  `, "polygon");
  assert.ok(p.stats.voxels > 0);
});

test("stamp dedents template strings and rejects unknown characters", () => {
  const o = obj(`
    const s = stack();
    s.stamp(0, 0, 0, \`
      #.#
      .#.
    \`, { "#": "#ff00ff" });
    return s;
  `, "dedent");
  assert.deepEqual([o.w, o.d, o.h], [3, 2, 1]);
  assert.equal(o.stats.voxels, 3);
  assert.throws(
    () => obj(`const s = stack(); s.stamp(0,0,0,["X"], {}); return s;`),
    /no colour for character "X"/,
  );
});

test("rotation helpers agree in both directions", () => {
  const w = 3;
  const d = 5;
  const yaws: Yaw[] = [0, 90, 180, 270];
  for (const yaw of yaws) {
    for (const [x, y] of [[0.25, 0.75], [1.5, 2.5], [2.9, 4.1]]) {
      const [wx, wy] = localToWorldOffset(x, y, w, d, yaw);
      const [lx, ly] = worldToLocalPoint(wx, wy, w, d, yaw);
      assert.ok(Math.abs(lx - x) < 1e-9 && Math.abs(ly - y) < 1e-9, `yaw ${yaw}`);
    }
    // Direction vectors use the same rotation linear part.
    const [dx, dy] = [0.3, -0.7];
    const [wx, wy] = localToWorldOffset(dx, dy, w, d, yaw);
    const [w0x, w0y] = localToWorldOffset(0, 0, w, d, yaw);
    const [ux, uy] = worldToLocalVector(wx - w0x, wy - w0y, yaw);
    assert.ok(Math.abs(ux - dx) < 1e-9 && Math.abs(uy - dy) < 1e-9, `dir yaw ${yaw}`);
  }
});

test("front view orientation and occlusion", () => {
  const o = obj(`
    const s = stack({ w: 2, d: 2, h: 2 });
    s.set(0, 0, 0, "#ff0000");
    s.set(1, 0, 0, "#00ff00");
    s.set(0, 1, 0, "#0000ff");
    s.set(0, 0, 1, "#ffff00");
    return s;
  `);
  const r = renderObject(o, {
    camera: { yaw: 0, elevation: 0, target: [1, 1, 1], scale: 10 },
    size: [40, 40],
  });
  const at = (x: number, y: number): number => r.pixels[y * r.width + x];
  assert.equal(toHex(at(14, 24)), "#0000ff", "blue is in front and hides red");
  assert.equal(toHex(at(24, 24)), "#00ff00", "+x is screen right");
  assert.equal(toHex(at(14, 14)), "#ffff00", "+z is screen up");
  assert.equal(at(4, 4), 0, "transparent background");
  assert.equal(r.meta.opaquePixels, 300);
});

test("top view has north up and east right", () => {
  const o = obj(`
    const s = stack({ w: 2, d: 2, h: 2 });
    s.set(0, 0, 0, "#ff0000");
    s.set(0, 0, 1, "#ffff00");
    s.set(0, 1, 0, "#0000ff");
    return s;
  `);
  const r = renderObject(o, { camera: { preset: "top", target: [1, 1, 1], scale: 10 }, size: [40, 40] });
  const at = (x: number, y: number): number => r.pixels[y * r.width + x];
  assert.equal(toHex(at(14, 14)), "#ffff00", "topmost voxel in the north-west cell");
  assert.equal(toHex(at(14, 24)), "#0000ff", "south cell is lower on screen");
  assert.equal(at(24, 24), 0, "east-south cell is empty");
});

test("instance placement, rotation and world rendering", () => {
  const w = createWorld();
  const bar = obj(`
    const s = stack({ w: 2, d: 1, h: 1 });
    s.set(0, 0, 0, "#ff0000");
    s.set(1, 0, 0, "#00ff00");
    return s;
  `, "bar");
  addObject(w, bar);
  const inst = placeInstance(w, { objectId: "bar", at: [0, 0, 0], yaw: 90, id: "bar-1" });
  assert.deepEqual(inst.origin, [0, 0, 0]);
  assert.deepEqual(instanceAABB(bar, inst), { min: [0, 0, 0], max: [1, 2, 1] });

  // After yaw 90: local x=0 (red) stays at world y=0, local x=1 (green) sits at world y=1.
  const r = renderWorld(w, { camera: { preset: "top", target: [0.5, 1, 0.5], scale: 10 }, size: [30, 40] });
  const at = (x: number, y: number): number => r.pixels[y * r.width + x];
  // Screen: x=0..1 -> px 10..19; y=0..1 is above target centre (py < 20), y=1..2 below.
  assert.equal(toHex(at(14, 14)), "#ff0000");
  assert.equal(toHex(at(14, 24)), "#00ff00");

  const w2 = createWorld();
  addObject(w2, bar);
  const grounded = placeInstance(w2, { objectId: "bar", at: [10, 20, 3], yaw: 0, anchor: "ground-center", id: "b" });
  assert.deepEqual(grounded.origin, [9, 20, 3]);
});

test("auto-fit framing produces a non-empty deterministic render", () => {
  const o = obj(`
    const s = stack({ w: 5, d: 5, h: 5 });
    s.box([1, 1, 0], [3, 3, 4], "#3366cc");
    return s;
  `, "tower");
  const a = renderObject(o, { camera: "iso", size: [96, 72] });
  const b = renderObject(o, { camera: "iso", size: [96, 72] });
  assert.deepEqual(a.pixels, b.pixels);
  assert.ok(a.meta.opaquePixels > 100);
  assert.ok(a.meta.scale >= 1 && Number.isInteger(a.meta.scale));
});

test("clip hides voxels outside the layer range", () => {
  const o = obj(`
    const s = stack({ w: 3, d: 3, h: 4 });
    s.box([1, 1, 0], [1, 1, 3], "#ffffff");
    return s;
  `, "pole");
  const full = renderObject(o, { camera: "front", size: [60, 60] });
  const cut = renderObject(o, { camera: "front", size: [60, 60], clip: [2, 4] });
  assert.ok(cut.meta.opaquePixels < full.meta.opaquePixels);
  assert.ok(cut.meta.opaquePixels > 0);
});

test("world render hides an instance behind another deterministically", () => {
  const w = createWorld();
  const cube = (name: string, color: string) =>
    obj(`const s = stack({ w: 2, d: 2, h: 2 }); s.box([0,0,0],[1,1,1], "${color}"); return s;`, name);
  addObject(w, cube("near", "#ff0000"));
  addObject(w, cube("far", "#0000ff"));
  placeInstance(w, { objectId: "near", at: [0, 2, 0], id: "near" });
  placeInstance(w, { objectId: "far", at: [0, 0, 0], id: "far" });
  // Front view (camera at +y): the nearer cube (larger y, red) hides the far one (blue).
  const r = renderWorld(w, { camera: { preset: "front", target: [1, 2, 1], scale: 10 }, size: [40, 40] });
  const colors = new Set<number>();
  for (const c of r.pixels) if (c !== 0) colors.add(c);
  assert.deepEqual([...colors].map(toHex), ["#ff0000"]);
});

test("sandbox: deterministic, seed-aware, and rejects ambient nondeterminism", () => {
  const source = `
    const s = stack();
    const rand = rng(SEED);
    for (let i = 0; i < 10; i++) {
      s.set(rand.int(0, 5), rand.int(0, 5), 0, i % 2 === 0 ? "#ff0000" : "#00ff00");
    }
    s.set(0, 0, 1, fbm2D(1.5, 2.5) > 0.5 ? "#ffffff" : "#000000");
    return s;
  `;
  const a = runScript(source, { name: "rng", seed: 42 });
  const b = runScript(source, { name: "rng", seed: 42 });
  const c = runScript(source, { name: "rng", seed: 43 });
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.voxels, b.voxels);
  assert.notDeepEqual(a.voxels, c.voxels);
});

test("sandbox: Math.random and Date are blocked", () => {
  assert.throws(
    () =>
      runScript(
        `const s = stack();\ns.set(0, 0, 0, "#fff");\nMath.random();\nreturn s;`,
        { name: "rand" },
      ),
    (err: unknown) => {
      assert.ok(err instanceof ScriptError);
      assert.match(err.message, /Math\.random\(\) is disabled/);
      assert.equal(err.line, 3);
      return true;
    },
  );
  assert.throws(
    () => runScript(`const s = stack();\nnew Date();\nreturn s;`, { name: "date" }),
    /Date is not a constructor|Date/,
  );
});

test("sandbox: errors, missing return, empty stack, time limit", () => {
  assert.throws(
    () => runScript(`const s = stack(); s.set(0, 0, 0, "#fff");`, { name: "noreturn" }),
    /must `return` the stack builder/,
  );
  assert.throws(
    () =>
      runScript(`const s = stack();\ns.set(0, 0, 0, "not-a-colour");\nreturn s;`, { name: "bad" }),
    (err: unknown) => {
      assert.ok(err instanceof ScriptError);
      assert.match(err.message, /invalid colour/);
      return true;
    },
  );
  assert.throws(
    () => runScript(`while (true) {}`, { name: "loop", timeoutMs: 100 }),
    /exceeded the 100 ms time limit/,
  );
  assert.throws(
    () => runScript(`return stack({ w: 2, d: 2, h: 2 });`, { name: "empty" }),
    /stack is empty/,
  );
  assert.throws(
    () => runScript(`const s = stack(); const x = 1 +; return s;`, { name: "syntax" }),
    /line 1/,
  );
});

test("mirror fills empty mirrored cells only and never overwrites", () => {
  const o = obj(`
    const s = stack();
    s.set(0, 0, 0, "#ff0000");
    s.set(1, 0, 0, "#00ff00");
    s.mirrorX();
    return s;
  `, "mirror-no-overwrite");
  assert.equal(o.stats.voxels, 2);
  assert.equal(toHex(o.voxels[0]), "#ff0000");
  assert.equal(toHex(o.voxels[1]), "#00ff00");
});

test("density is object metadata and DENSITY is exposed to scripts", () => {
  const dflt = obj(`const s = stack(); s.set(0, 0, 0, DENSITY > 30 ? "#ff0000" : "#0000ff"); return s;`, "dens-default");
  assert.equal(dflt.density, 20);
  assert.equal(toHex(dflt.voxels[0]), "#0000ff");
  const dense = runScript(
    `const s = stack(); s.set(0, 0, 0, DENSITY === 80 ? "#ff0000" : "#0000ff"); return s;`,
    { name: "dens-80", density: 80 },
  );
  assert.equal(dense.density, 80);
  assert.equal(toHex(dense.voxels[0]), "#ff0000");
  assert.throws(
    () => runScript(`return stack();`, { name: "dens-bad", density: 0 }),
    /density must be > 0/,
  );
});

test("metric world: mixed densities compose with per-instance scale", () => {
  const world = createWorld({ metersPerUnit: 0.001 }); // millimetre world
  const cube = (name: string, density: number, color: string) =>
    runScript(
      `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "${color}"); return s;`,
      { name, density },
    );
  const room = cube("room", 20, "#ff0000"); // 50 mm per voxel -> 100 mm cube
  const prop = cube("prop", 100, "#0000ff"); // 10 mm per voxel -> 20 mm cube
  assert.equal(instanceScale(room, world), 50);
  assert.equal(instanceScale(prop, world), 10);
  assert.equal(instanceScale(room, createWorld()), 1, "unitless worlds stay at scale 1");

  addObject(world, room);
  addObject(world, prop);
  const a = placeInstance(world, { objectId: "room", at: [0, 0, 0], id: "a" });
  const b = placeInstance(world, { objectId: "prop", at: [50, 50, 100], anchor: "ground-center", id: "b" });
  assert.deepEqual(a.origin, [0, 0, 0]);
  assert.deepEqual(b.origin, [40, 40, 100], "ground-center accounts for scaled extents (20 mm / 2)");
  assert.deepEqual(instanceAABB(room, a, 50), { min: [0, 0, 0], max: [100, 100, 100] });
  assert.deepEqual(instanceAABB(prop, b, 10), { min: [40, 40, 100], max: [60, 60, 120] });

  // Top view: the fine 20 mm prop rests on top of the coarse 100 mm room cube.
  const r = renderWorld(world, {
    camera: { preset: "top", target: [50, 50, 50], scale: 0.5 },
    size: [100, 100],
  });
  const at = (img: { pixels: Uint32Array; width: number }, x: number, y: number): number =>
    img.pixels[y * img.width + x];
  assert.equal(toHex(at(r, 49, 49)), "#0000ff", "fine prop visible on top");
  assert.equal(toHex(at(r, 30, 30)), "#ff0000", "coarse room around it");
  assert.equal(at(r, 5, 5), 0, "transparent background");
  assert.equal(r.meta.opaquePixels, 2500, "50×50 px room footprint");

  // Clip is in world units: cutting below the prop hides it, leaving the room.
  const clipped = renderWorld(world, {
    camera: { preset: "top", target: [50, 50, 50], scale: 0.5 },
    size: [100, 100],
    clip: [0, 100],
  });
  assert.equal(toHex(at(clipped, 49, 49)), "#ff0000", "clip in world units hides the prop");
});

test("PNG encoder and contact sheet produce valid structures", () => {
  const img = makeImage(4, 3, 0);
  img.pixels[0] = parseColor("#ff0000");
  img.pixels[1] = parseColor("#00ff00");
  const png = encodePng(img, parseColor("#123456"));
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.subarray(12, 16).toString("ascii"), "IHDR");
  assert.equal(png.readUInt32BE(16), 4);
  assert.equal(png.readUInt32BE(20), 3);
  assert.ok(png.includes(Buffer.from("IEND")));

  const sheet = composeSheet([img, img, img], { columns: 2, background: "#000000" });
  assert.equal(sheet.width, 8 * 2 + 2 * 4 + 8);
  assert.equal(sheet.height, 8 * 2 + 2 * 3 + 8);
  assert.equal(toHex(sheet.pixels[0]), "#000000");
});

test("review camera sees the changed face even when the last inspected side was blocked",()=>{
  const world=createWorld();
  addObject(world,obj('const s=stack({w:12,d:6,h:12});s.box([0,0,0],[11,5,11],"#999");return s;', "wall"));
  addObject(world,obj('const s=stack({w:4,d:1,h:4});s.box([0,0,0],[3,0,3],"#f00");return s;', "trim"));
  placeInstance(world,{objectId:"wall",at:[0,1,0],id:"wall"});
  const before=structuredClone(world);
  placeInstance(world,{objectId:"trim",at:[4,0,4],id:"trim"});
  const camera=reviewCamera(before,world,{min:[4,0,4],max:[8,1,8]},[{yaw:0,elevation:0}]);
  assert.equal(camera?.yaw,180);
});

test("orbit sees the actual underside and rejects elevations beyond the poles",()=>{
  const slab=obj('const s=stack({w:1,d:1,h:2});s.set(0,0,0,"#ff0000");s.set(0,0,1,"#0000ff");return s;', "slab");
  for(const [elevation,expected] of [[-90,"#ff0000"],[-50,"#ff0000"],[90,"#0000ff"]] as const){
    const r=renderObject(slab,{camera:{elevation},size:[51,51]});
    assert.equal(toHex(r.pixels[25*51+25]),expected);
  }
  assert.throws(()=>renderObject(slab,{camera:{elevation:-91}}),/elevation/);
});
