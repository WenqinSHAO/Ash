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
