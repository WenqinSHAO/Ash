import {mkdirSync,writeFileSync,readdirSync} from "node:fs";
import {resolve,join} from "node:path";
import {collectReplay,replayHtml} from "../eval/replay.ts";

const [root,...options]=process.argv.slice(2);
const ids=options.filter(value=>value!=="--workspace-previews");
if(!root || root.startsWith("-") || ids.some(id=>!/^run-[\w-]+$/.test(id)))
  throw Error("Usage: npm run replay -- PROJECT_DIRECTORY [run-ID ...] [--workspace-previews]");
if(!ids.length) {
  const latest=readdirSync(join(root,"runs")).filter(p=>/^run-[\w-]+\.json$/.test(p)).sort().at(-1);
  if(!latest)throw Error("No saved runs found.");
  ids.push(latest.slice(0,-5));
}
const data=await collectReplay(root,ids,options.includes("--workspace-previews"));
const out=resolve("out/replays");
mkdirSync(out,{recursive:true});
const file=join(out,ids[0]+(ids.length>1?"-series":"")+".html");
writeFileSync(file,replayHtml(data),{mode:0o600});
for(const run of data.runs) console.log(run.id,run.tools.length,"actions,",run.tools.filter(t=>t.image!==undefined).length,"frames");
console.log("Private local replay (includes requests, tool inputs and results):",file);
