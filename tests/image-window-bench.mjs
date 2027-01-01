// Fixed synthetic tool stream. Live mode charges DeepSeek usage. No project
// files, conversation history or model-generated responses enter the fixture.
import {randomUUID} from "node:crypto";
import {compactImages} from "../src/agent/image-window.ts";
import {encodePng,makeImage} from "../src/core/png.ts";
import {DeepSeekClient} from "../src/agent/deepseek.ts";
import {usageSummary} from "../src/agent/resources.ts";

const live=process.argv.includes("--live");
if(live && !process.env.DEEPSEEK_API_KEY)throw Error("Set DEEPSEEK_API_KEY for --live.");
const client=live?new DeepSeekClient({model:"deepseek-flash",baseUrl:"https://api.deepseek.com",totalMs:30000}):null;
const tools=[{type:"function",function:{name:"render_view",description:"Inspect a frame.",parameters:{type:"object",properties:{}}}}];
const names=["RED","GREEN","BLUE"],colors=[0xff0000ff,0xff00ff00,0xffff0000];
const sequence=[0,2,1,1,2,0,1,0,0,2,1,2,1,0];
async function trial(policy,repeat){
  const messages=[{role:"system",content:"Fixture "+randomUUID()+". Output only the single English colour name requested. Do not call tools. No explanation."},
    {role:"user",content:"Check the colours of the blocks."}];
  const calls=[];
  for(let i=0;i<sequence.length;i++){
    const block=makeImage(320,240,colors[sequence[i]]);
    for(let x=0;x<8*(i+1);x++)block.pixels[x+320*12]=0xff333333;
    const url="data:image/png;base64,"+encodePng(block).toString("base64");
    const id="frame"+i;
    // Keep an identical transcript in both arms. Vary only the eviction policy.
    messages.push({role:"assistant",content:null,tool_calls:[{id,type:"function",function:{name:"render_view",arguments:"{}"}}]},
      {role:"tool",tool_call_id:id,content:[{type:"text",text:JSON.stringify({saved:id+".png",rows:Array.from({length:72},(_,k)=>[i,k,i*k,2*k,3*k])})},
         {type:"image_url",image_url:{url}}]},
      {role:"user",content:"Dominant colour of the "+(i?"second most recent":"latest")+" frame? RED, GREEN or BLUE."});
    const {images,evicted}=compactImages(messages,policy);
    const start=Date.now();
    const reply=await client?.chat(messages,tools);
    const expected=names[sequence[Math.max(0,i-1)]];
    calls.push({ms:Date.now()-start,images,evicted,usage:reply?.usage,correct:reply?.content.trim().toUpperCase()===expected});
    messages.push({role:"assistant",content:expected});
  }
  console.log(JSON.stringify({policy,repeat,live,...usageSummary(calls),evictions:calls.filter(c=>c.evicted).length,
    frames:calls.reduce((n,c)=>n+c.images,0),correct:live?calls.filter(c=>c.correct).length:undefined}));
}
for(const [i,pair] of [["rolling","batched"],["batched","rolling"]].entries())for(const policy of pair)await trial(policy,i+1);
