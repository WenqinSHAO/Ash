import { sceneOverview } from "../src/agent/harness.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { addObject, createWorld, placeInstance } from "../src/core/model.ts";
import { groupSummaries, resolveGroups, updateGroups } from "../src/core/groups.ts";
import { validateScene } from "../src/core/validation.ts";
import { describeSelectionForContext, resolveSelection } from "../src/agent/selection.ts";
import { runScript } from "../src/dsl/sandbox.ts";

function fixture() {
  const w = createWorld({ metersPerUnit: 0.001 });
  addObject(w,runScript('const s=stack({w:3,d:1,h:1});s.box([0,0,0],[0,0,0],"#123456");s.box([2,0,0],[2,0,0],"#123456");return s;',
    { name:"pair", density:1 }));
  placeInstance(w, { id: "p", objectId: "pair", at: [0,0,0] });
  return w;
}

const group = { kind:"collection", id:"all", label:"All", instanceIds:[] };
const child = { ...group, id:"child", label:"Child", parentId:"all", instanceIds:["p"] };
const room = { kind:"region", id:"r", label:"Room", bounds: { min:[0,0,0], max:[3,2,2] } };
const open = { ...room, id:"path", label:"Path", keepClear:true, parentId:"r", bounds: { min:[1,0,0], max:[2,1,1] } };

test("region membership follows containment, collections follow ids, empty regions remain selectable", () => {
  const w = fixture();
  w.groups = updateGroups(w,[child,group,room,open],[]);
  const groups = () => Object.fromEntries(resolveGroups(w).map(r => [r.group.id, [...r.members]]));
  assert.deepEqual(groups(), { all:["p"], child:["p"], r:["p"], path:[] });
  const selected = resolveSelection(w,{ kind:"group", groupId:"path" },1,1);
  assert.deepEqual(selected.boundsMetres,open.bounds);
  assert.match(describeSelectionForContext(selected), /keep clear.*groupId="path"/);
  w.instances[0].origin[0] = 10000;
  assert.deepEqual(groups(), { all:["p"], child:["p"], r:[], path:[] });
  assert.equal(groupSummaries(w).find(g => g.id === "all")!.bounds!.min[0],10);
});

test("group edits reject cycles, invalid references, orphaning and invalid containment atomically", () => {
  const w = fixture();
  w.groups = updateGroups(w,[group,child,room,open],[]);
  const saved = structuredClone(w.groups);
  assert.throws(() => updateGroups(w,[{ ...group, parentId:"child" }],[]), /cycle/);
  assert.throws(() => updateGroups(w,[{ ...group, instanceIds:["missing"] }],[]), /Missing placement/);
  assert.throws(() => updateGroups(w,[],["all"]), /Parent/);
  assert.throws(() => updateGroups(w,[{ ...open, bounds:{ min:[-1,0,0],max:[1,1,1] } }],[]), /outside/);
  assert.deepEqual(w.groups,saved);
});

test("keep-clear areas detect partial intrusions, ignore air, and react to region edits alone", () => {
  const base = fixture(), draft = fixture();
  draft.groups = updateGroups(draft,[room,open],[]);
  const empty = validateScene(base,draft);
  assert.ok(empty.complete);
  assert.equal(empty.counts.introduced,0);
  base.groups = draft.groups;
  draft.instances[0].origin[0] = 1;
  const entered = validateScene(base,draft);
  assert.ok(entered.complete);
  assert.equal(entered.issues[0].kind,"keep_clear");
  assert.equal(entered.issues[0].regionId,"path");
  assert.equal(entered.issues[0].status,"introduced");
  const cleared = validateScene(draft,base);
  assert.ok(cleared.complete);
  assert.equal(cleared.counts.resolved,1);
  draft.instances[0].origin[0] = 0;
  draft.groups = updateGroups(draft,[{ ...open, bounds:{ min:[0.99,0,0], max:[2,1,1] } }],[]);
  const changed = validateScene(base,draft);
  assert.ok(changed.complete);
  assert.equal(changed.counts.introduced,1);
});

test("focused context retains explicit references, unplaced models and the catalog for large collections", () => {
  const w = fixture();
  for (let i=0; i<41; i++) {
    const id = "model_" + i;
    addObject(w,{...w.objects.pair,id});
    placeInstance(w,{ id:"i"+i, objectId:id, at:[0,0,0] });
  }
  addObject(w,{...w.objects.pair,id:"unused"});
  w.groups = updateGroups(w,[{ ...group, instanceIds:w.instances.map(i => i.id) }],[]);
  const large = resolveSelection(w,{kind:"group",groupId:"all"},1,1);
  const target = resolveSelection(w,{kind:"instances",instanceIds:["i40"]},2,1);
  const text = sceneOverview(w,[large,target],undefined,["model_25"]);
  assert.match(text,/model_25": 3×1×1/);
  assert.match(text,/model_40": 3×1×1/);
  assert.match(text,/model_1 × 1/);
  assert.match(text,/unplaced models: unused/);
  assert.doesNotMatch(text,/model_1": 3×1×1/);
  assert.doesNotMatch(sceneOverview(w,[]),/model_1": 3×1×1/);
  assert.match(sceneOverview(w,[]),/model_1 × 1/);
  assert.match(sceneOverview(w,[],undefined,[],{expandAll:true}),/model_1": 3×1×1/);
});
