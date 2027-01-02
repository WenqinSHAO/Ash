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
import {rendererForSnapshot} from '../src/core/render.ts';
import {surfaceBuffer} from '../src/core/lighting.ts';
import {printFrame} from '../src/core/print.ts';
import {aerial} from '../src/core/aerial.ts';
import {materialPigment} from '../src/core/illustration.ts';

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
  const variants=widths.map(width=>skySampler(lighting,lighting.environment,pixel,width));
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
    const studio=rendererForStudio(w)({size,perspective,lighting});
    assert.deepEqual(results[2].pixels,studio.pixels);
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
