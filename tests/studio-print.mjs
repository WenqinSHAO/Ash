// Verify the live treatment against a saved contour gallery. Use --time
// separately for warmed renderer + PNG costs at Studio's display sizes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {rendererForStudio} from "../src/app/viewport.ts";
import {ILLUSTRATED_FAR_M,STUDIO_FAR_M} from "../src/core/camera.ts";
import {encodePng} from "../src/core/png.ts";
import {ProjectStore} from "../src/store/project.ts";
import {studyCamera} from "./study-camera.mjs";
import {terrace} from "./terrace.ts";

const args=process.argv.slice(2),time=args[0]==="--time";
if(time)args.shift();
const [root="projects",folder="out/contours"]=args;
const shots=JSON.parse(fs.readFileSync(path.join(folder,"shots.json"),"utf8"));
const readout=JSON.parse(fs.readFileSync(path.join(folder,"metrics.json"),"utf8"));
const {size,frames,names}=readout;
assert.deepEqual(names,["Print","Pigment","Weight","Both"]);
const gallery=time?null:JSON.parse(fs.readFileSync(path.join(folder,"index.html"),"utf8")
  .match(/=({"names".*});/)[1]).gallery;
let last,checked=0;
for(const [k,shot] of shots.entries()) {
  const {title,project,snapshot,revision,fixture,sunArc}=shot;
  if(time && fixture)continue;
  if(!fixture && (!last || last.snapshot!==snapshot || last.project!==project)) {
    const store=ProjectStore.readOnly(path.join(root,project));
    assert.equal(store.getRevision(revision).snapshotId,snapshot);
    last={project,snapshot,world:store.loadWorldAtRevision(revision)};
  }
  const world=fixture==="terrace"?terrace():last.world;
  const unit=world.metersPerUnit??1,render=rendererForStudio(world);
  function draw(i,size,illustrated,orbit=false) {
    const lighting={...shot.lighting,illustrated};
    if(sunArc)lighting.azimuth=(360+sunArc[0]+(sunArc[1]-sunArc[0])*i/(frames-1))%360;
    if(orbit)return encodePng(render({size,lighting,camera:{yaw:45+i,elevation:35},exactFit:true}));
    const perspective=studyCamera(shot,i,unit,frames);
    perspective.far=(illustrated?ILLUSTRATED_FAR_M:STUDIO_FAR_M)/unit;
    return encodePng(render({size,lighting,perspective}));
  }
  if(!time) {
    assert.equal(gallery[k].title,title);
    for(let i=0;i<frames;i++) {
      const expected=Buffer.from(gallery[k].images[i][3],"base64");
      assert.ok(draw(i,size,true).equals(expected),title+" frame "+i+" differs from D");
      checked++;
    }
    continue;
  }
  for(const [name,lit,ink] of [
    ["Move",[200,125],[160,100]],["Still",[480,300],[480,300]],
    ["Orbit move",[400,300],[240,180]],["Orbit still",[800,600],[800,600]],
  ]) {
    const times=[lit,ink].map((size,index)=>{
      const sample=i=>draw(i,size,index===1,name.startsWith("Orbit"));
      sample(-1);
      const ms=Array.from({length:name==="Orbit still"?3:7},(_,i)=>{
        const start=performance.now();
        sample(i);
        return Math.round(performance.now()-start);
      });
      return ms.sort((a,b)=>a-b)[ms.length>>1];
    });
    console.log(title,name,"Lit / Illustrated (ms)",...times);
  }
}
if(!time)console.log(checked,"Studio frames match D");
