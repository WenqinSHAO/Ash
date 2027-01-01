import test from "node:test";
import assert from "node:assert/strict";
import {cornerSupport,volumeSupport,contourPrint,shadowInk,type Stroke} from "../src/core/contours.ts";
import {green,red,rgba} from "../src/core/color.ts";
import {relief,materialPigment} from "../src/core/illustration.ts";
import {linework} from "../src/core/linework.ts";
import {surfaceBuffer} from "../src/core/lighting.ts";
import {daylight} from "../src/core/fixtures.ts";
import {rendererForSnapshot} from "../src/core/render.ts";
import {rendererForStudio} from "../src/app/viewport.ts";
import {terrace} from "./terrace.ts";

test("local geometry distinguishes square corners, stepped curves and thin rods",()=>{
  const {cube,ball,rail}=terrace().objects;
  assert.equal(cornerSupport(cube,0),1);
  const step=32+41*(36+41*20);
  assert.ok(ball.voxels[step]);
  assert.ok(cornerSupport(ball,step)<.4);
  assert.ok(volumeSupport(ball,step)>.5);
  assert.equal(volumeSupport(rail,10+216*(1+3*8)),0);
});

test("the shadow ink follows the material and brightens under direct light",()=>{
  const fill=rgba(88,100,95),leaf=rgba(46,102,40),clay=rgba(166,60,35);
  const dark=shadowInk(leaf,fill,.7,0),sunny=shadowInk(leaf,fill,.7,1);
  assert.ok(green(sunny)>green(dark) && green(dark)>red(dark));
  assert.ok(red(shadowInk(clay,fill,.7,0))>red(dark));
});

test("recolouring changes only recorded strokes and protects creases and wires",()=>{
  const world=terrace(),size:[number,number]=[240,150];
  const g={...surfaceBuffer(...size),incident:new Uint8Array(size[0]*size[1])};
  const frame=rendererForSnapshot(world,materialPigment)({size,lighting:daylight,surfaces:g,
    perspective:{eye:[3600,7600,3450],yaw:25,pitch:-15,fov:33}});
  const turns=new Float32Array(frame.pixels.length),form=relief(frame,g,world,"shape",turns);
  const strokes:Stroke[]=[];
  const base=linework(form,frame.meta,g,world,turns,"print",true,undefined,
    (i,fill,ink,weight,crease)=>strokes.push({i,fill,ink,weight,crease}));
  assert.deepEqual(base,linework(form,frame.meta,g,world,turns,"print",true));
  const mask=new Set(strokes.filter(s=>!s.crease).map(s=>s.i));
  assert.ok(mask.size && mask.size<strokes.length);
  const outputs=["pigment","weight","both"].map(style=>
    contourPrint(base,strokes,g,world,daylight.sky,style as "pigment"|"weight"|"both"));
  for(const image of outputs) {
    let count=0;
    for(let i=0;i<image.pixels.length;i++)if(image.pixels[i]!==base.pixels[i]) {
      assert.ok(mask.has(i));
      const obj=world.objects[world.instances[g.instance[i]-1].objectId];
      assert.ok(volumeSupport(obj,g.cell[i])>0);
      assert.ok(cornerSupport(obj,g.cell[i])<1);
      count++;
    }
    assert.ok(count>0);
  }
  assert.notDeepEqual(outputs[0],outputs[1]);
  assert.notDeepEqual(outputs[0],outputs[2]);
  const live=rendererForStudio(world)({size:frame.meta.size,perspective:frame.meta.perspective,
    lighting:{...daylight,illustrated:true}});
  assert.deepEqual(live.pixels,outputs[2].pixels,"Studio uses D with both stroke adaptations");
});
