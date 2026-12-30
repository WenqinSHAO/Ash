import {join} from "node:path";
import {startAppServer,type AppServerHandle,type AppServerOptions} from "../app/server.ts";
import {deepSeekKeyProblem} from "../agent/deepseek.ts";
import {prepareStudy,forkStudy,studyCases} from "../eval/field-study.ts";

export function studyOptions(root:string,phase:"study"|"transfer"):AppServerOptions[] {
  const pair=phase==="study";
  return (pair?["workspace","hybrid"]:["cold","hybrid"]).map((arm,i)=>{
    const projectsRoot=join(root,arm);
    const projects:NonNullable<AppServerOptions["trialGuide"]>["projects"]={};
    for(const [id,t] of Object.entries(studyCases)){
      if(pair ? id==="shapes" && arm==="workspace" : id!=="shapes")continue;
      projects[id]={prompts:t.prompts,round:id==="shapes"?(pair?1:2):"both",followupRef:t.followup?.ref};
    }
    const label=(pair?["Workspace","Hybrid"]:["Fresh files","Retained files"])[i];
    return {projectsRoot,projectDir:join(projectsRoot,pair?"street":"shapes"),
      port:(pair?4414:4416)+i,backend:"deepseek",codingWorkspace:arm==="workspace"?true:"hybrid",
      trialGuide:{label,projects}};
  });
}

export async function fieldStudy(root:string,phase:"study"|"transfer"|"seed") {
  if(phase==="seed") {
    prepareStudy(root);
    return console.log("Study projects ready in",root);
  }
  const problem=deepSeekKeyProblem();
  if(problem)throw Error(problem);
  if(phase==="study")prepareStudy(root);
  else forkStudy(root);
  const apps:AppServerHandle[]=[];
  const close=()=>Promise.all(apps.map(app=>app.close()));
  try {
    for(const opts of studyOptions(root,phase)){
      const app=await startAppServer(opts);
      apps.push(app);
      console.log(opts.trialGuide!.label,app.url);
    }
  } catch(e) { await close(); throw e; }
  console.log("DeepSeek direct. Paid usage starts when you send. Use the Scene prompt buttons once per turn.");
  console.log(phase==="study"
    ? "Run Street 1 in Workspace then Hybrid. Accept both if usable. Run Street 2 in reverse order. Then switch Hybrid to Shapes and accept its first proposal if usable. Stop both servers with Ctrl+C and run npm run trials -- transfer."
    : "Run Shapes 2 with Fresh files then Retained files. Review each, then run npm run trials -- results.");
  for(const signal of ["SIGINT","SIGTERM"] as const)process.once(signal,()=>void close());
}
