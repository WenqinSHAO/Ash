// Time-ordered replay of calculation help. No execution of saved code,
// provider calls, project changes or use of future turns for suggestions.
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {ProjectStore} from "../src/store/project.ts";
import {calculationReminder,recentCalculations,repetitionSignals} from "../src/agent/repetition.ts";
const cutoff="2026-12-29T22:28:00.491Z";
for(const project of ["saint-louis","test-1","babel-tower","appartment"]) {
  const path="projects/"+project;
  if(!existsSync(path+"/project.json"))continue;
  const store=ProjectStore.readOnly(path);
  const history=[],counts={runs:0,withCalculations:0,starts:0,sameMethodLater:0,similarToExampleLater:0,inTurn:0,maxStartBytes:0};
  const ms=[];
  for(const message of store.loadChat().messages){
    if(message.role!=="assistant"||!message.runId)continue;
    const run=store.getRun(message.runId);
    if(!run || run.createdAt>cutoff || run.request.objectEditId)continue;
    const plan=message.workspaceStep?.planId??message.planId;
    if(run.request.subtaskId || message.workspaceStep || !plan && !run.planningReason && !run.comparison && !run.correction && !run.request.text.startsWith("/map-audit")){
      const start=performance.now();
      // The historical library contained only two helpers. Omit it here
      // to measure opportunities independently of the current library.
      let cached;
      const recent=()=>cached??=recentCalculations(history,plan,id=>store.getRun(id));
      const signals=repetitionSignals(run.id,recent,()=>[]);
      const lead=plan && signals.preview();
      const calculations=run.toolCalls.filter(t=>t.name==="calculate"&&!t.error);
      counts.runs++;
      if(calculations.length)counts.withCalculations++;
      if(lead) {
        counts.starts++;
        counts.maxStartBytes=Math.max(counts.maxStartBytes,Buffer.byteLength(calculationReminder(lead)));
        const sources=signals.examples(lead.method).map(e=>signals.read(e.read,{}));
        assert(sources.length && sources.every(s=>s.runId!==run.id));
        // A lexical match is a weak relevance proxy, never proof of reuse.
        const match=calculations.some(t=>t.arguments?.code?.includes("scene."+lead.method+"("));
        if(match)counts.sameMethodLater++;
        // Check overlap against any available example. Exclude matches
        // with earlier calls within the same turn.
        const example=recent().filter(p=>sources.some(s=>p.run===s.runId && p.call===s.call));
        if(calculations.some(t=>repetitionSignals(run.id,()=>example,()=>[]).observe(t.arguments,t.index,0)))
          counts.similarToExampleLater++;
        if(process.env.DETAIL)console.log(run.id,lead.method,lead.programs,match);
      }
      let hints=0;
      for(const t of calculations){
        let queries=0;
        try{queries=JSON.parse(t.resultText).queries??0}catch{}
        const hint=signals.observe(t.arguments,t.index,queries);
        if(hint){
          const source=signals.read(hint.read,{});
          assert(source.runId!==run.id||source.call<t.index);
          hints++;
        }
      }
      assert(hints<=2);
      counts.inTurn+=hints;
      ms.push(performance.now()-start);
    }
    history.push(message);
  }
  console.log(project,{...counts,p95ms:Math.round(ms.sort((a,b)=>a-b)[Math.floor(.95*ms.length)]??0)});
}
