// Replay only the filenames in historical failed view_image calls against
// today's checkout. No commands, geometry writes or provider calls.
import {readdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {workspacePreview} from "../src/agent/coding-workspace.ts";
import {usageSummary} from "../src/agent/resources.ts";

const roots=process.argv.slice(2);
if(!roots.length)throw Error("Supply one or more local project directories.");
const before=process.env.ASH_BEFORE;
const after=process.env.ASH_AFTER;
const stats={runs:0,incomplete:0,renderSizeFailures:0,failedPreviews:0,recovered:0,missing:0,other:0};
const all=[],closing=[];
for(const root of roots){
  for(const name of readdirSync(join(root,"runs")).filter(p=>p.endsWith(".json")).sort()){
    const run=JSON.parse(readFileSync(join(root,"runs",name),"utf8"));
    if((after && run.createdAt<after) || (before && run.createdAt>=before) ||
        run.codingWorkspace!=="hybrid" || run.backend!=="deepseek-thin" || run.model!=="deepseek-flash" || !run.proposalId)continue;
    const calls=run.modelCalls??[];
    if(!calls.length || usageSummary(calls).reported!==calls.length){stats.incomplete++;continue}
    stats.runs++;
    all.push(...calls);
    const submit=run.toolCalls.find(t=>t.name==="submit_proposal" && !t.error);
    if(submit && submit.modelCall===calls.length-1)closing.push(calls.at(-1));
    for(const t of run.toolCalls){
      if(!t.error)continue;
      if(t.name==="render_view" && t.error.includes("size must be"))stats.renderSizeFailures++;
      if(t.name!=="view_image" || typeof t.arguments.file!=="string")continue;
      stats.failedPreviews++;
      try{
        const png=await workspacePreview(root,t.arguments.file);
        if(png.length>2097152 || png.readUInt32BE(16)>1024 || png.readUInt32BE(20)>1024)throw Error("outside limits");
        stats.recovered++;
      }catch(e){
        if(/ENOENT/.test(e.message))stats.missing++;
        else stats.other++;
      }
    }
  }
}
console.log({stats,all:usageSummary(all),closing:usageSummary(closing)});
