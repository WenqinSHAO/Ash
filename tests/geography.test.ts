import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {ProjectStore} from "../src/store/project.ts";
import {bounds,local,measureFeature,parseOverpass,project,register} from "../src/agent/geography.ts";
import {featureQuery,importMap,mapRuntime} from "../src/agent/maps.ts";
import {addObject,placeInstance} from "../src/core/model.ts";
import {runScript} from "../src/dsl/sandbox.ts";

const p=(x:number,y:number)=>({lon:x/10000,lat:-y/10000});
const coords=[p(0,0),p(4,0),p(4,4),p(0,4),p(6,0),p(1,1)];
function way(id:number,name:string,nodes:number[],tags={}) {
  return {type:"way",id,tags:{highway:"residential",name,...tags},nodes,geometry:nodes.map(n=>coords[n])};
}
const roads=[way(1,"Rue du Château",[0,1]),way(2,"East",[2,1]),way(3,"South",[2,3]),
  way(4,"West",[3,0]),way(5,"East",[1,4]),way(6,"Dead end",[0,5])];
const building={type:"way",id:9,tags:{building:"yes",name:"Hall"},geometry:[p(1,1),p(3,1),p(3,3),p(1,3),p(1,1)]};
const fixture=Buffer.from(JSON.stringify({elements:[...roads,building]}));
function makeStore() {
  return ProjectStore.open(fs.mkdtempSync(path.join(os.tmpdir(),"ash-geo-")),{createIfMissing:true});
}

test("blocks use shared nodes and remove dead ends, independent of digitising direction",()=>{
  const sheet=parseOverpass(JSON.parse(fixture.toString()));
  const block=sheet.features.find(f=>f.kind==="block")!;
  assert.equal(sheet.features.filter(f=>f.kind==="block").length,1);
  assert.deepEqual(block.edges?.sort(),["way/1","way/2","way/3","way/4"]);
  assert.equal(featureQuery(sheet,{block:block.id,kind:"building"}).rows[0].name,"Hall");
  assert.equal(featureQuery(sheet,{kind:"junction",find:"chateau east"}).rows[0].id,"node/1");
  for(const first of [{...roads[0],nodes:[98,99]},way(1,"Overpass",[0,1],{bridge:"yes"}),way(1,"Track",[0,1],{highway:"service"})]) {
    const m=parseOverpass({elements:[first,...roads.slice(1)]});
    assert.equal(m.features.some(f=>f.kind==="block"),false);
  }
  assert(!parseOverpass({elements:roads},[-.0001,-.0003,.0005,.0001]).features.some(f=>f.kind==="block"));
});

test("split multipolygons retain courtyards, partial data never invents an edge",()=>{
  const members=[{type:"way",role:"outer",geometry:building.geometry.slice(0,3)},
    {type:"way",role:"outer",geometry:building.geometry.slice(2).reverse()},
    {type:"way",role:"inner",geometry:[p(1.5,1.5),p(2.5,1.5),p(2.5,2.5),p(1.5,2.5),p(1.5,1.5)]}];
  const relation={type:"relation",id:90,tags:{type:"multipolygon",building:"yes"},members};
  const sheet=parseOverpass({elements:[relation]});
  const f=sheet.features[0];
  assert.equal(f.holes?.length,1);
  assert(Math.abs(measureFeature(f).areaM2!-369.28)<1);
  assert.throws(()=>parseOverpass({elements:[{...relation,members:members.slice(1)}]}));
  assert.throws(()=>parseOverpass({elements:[relation],remark:"timed out"}));
  assert.throws(()=>parseOverpass({elements:[{type:"way",geometry:[null]}]}));
});

test("rigid alignment preserves distances, reports withheld error and never reflects",()=>{
  const f=register([{mapXY:[1,1],sceneXY:[10,5]},{mapXY:[4,1],sceneXY:[10,8]},
    {mapXY:[1,4],sceneXY:[10,5],check:true}]);
  assert.deepEqual(project([2,2],f),[9,6]);
  assert.deepEqual(f.errorsM,[0,0,3]);
  assert.equal(f.rmsM,0);
  assert.throws(()=>register([{mapXY:[1,1],sceneXY:[0,0]},{mapXY:[1,1],sceneXY:[1,2]}]));
  assert(local([2,48],[2.001,48.001])[1]<0);
});

test("map cache survives restart, network and saves respect inspection mode",async()=>{
  const store=makeStore(),world=store.loadCurrentWorld(),snapshot=store.snapshotId();
  let requests=0;
  const online=mapRuntime(store,true,async()=>{requests++;return fixture});
  const area={bbox:[0,-.001,.001,0]};
  await assert.rejects(online.execute("load_map",area,world,true));
  await assert.rejects(online.execute("load_map",{bbox:[1,1,2,2]},world));
  await online.execute("load_map",area,world);
  await online.execute("load_map",area,world);
  assert.equal(requests,1);
  const reopened=ProjectStore.open(store.root),runtime=mapRuntime(reopened,false);
  const map=runtime.list()[0].id;
  await runtime.execute("load_map",area,world);
  await assert.rejects(runtime.execute("load_map",{bbox:[0,0,.001,.001]},world));
  const args={map,anchors:[{junction:"node/1",sceneXY:[1,1]},{mapXY:[0,0],sceneXY:[3,3]}]};
  await runtime.execute("align_map",args,world,true);
  assert(runtime.preview());
  assert.equal(reopened.maps()[0].frame,undefined);
  await assert.rejects(runtime.execute("align_map",{...args,save:true},world,true));
  await runtime.execute("align_map",{...args,save:true},world);
  await assert.rejects(runtime.execute("align_map",{...args,save:true},world));
  assert(store.maps()[0].frame);
  assert.equal(store.snapshotId(),snapshot);
  assert.throws(()=>store.mapSheet("../project"));
  assert.throws(()=>importMap(store,Buffer.from("invalid")));
});

test("projected voxel silhouette distinguishes an L from a square with the same bounds",async()=>{
  const store=makeStore(),world=store.loadCurrentWorld();
  const map=importMap(store,fixture).id;
  const m=store.mapSheet(map);
  const [x,y,a,b]=bounds(m.features.find(f=>f.kind==="building")!.paths);
  const model=runScript('const s=stack({w:22,d:22,h:1});s.box([0,0,0],[10,21,0],"#eeeeee");s.box([11,0,0],[21,10,0],"#eeeeee");return s;', {name:"hall",density:1});
  addObject(world,model);
  placeInstance(world,{id:"hall",objectId:"hall",at:[0,0,0],yaw:90});
  const runtime=mapRuntime(store,false),pairs=[{id:"way/9",instanceIds:["hall"]}];
  await assert.rejects(runtime.execute("compare_map",{map,pairs},world));
  await runtime.execute("align_map",{map,anchors:[{mapXY:[x,y],sceneXY:[0,0]},{mapXY:[a,b],sceneXY:[a-x,b-y]}]},world);
  const result=await runtime.execute("compare_map",{map,pairs},world);
  assert("rows" in result && "note" in result);
  const row=result.rows[0];
  assert((row.boundsIoU??0)>.96 && row.silhouette && Math.abs(row.silhouette.iou-.75)<.03);
  await assert.rejects(runtime.execute("compare_map",{map,pairs:[{id:"way/9",instanceIds:["unknown"]}]},world));
});
