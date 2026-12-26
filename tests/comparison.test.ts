import test from "node:test";
import assert from "node:assert/strict";
import { renderComparison } from "../src/app/viewport.ts";
import { createWorld, placeInstance, addObject } from "../src/core/model.ts";
import { red, green } from "../src/core/color.ts";
import { runScript } from "../src/dsl/sandbox.ts";

test("visible diff distinguishes the first addition, last removal and recolor without camera drift", () => {
  const empty = createWorld({metersPerUnit:0.001});
  function placed(color: string) {
    const world = createWorld({metersPerUnit:0.001});
    addObject(world, runScript(`const s=stack({w:1,d:1,h:1});s.set(0,0,0,"${color}");return s;`, {name:"light",density:20}));
    placeInstance(world,{id:"bulb",objectId:"light",at:[0,0,0]});
    return world;
  }
  const grey = placed("#888888");
  const white = placed("#ffffff");
  const a = renderComparison(grey,empty,{size:[80,60]});
  const b = renderComparison(empty,grey,{size:[80,60]});
  const c = renderComparison(white,grey,{size:[80,60]});
  const d = renderComparison(grey,grey,{size:[80,60]});
  assert.deepEqual(a.meta.target,b.meta.target);
  assert.equal(a.meta.scale,b.meta.scale);
  assert.equal(a.meta.opaquePixels,b.meta.opaquePixels);
  const i = a.pixels.findIndex(n => !!n);
  assert.ok(i >= 0);
  assert.ok(green(a.pixels[i]) > red(a.pixels[i]));
  assert.ok(red(b.pixels[i]) > green(b.pixels[i]));
  assert.notEqual(c.pixels[i],d.pixels[i]);
  assert.equal(red(d.pixels[i]),green(d.pixels[i]));
});
