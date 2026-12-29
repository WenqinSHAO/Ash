// Count JSON bytes, excluding provider wrappers and any extra model round trips.
// No project writes, model requests or execution of historical code.
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {procedureTools} from "../src/agent/tools.ts";
import {calculationGuide} from "../src/agent/calculation-guide.ts";
import {auditHistory,readProjects} from "../src/eval/history.ts";

const bytes=value=>Buffer.byteLength(JSON.stringify(value));
// Same JSON measurement at 8824835, for the three procedure schemas and
// the unwrapped return value of procedures({action:"api"}).
const before={ordinary:2531,plan:2836,api:2464};
const index=calculationGuide(undefined,true);
const examples=Object.keys(index).filter(k=>k!=="inputs").map(k=>bytes(calculationGuide(k,true))).sort((a,b)=>a-b);
const after={ordinary:bytes(procedureTools(false)),plan:bytes(procedureTools(true)),
  api:bytes(calculationGuide(undefined,false)),withMap:bytes(index),
  exampleMin:examples[0],exampleMax:examples.at(-1),inspection:bytes(procedureTools(false,true))};
console.log("JSON bytes",{before,after});
assert(after.ordinary<=before.ordinary && after.plan<=before.plan);
assert(Math.max(after.api,after.withMap)+after.exampleMax<=before.api);

// Freeze the baseline even as users add projects. Report later work separately.
const cutoff="2026-12-29T22:28:00.491Z";
const root=process.argv[2]??"projects";
if(existsSync(root)) {
  const projects=readProjects(root);
  for(const later of [false,true]) {
    const group=projects.map(p=>({...p,runs:p.runs.filter(r=>(r.createdAt>cutoff)===later)}));
    const {runs,calculator}=auditHistory(group);
    if(runs)console.log(later?"After cutoff":"Through cutoff",cutoff,{runs,...calculator});
  }
}
