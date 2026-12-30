import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {DeepSeekClient,deepSeekKeyProblem} from "../agent/deepseek.ts";
import {cases,deterministic,replay,score,supplementPhotos} from "../eval/intent.ts";
import {intentReview} from "../eval/intent-review.ts";

const arms=["native","observer"] as const;
const root=resolve(process.env.ASH_TRIAL_ROOT||"out/intent-study");
const command=process.argv[2];
if(process.argv.length!==3 || !["run","report"].includes(command))throw Error("Use intent run (paid, synthetic only) or report (offline).");
const path=(name:string,arm:string)=>join(root,name+"-"+arm+".json");
if(command==="run"){
  const apiKey=process.env.DEEPSEEK_API_KEY;
  const problem=deepSeekKeyProblem(apiKey);
  if(problem)throw Error(problem);
  mkdirSync(resolve(root,".."),{recursive:true});
  mkdirSync(root);
  let index=0;
  await Promise.all(Array.from({length:4},async()=>{
    while(index<cases.length){
      const i=index++;
      const {input}=cases[i];
      for(const arm of i%2?[...arms].reverse():arms){
        const client=new DeepSeekClient({apiKey,model:"deepseek-flash",baseUrl:"https://api.deepseek.com",totalMs:60000});
        const start=Date.now();
        try{
          const answer=await replay(client,input,arm);
          writeFileSync(path(input.source,arm),JSON.stringify({...answer,ms:Date.now()-start,input},null,2),{flag:"wx"});
          console.log(input.source,arm,answer.hints.rules.length,answer.hints.references.length);
        }catch(error){
          process.exitCode=1;
          console.error(input.source,arm,"failed",error instanceof Error?error.name:"unknown");
          writeFileSync(path(input.source,arm),JSON.stringify({input,failed:true,ms:Date.now()-start}),{flag:"wx"});
        }
      }
    }
  }));
}
const rows=cases.flatMap(c=>["deterministic",...arms].map(arm=>{
  const base=deterministic(c.input);
  const a:Awaited<ReturnType<typeof replay>> & {failed?:boolean;ms?:number;input?:typeof c.input}=
    arm==="deterministic"?{hints:base,source:c.input.source,rejected:0}:JSON.parse(readFileSync(path(c.input.source,arm),"utf8"));
  if(arm!=="deterministic" && (JSON.stringify(c.input)!==JSON.stringify(a.input) || (!a.failed && a.source!==c.input.source)))throw Error("Fixture changed since the run.");
  const hints=a.failed?{references:[],rules:[]}:a.hints;
  if(arm==="native")hints.references=base.references;
  return {arm,id:c.input.source,failed:!!a.failed,ms:a.ms??0,rejected:a.rejected??0,usage:a.usage,hints,...score(c,hints)};
}));
// A post-hoc policy using existing replies. Charge only for reference messages.
const photos=cases.filter(c=>c.input.refs.length).map(c=>{
  const r=rows.find(r=>r.id===c.input.source && r.arm==="observer")!;
  const hints=supplementPhotos(deterministic(c.input),r.hints);
  return {...r,arm:"photo supplement",hints,...score(c,hints)};
});
const summaries=["deterministic",...arms,"photo supplement"].map(arm=>{
  const batch=arm==="photo supplement"?photos:rows.filter(r=>r.arm===arm);
  const sum=(f:(r:typeof rows[number])=>number)=>batch.reduce((n,r)=>n+f(r),0);
  function counts(rule:boolean){
    const count=(k:"matched"|"extra"|"missed")=>sum(r=>r[k].filter(key=>key.startsWith("rule/")===rule).length);
    return {matched:count("matched"),extra:count("extra"),missed:count("missed")};
  }
  return {arm,calls:arm==="deterministic"?0:batch.length,failed:sum(r=>Number(r.failed)),
    missingUsage:arm==="deterministic"?0:sum(r=>Number(!r.usage)),
    seconds:sum(r=>r.ms)/1000,input:sum(r=>r.usage?.prompt_tokens??0),
    uncached:sum(r=>r.usage?.prompt_cache_miss_tokens??0),output:sum(r=>r.usage?.completion_tokens??0),
    rules:arm==="photo supplement"?undefined:counts(true),photos:counts(false)};
});
for(const summary of summaries)console.log(summary);
writeFileSync(join(root,"report.json"),JSON.stringify(rows,null,2));
writeFileSync(join(root,"review.html"),intentReview(rows,summaries));
