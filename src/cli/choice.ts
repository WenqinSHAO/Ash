import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {DeepSeekClient,deepSeekKeyProblem} from "../agent/deepseek.ts";
import {checkCodingRuntime} from "../agent/coding-workspace.ts";
import {choose,continueBuild,playChoice} from "../eval/choice.ts";
import {caseId,journal,scenarios} from "../eval/quays.ts";

const root=resolve(process.env.ASH_TRIAL_ROOT || "out/choice-study");
const command=process.argv[2];
if(process.argv.length!==3 || !["run","meter","archive","review"].includes(command))
  throw Error("Use choice run (paid), meter (12 paid decisions), archive (12 paid builds) or review (offline).");
if(command==="review"){
  const {choiceReview}=await import("../eval/choice-review.ts");
  console.log(choiceReview(root));
  process.exit(0);
}
const apiKey=process.env.DEEPSEEK_API_KEY;
const problem=deepSeekKeyProblem(apiKey);
if(problem)throw Error(problem);
if(command!=="meter")await checkCodingRuntime();
if(command==="run"){
  mkdirSync(resolve(root,".."),{recursive:true});
  mkdirSync(root);
}else{
  for(const s of scenarios){
    const dir=join(root,caseId(s));
    if(!existsSync(join(dir,"decision.json")) || existsSync(join(dir,command+".json")) ||
       (command==="archive" && existsSync(join(dir,command))) ||
       readFileSync(join(dir,"journal.txt"),"utf8")!==journal(s))
      throw Error("Expected an existing study with matching synthetic journals and no previous "+command+" results.");
  }
}
const client=()=>new DeepSeekClient({apiKey,model:"deepseek-flash",baseUrl:"https://api.deepseek.com"});
// Interleave lengths and keep at most six simultaneous provider requests.
await Promise.all(Array.from({length:6},async (_,i)=>{
  for(const index of i%2?[i+6,i]:[i,i+6]){
    try{
      const s=scenarios[index];
      if(command==="run")await playChoice(root,s,index,client);
      else if(command==="archive"){
        const dir=join(root,caseId(s));
        const row=await continueBuild(dir,"archive",journal(s),"",client());
        writeFileSync(join(dir,"archive.json"),JSON.stringify(row,null,2),{flag:"wx"});
        console.log(caseId(s),row.score?.exact,row.eyes,row.calls,row.error?"ERROR":"");
      }
      else{
        const dir=join(root,caseId(s));
        const archive=readFileSync(join(dir,"journal.txt"),"utf8");
        const tokens=JSON.parse(readFileSync(join(dir,"decision.json"),"utf8")).vote.usage.prompt_tokens;
        const decision=await choose(client,archive,index%2===1,tokens);
        writeFileSync(join(dir,"meter.json"),JSON.stringify(decision,null,2),{flag:"wx"});
        console.log(caseId(s),decision.choice);
      }
    }catch(e){process.exitCode=1;console.error(index,e instanceof Error?e.message:"Study failed")}
  }
}));
