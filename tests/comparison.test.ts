import test from "node:test";
import assert from "node:assert/strict";
import type { RenderOptions } from "../src/core/render.ts";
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
  const cameras: RenderOptions[] = [
    {size:[80,60]},
    {size:[80,60], perspective:{ eye:[25,200,25], yaw:0, pitch:0, fov:55 }},
  ];
  for (const options of cameras) {
    const a = renderComparison(grey,empty,options);
    const b = renderComparison(empty,grey,options);
    const c = renderComparison(white,grey,options);
    const d = renderComparison(grey,grey,options);
    assert.deepEqual(a.meta.perspective,b.meta.perspective);
    assert.deepEqual(a.meta.target,b.meta.target);
    assert.equal(a.meta.scale,b.meta.scale);
    assert.equal(a.meta.opaquePixels,b.meta.opaquePixels);
    const i = a.pixels.findIndex(n => !!n);
    assert.ok(i >= 0);
    assert.ok(green(a.pixels[i]) > red(a.pixels[i]));
    assert.ok(red(b.pixels[i]) > green(b.pixels[i]));
    assert.notEqual(c.pixels[i],d.pixels[i]);
    assert.equal(red(d.pixels[i]),green(d.pixels[i]));
  }
});
