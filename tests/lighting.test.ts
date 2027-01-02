import { cameraBasis, type Vec3 } from "../src/core/camera.ts";
import { adjustEnvironment, clearDay } from "../src/core/environment.ts";
import { atmosphere, skyPalette, skySampler } from "../src/core/sky.ts";
import { sceneLighting } from "../src/agent/lighting.ts";
import { fixtures, lampsOf, switchFixtures } from "../src/core/fixtures.ts";
import { brightRegions } from "../src/core/lighting.ts";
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

test("air attenuates energy along the path and reacts to a zenith change in a warm renderer",()=>{
  const black=rgba(0,0,0);
  const fog=atmosphere({...sky,sky:0,haze:1});
  assert.equal(fog(black,160),black);
  const lamp=rgba(255,154,70);
  assert.equal(fog(lamp,0),lamp);
  assert.ok(Math.abs((red(fog(lamp,160))/255)**2-Math.exp(-1))<.005);
  assert.ok(Math.abs(red(fog(fog(lamp,60),100))-red(fog(lamp,160)))<=1);

  const render=rendererForSnapshot(room());
  const view:RenderOptions={...floorView,perspective:{...floorView.perspective!,eye:[50,50,180000]}};
  const sample=(zenith:string)=>render({...view,lighting:adjustEnvironment({...sky,haze:1},
    {visible:false,horizon:"#151515",zenith})}).pixels[0];
  const amber=sample("#ff9900"),indigo=sample("#4422ff");
  assert.ok(red(amber)>red(indigo) && blue(amber)<blue(indigo));
  assert.equal(sample("#ff9900"),amber);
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

test("lamp discovery ignores light switches, finds both lanterns once per shared post and preserves per-placement overrides", () => {
  const w = room();
  const post = box(w,"street-lamp",14,3,6);
  post.voxels.fill(0);
  for (const x of [2,11]) post.voxels[x+14*(1+3*4)] = rgba(255,230,190);
  box(w,"light-switch",1,1,1);
  placeInstance(w,{id:"switch",objectId:"light-switch",at:[1000,0,500]});
  for (let i=0;i<128;i++) placeInstance(w,{id:"p"+i,objectId:post.id,at:[i*3000,0,0]});
  const found = fixtures(w);
  assert.equal(found.length,128);
  assert.equal(brightRegions(post).length,2);
  const on = switchFixtures(sky,found,true);
  assert.equal(lampsOf(on).length,128);
  const off = switchFixtures(on,[found[0]],false);
  assert.equal(lampsOf(off).filter(l=>l.on).length,127);
  assert.equal(renderWorld(w,{...floorView,lighting:off}).meta.activeLamps,127);
  const view: RenderOptions = {camera:{yaw:0,elevation:0,target:[700,0,450],scale:.04},size:[80,20],lighting:on};
  const image = renderWorld(w,view);
  assert.equal(image.meta.activeLamps,128);
  const glow = (x:number) => red(image.pixels[10*80+x]);
  assert.ok(glow(22)>200 && glow(58)>200);
  assert.equal(glow(40),0);
  assert.deepEqual(validateLighting(JSON.parse(JSON.stringify(on))),validateLighting(on));
  assert.throws(()=>validateLighting({...on,lamp}));
  assert.throws(()=>validateLighting({...sky,lamps:[lamp,lamp]}));
});

test("multiple nearby lights add to floor illumination, independent of distant lights and disabled switches", () => {
  const w = room();
  box(w,"lamp",1,1,1);
  for (const x of [450,-450,15000,30000,45000]) {
    placeInstance(w,{id:"lamp"+x,objectId:"lamp",at:[x,0,800]});
  }
  const sources = w.instances.slice(1).map(i=>({instanceId:i.id,power:.4,on:true}));
  const single = floor(w,{...sky,lamp:sources[0]});
  const both = floor(w,{...sky,lamps:sources.slice(0,2)});
  assert.ok(red(both)>red(single));
  assert.equal(floor(w,{...sky,lamps:sources}),both);
  sources[1].on = false;
  assert.equal(floor(w,{...sky,lamps:sources}),single);
});

test("agent classifies one model, targets repeated placements and refuses invalid or stale emitter boxes", () => {
  const w = room();
  const obj = box(w,"suspended-glass",4,4,4);
  for (const i of [1,2]) placeInstance(w,{id:"fixture"+i,objectId:obj.id,at:[i*500,0,500]});
  const list = JSON.parse(sceneLighting(w,sky,{action:"list",includeUnmatched:true}).text);
  assert.equal(list.rows.find((row:{id:string})=>row.id===obj.id).count,2);
  assert.equal(fixtures(w).length,0);
  const classify = (boxes:number[][]) => sceneLighting(w,sky,{action:"classify",rules:[{objectId:obj.id,boxes}]}).preview!;
  assert.throws(()=>classify([[0,0,0,4,3,3]]));
  const mapped = classify([[0,0,0,3,3,3]]);
  assert.equal(fixtures(w,mapped.rules).length,2);
  const adjustment = {action:"adjust",objectId:obj.id,on:true,sky:.4,power:1.2};
  const lit = sceneLighting(w,mapped,adjustment).preview!;
  assert.equal(lit.sky,.4);
  assert.equal(renderWorld(w,{...floorView,lighting:lit}).meta.activeLamps,2);
  assert.throws(()=>sceneLighting(w,lit,{...adjustment,all:true}));
  assert.throws(()=>sceneLighting(w,lit,{action:"adjust",on:false,instanceIds:["fixture1","missing"]}));
  assert.throws(()=>sceneLighting(w,lit,{action:"adjust",on:false}));
  const excluded = sceneLighting(w,lit,{action:"classify",rules:[{objectId:obj.id,exclude:true}]}).preview!;
  assert.equal(lampsOf(excluded).length,0);
  assert.equal(fixtures(w,excluded.rules).length,0);
  obj.hash = "changed";
  assert.equal(renderWorld(w,{...floorView,lighting:lit}).meta.activeLamps,0);
  assert.equal(fixtures(w,lit.rules).length,0);
});

test("time sets the sun and fill, keeps lamp choices and accepts finer agent adjustments", () => {
  const w = room();
  const base = {...sun,lamp};
  const day = adjustEnvironment(base,{hour:12});
  const night = adjustEnvironment(day,{hour:22});
  assert.equal(day.azimuth,0);
  assert.equal(night.sun,0);
  assert.ok(night.sky < day.sky);
  assert.equal(night.lamp,lamp);
  assert.equal(validateLighting(base).environment,undefined);
  assert.deepEqual(skyPalette({...clearDay,hour:24}),skyPalette({...clearDay,hour:0}));
  const environment = {hour:17.75,clouds:.8,horizon:"#ffddee",cloudScale:2};
  const dusk = sceneLighting(w,night,{action:"adjust",environment,sun:.2,haze:0}).preview!;
  assert.equal(dusk.sun,.2);
  assert.equal(dusk.haze,0);
  assert.ok(dusk.elevation < day.elevation);
  assert.equal(dusk.lamp?.on,true);
  assert.equal(skyPalette(dusk.environment!).horizon,rgba(255,221,238));
  const list = JSON.parse(sceneLighting(w,dusk,{action:"list"}).text);
  assert.deepEqual(list.environment,{...clearDay,...environment});
  for (const patch of [{hour:25},{hour:-1},{visible:"yes"},{seed:1.5},{stars:3},{cloudOpacity:-1},
      {cloudScale:0},{clouds:null},{zenith:"#abcd"}]) {
    assert.throws(()=>validateLighting({...sun,environment:{...clearDay,...patch}}));
    assert.throws(()=>sceneLighting(w,day,{action:"adjust",environment:patch}));
  }
  assert.throws(()=>sceneLighting(w,day,{action:"adjust",environment:{rain:true}}));
});

test("perspective sky follows direction across positions, aligns with the sun and wraps at the west seam", () => {
  const render = rendererForSnapshot(room());
  const lighting = adjustEnvironment(sun,{hour:6,clouds:0});
  const sample = skySampler(lighting,lighting.environment!);
  const east = cameraBasis(90,lighting.elevation).forward.map(v=>-v) as Vec3;
  assert.ok(red(sample.direction(east))>red(sample.direction([-east[0],0,east[2]])));
  const cloudy = adjustEnvironment(lighting,{clouds:.65});
  const skyAt = skySampler(cloudy,cloudy.environment!);
  assert.equal(skyAt.direction([-.8,0,.6]),skyAt.direction([-.8,-0,.6]));
  function view(x:number,light:Lighting,yaw=30) {
    const frame = render({size:[96,64],lighting:light,
      perspective:{eye:[x,0,3500],yaw,pitch:35,fov:55,near:1,far:300000}});
    assert.equal(frame.meta.opaquePixels,0);
    return frame.pixels;
  }
  const a = view(0,cloudy);
  assert.ok(a.every(c=>alpha(c)===255));
  assert.deepEqual(a,view(40000,cloudy));
  assert.notDeepEqual(a,view(0,cloudy,90));
  assert.notDeepEqual(a,view(0,adjustEnvironment(cloudy,{seed:999})));
  assert.deepEqual(view(0,lighting),view(0,adjustEnvironment(cloudy,{cloudOpacity:0})));
  const night = adjustEnvironment(lighting,{hour:22,stars:1});
  assert.notDeepEqual(view(0,night),view(0,adjustEnvironment(night,{stars:0})));
});

test("Illustrated interpolates the palette across clock stops and respects custom sky colours",()=>{
  const at=(hour:number,horizon?:string,zenith?:string)=>{
    const light=adjustEnvironment({...sun,illustrated:true},{hour,horizon,zenith});
    return skySampler(light,light.environment!).gradient;
  };
  const dusk=at(18.2),mid=at(18.225),later=at(18.25);
  for(const z of [0,.03,.15,.35,.6,1]) {
    for(const channel of [red,blue]) {
      const expected=(channel(dusk(z))+channel(later(z)))/2;
      assert.ok(Math.abs(channel(mid(z))-expected)<=.51);
    }
    assert.equal(at(0)(z),at(24)(z));
  }
  assert.notEqual(at(18.2,"#001144")(0),dusk(0));
  assert.notEqual(at(18.2,undefined,"#ffeebb")(1),dusk(1));
  assert.equal(at(18.2)(.15),dusk(.15));
});

test("sun and moon have soft rims and the last sunlight fades continuously",()=>{
  for(const [hour,azimuth,elevation] of [[6,90,5],[0,0,43]]) {
    const light=adjustEnvironment(sun,{hour,clouds:0,stars:0});
    const sky=skySampler(light,light.environment!);
    const ray=(angle:number)=>cameraBasis(azimuth,angle).forward.map(v=>-v) as Vec3;
    const profile=Array.from({length:161},(_,i)=>red(sky.direction(ray(elevation+i*.02))));
    assert.ok(profile[0]>profile[160]+20);
    assert.ok(profile.slice(1).every((v,i)=>Math.abs(v-profile[i])<18));
    if(hour===6) {
      const centre=(sun:number)=>skySampler({...light,sun},light.environment!).direction(ray(elevation));
      assert.equal(centre(0),centre(1e-8));
    }
  }
});

test("sky fills uncovered samples only, leaving geometry, Diff, top and isolated backgrounds intact", () => {
  const w = room();
  const render = rendererForSnapshot(w);
  const lighting = adjustEnvironment(sun,{hour:17.75});
  const hidden = adjustEnvironment(lighting,{visible:false});
  const opts: RenderOptions = {size:[64,48],camera:"iso",quality:"full"};
  const a = render({...opts,lighting:hidden});
  const b = render({...opts,lighting});
  assert.deepEqual(a.meta,b.meta);
  assert.ok(a.meta.opaquePixels>0 && a.meta.opaquePixels<a.pixels.length);
  assert.ok(a.pixels.some(c=>alpha(c)>0 && alpha(c)<255));
  assert.ok(b.pixels.every(c=>alpha(c)===255));
  assert.notEqual(b.pixels[0],b.pixels.at(-1));
  assert.equal(b.pixels[0],b.pixels[63]);
  a.pixels.forEach((c,i)=>{if (alpha(c)===255) assert.equal(b.pixels[i],c);});
  assert.deepEqual(render({...opts,lighting,camera:"top"}),render({...opts,lighting:hidden,camera:"top"}));
  assert.deepEqual(renderObject(w.objects.floor,{...opts,lighting}),renderObject(w.objects.floor,{...opts,lighting:hidden}));
  assert.deepEqual(renderComparison(w,w,{...opts,lighting}),renderComparison(w,w,opts));
});

// A rotated shell with two touching rooms and a 5 cm fixture. Leave the
// centre open so the same camera can see floor or missing ceiling.
function indoorScene(enclosed=false,wall=rgba(230,225,222)) {
  const w = createWorld({metersPerUnit:.001});
  const shell = box(w,"shell",40,20,21);
  shell.voxels.fill(0);
  shell.voxels.fill(grey,0,800);
  for (let z=1;z<21;z++) for (let x=0;x<40;x++) {
    shell.voxels[x+40*(20*z)] = shell.voxels[x+40*(19+20*z)] = wall;
  }
  shell.parts = [
    {id:"west",kind:"room",source:"script",boxes:[[0,1,1,19,18,20]]},
    {id:"east",kind:"room",source:"script",boxes:[[20,1,1,39,18,20]]},
  ];
  placeInstance(w,{id:"house",objectId:"shell",at:[-1000,-1000,-100],yaw:90});
  const bulb = box(w,"lamp",3,3,3,20);
  if (!enclosed) bulb.voxels.fill(0);
  bulb.voxels[13] = rgba(255,230,200);
  bulb.parts = [{id:"bulb",kind:"bulb",boxes:[[1,1,1,1,1,1]],source:"script"}];
  placeInstance(w,{id:"a",objectId:"lamp",at:[-450,0,1200]});
  return w;
}

test("room fill follows transformed room boundaries, emitter occlusion, wall reflectance and clip",()=>{
  const w = indoorScene();
  const base = {...sky,lamp};
  const lit = {...base,bounce:1};
  const a = floor(w,lit);
  assert.ok(red(a)>red(floor(w,base)));
  assert.ok(red(a)>red(floor(indoorScene(false,rgba(20,20,20)),lit)));
  const other:RenderOptions = {...floorView,perspective:{...floorView.perspective!,eye:[50,1300,300]}};
  assert.deepEqual(renderWorld(w,{...other,lighting:lit}),renderWorld(w,{...other,lighting:base}));
  assert.equal(floor(w,lit,[-100,900]),floor(w,base,[-100,900]));
  const sealed = indoorScene(true);
  assert.equal(floor(sealed,lit),floor(sealed,sky));
  const inspect = (world: World) => JSON.parse(sceneLighting(world,sky,{action:"list",objectId:"lamp"}).text).rows[0];
  const trapped = inspect(sealed);
  assert.equal(trapped.on,0);
  assert.equal(trapped.sampleInstance,"a");
  assert.deepEqual(trapped.escapeAtHalfMetre[0],{centerMetres:[-.375,.075,1.275],down:false,lower:0,upper:0});
  assert.equal(inspect(w).escapeAtHalfMetre[0].down,true);
  const simple = room();
  assert.deepEqual(renderWorld(simple,{...floorView,lighting:lit}),renderWorld(simple,{...floorView,lighting:base}));
});

test("preview ceilings are indoor backgrounds only and changing rooms refreshes a warm renderer",()=>{
  const w = indoorScene();
  const render = rendererForSnapshot(w);
  const lighting = sceneLighting(w,{...sky,lamp},{action:"adjust",ceilings:true,bounce:.75}).preview!;
  const off = {...lighting,ceilings:false};
  const up:RenderOptions = {size:[1,1],perspective:{...floorView.perspective!,pitch:90}};
  const a = render({...up,lighting});
  assert.ok(a.pixels[0]);
  assert.equal(a.meta.opaquePixels,0);
  assert.equal(render({...up,lighting:off}).pixels[0],0);
  assert.deepEqual(render({...up,lighting}),a);
  assert.equal(render({...up,lighting,clip:[0,1500]}).pixels[0],0);
  assert.equal(render({...up,lighting,perspective:{...up.perspective!,eye:[0,0,2300]}}).pixels[0],0);
  assert.deepEqual(render({size:[24,24],camera:"iso",lighting}),render({size:[24,24],camera:"iso",lighting:off}));
  assert.deepEqual(renderComparison(w,w,{...up,lighting}),renderComparison(w,w,up));
  assert.deepEqual(render({...floorView,lighting}),render({...floorView,lighting:off}));
  for (const patch of [{bounce:-.01},{bounce:2.1},{bounce:NaN},{ceilings:"on"}]) {
    assert.throws(()=>sceneLighting(w,sky,{action:"adjust",...patch}));
  }
});
