// Fixed sky comparisons and a short pan on a read-only city snapshot.
// node tests/sky-bench.mjs /tmp/ash-sky
import { mkdirSync, writeFileSync } from "node:fs";
import { ProjectStore } from "../src/store/project.ts";
import { daylight, fixtures, switchFixtures } from "../src/core/fixtures.ts";
import { adjustEnvironment } from "../src/core/environment.ts";
import { rendererForSnapshot } from "../src/core/render.ts";
import { encodePng, composeSheet } from "../src/core/png.ts";
const out = process.argv[2];
const world = ProjectStore.readOnly("projects/saint-louis").loadWorldAtRevision(10);
const render = rendererForSnapshot(world);
const lamps = fixtures(world);
const perspective = {eye:[88000,202000,16500],yaw:7,pitch:6,fov:70,near:30,far:300000};
const day = adjustEnvironment(daylight,{hour:12});
if (out) {
  mkdirSync(out,{recursive:true});
  const frames = [7,12,17.8,22].map(hour => {
    const lighting = adjustEnvironment(hour<18 ? daylight : switchFixtures(daylight,lamps,true),{hour});
    return render({size:[480,360],perspective,lighting});
  });
  writeFileSync(out+"/cycle.png",encodePng(composeSheet(frames,{columns:2})));
  const sunset = adjustEnvironment(daylight,{hour:17.65});
  const west = {...perspective,yaw:93,pitch:10,eye:[152000,200000,25500]};
  writeFileSync(out+"/sunset.png",encodePng(render({size:[1024,768],perspective:west,lighting:sunset})));
  writeFileSync(out+"/orbit.png",encodePng(render({size:[480,360],camera:"iso",lighting:day,exactFit:true})));
}
for (const size of [[200,150],[480,360]]) {
  for (const visible of [false,true]) {
    const lighting = adjustEnvironment(day,{visible});
    const times = [];
    let coverage = 0;
    for (let i=-3;i<20;i++) {
      const t = performance.now();
      const frame = render({size,perspective:{...perspective,yaw:perspective.yaw+(i-10)*1.5},lighting});
      encodePng(frame);
      if (i>=0) {
        times.push(performance.now()-t);
        coverage += frame.meta.opaquePixels;
      }
    }
    times.sort((a,b)=>a-b);
    console.log({size,visible,coverage,medianMs:(times[9]+times[10])/2,p95Ms:times[18]});
  }
}
