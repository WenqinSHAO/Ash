// Local, read-only replay. Neither chat text nor scene IDs are sent to a provider.
// Compare today's deterministic pass to what the building agents actually saved.
// Historical availability of brief tools varied, so raw counts are descriptive.
import {existsSync} from "node:fs";
import {ProjectStore} from "../src/store/project.ts";
import {capturePhotos} from "../src/agent/photos.ts";

const cuts={appartment:"m-my8rdfes-2519","saint-louis":"m-my907ark-714c"};
for(const [project,through] of Object.entries(cuts)){
  const root="projects/"+project;
  if(!existsSync(root+"/chat.json")){console.log(project,"unavailable");continue}
  const store=ProjectStore.readOnly(root),all=store.loadChat().messages;
  const end=all.findIndex(m=>m.id===through);
  if(end<0){console.log(project,"missing historical cutoff");continue}
  const messages=all.slice(0,end+1);
  const user=messages.filter(m=>m.role==="user" && !m.planSubtaskId);
  const notes=user.flatMap(m=>capturePhotos(m));
  let saved=0,failed=0,missingRuns=0;
  const scopes={};
  const runs=new Set(messages.flatMap(m=>m.role==="assistant" && m.runId?[m.runId]:[]));
  for(const id of runs){
    const run=store.getRun(id);
    if(!run){missingRuns++;continue}
    for(const t of run.toolCalls){
      if(t.name!=="remember_instruction")continue;
      if(t.error){failed++;continue}
      saved++;
      const kind=t.arguments.scope.split(":")[0];
      scopes[kind]=(scopes[kind]??0)+1;
    }
  }
  console.log(project,{through,userMessages:user.length,photos:new Set(notes.map(n=>n.ref)).size,
    anchoredPhotos:new Set(notes.filter(n=>n.anchor).map(n=>n.ref)).size,
    runs:runs.size,missingRuns,saved,failed,scopes});
}
