import {studyReport} from "../eval/field-study.ts";
import {studyReview} from "../eval/field-review.ts";
import {fieldStudy} from "./field-study.ts";
import {runAgentTurn} from "../agent/harness.ts";
import {dynamicTools} from "../agent/codex.ts";
import {ProjectStore} from "../store/project.ts";
import {tmpdir} from "node:os";
import {existsSync,mkdirSync,mkdtempSync,rmSync,statSync,writeFileSync} from "node:fs";
import {dirname,join,resolve} from "node:path";
import {checkCodingRuntime} from "../agent/coding-workspace.ts";
import {runTurnStudy,turnReport,turnTotals} from "../eval/turn-study.ts";
import {DeepSeekClient,deepSeekKeyProblem} from "../agent/deepseek.ts";
import {startAppServer,isBackend} from "../app/server.ts";
import {domeComparison} from "../eval/dome-comparison.ts";
import {arms,prepareTrials,trialReport,trials,type DomeExample} from "../eval/coding.ts";

const [action="help",id="arcade",backend=process.env.ASH_BACKEND??"codex"]=process.argv.slice(2);
const study=["study","transfer","results","seed"].includes(action);
const turns=action==="turns" || action==="turn-results";
const root=resolve(process.env.ASH_TRIAL_ROOT || (turns?"out/turn-study":study?"out/hybrid-study":"out/coding-trials"));

if(turns) {
  let rows;
  if(action==="turns") {
    if(process.argv.length>4 || (process.argv[3] && process.argv[3]!=="--reverse"))throw Error("Use turns [--reverse].");
    const apiKey=process.env.DEEPSEEK_API_KEY?.trim() || process.env.DS_API_KEY;
    const problem=deepSeekKeyProblem(apiKey);
    if(problem)throw Error(problem);
    if(existsSync(root))throw Error("Choose an unused ASH_TRIAL_ROOT or run turn-results.");
    await checkCodingRuntime();
    mkdirSync(dirname(root),{recursive:true});
    console.log("Up to three paid DeepSeek Flash turns. Drafts remain pending.",root);
    rows=await runTurnStudy(root,()=>new DeepSeekClient({apiKey,model:"deepseek-flash",baseUrl:"https://api.deepseek.com"}),
      process.argv[3]==="--reverse",console.log);
  }
  rows??=turnReport(root);
  console.table(rows.map(({arm,phase,status,review,historyBytes,historyReads,peakPromptTokens,seconds,modelCalls,uncached,output,errors,optimal,worstClear})=>
    ({arm,phase,status,review,historyBytes,historyReads,peakPromptTokens,seconds,modelCalls,uncached,output,errors,optimal,worstClear})));
  console.table(turnTotals(rows));
} else if(action==="study" || action==="transfer" || action==="seed") {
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
  const label={baseline:"Native",workspace:"Workspace",sdk:"SDK-first"}[action];
  console.log(label,trials[id].name,backend,app.url);
  console.log("Use Projects to switch cases. Load prompt 1, send, inspect and accept before prompt 2.");
  console.log("Real model usage starts when you send. Use the same provider for all arms.");
  for(const signal of ["SIGINT","SIGTERM"] as const)process.once(signal,()=>void app.close());
} else {
  console.log("npm run trials -- turns [--reverse] | turn-results | study | transfer | results | seed | prepare | profile | visual | (baseline|workspace|sdk) [arcade|tea|dome] [codex|deepseek|codex-deepseek] | report");
  if(action!=="help")process.exitCode=1;
}
