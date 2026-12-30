import {studyReport} from "../eval/field-study.ts";
import {studyReview} from "../eval/field-review.ts";
import {fieldStudy} from "./field-study.ts";
import {runAgentTurn} from "../agent/harness.ts";
import {dynamicTools} from "../agent/codex.ts";
import {ProjectStore} from "../store/project.ts";
import {tmpdir} from "node:os";
import {existsSync,mkdtempSync,rmSync,statSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {deepSeekKeyProblem} from "../agent/deepseek.ts";
import {startAppServer,isBackend} from "../app/server.ts";
import {domeComparison} from "../eval/dome-comparison.ts";
import {arms,prepareTrials,trialReport,trials,type DomeExample} from "../eval/coding.ts";

const [action="help",id="arcade",backend=process.env.ASH_BACKEND??"codex"]=process.argv.slice(2);
const study=["study","transfer","results","seed"].includes(action);
const root=resolve(process.env.ASH_TRIAL_ROOT || (study?"out/hybrid-study":"out/coding-trials"));

if(action==="study" || action==="transfer" || action==="seed") {
  await fieldStudy(root,action);
} else if(action==="profile") {
  // Capture both tool protocols using fixture clients without an app server
  // or model request. Do not write synthetic turns into a player’s trials.
  const temp=mkdtempSync(join(tmpdir(),"ash-input-"));
  try {
    const dir=join(temp,"comparison");
    prepareTrials(dir);
    const rows:object[]=[];
    for(const nativeTools of [false,true])for(const arm of arms) {
      const store=ProjectStore.open(join(dir,arm,"dome"));
      const result=await runAgentTurn({store,userText:trials.dome.prompts[0],referenceIds:["ref-0001"],
        codingWorkspace:arm==="sdk"?"sdk":arm==="workspace",client:{model:"fixture",backend:"fixture",nativeTools,
          async chat(messages,tools) {
            const instructions=Buffer.byteLength(String(messages[0].content));
            const schemas=Buffer.byteLength(JSON.stringify(nativeTools?dynamicTools(tools):tools));
            const guide=arm==="baseline" ? 0 : statSync(join(import.meta.dirname,"../agent",
              arm==="sdk"?"scene-sdk.md":"sdk/README.md")).size;
            rows.push({adapter:nativeTools?"codex":"direct",arm,functions:tools.length,instructions,schemas,bytes:instructions+schemas,
              guide,withGuide:instructions+schemas+guide});
            return {content:"Measured",finish:"stop",toolCalls:[]};
          }
        }});
      if(result.error)throw Error(result.error);
    }
    console.table(rows);
  } finally {rmSync(temp,{recursive:true,force:true})}
} else if(action==="prepare") {
  prepareTrials(root);
  console.log("Created matched projects in",root);
} else if(action==="visual") {
  const examples:DomeExample[]=[];
  trialReport(root,examples);
  if(!examples.length)throw Error("No matching dome proposals yet.");
  const output=join(root,"dome-comparison.html");
  writeFileSync(output,domeComparison(examples));
  console.log(output);
} else if(action==="report" || action==="results") {
  const images=new Map<string,string[]>();
  const rows=study?studyReport(root,images):trialReport(root);
  if(!rows.length)console.log("No runs yet. Launch a trial and send the first prompt.");
  else {
    console.table(rows.map(({seconds,modelSeconds,tokens,cached,uncached,output,modelCalls,tools,errors,git,trajectory,...row})=>row));
    console.table(rows.map(({arm,id,turn,seconds,modelSeconds,tokens,cached,uncached,output,modelCalls,tools,errors,git})=>
      ({arm,id,turn,seconds,modelSeconds,tokens,cached,uncached,output,modelCalls,tools,errors,git})));
    for(const row of rows)console.log(row.arm,row.id,"turn",row.turn,row.trajectory);
    if(study) {
      const file=join(root,"review.html");
      writeFileSync(file,studyReview(rows,images));
      console.log("Visual comparison",file);
    }
  }
} else if(action==="baseline" || action==="workspace" || action==="sdk") {
  if(!isBackend(backend))throw Error("Choose codex, deepseek or codex-deepseek.");
  const problem=deepSeekKeyProblem();
  if(backend!=="codex" && problem)throw Error(problem);
  if(!Object.hasOwn(trials,id))throw Error("Choose arcade, tea or dome.");
  if(!existsSync(root))prepareTrials(root);
  const projectsRoot=join(root,action);
  const projectDir=join(projectsRoot,id);
  if(!existsSync(join(projectDir,"project.json")))throw Error("Missing trial project "+projectDir+". Choose a fresh ASH_TRIAL_ROOT for all arms.");
  const app=await startAppServer({projectsRoot,projectDir,port:action==="baseline"?4411:action==="sdk"?4413:4412,
    backend,codingWorkspace:action==="sdk"?"sdk":action==="workspace",
    trialPrompts:Object.fromEntries(Object.entries(trials).map(([id,t])=>[id,t.prompts])),
  });
  console.log(action,trials[id].name,backend,app.url);
  console.log("Use Projects to switch cases. Load prompt 1, send, inspect and accept before prompt 2.");
  console.log("Real model usage starts when you send. Use the same provider for all arms.");
  for(const signal of ["SIGINT","SIGTERM"] as const)process.once(signal,()=>void app.close());
} else {
  console.log("npm run trials -- study | transfer | results | seed | prepare | profile | visual | (baseline|workspace|sdk) [arcade|tea|dome] [codex|deepseek|codex-deepseek] | report");
  if(action!=="help")process.exitCode=1;
}
