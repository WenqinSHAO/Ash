// Fixed local snapshots. Optional output path for the comparison sheet.
import { ProjectStore } from "../src/store/project.ts";
import { daylight, fixtures, switchFixtures } from "../src/core/fixtures.ts";
import { rendererForSnapshot } from "../src/core/render.ts";
import { encodePng, composeSheet } from "../src/core/png.ts";
import { writeFileSync } from "node:fs";
const world = ProjectStore.readOnly("projects/saint-louis").loadWorldAtRevision(10);
const found = fixtures(world);
const render = rendererForSnapshot(world);
const base = {...daylight,sky:.31,sun:.04};
const on = switchFixtures(base,found,true);
const perspective = {eye:[79800,158300,2650],yaw:0,pitch:2,fov:60,near:30,far:300000};
const frames = [base,on].map(lighting => render({size:[480,360],perspective,lighting}));
if (process.argv[2]) writeFileSync(process.argv[2],encodePng(composeSheet(frames,{columns:2})));
console.log({candidates:found.length,active:frames[1].meta.activeLamps});
for (const lighting of [base,on]) {
  const ms=[];
  for (let i=-2;i<20;i++) {
    const start=performance.now();
    const image=render({size:[200,150],perspective:{...perspective,yaw:i-10},lighting});
    encodePng(image);
    if (i>=0) ms.push(performance.now()-start);
  }
  ms.sort((a,b)=>a-b);
  console.log({lamps:lighting===on,medianMs:(ms[9]+ms[10])/2,p95Ms:ms[18]});
}
