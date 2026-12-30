import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runAgentTurn} from "../src/agent/harness.ts";
import {acceptAllRemaining} from "../src/agent/review.ts";
import type {OpenAITool} from "../src/agent/tools.ts";
import {ProjectStore} from "../src/store/project.ts";

function turn(store:ProjectStore,calls:[string,object][],codingWorkspace=true) {
  let index=0;
  return runAgentTurn({store,userText:"Make one small blue cube.",codingWorkspace,client:{
    model:"fixture",backend:"test",nativeTools:true,
    async chat(messages,tools){
      const names=(tools as OpenAITool[]).map(t=>t.function.name);
      assert.equal(names.includes("bash"),codingWorkspace);
      assert.equal(names.includes("run_script"),!codingWorkspace);
      assert.equal(names.includes("calculate"),!codingWorkspace);
      if(codingWorkspace)assert.match(String(messages[0].content),/\/work/);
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

test("real Bash, SDK and Git persist across reviewed scene turns while host files stay outside",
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
    ["build_object",{file:"src/model.js",name:"blue",density:10}],
    ["edit_scene",{file:"ops.json"}],
    ["bash",{command:`node --input-type=module <<'JS'
import {writeFileSync} from "node:fs";
import {world,measure,renderWorld,encodePng} from "/ash/sdk/index.mjs";
writeFileSync("test.png",encodePng(renderWorld(world)));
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
  assert.equal(store.loadCurrentWorld().objects.blue.stats.voxels,8);
});
