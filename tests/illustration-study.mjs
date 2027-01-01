// Local, read-only still and tracking-shot experiment. No Studio or provider.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {ProjectStore} from "../src/store/project.ts";
import {rendererForSnapshot} from "../src/core/render.ts";
import {surfaceBuffer,validateLighting} from "../src/core/lighting.ts";
import {adjustEnvironment} from "../src/core/environment.ts";
import {daylight} from "../src/core/fixtures.ts";
import {poster,illustrate} from "../src/core/illustration.ts";
import {encodePng,composeSheet} from "../src/core/png.ts";
import {red,green,blue} from "../src/core/color.ts";

const [root="projects",dest="out/illustration",file=new URL("illustration-shots.json",import.meta.url)]=process.argv.slice(2);
const shots=JSON.parse(fs.readFileSync(file,"utf8"));
const size=[448,280], frames=13;
const template=fs.readFileSync(new URL("illustration-study.html",import.meta.url),"utf8");
const names=["Original","Palette","Depth","Voxel"];
const round=x=>Math.round(x*100)/100;
const median=values=>round([...values].sort((a,b)=>a-b)[values.length>>1]);
const luma=c=>red(c)*.27+green(c)*.59+blue(c)*.14;
const now=()=>performance.now();

function camera(shot,index,unit) {
  const {eye,target,fov,travel}=shot;
  const [x,y,z]=target.map((v,k)=>v-eye[k]);
  const span=Math.hypot(x,y);
  const u=(index/(frames-1)-.5)*travel/span;
  // Parallel track, fixed lens and orientation. Target sets heading at midpoint.
  return {eye:[eye[0]-u*y,eye[1]+u*x,eye[2]].map(n=>n/unit),
    yaw:Math.atan2(-x,-y)*180/Math.PI,pitch:Math.atan2(z,span)*180/Math.PI,
    fov,near:.03/unit,far:500/unit};
}

// Match the same visible face of the same local cell on the same placement.
// Compare its mean brightness, avoiding false "motion" from translated edges.
function measure(g,images,probe,previous,stats) {
  const faces=new Map(),w=images[0].width;
  for(let i=0;i<g.instance.length;i++) {
    const id=g.instance[i];
    if(!id)continue;
    const key=(id*2**24+g.cell[i])*8+g.face[i]+3;
    let face=faces.get(key);
    if(!face) {face=[0,0,0,0,0];faces.set(key,face)}
    face[4]++;
    for(let k=0;k<4;k++)face[k]+=luma(images[k].pixels[i]);
    if(images[2].pixels[i]!==images[3].pixels[i])stats.local++;
    stats.visible++;
    if(probe===id)for(const j of [i-1,i+1,i-w,i+w]) {
      if(j<0 || j>=g.instance.length || g.instance[j]===id || Math.abs(j%w-i%w)>1)continue;
      stats.edges++;
      for(let k=0;k<4;k++) {
        const p=images[k].pixels;
        stats.contrast[k]+=Math.abs(luma(p[i])-luma(p[j]));
      }
    }
  }
  for(const [key,f] of faces) {
    const p=previous?.get(key);
    if(!p || p[4]<4 || f[4]<4)continue;
    stats.pairs++;
    for(let k=0;k<4;k++)stats.jumps[k]+=+(Math.abs(f[k]/f[4]-p[k]/p[4])>=15);
  }
  return faces;
}

function study(shot,world,lighting) {
  const render=rendererForSnapshot(world),unit=world.metersPerUnit??1;
  const g=surfaceBuffer(...size);
  const stats={pairs:0,visible:0,local:0,edges:0,contrast:[0,0,0,0],jumps:[0,0,0,0]};
  const probe=shot.probe?world.instances.findIndex(i=>i.id===shot.probe)+1:0;
  if(shot.probe && !probe)throw Error("Probe not found: "+shot.probe);
  const timings=[],images=[],postcard=[];
  const opts={size,lighting,perspective:camera(shot,0,unit)};
  const cold=now();
  const first=render({...opts,surfaces:g});
  const firstMs=round(now()-cold);
  poster(first);illustrate(first,g,world,"contours");illustrate(first,g,world);
  let previous;
  for(let i=0;i<frames;i++) {
    opts.perspective=camera(shot,i,unit);
    let plain,captured,baseMs,captureMs;
    // Alternate pass order on the shared, warmed immutable scene.
    for(const capture of [!!(i%2),!(i%2)]) {
      const t=now();
      if(capture){captured=render({...opts,surfaces:g});captureMs=now()-t}
      else {plain=render(opts);baseMs=now()-t}
    }
    assert.deepEqual(plain.pixels,captured.pixels,"surface capture changed control pixels");
    const variants=[plain],cost=[baseMs];
    for(const k of i%2?[3,2,1]:[1,2,3]) {
      const t=now();
      variants[k]=k===1?poster(plain):illustrate(captured,g,world,k===2?"contours":"voxel");
      cost[k]=now()-t;
    }
    timings.push({baseMs,captureMs,filterMs:cost.slice(1),totalMs:[baseMs,baseMs+cost[1],captureMs+cost[2],captureMs+cost[3]]});
    previous=measure(g,variants,probe,previous,stats);
    if(i===(frames>>1))postcard.push(...variants);
    images.push(variants.map(img=>encodePng(img).toString("base64")));
  }
  const metrics={firstMs,renderMs:median(timings.map(t=>t.baseMs)),captureMs:median(timings.map(t=>t.captureMs)),
    filterMs:[0,...[0,1,2].map(k=>median(timings.map(t=>t.filterMs[k])))],
    totalMs:names.map((_,k)=>median(timings.map(t=>t.totalMs[k]))),
    pairs:stats.pairs,jumps:stats.jumps.map(n=>stats.pairs?round(n/stats.pairs*100):null),
    localPercent:round(stats.local/stats.visible*100),edges:stats.edges,
    contrast:stats.contrast.map(n=>stats.edges?round(n/stats.edges):null),
    bufferBytes:Object.values(g).reduce((a,p)=>a+p.byteLength,0),
    peakMiB:round(process.resourceUsage().maxRSS/1024)};
  return {images,metrics,postcard,timings};
}

const gallery=[],records=[],sheet=[];
let last;
for(const shot of shots) {
  const store=ProjectStore.readOnly(path.join(root,shot.project));
  const revision=shot.revision??store.info().currentRevision;
  const snapshot=store.getRevision(revision).snapshotId;
  if(shot.snapshot && snapshot!==shot.snapshot)throw Error("Snapshot has changed for "+shot.title);
  if(!last || last.project!==shot.project || last.revision!==revision || last.snapshot!==snapshot)
    last={project:shot.project,revision,snapshot,world:store.loadWorldAtRevision(revision)};
  const world=last.world;
  const lighting=validateLighting(shot.lighting??(shot.hour!==undefined ?
    adjustEnvironment(daylight,{hour:shot.hour}) : store.loadSceneLight().lighting??daylight));
  const {images,metrics,postcard,timings}=study(shot,world,lighting);
  const config={...shot,revision,snapshot,lighting};
  records.push({config,metrics,timings});
  gallery.push({...shot,revision,metrics,images});
  sheet.push(...postcard);
  console.log(shot.title,metrics);
}
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,"metrics.json"),JSON.stringify({names,size,frames,records},null,2));
fs.writeFileSync(path.join(dest,"shots.json"),JSON.stringify(records.map(r=>r.config),null,2));
fs.writeFileSync(path.join(dest,"contact.png"),encodePng(composeSheet(sheet,{columns:4,gap:5,padding:5})));
const data=JSON.stringify({names,size,frames,gallery}).replaceAll("<","\\u003c");
fs.writeFileSync(path.join(dest,"index.html"),template.replace("/*DATA*/",()=>data));
console.log("Open",path.resolve(dest,"index.html"));
