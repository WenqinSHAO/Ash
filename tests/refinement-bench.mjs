// Compare an authored survey and its patch on the same immutable geometry.
// Saved project code is measured as text only. No project writes or LLM calls.
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {ProjectStore} from "../src/store/project.ts";
import {TurnSession} from "../src/agent/session.ts";
import {procedureRuntime} from "../src/agent/procedures.ts";
import {createWorld,addObject,placeInstance} from "../src/core/model.ts";
import {runScript} from "../src/dsl/sandbox.ts";

const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const path="projects/saint-louis";
function runtime(world,procedures=[],planId) {
  const store={procedures:()=>structuredClone(procedures),saveProcedures:()=>{}};
  return procedureRuntime(new TurnSession({store,runId:"bench",baseWorld:world,baseRevision:29,locked:new Map()}),planId);
}

// The old survey repeatedly asks for bounds already available in each row.
const code=`const lamps=scene.instances(params.model);
const rows=[];
for(const i of lamps) {
  const height=scene.measure(i.id).size[2];
  if(height<params.minHeight)continue;
  rows.push({id:i.id,height,ground:i.min[2],top:i.max[2]});
}
rows.sort((a,b)=>a.ground-b.ground);
return {count:rows.length,lowest:rows.slice(0,params.limit),highest:rows.slice(-params.limit)};`;
const params={model:"street-lamp",minHeight:0,limit:2};
const cases=[{...params,minHeight:1,limit:4},{...params,minHeight:99}];
const create={code,params,saveAs:"survey",summary:"Lowest and highest fixtures by ground elevation in metres"};
const patch={action:"refine",id:"survey@1",find:"scene.measure(i.id).size[2]",replace:"i.max[2]-i.min[2]",cases};

async function run(label,world) {
  const agent=runtime(world);
  const original=await agent.execute("calculate",create);
  const start=performance.now();
  const result=await agent.execute("procedures",patch);
  const ms=Math.round(performance.now()-start);
  assert.equal(result.changed,false);
  assert.equal(result.procedure.id,"survey@2");
  assert.equal(result.cases.length,3);
  assert(result.cases.every(c=>c.queries===1 && c.previousQueries===132));
  const improved=await agent.execute("calculate",{use:"survey@2"});
  assert.deepEqual(improved.value,original.value);
  assert.equal(improved.value.count,131);
  const rewrite={action:"refine",id:patch.id,code:code.replace(patch.find,patch.replace),cases};
  console.log(label,{patchBytes:bytes(patch),rewriteBytes:bytes(rewrite),reportBytes:bytes(result),
    cases:result.cases.length,comparisonMs:ms,queriesBefore:original.queries,queriesAfter:improved.queries});
  assert(bytes(patch)<bytes(rewrite));
}

const synthetic=createWorld({metersPerUnit:.001});
addObject(synthetic,runScript('const s=stack({w:1,d:1,h:4});s.box([0,0,0],[0,0,3],"#ffaa55");return s;',
  {name:"street-lamp",density:2}));
for(let i=0;i<131;i++)placeInstance(synthetic,{objectId:"street-lamp",id:"lamp"+i,at:[i*1000,0,i*20]});
await run("synthetic",synthetic);
if(existsSync(path+"/project.json")) {
  const town=ProjectStore.readOnly(path).loadWorldAtRevision(29);
  await run("Saint-Louis r29",town);
  const saved=path+"/workspace/procedures.json";
  if(existsSync(saved))for(const p of JSON.parse(readFileSync(saved,"utf8"))) {
    if(!["slomit@1","slclear@1"].includes(p.id))continue;
    const agent=runtime(town,[p],p.planId);
    const now=await agent.execute("procedures",{action:"read",id:p.id});
    const old={...now,dependencies:p.dependencies};
    const deps=await agent.execute("procedures",{action:"dependencies",id:p.id});
    assert.deepEqual(deps.models,p.dependencies.models.slice(0,40));
    console.log(p.id,{oldReadBytes:bytes(old),readBytes:bytes(now),sourceBytes:Buffer.byteLength(p.code)});
  }
}
