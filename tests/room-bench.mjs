// Fixed indoor views and outdoor control, using immutable snapshots.
// node tests/room-bench.mjs /tmp/ash-rooms
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { ProjectStore } from "../src/store/project.ts";
import { daylight, fixtures, switchFixtures } from "../src/core/fixtures.ts";
import { adjustEnvironment } from "../src/core/environment.ts";
import { rendererForSnapshot } from "../src/core/render.ts";
import { encodePng, composeSheet } from "../src/core/png.ts";
import { sceneLighting } from "../src/agent/lighting.ts";

const out = process.argv[2];
if (out) mkdirSync(out,{recursive:true});
const world = ProjectStore.readOnly("projects/appartment").loadWorldAtRevision(57);
const all = fixtures(world);
const night = adjustEnvironment(switchFixtures(daylight,all,true),{hour:22});
const direct = {...night,bounce:0,ceilings:false};
const render = rendererForSnapshot(world);
const pose = (eye,yaw,pitch,fov=70)=>({eye,yaw,pitch,fov,near:30,far:300000});
const living = pose([5660,1380,1380],211,-5);
for (const f of all.filter(f=>f.objectId.includes("pendant"))) {
  const {text} = sceneLighting(world,night,{action:"list",objectId:f.objectId});
  const row = JSON.parse(text).rows[0];
  console.log(f.objectId,row.source,row.escapeAtHalfMetre);
}
if (out) {
  const photos = [living,pose([6850,3000,1510],16,-18,57),
    pose([2175,4275,1490],268,1),pose([2260,3160,1280],307,7)];
  // Model-specific candidate based on the bedroom script. No saved rule.
  const bulb = sceneLighting(world,night,{action:"classify",rules:[
    {objectId:"pendant-lamp",boxes:[[8,8,0,10,10,4]]},
  ]}).preview;
  const bedroom = [direct,night,bulb].map(lighting=>render({size:[480,360],perspective:photos[3],lighting}));
  writeFileSync(out+"/bed.png",encodePng(composeSheet(bedroom,{columns:3})));
  for (const [file,views] of [["living",photos.slice(0,2)],["pendants",photos.slice(2)]]) {
    const sheet = views.flatMap(perspective=>[direct,night].map(lighting=>render({size:[480,360],perspective,lighting})));
    writeFileSync(out+"/"+file+".png",encodePng(composeSheet(sheet,{columns:2})));
  }
}
const city = ProjectStore.readOnly("projects/saint-louis").loadWorldAtRevision(10);
const street = pose([88000,202000,16500],7,-12);
const outside = switchFixtures(adjustEnvironment(daylight,{hour:22}),fixtures(city),true);
const view = rendererForSnapshot(city);
const cityOpts = {size:[480,360],perspective:street};
assert.deepEqual(view({...cityOpts,lighting:outside}).pixels,view({...cityOpts,
  lighting:{...outside,bounce:0,ceilings:false}}).pixels);
console.log("Outdoor lamp control matched");
for (const size of [[200,150],[480,360]]) {
  const tests = [direct,night].map(lighting=>({render:rendererForSnapshot(world),lighting,times:[],coverage:0}));
  for (let i=-3;i<16;i++) {
    for (const t of i%2 ? tests : [...tests].reverse()) {
      const start = performance.now();
      const frame = t.render({size,lighting:t.lighting,perspective:{...living,yaw:living.yaw+i-8}});
      encodePng(frame);
      if (i>=0) {
        t.times.push(performance.now()-start);
        t.coverage+=frame.meta.opaquePixels;
      }
    }
  }
  assert.equal(tests[0].coverage,tests[1].coverage);
  for (const {times,lighting,coverage} of tests) {
    times.sort((a,b)=>a-b);
    console.log({size,bounce:lighting.bounce,median:(times[7]+times[8])/2,coverage});
  }
}
