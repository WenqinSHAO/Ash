// Fixed local snapshots. No project writes, provider requests or archived code execution.
import assert from "node:assert/strict";
import { ProjectStore } from "../src/store/project.ts";
import { compute } from "../src/agent/computation.ts";
import { procedureRuntime } from "../src/agent/procedures.ts";
import { TurnSession } from "../src/agent/session.ts";
import { procedureTools,buildToolSchemas } from "../src/agent/tools.ts";
import { instanceBoundsMetres, probe } from "../src/core/spatial.ts";
import { placementContacts } from "../src/core/contacts.ts";

const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const tools=buildToolSchemas(false);
console.log("Extra ordinary scene schema bytes",bytes(tools.concat(procedureTools(false)))-bytes(tools));
async function compare(label,world,models,code,raw,expected) {
  const ms=[];
  let result;
  for (let i=0;i<5;i++) {
    const start=performance.now();
    result=await compute(world,{models,code});
    ms.push(performance.now()-start);
    assert.deepEqual(result.value,expected);
  }
  assert.ok(bytes(result.value)<=5000);
  console.log(label,{rows:expected.length,queries:result.queries,
    rawResultBytes:bytes(raw),returnedBytes:bytes(result.value),
    medianMs:Math.round(ms.sort((a,b)=>a-b)[2])});
}

const town=ProjectStore.readOnly("projects/saint-louis").loadWorldAtRevision(29);
const lamps=town.instances.filter(i=>i.objectId==="street-lamp");
assert.equal(lamps.length,131);
const ground={...town,instances:town.instances.filter(i=>i.objectId.startsWith("ground-c"))};
const hits=lamps.map(i=>{
  const {min,max}=instanceBoundsMetres(town.objects[i.objectId],i,town);
  return probe(ground,[(min[0]+max[0])/2,(min[1]+max[1])/2,20],[0,0,-1],60);
});
assert.ok(hits.every(h=>h.hit));
console.log("Terrain hits",hits.filter(h=>h.hit).length);
await compare("Saint-Louis r29",town,["street-lamp"],`
  const ground=scene.models().map(o=>o.id).filter(id=>id.startsWith("ground-c"));
  return placements.map(i=>{
    const [x,y]=i.center, h=scene.probe([x,y,20],[0,0,-1],60,ground);
    return [i.id,h.hit ? h.position[2] : null];
  });`,hits,hits.map((h,k)=>[lamps[k].id,h.hit ? h.position[2] : null]));

// Stress the edit and validation path against the same snapshot. Deliberately
// ignore paved surfaces to test what a terrain-only rule would get wrong.
const session=new TurnSession({baseWorld:town,baseRevision:29,runId:"bench",
  locked:new Map(),store:{procedures:()=>[]}});
const runtime=procedureRuntime(session);
const original=structuredClone(town.instances);
const preview=await runtime.execute("calculate",{kind:"batch",models:["street-lamp"],code:`
  const ground=scene.models().map(o=>o.id).filter(id=>id.startsWith("ground-c"));
  return placements.map(i=>{
    const [x,y]=i.center, h=scene.probe([x,y,20],[0,0,-1],60,ground);
    return {op:"move",instanceId:i.id,at:[i.min[0],i.min[1],h.position[2]],anchor:"origin"};
  });`});
assert.equal(preview.simulation.updated,131);
assert.deepEqual(session.currentWorld().instances,original);
await runtime.execute("apply_batch",{batchId:preview.batchId});
assert.deepEqual(town.instances,original);
const staged=session.currentWorld().instances.filter(i=>i.objectId==="street-lamp");
staged.forEach((i,k)=>assert.deepEqual(i,{...lamps[k],origin:[...lamps[k].origin.slice(0,2),
  Math.round(hits[k].position[2]/town.metersPerUnit)]}));
const changed=staged.filter((i,k)=>i.origin[2]!==lamps[k].origin[2]).length;
assert.equal(changed,20);
assert.ok(preview.simulation.counts.introduced>0);
console.log("Terrain-only draft",preview.simulation.counts,"changed heights",changed,
  "example",preview.simulation.issues[0]);

const flat=ProjectStore.readOnly("projects/appartment").loadWorldAtRevision(57);
const models=["chair-wood","office-chair-black","drying-rack"];
const furniture=flat.instances.filter(i=>models.includes(i.objectId));
assert.equal(furniture.length,5);
const contacts=furniture.map(i=>placementContacts(flat,i.id));
await compare("Apartment r57",flat,models,`
  return placements.map(i=>{
    const c=scene.contacts(i.id);
    return [i.id,c.supports,c.complete];
  });`,contacts.map(({supports,touches,complete})=>({supports,touches,complete})),
  contacts.map((c,k)=>[furniture[k].id,c.supports,c.complete]));
