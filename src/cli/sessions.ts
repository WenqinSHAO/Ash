import {existsSync,mkdirSync,writeFileSync} from "node:fs";
import {dirname,join,resolve} from "node:path";
import {checkCodingRuntime} from "../agent/coding-workspace.ts";
import {DeepSeekClient,deepSeekKeyProblem} from "../agent/deepseek.ts";
import {plazaReview} from "../eval/plaza-review.ts";
import {playPlaza} from "../eval/plaza.ts";

const root=resolve(process.env.ASH_TRIAL_ROOT || "out/session-study");
if(process.argv[2]==="review"){
  console.log(plazaReview(root,process.argv[3]));
  process.exit(0);
}
const solo=process.argv[2]==="handoff";
if(process.argv.length!==3 || (!solo && process.argv[2]!=="run"))throw Error("Use sessions run for three paid synthetic trials or handoff for a single paid trial, or review [retest directory] for an offline report.");
if(existsSync(root))throw Error("Choose a fresh ASH_TRIAL_ROOT.");
const apiKey=process.env.DEEPSEEK_API_KEY;
const problem=deepSeekKeyProblem(apiKey);
if(problem)throw Error(problem);
await checkCodingRuntime();
mkdirSync(dirname(root),{recursive:true});
mkdirSync(root);
const modes=solo?["handoff"] as const:["reference","recovery","handoff"] as const;
const rows=await Promise.all(modes.map(async mode=>{
  const result=await playPlaza(root,mode,new DeepSeekClient({apiKey,model:"deepseek-flash",baseUrl:"https://api.deepseek.com"}),console.log);
  writeFileSync(join(root,mode+".json"),JSON.stringify(result,null,2));
  if(result.error)process.exitCode=1;
  return result;
}));
console.table(rows.map(({events,score,...r})=>({...r,sessions:events.length+1,pass:score?.pass})));
if(!solo)console.log(plazaReview(root));
