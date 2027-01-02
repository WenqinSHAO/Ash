import test from "node:test";
import assert from "node:assert/strict";
import {pickWithSelectionCamera} from "../src/agent/selection.ts";
import {inspectedView} from "../src/agent/presentation.ts";
import {rendererForStudio,renderComparison} from "../src/app/viewport.ts";
import {adjustEnvironment} from "../src/core/environment.ts";
import {daylight} from "../src/core/fixtures.ts";
import {validateLighting} from "../src/core/lighting.ts";
import {alpha,red,green,blue} from "../src/core/color.ts";
import {renderWorld,type RenderOptions} from "../src/core/render.ts";
import {terrace} from "./terrace.ts";

const lit=adjustEnvironment(daylight,{hour:14});
const illustrated=validateLighting({...lit,illustrated:true});

test("Illustrated survives lighting edits, and a switch back restores the original samples",()=>{
  assert.equal(illustrated.illustrated,true);
  assert.throws(()=>validateLighting({...lit,illustrated:"no"}),/illustrated/);
  const world=terrace(),render=rendererForStudio(world);
  const night=adjustEnvironment(illustrated,{hour:22});
  assert.equal(night.illustrated,true);
  for(const options of [
    {camera:{yaw:30,elevation:35},clip:[0,1700]},
    {camera:{yaw:0,elevation:90}},
    {camera:{yaw:-20,elevation:-15}},
    {perspective:{eye:[3600,7600,3450],yaw:25,pitch:-15,fov:33}}
  ] as RenderOptions[]) {
    const view={...options,size:[124,96] as [number,number]};
    const neutral=renderWorld(world,view);
    const plain=render({...view,lighting:lit});
    const frame=render({...view,lighting:illustrated});
    assert.deepEqual(frame.meta,plain.meta);
    assert.ok(frame.meta.opaquePixels>0);
    assert.notDeepEqual(frame.pixels,plain.pixels);
    const clear=render({...view,lighting:illustrated,transparent:true});
    assert.ok(clear.pixels.every((p,i)=>neutral.pixels[i]?p===frame.pixels[i]:p===0));
    assert.deepEqual(frame,render({...view,lighting:illustrated,quality:"edges"}));
    assert.notDeepEqual(render({...view,lighting:night}).pixels,frame.pixels);
    assert.deepEqual(render({...view,lighting:lit}),plain);
    assert.deepEqual(render(view),neutral);
    assert.deepEqual(renderComparison(world,world,{...view,lighting:illustrated}),renderComparison(world,world,view));
  }
});

test("the extended skyline is selectable and can be reopened for review at the same range",()=>{
  const world=terrace(),render=rendererForStudio(world);
  const view:RenderOptions={size:[101,101],lighting:illustrated,
    perspective:{eye:[0,410000,600],yaw:0,fov:10,near:30,far:1600000}};
  const frame=render(view);
  const clear=render({...view,transparent:true});
  const centre=50*101+50;
  assert.ok(alpha(clear.pixels[centre]));
  assert.equal(frame.pixels[centre],clear.pixels[centre]);
  const {camera}=inspectedView(frame.meta,.001,"example.png",undefined);
  assert.ok(camera.projection==="perspective");
  assert.equal(camera.farMetres,1600);
  const pixel:[number,number,number,number]=[50,50,51,51];
  assert.ok(pickWithSelectionCamera(world,camera,pixel).length>0);
  assert.equal(pickWithSelectionCamera(world,{...camera,farMetres:undefined},pixel).length,0);
  assert.throws(()=>pickWithSelectionCamera(world,{...camera,farMetres:Infinity},pixel),/farMetres/);
});

test("the Illustrated skyline keeps its night palette as the sun sets or the backdrop is hidden",()=>{
  const render=rendererForStudio(terrace());
  const view:RenderOptions={size:[51,51],
    perspective:{eye:[0,260000,600],yaw:0,fov:10,near:30,far:1600000}};
  const dusk=adjustEnvironment(illustrated,{hour:18.5});
  const night=adjustEnvironment(illustrated,{hour:23});
  const pixel=(lighting:typeof illustrated)=>{
    const c=render({...view,lighting,transparent:true}).pixels[25*51+25];
    assert.equal(alpha(c),255);
    return c;
  };
  const lastSun=pixel(adjustEnvironment(illustrated,{hour:18.4999}));
  const firstShade=pixel(dusk);
  const late=pixel(night);
  for(const shift of [0,8,16]){
    const channel=(p:number)=>(p>>>shift)&255;
    assert.ok(Math.abs(channel(lastSun)-channel(firstShade))<=2);
    assert.ok(channel(late)<80);
  }
  assert.equal(pixel(adjustEnvironment(night,{visible:false})),late);
  assert.notEqual(pixel({...night,haze:0}),late);
  assert.equal(pixel({...night,haze:0}),pixel({...night,haze:0,sun:1e-8}));
  assert.equal(pixel(night),late);
});

test("Illustrated keeps broad dusk bands with soft edges while Lit stays continuous",()=>{
  const render=rendererForStudio(terrace());
  const view:RenderOptions={size:[161,270],
    perspective:{eye:[0,0,18000],yaw:45,pitch:21,fov:45,near:30,far:300000}};
  const light=adjustEnvironment(illustrated,{hour:18.2,clouds:0,stars:0});
  const sky=render({...view,lighting:light});
  assert.equal(sky.meta.opaquePixels,0);
  const smooth=render({...view,lighting:{...light,illustrated:false}});
  const centre=(pixels:Uint32Array)=>pixels.filter((_,i)=>i%161===80);
  const bands=centre(sky.pixels),continuous=centre(smooth.pixels);
  assert.ok(new Set(continuous).size>120);
  assert.ok(bands.slice(1).filter((c,i)=>bands[i]===c).length>145);
  for(const channel of [red,green,blue]){
    assert.ok(continuous.slice(1).every((c,i)=>Math.abs(channel(c)-channel(continuous[i]))<=3));
    assert.ok(bands.slice(1).every((c,i)=>Math.abs(channel(c)-channel(bands[i]))<=5));
  }
  assert.ok(render({...view,lighting:light,transparent:true}).pixels.every(c=>c===0));
});
