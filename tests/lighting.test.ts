import assert from "node:assert/strict";
import test from "node:test";
import { renderComparison } from "../src/app/viewport.ts";
import { alpha, blue, red, rgba } from "../src/core/color.ts";
import { validateLighting, type Lighting } from "../src/core/lighting.ts";
import { addObject, createWorld, makeObjectVersion, placeInstance, type World } from "../src/core/model.ts";
import { renderObject, renderWorld, rendererForSnapshot, pickRegion, type RenderOptions } from "../src/core/render.ts";

const grey = rgba(100,100,100);
const sky: Lighting = {sky:.6,sun:0,elevation:90,azimuth:0,haze:0,shadows:true};
const sun = {...sky,sun:.6};
const lamp = {instanceId:"a",partId:"bulb",on:true,power:1.6};

function box(world: World, name: string, w: number, d: number, h: number, density = 10) {
  const obj = makeObjectVersion({name,w,d,h,voxels:new Uint32Array(w*d*h).fill(grey),
    density,seed:1,script:"",dslVersion:"test"});
  addObject(world,obj);
  return obj;
}
function room() {
  const world = createWorld({metersPerUnit:.001});
  box(world,"floor",20,20,1);
  placeInstance(world,{id:"floor",objectId:"floor",at:[-1000,-1000,-100]});
  return world;
}
const floorView: RenderOptions = {size:[1,1],perspective:{eye:[50,50,300],yaw:0,pitch:-90,near:1,far:300000}};
function floor(world: World, lighting?: Lighting, clip?: [number,number]) {
  return renderWorld(world,{...floorView,lighting,clip}).pixels[0];
}

test("sunlight checks off-screen roofs and honours a cutaway in mixed-density worlds", () => {
  const w = room();
  assert.equal(floor(w),grey);
  const day = floor(w,sun);
  assert.ok(red(day)>red(floor(w,sky)));
  box(w,"roof",8,8,2,20);
  placeInstance(w,{id:"top",objectId:"roof",at:[-200,-200,800],yaw:90});
  assert.equal(floor(w,sun),floor(w,sky));
  assert.equal(floor(w,sun,[-100,800]),day);
  assert.equal(floor(w,{...sun,shadows:false}),day);
  assert.equal(floor(w),grey);
});

test("warm bulb follows one rotated placement, respects walls, clipping, power and lost anchors", () => {
  const w = room();
  const fixture = box(w,"light",4,1,1);
  fixture.parts = [{id:"bulb",kind:"lamp",source:"script",boxes:[[0,0,0,0,0,0]]}];
  const a = placeInstance(w,{id:"a",objectId:"light",at:[500,0,800],yaw:90});
  placeInstance(w,{id:"b",objectId:"light",at:[900,0,800],yaw:90});
  const lit = {...sky,lamp};
  const warm = floor(w,lit);
  const base = floor(w,sky);
  assert.ok(red(warm)>red(base) && red(warm)>blue(warm));
  assert.equal(floor(w,{...sky,lamp:{...lamp,partId:undefined,voxel:[0,0,0]}}),warm);
  assert.equal(floor(w,{...sky,lamp:{...lamp,on:false}}),base);
  assert.equal(floor(w,{...sky,lamp:{...lamp,partId:"missing"}}),base);
  assert.equal(floor(w,{...sky,lamp:{...lamp,instanceId:"missing"}}),base);
  assert.equal(floor(w,lit,[-100,800]),base);
  const front: RenderOptions = {size:[1,1],camera:{yaw:0,elevation:0,target:[550,50,850],scale:.01}};
  // The other three cells in the same fixture do not emit.
  assert.deepEqual(renderWorld(w,{...front,lighting:lit}).pixels,renderWorld(w,{...front,lighting:sky}).pixels);
  const back: RenderOptions = {...front,camera:{yaw:180,elevation:0,target:[550,50,850],scale:.01}};
  assert.ok(red(renderWorld(w,{...back,lighting:lit}).pixels[0])>200);
  a.origin[0] += 200;
  assert.ok(red(floor(w,lit)) < red(warm));
  a.origin[0] -= 200;
  box(w,"wall",1,5,10);
  placeInstance(w,{objectId:"wall",at:[250,-200,0]});
  assert.equal(floor(w,lit),base);
  assert.equal(floor(w,{...lit,shadows:false}),warm);
});

test("world face shading is independent of instance yaw and picks return authored colour", () => {
  const w = createWorld({metersPerUnit:.001});
  const obj = box(w,"cube",4,4,4);
  const item = placeInstance(w,{objectId:"cube",at:[0,0,0]});
  const view: RenderOptions = {size:[48,48],camera:"iso",lighting:{...sun,azimuth:0,elevation:30}};
  const first = renderWorld(w,view);
  assert.equal(new Set(first.pixels).size,4);
  for (const yaw of [90,180,270] as const) {
    item.yaw = yaw;
    assert.deepEqual(renderWorld(w,view).pixels,first.pixels);
  }
  assert.ok(new Set(renderObject(obj,view).pixels).size >= 3);
  assert.equal(pickRegion(w,{...first.meta,width:48,height:48},[24,24,24,24])[0].color,grey);
  assert.deepEqual(renderComparison(w,w,{...view,quality:"full"}),renderComparison(w,w,{...view,lighting:undefined}));
  assert.ok(obj.voxels.every(c => c===grey));
});

test("haze uses physical depth in perspective and is stable under orbit target shifts", () => {
  const w = room();
  const fog = {...sky,haze:1};
  const far = renderWorld(w,{...floorView,lighting:fog,perspective:{...floorView.perspective!,eye:[50,50,120000]}});
  assert.ok(blue(far.pixels[0]) > blue(floor(w,fog))+50);
  const orbit = (z: number) => renderWorld(w,{camera:{yaw:0,elevation:90,target:[0,0,z],scale:.01},size:[24,24],lighting:fog});
  assert.deepEqual(orbit(0).pixels,orbit(50000).pixels);
});

test("selective and full sampling retain subpixel detail, transparent margins and straight colour", () => {
  const w = createWorld({metersPerUnit:.001});
  const leg = box(w,"leg",1,1,20,40);
  placeInstance(w,{objectId:"leg",at:[-12,-25,0]});
  const view: RenderOptions = {size:[200,150],perspective:{eye:[0,3000,250],yaw:0,pitch:0,fov:70,near:30,far:300000}};
  assert.equal(renderWorld(w,view).meta.opaquePixels,0);
  for (const quality of ["edges","full"] as const) {
    const frame = renderWorld(w,{...view,quality});
    assert.ok(frame.meta.opaquePixels>0);
    assert.ok(frame.pixels.some(c => alpha(c)===128 && red(c)===100));
    assert.equal(frame.pixels[0],0);
    const opts: RenderOptions = {quality,lighting:sun,camera:"iso",size:[35,35]};
    assert.deepEqual(renderObject(leg,opts),renderObject(leg,opts));
  }
});

test("lighting input rejects ambiguous or invalid anchors and non-finite strengths", () => {
  for (const bad of [null,{...sun,haze:Infinity},{...sun,sky:-1},{...sun,shadows:"no"},
      {...sun,lamp:{...lamp,voxel:[1,1,1]}},{...sun,lamp:{...lamp,power:99}}]) {
    assert.throws(() => validateLighting(bad));
  }
  assert.deepEqual(validateLighting({...sun,extra:true}),sun);
});

test("warm viewport matches independent renders across poses, light changes, cuts and resolutions", () => {
  const w = room();
  box(w,"lamp",3,3,3);
  placeInstance(w,{id:"a",objectId:"lamp",at:[-150,-150,500]});
  const lit = {...sun,haze:.5,lamp:{...lamp,partId:undefined}};
  const render = rendererForSnapshot(w);
  const orbit: RenderOptions = {size:[64,48],camera:"iso",lighting:lit};
  const fly: RenderOptions = {size:[60,45],perspective:{eye:[50,900,550],yaw:8,pitch:-24,near:1,far:300000},lighting:lit};
  const frames: RenderOptions[] = [
    orbit,fly,{...fly,size:[80,60],quality:"edges"},{...fly,clip:[-100,500]},
    {...orbit,lighting:sun},{...orbit,lighting:undefined},{...fly,quality:"full"},orbit,
  ];
  for (const opts of frames) assert.deepEqual(render(opts),renderWorld(w,opts));
});
