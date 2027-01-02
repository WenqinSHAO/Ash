import test from "node:test";
import assert from "node:assert/strict";
import {aerial,groupDetail} from "../src/core/aerial.ts";
import {rgba,alpha,red,blue} from "../src/core/color.ts";
import {adjustEnvironment} from "../src/core/environment.ts";
import {daylight} from "../src/core/fixtures.ts";
import {compositeSky} from "../src/core/sky.ts";
import {poster,relief,materialPigment} from "../src/core/illustration.ts";
import {contactShade,linework} from "../src/core/linework.ts";
import {surfaceBuffer} from "../src/core/lighting.ts";
import {makeImage} from "../src/core/png.ts";
import {rendererForSnapshot} from "../src/core/render.ts";
import {terrace} from "./terrace.ts";

function stage(size:[number,number]=[180,110]) {
  const world=terrace();
  const g={...surfaceBuffer(...size),incident:new Uint8Array(size[0]*size[1])};
  const render=rendererForSnapshot(world,materialPigment);
  const opts={size,perspective:{eye:[3600,7600,3450] as [number,number,number],yaw:25,pitch:-15,fov:33}};
  const frame=render({...opts,lighting:daylight,surfaces:g});
  return {world,render,frame,g,opts};
}

test("the moving sun changes light without moving geometry and exporting strokes leaves Form unchanged",()=>{
  const {world,render,frame,g,opts}=stage([448,280]);
  const creases=new Float32Array(frame.pixels.length).fill(-1);
  const base=relief(frame,g,world,"shape",creases);
  assert.deepEqual(base,relief(frame,g,world,"shape"));
  assert.ok(creases.every(x=>x>=0 && x<=1) && creases.some(x=>x>.5));
  const plate=makeImage(...opts.size);
  const result=linework(base,frame.meta,g,world,creases,"hierarchy",true,plate);
  assert.deepEqual(result,linework(base,frame.meta,g,world,creases,"hierarchy",true));
  assert.ok(plate.pixels.some(c=>c!==plate.pixels[0]));
  for(const style of ["silhouette","hierarchy","print"] as const) {
    const drawing=linework(base,frame.meta,g,world,creases,style,true);
    assert.ok(drawing.pixels.some((p,i)=>p!==base.pixels[i]));
    assert.ok(drawing.pixels.every((p,i)=>g.instance[i]?alpha(p)===alpha(base.pixels[i]):p===base.pixels[i]));
  }
  assert.deepEqual(base,relief(frame,g,world,"shape"));
  const before=structuredClone(g);
  render({...opts,surfaces:g,lighting:{...daylight,azimuth:80}});
  assert.notDeepEqual(before.incident,g.incident);
  for(const key of ["cell","instance","face","depth"] as const)assert.deepEqual(before[key],g[key]);
});

test("ink belongs to the foreground, ignoring coplanar placement seams and paint",()=>{
  const {world,frame,g,opts}=stage(),w=frame.width;
  const base=makeImage(...opts.size,rgba(168,155,131)),creases=new Float32Array(w*frame.height);
  g.instance.fill(1);
  g.depth.fill(3);
  g.face.fill(2);
  g.incident.fill(0);
  for(let i=0;i<base.pixels.length;i++) {
    if(i%w>=80)g.instance[i]=2;
    if(i%w===42)base.pixels[i]=rgba(35,97,128);
  }
  const draw=()=>linework(base,frame.meta,g,world,creases,"hierarchy",true);
  assert.deepEqual(draw(),base);
  for(let i=0;i<g.depth.length;i++)if(i%w>=80)g.depth[i]=7;
  const ink=draw();
  for(let i=0;i<g.depth.length;i++) {
    if(i%w===79)assert.notEqual(ink.pixels[i],base.pixels[i]);
    if(i%w<78 || i%w>=80)assert.equal(ink.pixels[i],base.pixels[i]);
  }
});

test("contact shade requires nearby visible geometry on the open side of a surface",()=>{
  const {frame,g}=stage();
  assert.ok(contactShade(g,frame.meta).some(v=>v>0));
  const i=frame.width*55+90;
  g.instance.fill(1);
  g.depth.fill(3);
  g.face.fill(2);
  assert.equal(contactShade(g,frame.meta)[i],0);
  g.instance[i+1]=2;
  for(const distance of [2,3.04]) {
    g.depth[i+1]=distance;
    assert.equal(contactShade(g,frame.meta)[i],0);
  }
  g.depth[i+1]=2.96;
  assert.ok(contactShade(g,frame.meta)[i]>0);
});

test("distant grouping respects foreground, sky and depth breaks",()=>{
  const base=makeImage(10,4,rgba(100,50,5));
  const g=surfaceBuffer(10,4);
  g.instance.fill(1);
  g.face.fill(2);
  g.depth.fill(350);
  const c=rgba(230,235,255);
  for(const i of [1,3,5,6])base.pixels[i]=c;
  g.depth[1]=72;
  g.instance[3]=0;
  g.depth[5]=290;
  const result=groupDetail(base,g);
  for(const i of [1,3,5])assert.equal(result.pixels[i],c);
  assert.notEqual(result.pixels[6],c);
  assert.equal(result.pixels[9],base.pixels[9],"opposite side cannot wrap into this edge");
});

test("air preserves warm highlights up close and converges on the sky gradient in daylight",()=>{
  const {frame:{meta}}=stage([5,1]);
  const light=adjustEnvironment(daylight,{hour:12,clouds:0,stars:0});
  const base=makeImage(5,1,rgba(160,160,160));
  base.pixels[0]=rgba(244,181,125);
  const g=surfaceBuffer(5,1);
  g.instance.set([1,1,1,1,0]);
  g.depth.set([15,320,1100,1599,0]);
  const sky=makeImage(5,1);
  compositeSky(sky,meta,{...light,sun:0});
  const gradient=poster(sky);
  const [near,mid,far,end,empty]=aerial(base,g,meta,light).pixels;
  assert.ok(red(near)>blue(near));
  assert.ok(blue(mid)>red(mid));
  assert.equal(far,gradient.pixels[2]);
  assert.equal(end,gradient.pixels[3]);
  assert.equal(empty,base.pixels[4]);
});

test("distance haze attenuates a lit window and its contrast with an unlit wall",()=>{
  const {frame:{meta}}=stage([6,1]);
  const night=adjustEnvironment(daylight,{hour:23});
  const base=makeImage(6,1);
  const g=surfaceBuffer(6,1);
  g.instance.fill(1);
  g.depth.set([10,10,250,250,500,500]);
  for(let i=0;i<6;i++)base.pixels[i]=i%2?rgba(0,0,0):rgba(255,182,72);
  assert.deepEqual(aerial(base,g,meta,{...night,haze:0}),base);
  const [a,b,c,d,e,f]=Array.from(aerial(base,g,meta,night).pixels,red);
  assert.ok(a>c && c>e && e>f);
  assert.ok(a-b>c-d && c-d>e-f);
  assert.ok(d>b && f<50);
  const dark=aerial(base,g,meta,{...night,sky:0,sun:0});
  assert.equal(dark.pixels[5],rgba(0,0,0));
  assert.ok(red(dark.pixels[4])<e);
});
