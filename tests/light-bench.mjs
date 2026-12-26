// Fixed comparison frames from read-only snapshots. Output directory is optional.
// node tests/light-bench.mjs /tmp/ash-frames
import { mkdirSync, writeFileSync } from "node:fs";
import { ProjectStore } from "../src/store/project.ts";
import { renderWorld } from "../src/core/render.ts";
import { encodePng, composeSheet } from "../src/core/png.ts";
const out = process.argv[2];
if (out) mkdirSync(out,{recursive:true});
const day = {sky:.78,sun:.52,azimuth:310,elevation:40,haze:0,shadows:true};
const lamp = {instanceId:"kitchen-pendant-black#1",partId:"pendant:bulb",on:true,power:1.6};
for (const [name,project,rev,eye,yaw,pitch,looks] of [
  ["kitchen","appartment",56,[1230,3980,1580],13,-10,
    [undefined,day,{...day,sky:.53,lamp,shadows:false},{...day,sky:.53,lamp}]],
  ["street","saint-louis",10,[88000,202000,16500],7,-12,
    [undefined,day,{...day,shadows:false,haze:.24},{...day,haze:.24}]],
  ["city","saint-louis",10,[8000,439000,163033.5],0,-45,
    [undefined,day,{...day,shadows:false,haze:.24},{...day,haze:.24}]],
]) {
  const world = ProjectStore.readOnly("projects/"+project).loadWorldAtRevision(rev);
  const perspective = {eye,yaw,pitch,fov:70,near:30,far:300000};
  const frames = looks.map(lighting => {
    const start = performance.now();
    const frame = renderWorld(world,{size:[480,360],perspective,lighting});
    console.log(name,Math.round(performance.now()-start),"ms",frame.meta.opaquePixels,"covered");
    return frame;
  });
  if (out) writeFileSync(out+"/"+name+".png",encodePng(composeSheet(frames,{columns:2})));
}
