// Fixed snapshots are optional. No provider calls, writes or archived scripts.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { ProjectStore } from "../src/store/project.ts";
import { compute } from "../src/agent/computation.ts";
import { addObject,createWorld,placeInstance } from "../src/core/model.ts";
import { runScript } from "../src/dsl/sandbox.ts";

// Discover bounded pockets of air. The sweep samples every 20 mm, then
// refines each detected pocket with two rays. Seeded rays are a useful
// alternative when an earlier survey already located one pocket.
const methods={
  sweep:`
    const {x,y,lo,hi}=params, gaps=[];
    let occupied=false;
    for(let i=0;i<Math.round((hi-lo)/.02);i++){
      const p=[x,y,lo+.01+i*.02];
      const solid=scene.probe(p,[0,0,1],.000001).hit;
      if(occupied && !solid){
        const a=scene.probe(p,[0,0,-1],hi-lo),b=scene.probe(p,[0,0,1],hi-lo);
        if(a.hit && b.hit) gaps.push(Math.round((a.distance+b.distance)*1000));
      }
      occupied=solid;
    }
    return gaps;`,
  seeded:`
    const {x,y,lo,hi,seed}=params;
    const a=scene.probe([x,y,seed],[0,0,-1],hi-lo),b=scene.probe([x,y,seed],[0,0,1],hi-lo);
    return a.hit && b.hit?[Math.round((a.distance+b.distance)*1000)]:[];`,
  profile:`
    const {x,y,lo,hi}=params;
    return scene.profile([x,y,lo],[x,y,hi]).runs
      .filter(r=>!r.ids.length && r.lo>lo && r.hi<hi).map(r=>Math.round(r.length*1000));`
};

async function compare(label,world,params,mm) {
  const rows=[];
  for(const [method,code] of Object.entries(methods)){
    const times=[];
    let result;
    for(let i=0;i<5;i++){
      const start=performance.now();
      result=await compute(world,{models:[],code,params});
      times.push(performance.now()-start);
      assert.deepEqual(result.value,method==="sweep" && mm===4 ? [] : [mm]);
    }
    rows.push({method,queries:result.queries,medianMs:+times.sort((a,b)=>a-b)[2].toFixed(1),
      gapsMm:result.value,codeBytes:Buffer.byteLength(code),resultBytes:Buffer.byteLength(JSON.stringify(result.value))});
  }
  console.log(label,JSON.stringify(rows));
}

const w=createWorld({metersPerUnit:.001});
addObject(w,runScript('const s=stack({w:1,d:1,h:1});s.set(0,0,0,"#abcdef");return s;',{name:"slab",density:10}));
for(const z of [0,104])placeInstance(w,{id:"s"+z,objectId:"slab",at:[0,0,z]});
await compare("synthetic",w,{x:.05,y:.05,lo:0,hi:.2,seed:.102},4);
for(const [project,rev,params,mm] of [
  ["saint-louis",86,{x:133.71,y:265.801,lo:19.2,hi:20,seed:19.534},132],
  ["appartment",59,{x:7.12,y:3.9205,lo:0,hi:2,seed:.125},50]
]){
  const dir="projects/"+project;
  if(!existsSync(dir+"/project.json")){ console.log("Skipping unavailable",project); continue; }
  const store=ProjectStore.readOnly(dir);
  if(store.info().maxRevision<rev){console.log("Skipping unavailable",project,rev);continue;}
  const rec=store.getRevision(rev);
  const world=store.loadWorldAtRevision(rev);
  await compare(project+" r"+rev+" "+(rec.snapshotId??rec.createdAt),world,params,mm);
  if(project==="saint-louis") await choir(world);
}

// Reconstruct the r86 choir survey from its bounds and levels. Independently
// check all cells against the stored voxel grid, including the empty rows.
async function choir(world) {
  const id="cathedral-choir",obj=world.objects[id],levels=[14,39,55,66];
  const expected=levels.map(z=>Array.from({length:34},(_,r)=>
    Array.from({length:56},(_,x)=>obj.voxels[x+obj.w*(8+r+obj.d*z)]?"#":".").join("")));
  const code=`return params.levels.map(z=>scene.slice(params.id,'z',z).rows.slice(8,42).map(row=>row.slice(0,56)));`;
  const result=await compute(world,{models:[],code,params:{levels,id}});
  assert.deepEqual(result.value,expected);
  assert.equal(result.queries,4);
  console.log("Saint-Louis choir", {cells:expected.flat().join("").length,queries:result.queries,
    maskBytes:Buffer.byteLength(JSON.stringify(result.value))});
}
