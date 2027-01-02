// Local, read-only. Compare sky treatments with a shared geometry pass.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {ProjectStore} from '../src/store/project.ts';
import {rendererForStudio} from '../src/app/viewport.ts';
import {adjustEnvironment} from '../src/core/environment.ts';
import {daylight} from '../src/core/fixtures.ts';
import {encodePng,composeSheet,makeImage} from '../src/core/png.ts';
import {skySampler} from '../src/core/sky.ts';
import {perspectiveBasis,perspectiveRayDirection} from '../src/core/camera.ts';
import {red,green,blue,rgba} from '../src/core/color.ts';
import {rendererForSnapshot} from '../src/core/render.ts';
import {surfaceBuffer} from '../src/core/lighting.ts';
import {printFrame} from '../src/core/print.ts';
import {aerial} from '../src/core/aerial.ts';
import {poster,materialPigment} from '../src/core/illustration.ts';

// Trace the original palette once over a continuous vertical gradient.
// Replace each jump with an eased transition in ray elevation. Adding
// overlapping steps also softens tiny bands, without blurring the scene.
function bands(sky,widthDeg) {
  const N=2048;
  const strip=makeImage(N+1,1);
  for(let i=0;i<=N;i++)strip.pixels[i]=sky.gradient(i/N);
  const ink=poster(strip).pixels;
  const ramp=new Uint32Array(N+1);
  const width=Math.sin(widthDeg*Math.PI/180)*N;
  const stops=[];
  for(let i=1;i<=N;i++)if(ink[i]!==ink[i-1])stops.push(i);
  for(let i=0;i<=N;i++){
    let r=red(ink[0]),g=green(ink[0]),b=blue(ink[0]);
    for(const j of stops){
      const t=Math.max(0,Math.min(1,.5+(i-j+.5)/width)),u=t*t*(3-2*t);
      const a=ink[j-1],c=ink[j];
      r+=u*(red(c)-red(a));g+=u*(green(c)-green(a));b+=u*(blue(c)-blue(a));
    }
    ramp[i]=rgba(Math.round(r),Math.round(g),Math.round(b));
  }
  return z=>ramp[Math.round(Math.max(0,Math.min(1,z))*N)];
}
// The original inks can switch families abruptly as the clock moves.
// Interpolate two three-minute stops for time-lapse previews.
function clockBands(light,width){
  const q=light.environment.hour*20;
  const from=Math.floor(q),t=q-from;
  const at=tick=>{
    const point=adjustEnvironment(light,{hour:tick/20});
    return bands(skySampler(point,point.environment),width);
  };
  const lower=at(from);
  if(!t)return lower;
  const upper=at(from+1);
  return z=>{
    const a=lower(z),b=upper(z);
    return rgba(Math.round(red(a)*(1-t)+red(b)*t),Math.round(green(a)*(1-t)+green(b)*t),
      Math.round(blue(a)*(1-t)+blue(b)*t));
  };
}
const dir='out/sky-study/';
fs.mkdirSync(dir,{recursive:true});
const store=ProjectStore.readOnly('projects/saint-louis');
const w=store.loadWorldAtRevision(161),unit=w.metersPerUnit;
const render=rendererForSnapshot(w,materialPigment);
const views=[
  ['Dusk',18.55,249.39,6.39,41,.38],
  ['Clear sky',18.2,45,21,45,0],
  ['Dawn',6,270,12,39,.32],
  ['Sunset',17.9,95,11,45,.55],
  ['Noon',12,232,16,56,.56],
  ['Moonrise',20,228,18,40,.35],
  ['Night',23,249.39,6.39,41,.38],
  ['Moon',0,180,43,20,.15]
];
const widths=[0,1,2.5,5];
function compare([name,hour,yaw,pitch,fov,clouds],size){
  const [W,H]=size;
  const perspective={eye:[56,249,42].map(x=>x/unit),yaw,pitch,fov,near:.03/unit,far:1600/unit};
  const lighting={...adjustEnvironment(daylight,{hour,clouds}),illustrated:true};
  const surfaces={...surfaceBuffer(W,H),incident:new Uint8Array(W*H)};
  const ungraded={...lighting,haze:0,environment:{...lighting.environment,visible:false}};
  const raw=render({size,perspective,lighting:ungraded,surfaces});
  const base=printFrame(raw,surfaces,w,ungraded);
  const pixel=2*Math.tan(fov*Math.PI/360)/H;
  const basis=perspectiveBasis(yaw,pitch);
  const sky=skySampler(lighting,lighting.environment,pixel);
  const variants=widths.map(width=>width?skySampler(lighting,lighting.environment,pixel,clockBands(lighting,width)):sky);
  const frames=variants.map(()=>({...base,pixels:base.pixels.slice()}));
  const gradients=variants.map(()=>makeImage(W,H));
  for(let i=0;i<base.pixels.length;i++)if(!surfaces.instance[i] || surfaces.depth[i]>280){
    const ray=perspectiveRayDirection(basis,fov,W/H,2*(i%W+.5)/W-1,1-2*(Math.floor(i/W)+.5)/H);
    for(let k=0;k<variants.length;k++){
      if(!surfaces.instance[i])frames[k].pixels[i]=variants[k].direction(ray);
      else gradients[k].pixels[i]=variants[k].gradient(ray[2]);
    }
  }
  const results=frames.map((frame,k)=>aerial(frame,surfaces,base.meta,lighting,gradients[k]));
  if(name!=='Tilt'){
    // The style cannot recolour the foreground or modify the silhouette.
    for(let i=0;i<surfaces.depth.length;i++)if(surfaces.instance[i] && surfaces.depth[i]<=280)
      for(let j=1;j<results.length;j++)assert.equal(results[j].pixels[i],results[0].pixels[i]);
  }
  if(name==='Dusk'){
    const studio=rendererForStudio(w)({size,perspective,lighting});
    assert.deepEqual(results[0].pixels,studio.pixels);
  }
  return results;
}
const contact=[];
for(const [i,view] of views.entries()){
  const frames=compare(view,[480,270]);
  frames.forEach((f,j)=>fs.writeFileSync(dir+i+'-'+j+'.png',encodePng(f)));
  contact.push(...frames);
}
fs.writeFileSync(dir+'sheet.png',encodePng(composeSheet(contact,{columns:4,padding:2,gap:3})));

const count=48;
for(let i=0;i<count;i++){
  const t=i/(count-1),u=t*t*(3-2*t);
  const frames=compare(['Tilt',18.15+.4*u,244+5.39*u,19-12.61*u,41,.38],[384,216]);
  const sheet=composeSheet(frames,{columns:2,padding:0,gap:0});
  fs.writeFileSync(dir+'tilt-'+i+'.png',encodePng(sheet));
}
const template=fs.readFileSync(new URL('sky-study.html',import.meta.url),'utf8');
fs.writeFileSync(dir+'index.html',template.replace('/*DATA*/',JSON.stringify({views,count})));
