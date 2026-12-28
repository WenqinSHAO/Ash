// Fixed local snapshots, synthetic user picks. Measures retrieval, not vision.
// No writes or model requests. Run with node tests/alignment-bench.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import {ProjectStore} from "../src/store/project.ts";
import {validateScene} from "../src/core/validation.ts";
import {resolveSelection} from "../src/agent/selection.ts";
import {sceneFocus} from "../src/agent/scene-focus.ts";
import {alignmentContext} from "../src/agent/alignment.ts";
import {alignmentLeads,investigation,recallAlignment} from "../src/agent/alignment-checks.ts";

function review(world,revision,raw,ref,marks=[]) {
  const snapshot="fixture-"+revision;
  const selections=[resolveSelection(world,raw,1,revision)];
  const focus=sceneFocus(world,selections);
  const feedback={snapshot,ref,gestures:[{id:"R1",shape:"point",points:[[512,354]]}],
    invitation:{runId:"fixture",index:0,mark:marks[0]?.id,reason:"Verify this correspondence."}};
  const input={world,revision,snapshot,focus,feedback,selections,marks};
  const leads=alignmentLeads(input);
  const samples=[];
  for(let i=0;i<21;i++) {
    const t=performance.now();
    investigation(input);
    samples.push(performance.now()-t);
  }
  const bytes=Buffer.byteLength(alignmentContext(feedback,snapshot)+"\n"+investigation(input));
  const history=[{role:"user",alignment:feedback,selections,text:"Check R1 against #1."}];
  const recall=recallAlignment(history,selections,"later");
  assert.match(recall,/"earlierSnapshot":true/);
  assert.equal(recallAlignment(history,[],snapshot),"");
  assert.equal(alignmentLeads({...input,snapshot:"later"}),undefined);
  for(const policy of [{intent:"appearance"},{intent:"invent"},{intent:"match",decision:"intentional"}]) {
    const marks=[{id:feedback.invitation.mark??"test",ref,source:"user",...policy}];
    const invitation={...feedback.invitation,mark:marks[0].id};
    assert.equal(alignmentLeads({...input,marks,feedback:{...feedback,invitation}}),undefined);
  }
  console.log({revision,ref,instances:world.instances.length,leads,bytes,recallBytes:Buffer.byteLength(recall),
    medianMs:+samples.sort((a,b)=>a-b)[10].toFixed(2)});
  assert(bytes<3000);
  return leads;
}

const root="projects/saint-louis",id="run-my67fsi1-8161";
if(fs.existsSync(root+"/runs/"+id+".json")) {
  const store=ProjectStore.readOnly(root),ref="ref-0042";
  const mark=store.getRun(id).toolCalls.flatMap(t=>t.arguments?.marks??[])[8];
  // Replay the later label as a test query against the earlier failure.
  const prior=store.loadWorldAtRevision(36),world=store.loadWorldAtRevision(37);
  const road={kind:"part",objectId:"ground-c1r0",instanceId:"ground-c1r0#1",partId:"road:saint-honore"};
  const leads=review(world,37,road,ref,[{...mark,ref,id:"mark-9",source:"suggested"}]);
  assert.match(leads.warning,/26\.32 m/);
  const region="carriageway-saint-honore",original=prior.groups.find(g=>g.id===region);
  assert(original.keepClear);
  const expected=["east-row-ne-s#1","east-row-se-n#1","east-row-se-s#1"];
  // Independent saved-corridor counterfactual, entirely in memory.
  function findings(groups) {
    let offset=0;
    const ids=[];
    do {
      const page=validateScene(prior,{...world,groups},{scope:"targets",instanceIds:expected,offset});
      assert(page.complete,page.reason);
      ids.push(...page.issues.filter(i=>i.kind==="keep_clear" && i.regionId===region).flatMap(i=>i.ids));
      offset=page.nextOffset;
    } while(offset);
    return ids.sort();
  }
  assert.deepEqual(findings(world.groups),[]);
  assert.deepEqual(findings(world.groups.map(g=>g.id===region?original:g)),expected);
  assert(expected.every(id=>leads.overlapXY.includes(id)));
  console.log({knownIntrusions:expected.length,recovered:expected.length,otherOverlaps:leads.overlapXY.filter(id=>!expected.includes(id))});
} else console.log("Skipping missing Saint-Louis archive.");

const home="projects/appartment";
if(fs.existsSync(home) && ProjectStore.readOnly(home).info().currentRevision>=20) {
  const world=ProjectStore.readOnly(home).loadWorldAtRevision(20);
  const leads=review(world,20,{kind:"instances",instanceIds:["desk-wood#1"]},"ref-0008");
  assert(leads.overlapXY.includes("monitor-blue#1"));
  assert(![...leads.overlapXY,...leads.near].includes("bed-double#1"));
} else console.log("Skipping missing apartment archive.");

// Presentation regression. Use the actual first square view and oversized
// explanations. Reuse snapshot evidence in memory even if the build progressed.
const matchId="run-my75ea75-1732";
if(fs.existsSync(root+"/runs/"+matchId+".json")) {
  const {offerView}=await import("../src/agent/presentation.ts");
  const {candidateLandmarks}=await import("../src/agent/landmarks.ts");
  const store=ProjectStore.readOnly(root),run=store.getRun(matchId);
  const attempts=run.toolCalls.filter(t=>t.name==="present_alignment");
  const first=attempts[0],render=run.toolCalls.find(t=>t.name==="render_view" &&
    JSON.parse(t.resultText).viewId===first.arguments.viewId);
  assert(render);
  const {target,widthMetres,size:[width,height]}=render.arguments;
  const {views}=run.presentation;
  const frame={camera:{width,height,elevation:90,yaw:0,centerMetres:target,scalePxPerM:width/widthMetres},path:"fixture"};
  const offered=offerView(frame,first.arguments);
  assert.equal(offered.camera.scalePxPerM,600/widthMetres);
  assert(offered.reason.length<=400);
  const book=store.loadAnnotations();
  const metrics={model:run.model,attempts:attempts.length,failed:attempts.filter(t=>t.error).length,
    originalCharacters:run.answer.length,originalViewCount:views.length};
  if(book.version===run.comparison.version) {
    const {alignmentOffer}=await import("../src/agent/alignment.ts");
    const world=store.loadWorldAtRevision(run.comparison.revision);
    const ref=run.comparison.ref;
    const a=alignmentOffer(first.arguments,store,new Set([ref]),world);
    assert(a.uncertainty.length<=240 && a.mark.id==="mark-19");
    const pairs=candidateLandmarks(a.mark.id,world,book.marks.filter(m=>m.ref===ref),run.answer);
    assert.equal(pairs.length,6);
    assert.equal(pairs[0].target.groupId,"place-saint-louis");
    assert.equal(pairs[1].target.partId,"road:saint-honore");
    assert.equal(pairs.filter(p=>p.source==="Linked").length,1);
    assert.equal(pairs.filter(p=>p.source==="Candidate").length,5);
    console.log({...metrics,pairs:pairs.map(p=>[p.mark.id,p.source])});
  } else console.log(metrics,"Reference marks changed. Skipping reconstructed pairs.");
}

// Replay the model's real, out-of-order answer with explicit target overrides.
// This measures evidence retention, not whether the interpretation is correct.
const correctionId="run-my7c7x71-68a2";
if(fs.existsSync(root+"/runs/"+correctionId+".json")) {
  const {alignmentOffer,reviewPresentation,alignmentFeedback}=await import("../src/agent/alignment.ts");
  const {reviewChecks}=await import("../src/agent/alignment-checks.ts");
  const store=ProjectStore.readOnly(root),run=store.getRun(correctionId),book=store.loadAnnotations();
  const feedback=run.request.alignment,{ref,snapshot,corrections}=feedback;
  if(book.version===run.comparison.version) {
    const world=store.loadWorldAtRevision(run.comparison.revision);
    const args=run.toolCalls.find(t=>t.name==="present_alignment" && !t.error).arguments;
    const revised=alignmentOffer(args,store,new Set([ref]),world,feedback).landmarks;
    const original=run.presentation.views[0].alignment.landmarks;
    const checks=reviewChecks({world,snapshot,feedback});
    const retained=links=>corrections.filter(c=>c.scene && links.some(l=>l.letter===c.letter &&
      JSON.stringify(l.drawing?.scene)===JSON.stringify(c.scene))).length;
    assert.equal(retained(original),0);
    assert.equal(retained(revised),3);
    for(const c of corrections) {
      const row=revised.find(l=>l.letter===c.letter);
      assert.deepEqual(row.drawing.reference,c.reference);
      assert.deepEqual(row.drawing.scene,c.scene);
      assert.equal(row.drawing.note,c.note);
    }
    assert.deepEqual(revised.filter(l=>!l.bounds).map(l=>l.letter),["C","F"]);
    assert.equal(revised.filter(l=>l.alternative).length,3);
    assert(!revised.some(l=>l.target.partId==="parterre"));
    assert.equal(checks[0].priorCoveredPct,9.3);
    assert(checks[6].overlapXY.includes("cathedral-choir#1"));
    if(snapshot===store.snapshotId()) {
      assert.deepEqual(reviewPresentation(store,run).views[0].alignment.landmarks,revised);
      assert.deepEqual(alignmentFeedback(store,{ref,snapshot,gestures:[],runId:correctionId,index:0},true),feedback);
    }
    console.log({correctionId,retainedSceneDrawings:[retained(original),retained(revised)],
      userLetters:corrections.map(c=>c.letter),unresolved:["C","F"],checks});
  }
}
