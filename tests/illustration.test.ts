import test from "node:test";
import assert from "node:assert/strict";
import {rgba,alpha} from "../src/core/color.ts";
import {fleck,illustrate,pigments,poster,recess} from "../src/core/illustration.ts";
import {surfaceBuffer} from "../src/core/lighting.ts";
import {daylight} from "../src/core/fixtures.ts";
import {createWorld,addObject,placeInstance,makeObjectVersion,type Yaw} from "../src/core/model.ts";
import {rendererForSnapshot,type RenderOptions} from "../src/core/render.ts";

function wall(yaw:Yaw=0) {
  const w=createWorld({metersPerUnit:.001});
  const voxels=new Uint32Array(16*2*12);
  for(let z=0;z<12;z++)for(let x=0;x<16;x++) {
    voxels[x+32*z]=rgba(161,151,145);
    if(z===9)voxels[x+16+32*z]=rgba(186,172,140);
  }
  addObject(w,makeObjectVersion({w:16,d:2,h:12,name:"wall",density:10,voxels,seed:1,script:"",dslVersion:"test"}));
  placeInstance(w,{objectId:"wall",id:"a",yaw,at:[0,0,0],anchor:"ground-center"});
  return w;
}
test("single-sample surface capture matches the untouched renderer and clears on reuse",()=>{
  const world=wall(),render=rendererForSnapshot(world),size:[number,number]=[96,72];
  const surfaces=surfaceBuffer(...size);
  const views:RenderOptions[]=[{camera:"front"},{camera:"iso",lighting:daylight,clip:[100,700]},
    {perspective:{eye:[0,2200,800],yaw:0,pitch:-5,fov:50},lighting:daylight}];
  for(const opts of views) {
    const before=render({...opts,size});
    const frame=render({...opts,size,surfaces});
    assert.deepEqual(frame,before);
    assert.equal(surfaces.instance.filter(Boolean).length,frame.meta.opaquePixels);
    assert.ok(surfaces.face.some(x=>x===2));
    for(let i=0;i<surfaces.instance.length;i++) {
      if(surfaces.instance[i])assert.equal(frame.pixels[i]!==0 && world.objects.wall.voxels[surfaces.cell[i]]!==0,true);
    }
    const a=illustrate(frame,surfaces,world),b=illustrate(frame,surfaces,world);
    assert.deepEqual(a.pixels,b.pixels);
    for(const result of [a,poster(frame),illustrate(frame,surfaces,world,"contours")]) {
      assert.ok(result.pixels.every((p,i)=>alpha(p)===alpha(frame.pixels[i]) && (!p || pigments.includes(p))));
    }
    assert.deepEqual(frame,before);
  }
  render({size,surfaces,perspective:{eye:[0,2200,800],yaw:180}});
  for(const plane of Object.values(surfaces))assert.ok(!plane.some(Boolean));
  assert.throws(()=>render({size,surfaces,quality:"edges"}),/single-sample/);
  assert.throws(()=>render({size:[50,50],surfaces}),/size/);
});

test("cell accents and shaded recesses follow the model through a quarter turn",()=>{
  const front=wall(),turned=wall(90);
  assert.equal(recess(front.objects.wall,0,0,8,2),1);
  assert.equal(recess(front.objects.wall,0,0,4,2),0);
  assert.equal(recess(front.objects.wall,0,0,8,-2),0);
  assert.equal(fleck(4,0,3),fleck(5,0,3));
  const size:[number,number]=[80,60],g=surfaceBuffer(...size);
  const a=rendererForSnapshot(front)({camera:{yaw:0,scale:.04},size,surfaces:g});
  const original=illustrate(a,g,front),cells=g.cell.slice();
  assert.notDeepEqual(original.pixels,illustrate(a,g,front,"contours").pixels);
  const b=rendererForSnapshot(turned)({camera:{yaw:270,scale:.04},size,surfaces:g});
  assert.deepEqual(g.cell,cells);
  assert.deepEqual(illustrate(b,g,turned).pixels,original.pixels);
});

test("contours leave a continuous flat wall alone and preserve its silhouette",()=>{
  const w=wall(),g=surfaceBuffer(80,60);
  const frame=rendererForSnapshot(w)({camera:{yaw:0,scale:.04},size:[80,60],surfaces:g});
  const ink=illustrate(frame,g,w,"contours"),paper=poster(frame);
  for(let x=11;x<69;x++)assert.equal(ink.pixels[80*31+x],paper.pixels[80*31+x]);
  assert.notEqual(ink.pixels[80*31+8],paper.pixels[80*31+8]);
});
