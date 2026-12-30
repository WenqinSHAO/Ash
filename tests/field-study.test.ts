import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {prepareStudy,forkStudy,street,streetVisibility,shapes,studyReport} from "../src/eval/field-study.ts";
import {scoreTrial,type Trial} from "../src/eval/coding.ts";
import {studyReview} from "../src/eval/field-review.ts";
import {studyOptions} from "../src/cli/field-study.ts";
import {ProjectStore} from "../src/store/project.ts";
import {runAgentTurn} from "../src/agent/harness.ts";
import type {OpenAITool} from "../src/agent/tools.ts";
import {acceptAllRemaining} from "../src/agent/review.ts";

test("street follow-up has one furthest feasible grid position and a sensitive camera",()=>{
  const w=street.world(1);
  const passing=[];
  for(let mm=900;mm<=2000;mm+=100){
    for(const i of w.instances)if(i.objectId==="sign")i.origin[1]=mm-100;
    if(Math.min(...streetVisibility(w))>=252)passing.push(mm);
  }
  assert.equal(passing.at(-1),1300);
  assert.equal(Math.min(...streetVisibility(street.world(2))),258);
  for(const t of [street,shapes])for(const n of [1,2] as const){
    const target=scoreTrial(t,t.world(n),n);
    assert.equal(target.view,100);
    assert.equal(target.oblique,100);
    assert.equal(target.issues,0);
    assert.equal(scoreTrial(t,t.world(n-1 as 0|1),n).view,0);
  }
  const changed=shapes.world(2);
  changed.instances[0].origin[0]++;
  assert.equal(shapes.evaluate!(changed,2,shapes.world(1)).fixed,false);
});

async function play(store:ProjectStore,mode:true|"hybrid",t:Trial,n:1|2,warm=false){
  const target=t.world(n);
  const calls:[string,object][]=[];
  if(t===street){
    const ops=target.instances.slice(1).map(i=>({op:"move",instanceId:i.id,at:[(i.origin[0]+400)/1000,(i.origin[1]+100)/1000,0]}));
    if(mode==="hybrid")calls.push(["bash",{command:`node --input-type=module <<'JS'
import {world,previewEdits,measure} from "/scene/ash.mjs";
const candidate=previewEdits(world,${JSON.stringify(ops)});
console.log(measure(candidate,"sign-1").min)
JS`}]);
    calls.push(["edit_scene",{ops}]);
  }else{
    const id=n===1?"cap":"urn";
    const check=n===1?"echo transfer > note && git add note && git commit -qm note":
      warm?"grep transfer note":"test ! -f note";
    calls.push(["bash",{command:`set -e
${check}
cat > ${id}.js <<'BODY'
${target.objects[id].script}
BODY`}],["build_object",{file:id+".js",objectId:id}]);
  }
  calls.push(["submit_proposal",{summary:"Study fixture"}]);
  const {run,error,proposalId}=await runAgentTurn({store,userText:t.prompts[n-1],codingWorkspace:mode,
    referenceIds:n===1?["ref-0001"]:t===shapes?["ref-0002"]:[],
    client:{model:"fixture",backend:"test",async chat(messages,tools){
      const names=(tools as OpenAITool[]).map(t=>t.function.name);
      for(const name of ["edit_scene","bash","validate_scene","query_scene","build_object"])assert(names.includes(name),name);
      assert.equal(String(messages[0].content).includes("previewEdits"),mode==="hybrid");
      const next=calls.shift();
      return {content:next?"":"Ready",toolCalls:next?[{id:"t"+calls.length,type:"function",
        function:{name:next[0],arguments:JSON.stringify(next[1])}}]:[],finish:next?"tool_calls":"stop"};
    }}});
  assert.equal(error,undefined);
  for(const c of run.toolCalls)assert.equal(c.error,undefined,c.resultText);
  assert(acceptAllRemaining(store,proposalId!).ok);
  return run;
}

test("seven-turn study isolates checkout access, preserves both results and excludes copied history",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-study-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,"study");
  assert.throws(()=>prepareStudy(dir),/preserved/);
  prepareStudy(root);
  assert.throws(()=>forkStudy(root),/accept/);
  assert(!existsSync(join(root,"cold")));
  for(const opts of studyOptions(root,"study")){
    const store=ProjectStore.open(opts.projectDir);
    assert.equal(opts.trialGuide?.projects.street.prompts[1],street.prompts[1]);
    for(const n of [1,2] as const)await play(store,opts.codingWorkspace==="hybrid"?"hybrid":true,street,n);
  }
  const warm=ProjectStore.open(join(root,"hybrid","shapes"));
  assert.equal(warm.listReferences().length,1);
  const first=await play(warm,"hybrid",shapes,1);
  assert(first.gitAfter);
  forkStudy(root);
  const [a,b]=studyOptions(root,"transfer");
  assert.equal(a.trialGuide?.projects.shapes.followupRef,"ref-0002");
  assert.equal(b.projectDir,warm.root);
  const fresh=ProjectStore.open(a.projectDir);
  assert.equal(fresh.snapshotId(),warm.snapshotId());
  assert.deepEqual(fresh.loadChat(),warm.loadChat());
  assert.deepEqual(fresh.listReferences(),warm.listReferences());
  assert(!existsSync(join(fresh.root,"coding")));
  assert.equal((await play(fresh,"hybrid",shapes,2)).gitBefore,undefined);
  assert.equal((await play(warm,"hybrid",shapes,2,true)).gitBefore,first.gitAfter);
  prepareStudy(root);
  forkStudy(root);
  const images=new Map<string,string[]>();
  const rows=studyReport(root,images);
  const html=studyReview(rows,images);
  assert.equal((html.match(/data:image\/png;base64,/g)??[]).length,14);
  assert.match(html,/Fresh files/);
  assert.match(html,/Retained files/);
  assert.match(html,/258\/336/);
  assert.equal(rows.length,7);
  for(const row of rows){
    assert.equal(row.view,100);
    assert.equal(row.fixed,true);
    if(row.id==="shapes")assert.equal(row.profileErrorVox,0);
    if(row.id==="street" && row.round===2)assert.equal(row.optimal,true);
    assert(row.ref);
    assert.equal(row.review,"accepted");
    assert.equal(row.mode,row.arm==="workspace"?"workspace":"hybrid");
  }
});
