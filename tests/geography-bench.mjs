// Fixed Saint-Louis regression. No network, provider calls or project writes.
// node tests/geography-bench.mjs path/to/versailles-osm.json
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {ProjectStore} from "../src/store/project.ts";
import {importMap,mapRuntime,attribution} from "../src/agent/maps.ts";
const input=process.argv[2]??"out/saint-louis-map-review/versailles-osm.json";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ash-geo-bench-"));
try {
  const local=ProjectStore.open(dir,{createIfMissing:true});
  const data=fs.readFileSync(input);
  const started=performance.now();
  const sheet=importMap(local,data);
  const ms=performance.now()-started;
  const source=ProjectStore.readOnly("projects/saint-louis");
  const runtime=mapRuntime(local,false),map=sheet.id;
  const world=source.loadWorldAtRevision(39);
  const query=options=>runtime.execute("query_map",{map,...options},world,true);
  // Approximate scene crossings selected independently of the cathedral.
  const anchors=[
    {junction:"node/14041093406",sceneXY:[64,117]}, // Joffre × Leclerc
    {junction:"node/125629783",sceneXY:[64,328]}, // Joffre × Anjou
    {junction:"node/125627896",sceneXY:[169,117],check:true}, // Saint-Honoré × Leclerc
  ];
  const blocks=await query({kind:"block",find:"Joffre Saint-Honoré Leclerc"});
  assert.equal(blocks.total,1);
  const church=await query({block:blocks.rows[0].id,find:"Cathédrale Saint-Louis",kind:"building"});
  assert.equal(church.rows[0].id,"way/74627467");
  const fit=await runtime.execute("align_map",{map,anchors},world,true);
  assert(fit.frame.errorsM[2]>4 && fit.frame.errorsM[2]<5);
  const pairs=[{id:church.rows[0].id,instanceIds:["cathedral-facade#1","cathedral-choir#1","cathedral-dome#1"]}];
  const revisions=[];
  for(const revision of [39,64]) {
    const scene=source.loadWorldAtRevision(revision);
    const audit=await runtime.execute("compare_map",{map,pairs},scene,true);
    const {boundsIoU,silhouette,sceneMinusMapM}=audit.rows[0];
    assert(silhouette && silhouette.iou>0 && silhouette.iou<=1);
    revisions.push({revision,boundsIoU,silhouette,sceneMinusMapM});
  }
  assert(!local.maps()[0].frame);
  console.log(JSON.stringify({attribution,date:sheet.date,sourceBytes:data.length,importMs:Math.round(ms),
    counts:sheet.counts,block:blocks.rows[0].name,frame:fit.frame,
    featureQueryBytes:Buffer.byteLength(JSON.stringify(church)),revisions},null,2));
} finally {fs.rmSync(dir,{recursive:true,force:true})}
