import {trials} from "../src/eval/coding.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runAgentTurn} from "../src/agent/harness.ts";
import {acceptAllRemaining} from "../src/agent/review.ts";
import {buildToolSchemas,geographicTools,finishStepTool,planTools,procedureTools,type OpenAITool} from "../src/agent/tools.ts";
import {randomBytes} from "node:crypto";
import {encodePng,readPlanPixels} from "../src/core/png.ts";
import {codingTools,workspacePreview} from "../src/agent/coding-workspace.ts";
import {ProjectStore} from "../src/store/project.ts";

function turn(store:ProjectStore,calls:[string,object][],codingWorkspace:boolean|"sdk"|"hybrid"=true,nativeTools=codingWorkspace!=="sdk",runId?:string) {
  let index=0;
  return runAgentTurn({store,runId,userText:"Make one small blue cube.",codingWorkspace,client:{
    model:"fixture",backend:"test",nativeTools,
    async chat(messages,tools){
      const names=(tools as OpenAITool[]).map(t=>t.function.name);
      assert.equal(names.includes("bash"),!!codingWorkspace);
      assert.equal(names.includes("run_script"),!codingWorkspace);
      assert.equal(names.includes("calculate"),!codingWorkspace);
      if(codingWorkspace)assert.match(String(messages[0].content),/\/work/);
      if(codingWorkspace==="sdk") {
        assert(!names.includes("validate_scene") && !names.includes("query_scene"));
        assert(names.includes("edit_scene") && names.includes("submit_proposal"));
      }
      const call=calls[index++];
      return {content:call?"":"Ready",finish:call?"tool_calls":"stop",toolCalls:call?[{
        id:String(index),type:"function",function:{name:call[0],arguments:JSON.stringify(call[1])},
      }]:[]};
    }
  }});
}

test("workspace tools are opt-in and legacy script calls cannot bypass the coding sandbox",async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-guard-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  assert.equal((await turn(store,[],false)).error,undefined);
  assert(!existsSync(join(root,"coding")));
  const {run}=await turn(store,[["run_script",{name:"hidden",code:"throw Error('must not run')"}]]);
  assert.match(run.toolCalls[0].error!,/unavailable/);
});

test("real Bash, Core SDK and Git persist across reviewed scene turns while host files stay outside",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-isolated-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  writeFileSync(join(root,"secret"),"canary");
  const {run,proposalId,error}=await turn(store,[
    ["bash",{command:`set -eu
test "$PWD" = /work
test ! -e ../secret
test ! -e /home
test ! -e /work/../project.json
test ! -e /proc/1/root${root}/secret
test -z "$(printenv DEEPSEEK_API_KEY)"
test "$(ls /sys/class/net 2>/dev/null || true)" = ""
! touch /scene/not-allowed
! touch /ash/sdk/not-allowed
ln -s ${root}/secret outside
mkdir src
echo 'const s=stack(); s.box([0,0,0],[1,1,1],"#00f"); return s;' > src/model.js
echo '[{"op":"place","objectId":"blue","at":[1,2,0]}]' > ops.json
git add src ops.json
git commit -qm cube
git log -1 --oneline`}],
    ["build_object",{file:"outside",name:"bad"}],
    ["build_object",{file:"../secret",name:"bad"}],
    ["build_object",{file:"/work/src/model.js",name:"blue",density:10}],
    ["edit_scene",{file:"/work/ops.json"}],
    ["bash",{command:`node --input-type=module <<'JS'
import {writeFileSync} from "node:fs";
import {world,measure,rendererForSnapshot,renderWorld,encodePng} from "/ash/sdk/index.mjs";
const render=rendererForSnapshot(world);
if(!encodePng(render()).equals(encodePng(renderWorld(world))))throw Error("snapshot differs");
writeFileSync("test.png",encodePng(render()));
writeFileSync("wide.png",encodePng({width:1025,height:1,pixels:new Uint32Array(1025)}));
console.log(world.objects.blue.voxels.length,world.instances[0].origin,measure(world,world.instances[0].id),encodePng(renderWorld(world)).length);
JS`}],
    ["view_image",{file:"test.png"}],
    ["render_view",{of:"draft",view:"front"}],
    ["bash",{command:"test -s /scene/renders/render-1.png && ! touch /scene/renders/bad"}],
    ["view_image",{file:"/scene/renders/render-1.png"}],
    ["submit_proposal",{summary:"Blue cube"}],
  ]);
  assert.equal(error,undefined);
  assert.equal(run.codingWorkspace,true);
  const errors=run.toolCalls.map(c=>c.error);
  assert.deepEqual(errors.map(Boolean),[false,true,true,false,false,false,false,false,false,false,false],JSON.stringify(errors));
  assert.match(run.toolCalls[0].resultText!,/cube/);
  assert.match(run.toolCalls[5].resultText!,/8 \[ 900, 1900, 0 \]/);
  assert.equal(JSON.parse(run.toolCalls[7].resultText!).shellPath,"/scene/renders/render-1.png");
  assert.equal(run.modelCalls?.[7]?.images,1);
  assert.equal(store.loadCurrentWorld().instances.length,0);
  assert(acceptAllRemaining(store,proposalId!).ok);
  const next=await turn(store,[["bash",{command:"git log -1 --oneline && cmp src/model.js /scene/objects/blue.js && grep blue /scene/scene.json"}]]);
  assert.match(run.gitAfter!,/^[a-f0-9]{40}$/);
  assert.equal(next.run.gitBefore,run.gitAfter);
  assert.equal(next.run.gitAfter,run.gitAfter);
  assert.equal(next.run.toolCalls[0].error,undefined);
  assert.match(next.run.toolCalls[0].resultText!,/cube/);
  const paths=await turn(store,[
    ["view_image",{file:"/work/test.png"}],
    ["view_image",{file:"/work/../secret"}],
    ["view_image",{file:"/work//etc/passwd"}],
    ["view_image",{file:"/work/outside"}],
    ["view_image",{file:"/work/src/model.js"}],
    ["view_image",{file:"/etc/passwd"}],
    ["view_image",{file:"/work/wide.png"}],
  ]);
  assert.deepEqual(paths.run.toolCalls.map(c=>!!c.error),[false,true,true,true,true,true,false]);
  const fitted=JSON.parse(paths.run.toolCalls[6].resultText!);
  assert.deepEqual(fitted.original,[1025,1]);
  assert.deepEqual(fitted.shown,[1024,1]);
  assert.equal(fitted.resized,true);
  assert.match(paths.run.toolCalls[4].error!,/RGB or RGBA PNG/);
  assert.equal(store.loadCurrentWorld().objects.blue.stats.voxels,8);
});

test("SDK-first compares layouts locally and stages only the chosen file through Studio",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-previews-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  store.addRevision(trials.tea.world(1),{reason:"Cups before rotation"});
  const ops=[
    {op:"move",instanceId:"table-1",at:[0,0,0],yaw:90},
    ...Array.from({length:4},(_,i)=>({op:"move",instanceId:"cup-"+(i+1),at:[0,Math.floor((i-1.5)*275)/1000,0.8]})),
  ];
  const {run,proposalId,error}=await turn(store,[
    ["bash",{command:`node --input-type=module <<'JS'
import {world,previewEdits,validateScene,measure,writeEdits} from "/scene/ash.mjs";
import assert from "node:assert/strict";
const ops=${JSON.stringify(ops)};
const bad=previewEdits(world,[{...ops[1],at:[0,0,2]}]);
assert(validateScene(world,bad,{support:true}).counts.introduced>0);
const next=previewEdits(world,ops);
assert.equal(world.instances[0].yaw,0);
for(let i=1;i<4;i++)assert(Math.abs(measure(next,"cup-"+i,"cup-"+(i+1)).distance-.1)<1e-8);
writeEdits("ops.json",ops);
console.log(JSON.stringify(validateScene(world,next,{support:true})));
JS`}],
    ["edit_scene",{ops}],
    ["edit_scene",{file:"ops.json",dryRun:true}],
    ["bash",{command:"node -p 'require(\"/scene/scene.json\").instances[0].yaw'"}],
    ["edit_scene",{file:"ops.json"}],
    ["submit_proposal",{summary:"Rotate and space the cups"}],
  ],"sdk");
  assert.equal(error,undefined);
  const c=run.toolCalls;
  assert.equal(c[0].error,undefined,c[0].resultText);
  assert.equal(run.codingWorkspace,"sdk");
  assert.equal(JSON.parse(c[0].resultText!).counts.introduced,0);
  assert.match(c[1].error!,/only file/);
  assert.match(c[2].error!,/only file/);
  assert.equal(c[3].resultText!.trim(),"0");
  assert.equal(c[4].error,undefined);
  assert.deepEqual(store.loadCurrentWorld().instances,trials.tea.world(1).instances);
  assert(acceptAllRemaining(store,proposalId!).ok);
  assert.deepEqual(store.loadCurrentWorld().instances,trials.tea.world(2).instances);
});


test("workspace file edits honour dry runs and check options exactly like inline ops",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-file-edit-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  store.addRevision(trials.tea.world(1),{reason:"Cups before rotation"});
  const ops=[{op:"move",instanceId:"cup-1",at:[0,0,2]}];
  const {run}=await turn(store,[
    ["bash",{command:`echo '${JSON.stringify(ops)}' > ops.json`}],
    ["edit_scene",{ops,dryRun:true,support:true}],
    ["edit_scene",{file:"ops.json",dryRun:true,support:true}],
    ["edit_scene",{file:"ops.json",support:true}],
    ["edit_scene",{ops,dryRun:true,support:true}],
  ]);
  const c=run.toolCalls;
  assert.equal(c[1].error,undefined);
  assert(JSON.parse(c[1].resultText!).checks.counts.introduced>0);
  assert.equal(c[2].resultText,c[1].resultText);
  assert.match(c[3].error!,/require dryRun/);
  assert.equal(c[4].resultText,c[1].resultText);
});

const contract=readFileSync(new URL("../CORE_CONTRACT.md",import.meta.url),"utf8");
function catalogue(heading:string) {
  const section=contract.split("### "+heading+"\n")[1]?.split("\n#")[0];
  assert(section,"Missing catalogue: "+heading);
  const names=section.split("\n").filter(row=>row.startsWith("| `")).map(row=>row.split("|")[1]).join(" ");
  return [...names.matchAll(/`(\w+)`/g)].map(m=>m[1]).sort();
}

test("documented native menus match the union of eligible coding tools",()=>{
  const schemas=[...buildToolSchemas(true),...procedureTools(true,false),...planTools(true),finishStepTool(),...geographicTools(true)];
  const names=(sdkFirst:boolean)=>codingTools(schemas,sdkFirst,true).map(t=>t.function.name).sort();
  assert.deepEqual(catalogue("Hybrid native tool catalogue"),names(false));
  const subset=contract.split("**SDK-first subset.**")[1].split("\n\n")[0];
  assert.deepEqual([...subset.matchAll(/`(\w+)`/g)].map(m=>m[1]).sort(),names(true));
});

test("documented SDK exports and tea example work in the Hybrid sandbox",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-contract-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  store.addRevision(trials.tea.world(1),{reason:"Cups on the table"});
  const example=contract.split("### From a local experiment to a proposal")[1].split("```js\n")[1].split("```")[0];
  const {run,error,proposalId}=await turn(store,[
    ["bash",{command:`node --input-type=module <<'JS'
import * as core from "/ash/sdk/index.mjs";
import * as extended from "/scene/ash.mjs";
console.log(JSON.stringify({core:Object.keys(core),extended:Object.keys(extended)}));
JS`}],
    ["bash",{command:"node --input-type=module <<'JS'\n"+example+"\nJS"}],
    ["edit_scene",{file:"cup.json"}],
    ["validate_scene",{support:true}],
    ["render_view",{of:"draft",view:"top"}],
    ["submit_proposal",{summary:"Move one cup"}]
  ],"hybrid");
  assert.equal(error,undefined);
  for(const call of run.toolCalls)assert.equal(call.error,undefined,call.resultText);
  const exports=JSON.parse(run.toolCalls[0].resultText!);
  const core=catalogue("Core SDK exports");
  assert.deepEqual(exports.core.sort(),core);
  assert.deepEqual(exports.extended.sort(),[...core,...catalogue("Extended SDK exports")].sort());
  assert(proposalId);
  assert.deepEqual(store.loadCurrentWorld().instances,trials.tea.world(1).instances);
});

test("offline replay retains opt-in image evidence, links replies and escapes record contents",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-replay-"));
  const old=process.env.ASH_RECORD_PREVIEWS;
  t.after(()=>{
    if(old===undefined)delete process.env.ASH_RECORD_PREVIEWS;
    else process.env.ASH_RECORD_PREVIEWS=old;
    rmSync(dir,{recursive:true,force:true});
  });
  process.env.ASH_RECORD_PREVIEWS="1";
  const store=ProjectStore.open(dir,{createIfMissing:true});
  const {collectReplay,replayHtml}=await import("../src/eval/replay.ts");
  const {run}=await turn(store,[
    ["bash",{command:`node --input-type=module <<'JS'
import {writeFileSync} from "node:fs";
import {encodePng,makeImage} from "/ash/core/png.ts";
writeFileSync("roof.png",encodePng(makeImage(650,120,0xff556677)));
console.log("</script><script>unsafe()</script>");
JS`}],
    ["view_image",{file:"/work/roof.png"}],
    ["bash",{command:"(exit 137) | tail -2"}],
  ],"hybrid",false);
  assert.match(run.toolCalls[2].error!,/20 CPU seconds.*Exit 137/s);
  assert.equal(run.toolCalls[1].error,undefined);
  assert.equal(run.toolCalls[1].modelCall,2);
  assert.match(run.toolCalls[1].previewPath!,/preview-2.png$/);
  writeFileSync(join(dir,"coding","roof.png"),"overwritten");
  const data=await collectReplay(dir,[run.id]);
  assert.equal(data.pictures.length,1);
  assert.equal(data.runs[0].tools[1].source,"Archived preview");
  assert.equal(Buffer.from(data.pictures[0].slice(22),"base64").readUInt32BE(16),448);
  assert.equal(data.runs[0].toolMs,run.toolCalls.reduce((n,t)=>n+t.ms,0));
  const html=replayHtml(data);
  assert.doesNotMatch(html,/<script>unsafe/);
  assert.equal(html.split("</script>").length,2);
  rmSync(join(dir,run.toolCalls[1].previewPath!));
  assert.equal((await collectReplay(dir,[run.id])).pictures.length,0);
});

test("fitted renders reopen by either Studio path only in their original run",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-fitted-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  store.addRevision(trials.tea.world(1),{reason:"Cups"});
  const {run}=await turn(store,[
    ["render_view",{view:"front",size:[800,600]}],
    ["view_image",{file:"renders/run-preview/render-1.png"}],
    ["view_image",{file:"/scene/renders/run-preview/render-1.png"}],
    ["view_image",{file:"/scene/renders/run-fake/render-1.png"}],
    ["render_view",{view:"front",size:[1000,64]}],
  ],"hybrid",true,"run-preview");
  assert.deepEqual(run.toolCalls.map(c=>!!c.error),[false,false,false,true,true]);
  const view=JSON.parse(run.toolCalls[0].resultText!);
  assert.deepEqual([view.width,view.height],[640,480]);
  assert.deepEqual(view.requestedSize,[800,600]);
  assert.match(run.toolCalls[4].error!,/aspect ratio/);
  const bytes=randomBytes(800*800*4);
  const source=encodePng({width:800,height:800,pixels:new Uint32Array(bytes.buffer,bytes.byteOffset,800*800)});
  assert(source.length>2*1024*1024);
  const path=join(root,"coding","noise.png");
  writeFileSync(path,source);
  const png=await workspacePreview(root,"noise.png");
  assert(png.length<=2*1024*1024);
  assert.equal(readPlanPixels(png).width,700);
  assert.deepEqual(readFileSync(path),source);
});

test("isolated optional decoder handles palette PNG and JPEG, rejecting oversized sources",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const root=mkdtempSync(join(tmpdir(),"ash-palette-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const store=ProjectStore.open(root,{createIfMissing:true});
  const {run}=await turn(store,[["bash",{command:`python3 -I - <<'PY'
from PIL import Image
Image.new("P",(32,32)).save("palette.png")
Image.new("RGB",(1300,650)).save("photo.jpg")
Image.new("P",(9000,5)).save("large.png")
PY`}]]);
  if(run.toolCalls[0].error?.includes("No module named 'PIL'"))return t.skip("Pillow unavailable");
  assert.equal(run.toolCalls[0].error,undefined);
  assert.equal(readPlanPixels(await workspacePreview(root,"palette.png")).width,32);
  assert.equal(readPlanPixels(await workspacePreview(root,"photo.jpg")).height,512);
  await assert.rejects(workspacePreview(root,"large.png"),/8192/);
});
