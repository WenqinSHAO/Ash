// Local, read-only still and tracking-shot experiment. No Studio or provider.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {ProjectStore} from "../src/store/project.ts";
import {rendererForSnapshot} from "../src/core/render.ts";
import {surfaceBuffer,validateLighting} from "../src/core/lighting.ts";
import {adjustEnvironment} from "../src/core/environment.ts";
import {daylight} from "../src/core/fixtures.ts";
import {poster,illustrate,materialPigment,relief} from "../src/core/illustration.ts";
import {linework} from "../src/core/linework.ts";
import {contourStudy} from "./contour-study.mjs";
import {distanceStudy} from "./distance-study.mjs";
import {terrace} from "./terrace.ts";
import {encodePng,composeSheet,makeImage} from "../src/core/png.ts";
import {red,green,blue} from "../src/core/color.ts";

const args=process.argv.slice(2);
const studyNames={
  illustration:["Original","Palette","Depth","Voxel"],
  relief:["Depth","Pigment","Lit edges","Form"],
  lines:["Form","Silhouette","Hierarchy","Print"],
  distance:["300 m","1,600 m","Air","Layers"],
  contours:["Print","Pigment","Weight","Both"],
};
const mode=args[0]?.startsWith("--")?args.shift().slice(2):"illustration";
if(!Object.hasOwn(studyNames,mode))throw Error("Unknown study: "+mode);
const second=mode==="relief",lines=mode==="lines",distance=mode==="distance",contours=mode==="contours";
const stage=args[0]==="--stage";
if(stage && !lines)throw Error("Use --lines --stage for the standalone terrace");
if(stage)args.shift();
const recipe=contours?"contour":distance?"distance":"illustration";
const [root="projects",dest="out/"+mode,file=new URL(recipe+"-shots.json",import.meta.url)]=args;
const shots=stage?[]:JSON.parse(fs.readFileSync(file,"utf8"));
if(lines && !shots.some(s=>s.fixture==="terrace"))
  shots.unshift(...JSON.parse(fs.readFileSync(new URL("line-shots.json",import.meta.url),"utf8")));
const size=[448,280], frames=13;
const template=fs.readFileSync(new URL("illustration-study.html",import.meta.url),"utf8");
const names=studyNames[mode];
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

// Use a user-specified patch of one flat material to count abrupt
// changes, including horizontal and vertical neighbours exactly once.
function gradient(g,images,[x,y,w,h],stats,world) {
  const width=images[0].width,first=y*width+x;
  const id=g.instance[first],obj=world.objects[world.instances[id-1]?.objectId];
  if(!obj || x<0 || y<0 || x+w>width || y+h>images[0].height)throw Error("Invalid gradient patch");
  const levels=images.map(()=>new Set());
  for(let row=0;row<h;row++)for(let col=0;col<w;col++) {
    const i=first+row*width+col;
    if(g.instance[i]!==id || g.face[i]!==g.face[first] || obj.voxels[g.cell[i]]!==obj.voxels[g.cell[first]])
      throw Error("Gradient patch crossed a material or face boundary at "+(x+col)+","+(y+row));
    stats.samples+=Number(row>0)+Number(col>0);
    for(let k=0;k<images.length;k++) {
      const p=images[k].pixels,v=luma(p[i]);
      levels[k].add(Math.round(v));
      if(row && Math.abs(v-luma(p[i-width]))>=8)stats.steps[k]++;
      if(col && Math.abs(v-luma(p[i-1]))>=8)stats.steps[k]++;
    }
  }
  stats.levels.push(levels.map(v=>v.size));
}

function study(shot,world,lighting) {
  const printStyle=lines || distance || contours;
  const render=rendererForSnapshot(world,printStyle?materialPigment:undefined),unit=world.metersPerUnit??1;
  const g=surfaceBuffer(...size);
  if(printStyle)g.incident=new Uint8Array(size[0]*size[1]);
  const lit=second?rendererForSnapshot(world,materialPigment):null;
  const surfaces=second?{...surfaceBuffer(...size),incident:new Uint8Array(size[0]*size[1])}:g;
  const stats={pairs:0,visible:0,local:0,edges:0,contrast:[0,0,0,0],jumps:[0,0,0,0]};
  const patch=(second || printStyle) && shot.patch?{samples:0,levels:[],steps:[0,0,0,0]}:null;
  const probe=shot.probe?world.instances.findIndex(i=>i.id===shot.probe)+1:0;
  if(shot.probe && !probe)throw Error("Probe not found: "+shot.probe);
  const timings=[],images=[],postcard=[];
  const opts={size,lighting,perspective:camera(shot,0,unit)};
  const orderLines=["silhouette","hierarchy","print"];
  const creases=lines?new Float32Array(size[0]*size[1]):null;
  const plate=lines?makeImage(...size):null;
  const custom=(contours?contourStudy:distance?distanceStudy:null)?.(world,size,render,g,shot,frames);
  const cold=now();
  const first=render({...opts,surfaces:g});
  const firstMs=round(now()-cold);
  const styles=["control","material","lit","shape"];
  if(custom)custom.frame(opts,-1);
  else if(lines) {
    const base=relief(first,g,world,"shape",creases);
    for(const style of orderLines)linework(base,first.meta,g,world,creases,style,lighting.sun>0);
  } else if(second) {
    illustrate(first,g,world,"contours");
    const sample=lit({...opts,surfaces});
    for(const style of styles.slice(1))relief(sample,surfaces,world,style);
  } else {poster(first);illustrate(first,g,world,"contours");illustrate(first,g,world)}
  let previous;
  for(let i=0;i<frames;i++) {
    opts.perspective=camera(shot,i,unit);
    let variants;
    if(custom) {
      const sample=custom.frame(opts,i);
      variants=sample.variants;
      timings.push(sample.timing);
    } else if(lines) {
      // The control is shared. Charge each treatment for the base as
      // well as its own pass. The diagnostic ink plate is untimed.
      if(shot.sunArc) {
        const [from,to]=shot.sunArc;
        opts.lighting={...lighting,azimuth:(360+from+(to-from)*i/(frames-1))%360};
      }
      let t=now();
      const frame=render({...opts,surfaces:g});
      const baseMs=now()-t;
      t=now();
      variants=[relief(frame,g,world,"shape",creases)];
      const filterMs=[now()-t];
      const order=[1,2,3];
      for(const k of i%2?order.reverse():order) {
        t=now();
        variants[k]=linework(variants[0],frame.meta,g,world,creases,orderLines[k-1],lighting.sun>0);
        filterMs[k]=filterMs[0]+now()-t;
      }
      timings.push({baseMs,captureMs:baseMs,filterMs,totalMs:filterMs.map(ms=>ms+baseMs)});
      const debug=linework(variants[0],frame.meta,g,world,creases,"hierarchy",lighting.sun>0,plate);
      assert.deepEqual(debug.pixels,variants[2].pixels,"ink plate changed the picture");
    } else {
      let plain,captured,baseMs,captureMs;
      // Alternate pass order on the shared, warmed immutable scene.
      for(const capture of [!!(i%2),!(i%2)]) {
        const t=now();
        if(capture){captured=(lit??render)({...opts,surfaces});captureMs=now()-t}
        else {plain=second?render({...opts,surfaces:g}):render(opts);baseMs=now()-t}
      }
      if(second)for(const key of Object.keys(g))assert.deepEqual(g[key],surfaces[key],"material changed "+key);
      else assert.deepEqual(plain.pixels,captured.pixels,"surface capture changed control pixels");
      variants=[plain];
      const cost=[baseMs];
      const order=second?[0,1,2,3]:[1,2,3];
      for(const k of i%2?order.reverse():order) {
        const t=now();
        variants[k]=second?(k?relief(captured,surfaces,world,styles[k]):illustrate(plain,g,world,"contours")):
          k===1?poster(plain):illustrate(captured,g,world,k===2?"contours":"voxel");
        cost[k]=now()-t;
      }
      const totalMs=second?cost.map((t,k)=>t+(k?captureMs:baseMs)):[baseMs,baseMs+cost[1],captureMs+cost[2],captureMs+cost[3]];
      timings.push({baseMs,captureMs,filterMs:second?cost:cost.slice(1),totalMs});
    }
    if(patch)gradient(g,variants,shot.patch,patch,world);
    if(!distance)previous=measure(g,variants,probe,previous,stats);
    if(i===(frames>>1))postcard.push(...variants);
    if(lines)variants.push(plate);
    images.push(variants.map(img=>encodePng(img).toString("base64")));
  }
  const metrics={firstMs,renderMs:median(timings.map(t=>t.baseMs)),captureMs:median(timings.map(t=>t.captureMs)),
    ...custom?.metrics(),
    filterMs:second || printStyle?names.map((_,k)=>median(timings.map(t=>t.filterMs[k]))):[0,...[0,1,2].map(k=>median(timings.map(t=>t.filterMs[k])))],
    totalMs:names.map((_,k)=>median(timings.map(t=>t.totalMs[k]))),
    ...(patch?{samples:patch.samples,steps:patch.steps,levels:names.map((_,k)=>median(patch.levels.map(a=>a[k])))}:{}),
    pairs:stats.pairs,jumps:stats.jumps.map(n=>stats.pairs?round(n/stats.pairs*100):null),
    localPercent:stats.visible?round(stats.local/stats.visible*100):null,edges:stats.edges,
    contrast:stats.contrast.map(n=>stats.edges?round(n/stats.edges):null),
    bufferBytes:Object.values(surfaces).reduce((a,p)=>a+p.byteLength,0),
    peakMiB:round(process.resourceUsage().maxRSS/1024)};
  return {images,metrics,postcard,timings};
}

const gallery=[],records=[],sheet=[];
let last;
for(const shot of shots) {
  let world,revision,snapshot,lighting;
  if(shot.fixture==="terrace") {
    world=terrace();
    lighting=validateLighting(shot.lighting??adjustEnvironment(daylight,{hour:shot.hour,horizon:"#99cbe4",clouds:0}));
  } else {
    const store=ProjectStore.readOnly(path.join(root,shot.project));
    revision=shot.revision??store.info().currentRevision;
    snapshot=store.getRevision(revision).snapshotId;
    if(shot.snapshot && snapshot!==shot.snapshot)throw Error("Snapshot has changed for "+shot.title);
    if(!last || last.project!==shot.project || last.revision!==revision || last.snapshot!==snapshot)
      last={project:shot.project,revision,snapshot,world:store.loadWorldAtRevision(revision)};
    world=last.world;
    lighting=validateLighting(shot.lighting??(shot.hour!==undefined ?
      adjustEnvironment(daylight,{hour:shot.hour}) : store.loadSceneLight().lighting??daylight));
  }
  const {images,metrics,postcard,timings}=study(shot,world,lighting);
  const config={...shot,revision,snapshot,lighting};
  records.push({config,metrics,timings});
  gallery.push({...shot,question:lines?(shot.lineQuestion??shot.question):second?(shot.reliefQuestion??shot.question):shot.question,revision,metrics,images});
  sheet.push(...postcard);
  console.log(shot.title,metrics);
}
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,"metrics.json"),JSON.stringify({names,size,frames,records},null,2));
fs.writeFileSync(path.join(dest,"shots.json"),JSON.stringify(records.map(r=>r.config),null,2));
fs.writeFileSync(path.join(dest,"contact.png"),encodePng(composeSheet(sheet,{columns:4,gap:5,padding:5})));
const data=JSON.stringify({names,size,frames,gallery,second,lines,distance,contours}).replaceAll("<","\\u003c");
fs.writeFileSync(path.join(dest,"index.html"),template.replace("/*DATA*/",()=>data));
console.log("Open",path.resolve(dest,"index.html"));
