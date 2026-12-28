// Fixed unlit camera paths at Saint-Louis revision 64. Read-only.
// Hashes from 5bbeff5 guard visibility, colour and equal-depth ordering.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {ProjectStore} from "../src/store/project.ts";
import {rendererForSnapshot} from "../src/core/render.ts";

const world=ProjectStore.readOnly(process.argv[2]??"projects/saint-louis").loadWorldAtRevision(64);
const draw=rendererForSnapshot(world),m=world.metersPerUnit;
const hashes={walk:"f3bad1dba144b71e3ee3",orbit:"3150fd5a481ccfe7c34c",sweep:"69a05dc01c2d571a9188"};
for(const [mode,expected] of Object.entries(hashes)){
  const hash=createHash("sha256"),times=[];
  for(let i=-4;i<24;i++){
    const yaw=mode==="sweep"?i*15:180+1.5*(i-10);
    const options=mode==="orbit" ?
      {camera:{yaw,elevation:22,scale:6*m,target:[113,221,17].map(n=>n/m)}} :
      {perspective:{eye:[113,174,10].map(n=>n/m),yaw,pitch:10,fov:70,near:.03/m,far:300/m}};
    const t=performance.now(),pixels=draw({...options,size:[240,180]}).pixels;
    if(i>=0){times.push(performance.now()-t);hash.update(pixels)}
  }
  times.sort((a,b)=>a-b);
  const digest=hash.digest("hex").slice(0,20);
  console.log(mode,{digest,medianMs:times[12],p95Ms:times[22]});
  assert.equal(digest,expected);
}
