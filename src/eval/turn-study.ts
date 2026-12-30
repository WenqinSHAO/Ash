// Both arms start with the signs already aligned east. No history, reference,
// camera selection, accepted intermediate draft or evaluator feedback.
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {runAgentTurn} from "../agent/harness.ts";
import type {AgentClient} from "../agent/deepseek.ts";
import {ProjectStore} from "../store/project.ts";
import {projectReport} from "./coding.ts";
import {street} from "./field-study.ts";

const survey="From eye [0,6,1.6] m find the largest common ground-centre Y on the 0.1 m grid from 0.9 to 2.0 m where each blue window is at least 75% clear. Count rays from the eye to every blue pane voxel centre (14 × 24 each) reaching the building before a sign. Only the sign row Y may change. Report the chosen Y, worst count and next grid failure. No plan.";
const apply="Move the whole sign row to the Y you found. Keep X, Z, yaw, identities and all models fixed. Verify the draft from that eye. Include the worst count and next grid failure in your answer. Submit one proposal, no plan.";
const prompts={
  combined:[survey+" "+apply],
  split:[survey+" Stop after the survey. Do not edit or propose yet.",apply],
};
type Arm=keyof typeof prompts;
const arms=["combined","split"] as const;

export function turnReport(root:string) {
  return arms.flatMap(arm=>{
    const dir=join(root,arm),store=ProjectStore.readOnly(dir);
    // Only the edit is scored as street round two.
    const task={...street,prompts:[prompts.split[0],prompts[arm].at(-1)!] as [string,string]};
    return projectReport(dir,arm,"street",task).map(({round,ref,...row})=>{
      const run=store.getRun(row.runId)!;
      return {...row,phase:round==="custom"?"custom":round===1?"survey":arm==="split"?"apply":"both",
        historyBytes:run.sceneContext?.historyBytes,contextBytes:run.sceneContext?.contextBytes,
        historyReads:run.toolCalls.filter(c=>c.name==="read_history" && !c.error).length,
        peakPromptTokens:Math.max(0,...(run.modelCalls??[]).map(c=>c.usage?.prompt_tokens??0)) || undefined};
    });
  });
}

// A split has two budgets. Compare both turns together and distinguish the
// largest individual context from cumulative provider usage.
export function turnTotals(rows:ReturnType<typeof turnReport>) {
  return arms.map(arm=>{
    const group=rows.filter(r=>r.arm===arm);
    const sum=(field:"seconds"|"modelCalls"|"uncached"|"output"|"errors")=>
      group.length && group.every(r=>r[field]!==undefined)
        ? group.reduce((n,r)=>n+r[field]!,0):undefined;
    const final=group.find(r=>r.phase==="both" || r.phase==="apply");
    return {arm,turns:group.length,optimal:final?.optimal,issues:final?.issues,
      seconds:sum("seconds"),modelCalls:sum("modelCalls"),errors:sum("errors"),
      peakPromptTokens:Math.max(0,...group.map(r=>r.peakPromptTokens??0)) || undefined,
      uncached:sum("uncached"),output:sum("output")};
  });
}

export async function runTurnStudy(root:string,client:()=>AgentClient,reverse=false,
  progress:(msg:string)=>void=()=>{}) {
  // Exclusive creation prevents a retry from billing for the same projects twice.
  mkdirSync(root,{recursive:false});
  const order=reverse?[...arms].reverse():arms;
  for(const arm of order) {
    const store=ProjectStore.open(join(root,arm),{createIfMissing:true,name:"Turn study · "+arm});
    store.addRevision(street.world(1),{reason:"Matched street"});
  }
  for(const arm of order) {
    const store=ProjectStore.open(join(root,arm));
    const base=store.snapshotId();
    for(const [index,userText] of prompts[arm].entries()) {
      progress(arm+" "+(index+1)+"/"+prompts[arm].length);
      const result=await runAgentTurn({store,userText,codingWorkspace:"hybrid",webEnabled:false,client:client()});
      if(result.error)throw Error(result.error);
      if(store.snapshotId()!==base)throw Error("Trial scene changed outside review.");
      if(arm==="split" && index===0 && (result.proposalId || result.run.planId))
        throw Error("Survey proposed work. Stopping before the dependent request.");
    }
  }
  const rows=turnReport(root);
  writeFileSync(join(root,"results.json"),JSON.stringify(rows,null,2));
  return rows;
}
