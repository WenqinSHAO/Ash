import {probe} from "../src/core/spatial.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {checkpoint,continueBuild,treatments} from "../src/eval/choice.ts";
import {expected,journal,quays,scenarios,scoreQuays,table} from "../src/eval/quays.ts";

test("exact site occurs once at the intended depth in each survey",()=>{
  assert.equal(scenarios.length,12);
  for(const s of scenarios){
    const records=journal(s).split("Signed amendment | ").slice(1);
    const target=records.filter(r=>r.startsWith("Quay 17 / B\n"));
    assert.equal(target.length,1);
    assert.equal(records.length,s.length==="long"?39:9);
    const position=records.indexOf(target[0])/(records.length-1);
    assert(Math.abs(position-({early:.1,middle:.5,late:.9})[s.position])<.03);
    assert.equal(records.some(r=>r.startsWith("Quay 17 / B1\n")),s.neighbours==="similar");
    assert.match(target[0],/west · eye \[0,5,1.6\].*\+ 0.3/);
    assert.match(target[0],/east · eye \[0,7,1.6\].*− 0.2/);
  }
});

test("both derived Y limits pass and fail one step farther, swapped and obsolete placements fail",()=>{
  const target=quays(true);
  assert(scoreQuays(target).exact && scoreQuays(target).valid);
  assert.deepEqual(Object.values(expected).map(e=>[e.row,e.urn,e.worst]),[[1.1,1.4,260],[1.5,1.3,258]]);
  for(const {eye,row} of Object.values(expected)){
    const rows=table(eye[1]);
    assert(rows.filter(r=>r.y>row).every(r=>Math.min(...r.clear)<252));
  }
  for(const i of target.instances){
    if(i.objectId==="arcade")continue;
    const west=i.id.startsWith("west");
    i.origin[1]=(west?(i.objectId==="urn"?1300:1500):1300)-(i.objectId==="urn"?625:100);
  }
  const score=scoreQuays(target);
  assert(!score.exact);
  assert.deepEqual(score.placements.map(p=>p.match),["sibling","provisional"]);
});

test("a context vote never reaches the independent writer",async()=>{
  let calls=0;
  const result=await checkpoint(()=>({model:"fixture",backend:"test",async chat(messages){
    assert.doesNotMatch(JSON.stringify(messages),/SECRET/);
    return {content:calls++?"note":"**FRESH** SECRET",toolCalls:[],finish:"stop",usage:{prompt_tokens:150}};
  }}),"archive",true);
  assert.equal(result.choice,"fresh");
  assert.equal(result.note.text,"note");
});

for(const arm of [...treatments,"archive"] as const)test("survey "+arm+" preserves the archive and one combined draft",
  {skip:!existsSync("/usr/bin/bwrap")},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ash-quay-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const ops=quays(true).instances.filter(i=>i.objectId!=="arcade").map(i=>{
    const urn=i.objectId==="urn";
    return {op:"move",instanceId:i.id,at:[(i.origin[0]+(urn?625:400))/1000,(i.origin[1]+(urn?625:100))/1000,0]};
  });
  const actions:[string,object][]=[
    ["bash",{command:"grep ARCHIVE_SENTINEL /scene/history/000.json"}],
    ["edit_scene",{ops}],
    ["validate_scene",{support:true}],
    ...Object.values(expected).map(e=>["render_view",{eye:e.eye,yaw:0,pitch:4,fov:92}] as [string,object]),
    ["submit_proposal",{summary:"West 260 rays, east 258 rays"}]
  ];
  let step=0;
  const row=await continueBuild(dir,arm,"ARCHIVE_SENTINEL","NOTE_SENTINEL",{
    model:"fixture",backend:"test",async chat(messages){
      if(!step){
        assert.equal(JSON.stringify(messages).includes("ARCHIVE_SENTINEL"),arm==="keep" || arm==="annotated");
        assert.equal(JSON.stringify(messages).includes("NOTE_SENTINEL"),arm==="fresh" || arm==="annotated");
      }
      const next=actions[step++];
      return {content:next?"":"Ready",toolCalls:next?[{id:"t"+step,type:"function",
        function:{name:next[0],arguments:JSON.stringify(next[1])}}]:[],finish:next?"tool_calls":"stop",
        usage:{prompt_tokens:7500}};
    }});
  assert.equal(row.errors,0,JSON.stringify(row));
  assert.equal(row.archiveCommands,1);
  assert(row.complete,JSON.stringify(row));
});

test("policy accounting includes a vote every time and a note only when used",async()=>{
  const {account,stageCosts}=await import("../src/eval/choice-review.ts");
  const reply={text:"fixture",ms:3,usage:{prompt_tokens:120,prompt_cache_miss_tokens:14,completion_tokens:10}};
  const sample={arm:"keep" as const,id:"r",proposal:undefined,score:undefined,error:undefined,
    eyes:0,validated:false,counts:false,complete:false,ms:20,calls:2,tools:1,archiveCommands:0,
    errors:0,peak:100,input:200,uncached:40,output:25};
  const c={id:"test",decision:{choice:"keep" as const,vote:reply,note:reply},meter:{choice:"fresh" as const,vote:reply},
    builds:{keep:sample,annotated:{...sample,arm:"annotated" as const},fresh:{...sample,arm:"fresh" as const}}};
  assert.equal(account(c,"choice").calls,3);
  assert.equal(account(c,"keep").input,200);
  assert.equal(account(c,"annotated").input,320);
  assert.equal(account(c,"fresh").peak,120);
  assert.equal(account(c,"meter").input,440);
  assert.equal(account(c,"meter").output,45);
  assert.equal(account(c,"meter").uncached,68);
  assert.equal(account(c,"meter").calls,4);
  const costs=stageCosts([c,c]);
  assert.deepEqual(costs.writer,{calls:2,input:240,uncached:28,output:20,ms:6});
  assert.equal(costs.fullBuild.input,400);
  assert.equal(costs.fullWithNoteBuild.output+costs.writer.output,2*account(c,"annotated").output);
  assert.equal(costs.freshWithNoteBuild.calls+costs.writer.calls,2*account(c,"fresh").calls);
});

test("the complete target with urns reproduces the survey at both world eyes",()=>{
  const w=quays(true);
  for(const {eye,worst} of Object.values(expected)){
    const [x,y,z]=eye;
    const counts=[-3.6,-1.2,1.2,3.6].map(dx=>{
      let n=0;
      for(let j=0;j<24;j++)for(let i=0;i<14;i++){
        const ray:[number,number,number]=[dx+(i-6.5)/10,.55-y,.85+j/10-z];
        const hit=probe(w,[x,y,z],ray,Math.hypot(...ray)+.01);
        if(hit.hit && hit.objectId==="arcade")n++;
      }
      return n;
    });
    assert.equal(Math.min(...counts),worst);
  }
});
