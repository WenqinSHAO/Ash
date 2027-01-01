// Optional paid Studio harness smoke test. Both projects are synthetic.
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DeepSeekClient} from "../src/agent/deepseek.ts";
import {runAgentTurn} from "../src/agent/harness.ts";
import {LiveBuild} from "../src/agent/live-build.ts";
import {prepareSketch} from "../src/agent/sketch.ts";
import {renderWorld} from "../src/core/render.ts";
import {encodePng} from "../src/core/png.ts";
import {trials} from "../src/eval/coding.ts";
import {ProjectStore} from "../src/store/project.ts";

if(!process.argv.includes("--live") || !process.env.DEEPSEEK_API_KEY)
  throw Error("Set DEEPSEEK_API_KEY and pass --live for two paid synthetic builds.");
const viewport={width:320,height:240,centerMetres:[0,0,3],yaw:0,elevation:0,scalePxPerM:32};
for(const partial of [false,true]){
  const dir=mkdtempSync(join(tmpdir(),"ash-live-progress-"));
  try{
    const store=ProjectStore.open(dir,{createIfMissing:true});
    const world=trials.dome.world(0);
    store.addRevision(world,{reason:"Box cap"});
    const frame=encodePng(renderWorld(world,{size:[320,240],camera:{
      preset:"front",target:[0,0,3000],scale:0.032}})).toString("base64");
    const half=[[345,366],[382,350],[405,320],[412,255],[426,200],[454,151],[500,127]];
    const line=partial?half:[...half,...half.slice(0,-1).reverse().map(([x,y])=>[1000-x,y])];
    const sketch=prepareSketch({frame,strokes:[line]},viewport,store.snapshotId(),"accepted");
    const client=new DeepSeekClient({model:"deepseek-flash",baseUrl:"https://api.deepseek.com"});
    const live=new LiveBuild(true,()=>client.cancel());
    const {run}=await runAgentTurn({store,client,live,viewport,sketch,webEnabled:false,
      userText:"The roof looks wrong. Make it like my orange line. Keep the tower and colour. Check front and side views. One proposal, no plan.",
      studioWindowTokens:1000000,codingWorkspace:"hybrid",budgets:{maxSteps:24,maxTotalMs:120000}});
    console.log(JSON.stringify({partial,status:run.status,proposal:!!run.proposalId,calls:run.modelCalls.length,
      updates:live.updates.map(u=>({...u,tool:run.toolCalls[u.toolIndex-1]?.name})),
      tools:run.toolCalls.map(t=>t.name),answer:run.answer}));
  }finally{rmSync(dir,{recursive:true,force:true})}
}
