import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectStore } from "../src/store/project.ts";
import { addObject,placeInstance } from "../src/core/model.ts";
import { runScript } from "../src/dsl/sandbox.ts";
import { compute } from "../src/agent/computation.ts";
import { calculationGuide } from "../src/agent/calculation-guide.ts";
import { procedureRuntime } from "../src/agent/procedures.ts";
import { TurnSession } from "../src/agent/session.ts";
import { runAgentTurn } from "../src/agent/harness.ts";
import { acceptAllRemaining } from "../src/agent/review.ts";

function fixture() {
  const store=ProjectStore.open(mkdtempSync(join(tmpdir(),"ash-calc-")),{createIfMissing:true});
  const w=store.loadCurrentWorld();
  addObject(w,runScript('const s=stack({w:10,d:10,h:1});s.box([0,0,0],[9,9,0],"#abcdef");return s;',
    {name:"floor",density:10}));
  addObject(w,runScript('const s=stack({w:2,d:1,h:2});s.box([0,0,0],[1,0,0],"#123456");s.set(0,0,1,"#335577");return s;',
    {name:"lamp",density:10}));
  placeInstance(w,{id:"ground",objectId:"floor",at:[0,0,0]});
  placeInstance(w,{id:"lamp1",objectId:"lamp",at:[100,100,100],yaw:90});
  placeInstance(w,{id:"lamp2",objectId:"lamp",at:[400,400,200]});
  w.groups=[{id:"lighting",label:"Lights",kind:"collection",instanceIds:["lamp1","lamp2"]}];
  store.addRevision(w,{reason:"fixture"});
  return store;
}
function turn(store:ProjectStore) {
  return new TurnSession({store,runId:"test",baseRevision:store.info().currentRevision,baseWorld:store.loadCurrentWorld(),locked:new Map()});
}

test("isolated scene queries see rotated boxes, groups, semantic parts, actual voxel contacts and filtered surfaces",async()=>{
  const w=fixture().loadCurrentWorld();
  w.objects.lamp.parts=[{id:"tip",kind:"detail",source:"agent",boxes:[[0,0,1,0,0,1]]}];
  const r=await compute(w,{code:`
    const first=scene.instances({group:'lighting'})[0];
    first.min[0]=42;
    return {
      lamps:placements.length,models:scene.models().length,count:scene.groups()[0].count,
      part:scene.parts('lamp1')[0], min:scene.instances('lamp')[0].min,
      contact:scene.contacts("lamp1"),gap:scene.measure("ground","lamp2").distance,
      color:scene.sample("lamp",[0,0,0]),empty:scene.sample("lamp",[1,0,1]),
      floor:scene.probe([.45,.45,1],[0,0,-1],2,["floor"]),
      top:scene.probe([.45,.45,1],[0,0,-1],2)
    };`,models:["lamp"]});
  const v=r.value as Record<string,any>;
  assert.deepEqual(v.min,[.1,.1,.1]);
  assert.equal(v.models,2);
  assert.equal(v.count,2);
  assert.equal(v.lamps,2);
  assert.equal(v.part.id,"tip");
  assert.equal(v.part.bounds.min[2],.2);
  assert.deepEqual(v.contact.supports,["ground"]);
  assert.equal(v.gap,.1);
  assert.match(v.color,/^#123456/);
  assert.equal(v.empty,null);
  assert.equal(v.floor.instanceId,"ground");
  assert.equal(v.top.instanceId,"lamp2");
  assert.equal(r.dependencies.groups,true);
});

test("procedure versions are stable, plan-local until promoted and composable by explicit ID",async()=>{
  const store=fixture(),session=turn(store);
  const local=procedureRuntime(session,"plan-a");
  for (const n of [1,2]) {
    await local.execute("calculate",{code:"return params.x+"+n,params:{x:5},saveAs:"offset",summary:"x offset in metres"});
  }
  assert.equal(procedureRuntime(turn(store),"plan-b").context(),"");
  await assert.rejects(procedureRuntime(turn(store)).execute("calculate",{use:"offset@1"}),/Unknown procedure/);
  const composed={code:'return scene.call("offset@1",{x:params.value})*2',params:{value:8},saveAs:"twice",summary:"double",uses:["offset@1"]};
  await local.execute("calculate",composed);
  await assert.rejects(local.execute("procedures",{action:"promote",id:"twice@1"}),/helpers first/);
  for(const id of ["offset@1","twice@1"]) await local.execute("procedures",{action:"promote",id});
  const reopened=procedureRuntime(turn(ProjectStore.open(store.root)));
  assert.deepEqual(await reopened.execute("calculate",{use:"twice@1"}),{value:18});
  assert.deepEqual(await reopened.execute("calculate",{use:"offset@1",params:{x:10}}),{value:11});
  await assert.rejects(reopened.execute("calculate",{use:"offset@2"}),/Unknown/);
  await assert.rejects(reopened.execute("calculate",{code:'return scene.call("offset@1",{x:2});'}),/Declare/);
});

const lower = `return placements.map(i=>{
  const hit=scene.probe([i.center[0],i.center[1],5],[0,0,-1],8,["floor"]);
  return {op:"move",instanceId:i.id,at:[i.min[0],i.min[1],hit.position[2]],anchor:"origin"};
});`;

test("a calculated batch has a single-use token, is atomic, respects locks and expires on draft edits",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  const preview=()=>runtime.execute("calculate",{code:lower,kind:"batch",models:["lamp"]});
  const first=await preview();
  assert.equal(session.hasNewEdits(),false);
  assert.ok(!session.editSceneTool({ops:[{op:"move",instanceId:"lamp2",at:[.6,.6,.4]}]}).error);
  await assert.rejects(runtime.execute("apply_batch",first),/Draft changed/);
  session.locked.set("instance:lamp2",{proposalId:"another",changeId:"c1",kind:"move_instance"});
  await assert.rejects(preview(),/locked/);
  assert.deepEqual(session.currentWorld().instances[1].origin,[100,100,100]);
  session.locked.clear();
  const next=await preview();
  await runtime.execute("apply_batch",next);
  await assert.rejects(runtime.execute("apply_batch",next),/Preview/);
  assert.equal(session.currentWorld().instances[2].origin[2],100);
  assert.equal(store.loadCurrentWorld().instances[2].origin[2],200);
  assert.equal(store.listProposals().length,0);
});

test("programmed height corrections use a proposal, include relevant watched checks and undo cleanly",async()=>{
  const store=fixture();
  const program=procedureRuntime(turn(store));
  for (const name of ["floor","lamp"]) {
    await program.execute("calculate",{code:'return placements.filter(i=>i.min[2]<.15).map(i=>i.id);',
      kind:"check",models:[name],saveAs:name,summary:"Report low placements"});
    await program.execute("procedures",{action:"watch",id:name+"@1"});
  }
  let n=0;
  const result=await runAgentTurn({store,userText:"Land the lamps",client:{
    model:"fixture",backend:"scripted",
    async chat(messages,tools){
      if (++n===4) return {content:"Done",finish:"stop",toolCalls:[]};
      const name=["calculate","apply_batch","submit_proposal"][n-1];
      assert.ok(JSON.stringify(tools).includes(name));
      const args=n===1 ? {code:lower,models:["lamp"],kind:"batch"} : n===2 ?
        {batchId:JSON.parse(String(messages.at(-1)?.content)).batchId} : {summary:"Land the lamps."};
      return {content:"",finish:"tool_calls",toolCalls:[{id:"c"+n,type:"function",function:{name,arguments:JSON.stringify(args)}}]};
    }
  }});
  assert.ok(result.proposalId,result.error);
  assert.equal(store.loadCurrentWorld().instances[2].origin[2],200);
  const proposal=store.getProposal(result.proposalId)!;
  assert.deepEqual(proposal.procedureChecks,[{id:"lamp@1",issues:2,examples:["lamp1","lamp2"]}]);
  assert.ok(acceptAllRemaining(store,result.proposalId).ok);
  assert.equal(store.loadCurrentWorld().instances[2].origin[2],100);
  store.undo();
  assert.equal(store.loadCurrentWorld().instances[2].origin[2],200);
});

test("calculator bounds data, denies host globals and recovers after runaway computation",async()=>{
  const w=fixture().loadCurrentWorld();
  const run=(code:string)=>compute(w,{code,models:[]});
  assert.deepEqual((await run("return [typeof process,typeof require,typeof fetch,typeof Date];")).value,Array(4).fill("undefined"));
  await assert.rejects(run("return Math.random();"),/deterministic/);
  await assert.rejects(run("return 'x'.repeat(65000);"),/64 KB/);
  const budget=await run("const start=scene.remaining();scene.measure('lamp1');return [start,scene.remaining(),scene.remaining()];");
  assert.deepEqual(budget.value,[1024,1023,1023]);
  assert.equal(budget.queries,1);
  await assert.rejects(run("for(let i=0;i<1100;i++)scene.measure('lamp1');return 1;"),/query limit/);
  await assert.rejects(run("while(true){}"),/timed out/);
  assert.equal((await run("return 3+4;")).value,7);
});

test("large generated batches preflight every row and a failed replacement invalidates the last preview",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  const generate=(n:number)=>runtime.execute("calculate",{kind:"batch",params:{n},
    code:'return Array.from({length:params.n},(_,i)=>({op:"place",objectId:"lamp",at:[2+i,0,0]}));'});
  const first=await generate(314) as {simulation:{created:number};sample:unknown[]};
  assert.equal(first.simulation.created,314);
  assert.equal(first.sample.length,3);
  assert.equal(session.currentWorld().instances.length,3);
  await assert.rejects(generate(513),/512 ops/);
  await assert.rejects(runtime.execute("apply_batch",first),/Preview/);
  await assert.rejects(runtime.execute("calculate",{kind:"batch",
    code:'return [{op:"remove",instanceId:"lamp2"},{op:"place",objectId:"lamp",at:[1e100,0,0]}];'}),/coordinate/);
  assert.equal(session.currentWorld().instances.length,3);
  const preview=await generate(314);
  await runtime.execute("apply_batch",preview);
  assert.equal(session.currentWorld().instances.length,317);
  assert.equal(store.loadCurrentWorld().instances.length,3);
});

test("watched checks learn new dependencies and report failures without blocking submission",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  await runtime.execute("calculate",{kind:"check",saveAs:"support",summary:"Check the floor if a lamp is lowered",
    code:'if(scene.instances("lamp")[1].min[2]>.15) return []; return scene.measure("ground").size[2]>.5 ? ["Tall"] : [];'});
  await runtime.execute("procedures",{action:"watch",id:"support@1"});
  assert.deepEqual(await runtime.checks(),[]);
  assert.ok(!session.editSceneTool({ops:[{op:"move",instanceId:"lamp2",at:[.4,.4,.1]}]}).error);
  assert.equal((await runtime.checks())?.[0].issues,0);
  assert.deepEqual(store.procedures()[0].dependencies.models,["lamp","floor"]);
  store.addRevision(session.currentWorld(),{reason:"lower lamp"});
  const next=turn(store),reopened=procedureRuntime(next);
  assert.ok(!next.editSceneTool({ops:[{op:"remove",instanceId:"ground"}]}).error);
  const results=await reopened.checks();
  assert.match(results?.[0].error ?? "",/Unknown placement/);
  assert.ok(!next.submitProposalTool({summary:"Remove ground"},results).error);
  assert.deepEqual(store.listProposals()[0].procedureChecks,results);
});

test("turn scratch space keeps large results out of prompts and tracks dependencies through chains",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  const calc=(code:string,compact=false)=>runtime.execute("calculate",{code,compact}) as Promise<{resultId:string;value?:unknown;bytes?:number}>;
  const ring=await calc("return Array.from({length:3000},(_,i)=>[i,i+1]);");
  assert.ok(ring.resultId && ring.bytes!>5000);
  assert.equal(ring.value,undefined);
  const get=(id:string)=>'scene.result('+JSON.stringify(id)+')';
  const survey=await calc('return {row:'+get(ring.resultId)+'[4],min:scene.instances("lamp")[0].min};',true);
  assert.ok(survey.resultId && !survey.value);
  const copy=await calc('return '+get(survey.resultId)+';');
  assert.deepEqual(copy.value,{row:[4,5],min:[.1,.1,.1]});
  await assert.rejects(procedureRuntime(turn(store)).execute("calculate",{code:'return '+get(copy.resultId)}),/expired/);
  await assert.rejects(runtime.execute("calculate",{code:'return '+get(copy.resultId),saveAs:"leak",summary:"bad"}),/scratch/);
  assert.ok(!session.editSceneTool({ops:[{op:"move",instanceId:"lamp1",at:[.8,.8,0]}]}).error);
  await assert.rejects(calc('return '+get(copy.resultId)),/Stale/);
  assert.equal((await calc('return '+get(ring.resultId)+'.length;')).value,3000);
  assert.equal(store.procedures().length,0);
});

test("calculation help exposes available methods with runnable examples",async()=>{
  const store=fixture(),w=store.loadCurrentWorld(), runtime=procedureRuntime(turn(store));
  const plain=await runtime.execute("procedures",{action:"api"});
  assert.deepEqual(plain,calculationGuide(undefined,false));
  assert(!Object.hasOwn(plain,"map"));
  for(const topic of ["map","constructor","unknown",null])
    await assert.rejects(runtime.execute("procedures",{action:"api",topic}),/Choose a method/);
  const params={model:"lamp",a:"lamp1",b:"lamp2",id:"lamp1",version:"height@1",
    mapId:"test",markId:"m",resultId:"r",points:[[1,1,1]],
    camera:{eye:[0,0,0],yaw:0,pitch:0,fov:60}, size:[100,100],
    anchors:[{at:[250,500],worldMetres:[-1,-2,0]},{at:[750,500],worldMetres:[1,-2,0]},
      {at:[500,500],worldMetres:[0,-2,0],check:true}]};
  const guide=calculationGuide(undefined,true);
  const values:Record<string,unknown>={};
  for(const topic of Object.keys(guide).filter(k=>k!=="inputs")) {
    const help=calculationGuide(topic,true);
    assert("example" in help);
    assert.equal(help.signature,Reflect.get(guide,topic));
    const result=await compute(w,{code:help.example,params,models:[],
      library:[{id:"height@1",code:"return params.x + params.y;"}],
      map:()=>({rows:[{id:"way/3"}]}),mark:()=>({points:[[2,1]]}),
      result:()=>({value:{peak:2},dependencies:{models:[]}})});
    values[topic]=result.value;
  }
  assert.equal(Object.keys(values).length,16);
  assert.equal((values.fitLens as {verticalFov:number}).verticalFov,90);
  assert.equal(values.call,6);
  assert.deepEqual(values.slice,[2]);
  assert.deepEqual(values.result,["peak"]);
  assert.deepEqual(values.map,[["way/3",null,null]]);
  assert.equal(store.procedures().length,0);
});

test("common calculator mistakes point to the missing call, field or return",async()=>{
  const w=fixture().loadCurrentWorld();
  const run=(code:string)=>compute(w,{code,models:[]});
  await assert.rejects(run("return probe([],[],3)"),/scene\.probe/);
  await assert.rejects(run("return {at:scene.instances()[0].at}"),/Undefined field at.*min,max/);
  await assert.rejects(run("return scene.profile([0,0,0],[0,0,1]).filter(x=>x);"),/scene\.profile.*\.runs/);
  await assert.rejects(run("return {count:scene.slice('lamp','z',0).length};"),/Undefined field count.*scene\.slice.*\.rows/);
  await assert.rejects(run("return scene.probe([2,2,2],[0,0,1],1).position[2]"),/scene\.probe.*hit:false.*position/);
  await assert.rejects(run("return {width:Math.max(...[])}"),/Non-finite number in field width/);
  await assert.rejects(run("return scene.placements()"),/scene\.instances/);
  await assert.rejects(run("for(let i=0;i<1025;i++)scene.sample('lamp',[0,0,0]);"),/scene\.slice.*\.rows.*colour.*remaining/);
  await assert.rejects(run("const result=3"),/Missing return/);
});

test("validation distinguishes no work from isolated targets and compares neighbours across revisions",async()=>{
  const store=fixture();
  const w=store.loadCurrentWorld();
  w.instances[1].origin[2]=0;
  store.addRevision(w,{reason:"lower through ground"});
  const session=turn(store);
  const check=async(args:Record<string,unknown>)=>JSON.parse((await session.execute("validate_scene",args)).text);
  const nothing=await check({});
  assert.equal(nothing.status,"not_checked");
  assert.equal(nothing.complete,false);
  assert.ok(!("counts" in nothing));
  const existing=await check({scope:"targets",models:["lamp"]});
  assert.equal(existing.status,"checked");
  assert.equal(existing.counts.existing,1);
  const past=await check({scope:"targets",groupId:"lighting",sinceRevision:session.baseRevision-1});
  assert.equal(past.counts.introduced,1);
  assert.deepEqual(past.issues[0].ids,["ground","lamp1"]);
  assert.equal(past.coverage.placements,2);
  const isolated=await check({scope:"targets",instanceIds:["lamp2"]});
  assert.equal(isolated.counts.existing,0);
  for (const args of [{scope:"targets",models:["bad"]},{scope:"targets"},{sinceRevision:55},{instanceIds:["lamp1"]}])
    assert.ok((await session.execute("validate_scene",args)).error);
});

test("profiles match the draft tool inside calculations and track filtered dependencies",async()=>{
  const store=fixture(),session=turn(store),w=store.loadCurrentWorld();
  const from=[.45,.45,0],to=[.45,.45,1];
  const direct=await session.execute("profile",{from,to});
  assert.ok(!direct.error);
  const all=await compute(w,{code:"return scene.profile(params.from,params.to);",models:[],params:{from,to}});
  assert.equal(all.queries,1);
  assert.equal(all.dependencies.all,true);
  assert.deepEqual(all.value,JSON.parse(direct.text));
  const result=await compute(w,{models:[],code:`
    return scene.profile([.45,.45,0],[.45,.45,1],["floor"]).runs.filter(r=>!r.ids.length);
  `});
  assert.deepEqual(result.value,[{lo:.1,hi:1,length:.9,ids:[]}]);
  assert.deepEqual(result.dependencies,{models:["floor"]});
});

test("one local slice per plane respects xyz indexing and model dependencies",async()=>{
  const w=fixture().loadCurrentWorld();
  const run=(code:string)=>compute(w,{code,models:[]});
  const result=await run(`return ['x','y','z'].map(a=>scene.slice('lamp',a,0));`);
  assert.equal(result.queries,3);
  assert.deepEqual(result.dependencies,{models:["lamp"]});
  assert.deepEqual(result.value,[
    {u:"y",v:"z",density:10,rows:["#","#"]},
    {u:"x",v:"z",density:10,rows:["##","#."]},
    {u:"x",v:"y",density:10,rows:["##"]}
  ]);
  assert.deepEqual((await run("return scene.slice('lamp','z',1).rows")).value,["#."]);
  await assert.rejects(run("return scene.slice('lamp','y',1)"),/0 to 0/);
  await assert.rejects(run("return scene.slice('lamp',2,0)"),/fixed local axis/);
});

test("repeated scans offer scoped source, prefer saved versions and leave one-off queries alone",async()=>{
  const store=fixture(),session=turn(store);
  const runtime=procedureRuntime(session,"survey",undefined,undefined,[]);
  const scan=(x:number,key:string)=>`const ${key}=[];
    for (let i=0;i<16;i++){
      const ray=scene.probe([${x},i/20,2],[0,0,-1],3);
      if(ray.hit)${key}.push([i,ray.position[2],ray.objectId]);
    }
    return ${key};`;
  const calculate=(code:string,call:number)=>runtime.execute("calculate",{code},call) as Promise<any>;
  for(let i=1;i<=3;i++)assert.equal((await calculate("return scene.instances().length;",i)).reuseHint,undefined);
  assert.equal((await calculate(scan(.1,"row"),4)).reuseHint,undefined);
  const second=await calculate(scan(.2,"samples"),5);
  assert.equal(second.reuseHint.method,"probe");
  assert.equal(second.reuseHint.similarPrograms,2);
  assert.equal(second.reuseHint.queries,16);
  assert.equal((await calculate(scan(.3,"again"),6)).reuseHint,undefined);
  const earlier=await runtime.execute("procedures",{action:"read",id:second.reuseHint.read}) as any;
  assert.equal(earlier.text,scan(.1,"row"));
  assert.equal(earlier.call,4);
  assert.equal(store.procedures().length,0);
  await runtime.execute("calculate",{code:scan(.1,"row"),saveAs:"scan",summary:"Test a row"});
  const next=procedureRuntime(turn(store),"survey",undefined,undefined,[]);
  for(let i=0;i<2;i++) {
    const result=await next.execute("calculate",{code:scan(.4+i/10,"heights")},i+1) as any;
    assert.equal(result.reuseHint?.read,i===0?"scan@1":undefined);
  }
  await assert.rejects(next.execute("procedures",{action:"read",id:second.reuseHint.read}),/offered this turn/);
});

function manage(runtime:ReturnType<typeof procedureRuntime>,args:Record<string,unknown>) {
  return runtime.execute("procedures",args) as Promise<Record<string,any>>;
}

test("refinement keeps lineage, pinned helpers and case inputs across turns",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  await runtime.execute("calculate",{code:"return scene.measure(params.id).size[2];",saveAs:"height",summary:"Height in m",params:{id:"lamp1"}});
  const code="return {height:scene.call('height@1',params),id:params.id};";
  await runtime.execute("calculate",{code,uses:["height@1"],params:{id:"lamp1"},saveAs:"lookup",summary:"Height and ID"});
  const before=store.procedures();
  const local=procedureRuntime(turn(store),"survey");
  const revised=await manage(local,{action:"refine",id:"lookup@1",find:"params.id};",replace:"String(params.id)};",
    cases:[{id:"ground"},{id:"lamp2"}],summary:"Height in m with string ID"});
  assert.equal(revised.changed,false);
  assert.deepEqual(revised.cases.map((r:any)=>[r.queries,r.previousQueries]),[[1,1],[1,1],[1,1]]);
  assert.equal(revised.procedure.id,"lookup@2");
  assert.equal(revised.procedure.scope,"plan");
  assert.equal(revised.procedure.parent,"lookup@1");
  assert.deepEqual(store.procedures().slice(0,2),before);
  const reopened=procedureRuntime(turn(ProjectStore.open(store.root)),"survey");
  const info=await manage(reopened,{action:"read",id:"lookup@2"});
  assert.deepEqual(info.uses,["height@1"]);
  assert.deepEqual(info.cases,[{id:"ground"},{id:"lamp2"}]);
  assert.match(info.text,/String\(params.id\)/);
  assert.equal((await manage(reopened,{action:"test",id:"lookup@2"})).cases.length,3);
  assert.equal((await manage(reopened,{action:"test",id:"lookup@2",cases:[]})).cases.length,1);
  assert.equal(store.procedures().length,3);
  const other=procedureRuntime(turn(store),"other");
  await assert.rejects(manage(other,{action:"refine",id:"lookup@2",code:"return 1"}),/Unknown procedure/);
  const ordered=await manage(reopened,{action:"refine",id:"lookup@2",
    code:"return {id:params.id,height:scene.call('height@1',params)};"});
  assert.equal(ordered.changed,false);
  assert.equal(ordered.procedure.testCount,3);
  assert.equal(ordered.procedure.id,"lookup@3");
  await manage(reopened,{action:"refine",id:"height@1",find:".size[2]",replace:".size.at(-1)"});
  const update={action:"refine",id:"lookup@3",find:"height@1",replace:"height@2"};
  await assert.rejects(manage(reopened,update),/Declare/);
  const pinned=await manage(reopened,{...update,uses:["height@2"]});
  assert.equal(pinned.changed,false);
  assert.deepEqual(store.procedures().at(-1)?.uses,["height@2"]);
  assert.equal((await manage(reopened,{action:"test",id:"lookup@4"})).changed,false);
});

test("case differences need explicit save, stay tied to the draft and preserve earlier behavior",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  await runtime.execute("calculate",{code:"return [{size:params.x}];",params:{x:1},saveAs:"size",summary:"Size"});
  const revise=()=>manage(runtime,{action:"refine",id:"size@1",find:"params.x",replace:"Math.abs(params.x)",cases:[{x:-3}]});
  const first=await revise();
  assert.equal(first.changed,true);
  assert.equal(first.cases[0].firstDifference,undefined);
  assert.deepEqual(first.cases[1].firstDifference,{path:"/0/size",before:"-3",after:"3"});
  assert.equal(store.procedures().length,1);
  const save=(id:string)=>manage(runtime,{action:"save_revision",id});
  await assert.rejects(manage(procedureRuntime(turn(store)),{action:"save_revision",id:first.revisionId}),/latest changed/);
  assert.ok(!session.editSceneTool({ops:[{op:"move",instanceId:"lamp2",at:[.6,.6,.4]}]}).error);
  await assert.rejects(save(first.revisionId),/Draft changed/);
  const next=await revise();
  await assert.rejects(save(first.revisionId),/latest changed/);
  assert.equal((await save(next.revisionId)).procedure.id,"size@2");
  await assert.rejects(save(next.revisionId),/latest changed/);
  for(const [id,size] of [["size@1",-3],["size@2",3]]) {
    const result=await runtime.execute("calculate",{use:id,params:{x:-3}});
    assert("value" in result);
    assert.deepEqual(result.value,[{size}]);
  }
  assert.equal((await manage(runtime,{action:"test",id:"size@2"})).changed,true);
});

test("rejected refinements never write. A repaired baseline error is visible",async()=>{
  const store=fixture(),runtime=procedureRuntime(turn(store));
  await runtime.execute("calculate",{code:"return params.x + params.x;",params:{x:1},saveAs:"sum",summary:"Double"});
  const refine=(args:Record<string,unknown>)=>manage(runtime,{action:"refine",id:"sum@1",...args});
  await assert.rejects(refine({find:"params.x",replace:"1"}),/exactly once/);
  await assert.rejects(refine({find:"unknown",replace:"1"}),/exactly once/);
  await assert.rejects(refine({code:"return 1",find:"return",replace:""}),/complete code/);
  await assert.rejects(refine({code:"return 1",cases:[{},null]}),/params objects/);
  await assert.rejects(refine({code:"return 1",cases:[{v:"x".repeat(2050)}]}),/2 KB/);
  await assert.rejects(refine({code:"return 1",cases:[{},{},{},{}]}),/three extra/);
  await assert.rejects(refine({code:"return scene.result('r')"}),/scratch/);
  await assert.rejects(refine({code:"return params.x*2",cases:[{}]}),/case 1 failed.*Non-finite/);
  assert.equal(store.procedures().length,1);
  const candidate=await refine({code:"return (params.x??0)*2",cases:[{}]});
  assert.match(candidate.cases[1].baselineError,/Non-finite/);
  assert.equal(candidate.changed,true);
  assert.equal(store.procedures().length,1);
});

test("a promoted procedure runs its cases without exposing a plan-private parent",async()=>{
  const store=fixture(),local=procedureRuntime(turn(store),"plan-a");
  await local.execute("calculate",{code:"return params.x*2;",params:{x:1},saveAs:"double",summary:"Double"});
  await manage(local,{action:"refine",id:"double@1",code:"return params.x+params.x;",cases:[{x:2}]});
  await manage(local,{action:"promote",id:"double@2"});
  const other=procedureRuntime(turn(store),"plan-b");
  const result=await manage(other,{action:"test",id:"double@2"});
  assert.equal(result.changed,undefined);
  assert.match(result.warning,/without comparison/);
  assert.deepEqual(result.cases.map((c:any)=>c.output),["2","4"]);
  await assert.rejects(manage(other,{action:"read",id:"double@1"}),/Unknown procedure/);
});

test("a refined check stays unwatched and calculated batch tests only simulate",async()=>{
  const store=fixture(),session=turn(store),runtime=procedureRuntime(session);
  await runtime.execute("calculate",{code:"return [];",kind:"check",saveAs:"support",summary:"Report missing supports"});
  await manage(runtime,{action:"watch",id:"support@1"});
  await assert.rejects(manage(runtime,{action:"refine",id:"support@1",code:"return 1;"}),/issue strings/);
  const revised=await manage(runtime,{action:"refine",id:"support@1",code:"scene.measure('lamp1'); return [];"});
  assert.equal(revised.procedure.watched,false);
  assert.equal(store.procedures()[0].watched,true);
  assert.deepEqual(store.procedures()[1].dependencies.models,["lamp"]);
  const initial=await runtime.execute("calculate",{kind:"batch",models:["lamp"],code:lower,saveAs:"lower",summary:"Lower lamps"});
  const tested=await manage(runtime,{action:"refine",id:"lower@1",find:"5]",replace:"6]"});
  assert.equal(tested.procedure.id,"lower@2");
  assert.equal(tested.batchId,undefined);
  assert.equal(session.hasNewEdits(),false);
  session.locked.set("instance:lamp2",{proposalId:"another",changeId:"c1",kind:"move_instance"});
  await assert.rejects(manage(runtime,{action:"test",id:"lower@2"}),/locked/);
  session.locked.clear();
  await runtime.execute("apply_batch",initial);
  assert.equal(session.currentWorld().instances[2].origin[2],100);
  assert.equal(store.loadCurrentWorld().instances[2].origin[2],200);
});

test("the harness exposes refine and lets Ash confirm a changed result without a scene proposal",async()=>{
  const store=fixture(),base=store.snapshotId();
  await procedureRuntime(turn(store)).execute("calculate",{params:{x:1},code:"return params.x;",saveAs:"span",summary:"Signed span"});
  let index=0;
  const result=await runAgentTurn({store,userText:"Make span return the absolute distance.",client:{
    model:"fixture",backend:"scripted",
    async chat(messages,tools){
      if(++index===3)return {content:"Done",finish:"stop",toolCalls:[]};
      const schema=tools.find(t=>JSON.stringify(t).includes("\"procedures\""));
      assert.match(JSON.stringify(schema),/save_revision/);
      const preview=index===2 ? JSON.parse(String(messages.at(-1)?.content)) : null;
      if(preview)assert.equal(preview.cases[1].firstDifference.after,"2");
      const args=preview ? {action:"save_revision",id:preview.revisionId} :
        {action:"refine",id:"span@1",find:"params.x",replace:"Math.abs(params.x)",cases:[{x:-2}],summary:"Absolute span"};
      return {content:"",finish:"tool_calls",toolCalls:[{id:"c"+index,type:"function",
        function:{name:"procedures",arguments:JSON.stringify(args)}}]};
    }
  }});
  assert.equal(result.run.status,"ok",result.error);
  assert.equal(store.procedures().at(-1)?.id,"span@2");
  assert.equal(store.snapshotId(),base);
  assert.equal(store.listProposals().length,0);
});
