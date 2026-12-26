// Fixed 6 cm horizontal camera move past a bench with 25 mm legs at 3 m.
// Measure the worst-case silhouette at leg height, independent of lighting.
import { createWorld, addObject, placeInstance } from "../src/core/model.ts";
import { runScript } from "../src/dsl/sandbox.ts";
import { renderWorld } from "../src/core/render.ts";
import { composeSheet, encodePng } from "../src/core/png.ts";
import { writeFileSync } from "node:fs";

const world = createWorld({metersPerUnit:.001});
addObject(world,runScript(`
  const s=stack({w:19,d:9,h:32});
  for (const x of [0,18]) s.box([x,8,0],[x,8,29],"#ebbd76");
  s.box([0,0,30],[18,8,31],"#836556");
  return s;`,{name:"bench",density:40}));
placeInstance(world,{id:"bench",objectId:"bench",at:[-237,-225,0]});
const path = Array.from({length:41},(_,i) => ({eye:[-30+i*1.5,3000,350],yaw:0,pitch:0,fov:70,near:30,far:300000}));
const out = process.argv[2];
if (out) writeFileSync(out+"/path.json",JSON.stringify(path));
for (const [w,h,quality] of [[200,150],[320,240],[200,150,"edges"],[200,150,"full"]]) {
  const ms = [], coverage = [], shots = [];
  let missing = 0;
  for (const perspective of [...path.slice(0,6),...path]) {
    const start = performance.now();
    const frame = renderWorld(world,{size:[w,h],perspective,quality});
    ms.push(performance.now()-start);
    const row = frame.pixels.subarray(w*h/2,w*h/2+w);
    const widths = [0,w/2].map(x => row.subarray(x,x+w/2).reduce((a,c)=>a+(c>>>24)/255,0)*150/h);
    coverage.push(...widths);
    if (ms.length>6 && widths.includes(0)) missing++;
    if (out && [7,11,15,19,23,27].includes(ms.length)) shots.push(frame);
  }
  if (out) writeFileSync(out+"/pan-"+(quality||w)+".png",encodePng(composeSheet(shots,{columns:3})));
  const widths = coverage.slice(12);
  const mean = widths.reduce((a,b)=>a+b)/widths.length;
  const sd = Math.sqrt(widths.reduce((a,b)=>a+(b-mean)**2,0)/widths.length);
  console.log({w,quality,missing,mean:+mean.toFixed(3),sd:+sd.toFixed(3),medianMs:+ms.slice(6).sort((a,b)=>a-b)[20].toFixed(2)});
}
