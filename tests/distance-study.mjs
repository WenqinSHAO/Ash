import {surfaceBuffer} from "../src/core/lighting.ts";
import {makeImage} from "../src/core/png.ts";
import {compositeSky} from "../src/core/sky.ts";
import {red,green,blue} from "../src/core/color.ts";
import {relief,poster} from "../src/core/illustration.ts";
import {linework} from "../src/core/linework.ts";
import {aerial,groupDetail} from "../src/core/aerial.ts";
import assert from "node:assert/strict";

const luma=p=>red(p)*.27+green(p)*.59+blue(p)*.14;
const now=()=>performance.now();
const round=x=>Math.round(x*100)/100;

// All tracks translate to camera right without rotation. Reproject a current
// surface point to the nearest pixel in the previous view. Reject disocclusions
// and depth breaks. At this range individual voxel faces are often subpixel.
function motion(g,images,previous,stats,travel,fov) {
  const {width:w,height:h}=images[0];
  const focal=h/(2*Math.tan(fov*Math.PI/360));
  for(let i=0;i<g.depth.length;i++) {
    const z=g.depth[i];
    if(z>300)stats.restored++;
    if(z>500)stats.beyond++;
    if(z<=140 || !previous)continue;
    const x=i%w,y=Math.floor(i/w);
    const forward=z*focal/Math.hypot(focal,x+.5-w/2,h/2-y-.5);
    const offset=Math.round(travel*focal/forward),j=i+offset;
    if(x+offset>=w || x+offset<0 || g.instance[i]!==previous.id[j] || Math.abs(z-previous.z[j])>z*.018)continue;
    stats.matches++;
    for(let k=0;k<2;k++) {
      const delta=Math.abs(luma(images[k+2].pixels[i])-luma(previous.images[k].pixels[j]));
      stats.sum[k]+=delta;
      if(delta>=12)stats.jumps[k]++;
    }
  }
  return {z:g.depth.slice(),id:g.instance.slice(),images:images.slice(2)};
}

export function distanceStudy(world,size,render,far,shot,frames) {
  const near={...surfaceBuffer(...size),incident:new Uint8Array(size[0]*size[1])};
  const creases=new Float32Array(near.depth.length);
  const stats={restored:0,beyond:0,matches:0,sum:[0,0],jumps:[0,0]};
  let previous;
  function draw(frame,g,air) {
    const form=relief(frame,g,world,"shape",creases,air);
    return linework(form,frame.meta,g,world,creases,"hierarchy",true);
  }
  function frame(opts,i) {
    const variants=[],ray=[],filterMs=[];
    let long;
    for(const k of i%2?[1,0]:[0,1]) {
      const g=k?far:near;
      const t=now();
      const f=render({...opts,perspective:{...opts.perspective,far:(k?1600:300)/world.metersPerUnit},surfaces:g});
      ray[k]=now()-t;
      if(k)long=f;
      const start=now();
      variants[k]=draw(f,g,true);
      filterMs[k]=now()-start;
    }
    const start=now();
    const clean=draw(long,far,false),sky=makeImage(...size);
    compositeSky(sky,long.meta,opts.lighting);
    const horizon=poster(sky);
    const setup=now()-start;
    for(const k of i%2?[3,2]:[2,3]) {
      const t=now();
      variants[k]=aerial(k===3?groupDetail(clean,far):clean,far,horizon);
      filterMs[k]=setup+now()-t;
    }
    if(i>=0) {
      for(let j=0;j<near.depth.length;j++) {
        if(near.instance[j])assert(near.instance[j]===far.instance[j] && near.cell[j]===far.cell[j]);
        if(far.depth[j]<=72)assert.equal(variants[2].pixels[j],variants[3].pixels[j]);
      }
      previous=motion(far,variants,previous,stats,shot.travel/(frames-1),shot.fov);
    }
    return {variants,timing:{baseMs:ray[0],captureMs:ray[1],filterMs,totalMs:filterMs.map((ms,k)=>ms+ray[k?1:0])}};
  }
  function metrics() {
    const count=frames*size[0]*size[1];
    return {restored:round(stats.restored*100/count),beyond:round(stats.beyond*100/count),
      matches:stats.matches,delta:stats.sum.map(v=>stats.matches?round(v/stats.matches):null),
      changes:stats.jumps.map(v=>stats.matches?round(v*100/stats.matches):null)};
  }
  return {frame,metrics};
}
