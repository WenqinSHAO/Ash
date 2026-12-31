import {stubImage} from "./image-fixture.ts";
import { changeMarks, evidence, markContext, markPage, searchMarks } from "../src/agent/annotations.ts";
import { sceneFocus } from "../src/agent/scene-focus.ts";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseColor } from "../src/core/color.ts";
import { encodePng, makeImage } from "../src/core/png.ts";
import { renderWorld } from "../src/core/render.ts";
import { reviewGroups, reviewItems } from "../src/agent/review-items.ts";
import { buildPreviewWorld, type ProposalRecord } from "../src/agent/changes.ts";
import type { AgentClient, ModelMessage, ModelReply, SearchItem } from "../src/agent/deepseek.ts";
import { runAgentTurn, type ActivityEntry } from "../src/agent/harness.ts";
import { MockDeepSeekClient } from "../src/agent/mock.ts";
import { resolveSelection } from "../src/agent/selection.ts";
import { acceptAllRemaining, acceptChange, acceptChanges, rejectAllRemaining, rejectChange, rejectChanges } from "../src/agent/review.ts";
import { ProjectStore, newId } from "../src/store/project.ts";
import { OutputLengthError } from "../src/agent/deepseek.ts";
import { changeBrief } from "../src/agent/context.ts";
import { planningReason, type PlanRecord } from "../src/agent/plan.ts";

function tempStore(): ProjectStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ash-agent-test-"));
  return ProjectStore.open(dir, { createIfMissing: true, name: "test-project" });
}

class ScriptedClient implements AgentClient {
  readonly model = "scripted";
  readonly backend = "scripted";
  private replies: Array<{ name: string; args: unknown } | string>;
  private index = 0;
  seen: ModelMessage[][] = [];
  toolNamesSeen: string[][] = [];
  searchCalls: Array<{ query: string; count: number }> = [];
  fetchCalls: string[] = [];

  constructor(replies: Array<{ name: string; args: unknown } | string>) {
    this.replies = replies;
  }

  async chat(messages: ModelMessage[], tools: unknown[]): Promise<ModelReply> {
    this.seen.push(JSON.parse(JSON.stringify(messages)) as ModelMessage[]);
    this.toolNamesSeen.push((tools as Array<{ function: { name: string } }>).map((t) => t.function.name));
    const r = this.replies[this.index++];
    if (r === undefined) throw new Error("scripted client ran out of replies");
    if (typeof r === "string") return { content: r, toolCalls: [], finish: "stop" };
    return {
      content: "",
      toolCalls: [
        {
          id: `call_${this.index}`,
          type: "function",
          function: { name: r.name, arguments: JSON.stringify(r.args) },
        },
      ],
      finish: "tool_calls",
    };
  }

  async search(query: string, count: number): Promise<SearchItem[]> {
    this.searchCalls.push({ query, count });
    return [{ title: "Ref A", url: "https://example.com/a", snippet: `snippet ${query}`, summary: "summary" }];
  }

  async fetchPage(url: string): Promise<{ title: string; content: string }> {
    this.fetchCalls.push(url);
    return { title: "Page", content: `markdown content for ${url}` };
  }
}

function loadProposal(store: ProjectStore, id: string): ProposalRecord {
  const p = store.getProposal(id);
  assert.ok(p, `proposal ${id} exists`);
  return p as unknown as ProposalRecord;
}

test("M1 mock apartment demo: draft → proposal → previews → per-change accept → undo/redo", async () => {
  const store = tempStore();
  const activity: ActivityEntry[] = [];
  const res = await runAgentTurn({
    store,
    userText: "Here is the 2D layout plot of my apartment. Start with the 4 m × 3 m bedroom.",
    client: new MockDeepSeekClient(),
    webEnabled: true,
    onActivity: (a) => activity.push(a),
  });
  assert.equal(res.run.status, "ok");
  assert.ok(res.proposalId, "a proposal was submitted");
  assert.match(res.answer, /bedroom/i);
  assert.equal(store.info().currentRevision, 1, "accepted world is untouched by the draft");
  assert.equal(store.loadCurrentWorld().instances.length, 0);

  const proposal = loadProposal(store, res.proposalId!);
  assert.equal(proposal.status, "pending");
  assert.equal(proposal.baseRevision, 1);
  const kinds = proposal.changes.map((c) => `${c.kind}:${c.lock.id}`);
  assert.deepEqual(kinds, [
    "add_object:bed",
    "add_object:bedroom",
    "add_instance:bed",
    "add_instance:bedroom",
  ]);
  const byKey = (kind: string, id: string) => proposal.changes.find((c) => c.kind === kind && c.lock.id === id)!;
  const bedroomObj = byKey("add_object", "bedroom");
  const bedObj = byKey("add_object", "bed");
  const bedroomMeta = bedroomObj.object!;
  assert.deepEqual([bedroomMeta.w, bedroomMeta.d, bedroomMeta.h, bedroomMeta.density], [80, 60, 50, 20]);
  const bedMeta = bedObj.object!;
  assert.equal(bedMeta.density, 20);
  assert.deepEqual([bedMeta.w, bedMeta.d], [40, 30]);

  // previews were generated and exist on disk
  for (const c of proposal.changes) {
    if (c.object) {
      assert.ok(c.previews.after, `${c.id} has an after preview`);
      assert.ok(fs.existsSync(store.resolveProjectFile(c.previews.after!)!));
    }
    if (c.kind === "add_instance") {
      assert.ok(c.previews.after, `${c.id} has an in-world after preview`);
      assert.ok(fs.existsSync(store.resolveProjectFile(c.previews.after!)!));
    }
  }
  assert.equal(bedroomObj.previews.before, undefined, "new object has no before preview");

  // the viewport proposal-preview world can be built and rendered from the proposal
  const previewWorld = buildPreviewWorld(store.loadCurrentWorld(), proposal, (m) => store.loadObjectVersion(m));
  assert.equal(previewWorld.instances.length, 2);
  assert.ok(previewWorld.objects.bedroom && previewWorld.objects.bed);
  const img = renderWorld(previewWorld, { camera: { preset: "iso" }, size: [240, 180], exactFit: true });
  assert.ok(img.meta.opaquePixels > 500);

  // run record, renders, chat
  const run = store.getRun(res.runId);
  assert.ok(run);
  assert.equal(run!.toolCalls.length, 7);
  assert.deepEqual(
    run!.toolCalls.map((t) => t.name),
    ["run_script", "run_script", "annotate_parts", "annotate_parts", "edit_scene", "render_view", "submit_proposal"],
  );
  const renderCall = run!.toolCalls.find((t) => t.name === "render_view")!;
  assert.ok(renderCall.renders && renderCall.renders.length === 1);
  assert.ok(fs.existsSync(store.resolveProjectFile(renderCall.renders![0])!));
  assert.ok(activity.some((a) => a.label.startsWith("run_script")));
  assert.ok(activity.some((a) => a.label === "submit_proposal"));
  const chat = store.loadChat();
  assert.equal(chat.messages.length, 2);
  assert.equal(chat.messages[0].role, "user");
  assert.equal(chat.messages[1].role, "assistant");
  assert.equal(chat.messages[1].proposalId, proposal.id);

  // accepting an instance change before its object exists is a retryable error (no conflict)
  const bedInstChange = byKey("add_instance", "bed");
  const bedroomInstChange = byKey("add_instance", "bedroom");
  const early = acceptChange(store, proposal.id, bedInstChange.id);
  assert.equal(early.ok, false);
  assert.match(early.error ?? "", /not in the accepted world yet/);
  assert.equal(loadProposal(store, proposal.id).changes.find((c) => c.id === bedInstChange.id)!.status, "pending");
  assert.equal(store.info().currentRevision, 1);

  // accept the two objects first, then the instances
  const a1 = acceptChange(store, proposal.id, bedroomObj.id);
  assert.equal(a1.ok, true);
  assert.equal(a1.revision, 2);
  const a2 = acceptChange(store, proposal.id, bedObj.id);
  assert.equal(a2.ok, true);
  assert.equal(a2.revision, 3);
  const a3 = acceptChange(store, proposal.id, bedroomInstChange.id);
  assert.equal(a3.ok, true);
  const a4 = acceptChange(store, proposal.id, bedInstChange.id);
  assert.equal(a4.ok, true);
  assert.equal(a4.revision, 5);
  const acceptedProposal = loadProposal(store, proposal.id);
  assert.equal(acceptedProposal.status, "accepted");

  const world = store.loadCurrentWorld();
  assert.ok(world.objects.bedroom && world.objects.bed);
  assert.equal(world.metersPerUnit, 0.001);
  const bedroomInst = world.instances.find((i) => i.id === "bedroom")!;
  const bedInst = world.instances.find((i) => i.id === "bed")!;
  assert.deepEqual(bedroomInst.origin, [0, 0, 0]);
  // 2.1,1.1,0.15 m ground-center with a 2×1.5 m footprint (density 20 → 50 mm/voxel)
  assert.deepEqual(bedInst.origin, [1100, 350, 150]);
  assert.equal(bedInst.yaw, 0);
  const acceptedRender = renderWorld(world, { camera: { preset: "iso" }, size: [240, 180], exactFit: true });
  assert.ok(acceptedRender.meta.opaquePixels > 500);

  // undo / redo move the revision pointer without deleting the log
  store.undo();
  assert.equal(store.info().currentRevision, 4);
  assert.equal(store.loadCurrentWorld().instances.length, 1);
  store.undo();
  assert.equal(store.info().currentRevision, 3);
  store.redo();
  store.redo();
  assert.equal(store.info().currentRevision, 5);
  assert.equal(store.loadCurrentWorld().instances.length, 2);
});

test("M1: pending changes lock their targets; rejecting releases them", async () => {
  const store = tempStore();
  const boxScript = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const first = await runAgentTurn({
    store,
    userText: "Make a box and place it at 1,1 m.",
    client: new ScriptedClient([
      { name: "run_script", args: { name: "box", code: boxScript } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "box", id: "box#1", at: [1, 1, 0] }] } },
      { name: "submit_proposal", args: { summary: "Add a box and place it." } },
      "Done.",
    ]),
  });
  assert.ok(first.proposalId);
  const p1 = loadProposal(store, first.proposalId!);
  assert.equal(p1.changes.length, 2);

  // next turn cannot touch the locked object or place a new instance of it
  const second = await runAgentTurn({
    store,
    userText: "Change the box.",
    client: new ScriptedClient([
      { name: "run_script", args: { name: "box", code: boxScript } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "box", at: [3, 3, 0] }] } },
      "The pending proposal locks the box.",
    ]),
  });
  assert.match(second.run.toolCalls[0].error ?? "", /locked/);
  assert.match(second.run.toolCalls[1].error ?? "", /locked/);
  assert.equal(second.proposalId, undefined);

  // context told the model about the pending proposal and locks
  assert.ok(second.run.toolCalls.length === 2);

  // reject all → lock released → new object with the same name is allowed again
  const rej = rejectAllRemaining(store, p1.id);
  assert.equal(rej.ok, true);
  assert.equal(loadProposal(store, p1.id).status, "rejected");
  const third = await runAgentTurn({
    store,
    userText: "Try again with a box.",
    client: new ScriptedClient([
      { name: "run_script", args: { name: "box", code: boxScript } },
      { name: "submit_proposal", args: { summary: "Add a box." } },
      "Proposed.",
    ]),
  });
  assert.equal(third.run.toolCalls[0].error, undefined);
  assert.ok(third.proposalId);
});

test("M1: accept-all applies atomically, batch reject and conflicts behave", async () => {
  const store = tempStore();
  const res = await runAgentTurn({
    store,
    userText: "build bedroom",
    client: new MockDeepSeekClient(),
  });
  const proposal = loadProposal(store, res.proposalId!);
  const done = acceptAllRemaining(store, proposal.id);
  assert.equal(done.ok, true);
  assert.equal(done.revision, 2, "batch is one revision");
  assert.equal(loadProposal(store, proposal.id).status, "accepted");
  assert.equal(store.loadCurrentWorld().instances.length, 2);

  // A proposal replacing an object conflicts if the accepted object changed meanwhile.
  const replaceTurn = await runAgentTurn({
    store,
    userText: "replace the bed",
    client: new ScriptedClient([
      {
        name: "run_script",
        args: {
          objectId: "bed",
          code: `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#00ff00"); return s;`,
          density: 20,
        },
      },
      { name: "submit_proposal", args: { summary: "Replace the bed with a green block." } },
      "Proposed.",
    ]),
  });
  assert.ok(replaceTurn.proposalId);
  const p2 = loadProposal(store, replaceTurn.proposalId!);
  // simulate the accepted object changing underneath the pending proposal
  const current = store.loadCurrentWorld();
  const bedObj = { ...current.objects.bed };
  current.objects.bed = { ...bedObj, hash: "changed-underneath", script: bedObj.script + "\n// edited" };
  store.addRevision(current, { reason: "manual change for conflict test" });
  const conflict = acceptChange(store, p2.id, p2.changes[0].id);
  assert.equal(conflict.ok, false);
  assert.match(conflict.error ?? "", /changed since the proposal/);
  assert.equal(loadProposal(store, p2.id).changes[0].status, "conflict");
});

test("M1: grouped accept/reject applies related changes (object + placement) in one revision", async () => {
  const store = tempStore();
  const res = await runAgentTurn({ store, userText: "build bedroom", client: new MockDeepSeekClient() });
  const p = loadProposal(store, res.proposalId!);
  const byKey = (kind: string, id: string) => p.changes.find((c) => c.kind === kind && c.lock.id === id)!;
  const bedroomObj = byKey("add_object", "bedroom");
  const bedroomInst = byKey("add_instance", "bedroom");
  // pass the instance first: acceptChanges sorts by dependency order itself
  const accepted = acceptChanges(store, p.id, [bedroomInst.id, bedroomObj.id]);
  assert.equal(accepted.ok, true, accepted.error);
  assert.equal(accepted.revision, 2, "the group is one revision");
  const world = store.loadCurrentWorld();
  assert.deepEqual(Object.keys(world.objects), ["bedroom"]);
  assert.deepEqual(world.instances.map((i) => i.id), ["bedroom"]);
  assert.equal(loadProposal(store, p.id).status, "pending", "the bed group is still pending");
  // reject the other group
  const rejected = rejectChanges(store, p.id, [byKey("add_object", "bed").id, byKey("add_instance", "bed").id]);
  assert.equal(rejected.ok, true);
  const after = loadProposal(store, p.id);
  assert.equal(after.status, "partial");
  assert.equal(after.changes.find((c) => c.id === bedroomObj.id)!.status, "accepted");
  assert.equal(after.changes.find((c) => c.id === byKey("add_object", "bed").id)!.status, "rejected");
  // resolved changes cannot be re-accepted
  const again = acceptChanges(store, p.id, [bedroomObj.id]);
  assert.equal(again.ok, false);
});

test("M1: selection context, inspect_selection, read_object_script and selection-focused renders", async () => {
  const store = tempStore();
  const cubeScript = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const build = await runAgentTurn({
    store,
    userText: "Make a red cube and place it.",
    client: new ScriptedClient([
      { name: "run_script", args: { name: "cube", code: cubeScript } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "cube", id: "cube#1", at: [0.05, 0.05, 0] }] } },
      { name: "submit_proposal", args: { summary: "Add a red cube." } },
      "Proposed.",
    ]),
  });
  assert.ok(build.proposalId);
  assert.equal(acceptAllRemaining(store, build.proposalId!).ok, true);
  const world = store.loadCurrentWorld();
  const rev = store.info().currentRevision;
  // top view of the 100 mm cube at the origin: 100×100 px at 500 px/m
  const camera = { yaw: 0, elevation: 90, centerMetres: [0.05, 0.05, 0.05] as [number, number, number], scalePxPerM: 500, width: 100, height: 100 };
  const selections = [
    resolveSelection(world, { kind: "pin", camera, pixel: [49, 49] }, 1, rev),
    resolveSelection(world, { kind: "area", camera, rect: [25, 25, 74, 74] }, 2, rev),
    resolveSelection(world, { kind: "instances", instanceIds: ["cube#1"] }, 3, rev),
  ];

  const client = new ScriptedClient([
    { name: "read_object_script", args: { objectId: "cube" } },
    { name: "inspect_selection", args: { selection: "sel-1" } },
    { name: "inspect_selection", args: { selection: "area 2", layer: 1, region: [0, 0, 1, 1] } },
    { name: "render_view", args: { of: "draft", selection: "sel-2", view: "iso", size: [320, 240] } },
    { name: "render_view", args: { of: "draft", selection: "pin 1", view: "iso", size: [320, 240] } },
    "I read the selection and script.",
  ]);
  const res = await runAgentTurn({
    store,
    userText: "Move the door in area 2 toward pin 1.",
    selections,
    client,
  });
  assert.equal(res.run.status, "ok", res.run.error);
  assert.equal(res.run.toolCalls.length, 5);
  assert.equal(res.run.toolCalls.every((t) => !t.error), true, JSON.stringify(res.run.toolCalls.map((t) => t.error)));
  assert.match(res.run.toolCalls[0].resultText ?? "", /--- script \(JavaScript function body/);
  assert.match(res.run.toolCalls[0].resultText ?? "", /const s = stack/);
  assert.match(res.run.toolCalls[1].resultText ?? "", /sel-1 · "pin 1" · pin/);
  assert.match(res.run.toolCalls[1].resultText ?? "", /local voxel \[0, 0, 1\]/);
  assert.match(res.run.toolCalls[2].resultText ?? "", /ASCII layer z=1/);
  assert.match(res.run.toolCalls[2].resultText ?? "", /legend:/);
  assert.match(res.run.toolCalls[2].resultText ?? "", /\nAA\nAA/);
  assert.match(res.run.toolCalls[3].resultText ?? "", /"selection":"sel-2"/);
  assert.ok(res.run.toolCalls[3].renders && res.run.toolCalls[3].renders.length === 1);
  assert.match(res.run.toolCalls[4].resultText ?? "", /"selection":"sel-1"/);
  // the model saw the numbered selection groups and labels in its context
  const seen = JSON.stringify(client.seen[0]);
  assert.match(seen, /SELECTION GROUPS/);
  assert.match(seen, /area 2/);
  assert.match(seen, /pin 1/);
  assert.match(seen, /instances 3/);
  // persisted on the user message and run record
  assert.equal(res.run.request.selections?.length, 3);
  const chat = store.loadChat();
  const userMsg = chat.messages[chat.messages.length - 2];
  assert.equal(userMsg.role, "user");
  assert.equal(userMsg.selections?.length, 3);
  assert.equal(userMsg.selections?.[0].id, "sel-1");
  assert.equal(res.proposalId, undefined, "a selection-only request left the world untouched");
  assert.equal(store.info().currentRevision, rev);
});

test("M1: semantic parts (annotate/list/select/snap), proposal focus bounds and revising a pending proposal", async () => {
  const store = tempStore();
  const cubeRed = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const cubeGreen = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); s.set(0, 0, 1, "#00ff00"); return s;`;
  const cubeBlue = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); s.set(0, 0, 1, "#0000ff"); return s;`;
  const parts = [
    { id: "body", kind: "box", label: "Cube body", boxes: [[0, 0, 0, 1, 1, 1]] },
    { id: "hatch", kind: "door", label: "Top hatch", parentId: "body", boxes: [[0, 0, 1, 1, 1, 1]] },
  ];

  // Turn 1: build cube, annotate semantic parts, place it, propose.
  const build = await runAgentTurn({
    store,
    userText: "Make a red cube with a top hatch and place it.",
    client: new ScriptedClient([
      { name: "run_script", args: { name: "cube", code: cubeRed } },
      { name: "annotate_parts", args: { objectId: "cube", parts } },
      { name: "list_parts", args: { objectId: "cube" } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "cube", id: "cube#1", at: [0.05, 0.05, 0] }] } },
      { name: "submit_proposal", args: { summary: "Add a red cube with a top hatch." } },
      "Proposed.",
    ]),
  });
  assert.equal(build.run.status, "ok", build.run.error);
  assert.equal(build.run.toolCalls.every((t) => !t.error), true, JSON.stringify(build.run.toolCalls.map((t) => t.error)));
  const ann = JSON.parse(build.run.toolCalls[1].resultText ?? "{}");
  assert.equal(ann.ok, true);
  assert.equal(ann.partCount, 2);
  const listed = JSON.parse(build.run.toolCalls[2].resultText ?? "{}");
  assert.equal(listed.parts.length, 2);
  assert.deepEqual(listed.parts.find((p: { id: string }) => p.id === "hatch").boxes, [[0, 0, 1, 1, 1, 1]]);
  assert.equal(acceptAllRemaining(store, build.proposalId!).ok, true);
  const acceptedWorld = store.loadCurrentWorld();
  assert.equal(acceptedWorld.objects.cube.parts?.length, 2, "annotations survive into the accepted world, keyed by hash");

  // Turn 2: pin selection snaps to the semantic part; replace the cube; proposal gets focusBounds on the changed voxel.
  const camera = {
    yaw: 0,
    elevation: 90,
    centerMetres: [0.05, 0.05, 0.05] as [number, number, number],
    scalePxPerM: 500,
    width: 100,
    height: 100,
  };
  const pin = resolveSelection(acceptedWorld, { kind: "pin", camera, pixel: [49, 49] }, 1, store.info().currentRevision);
  assert.equal(pin.snappedParts?.[0].partId, "hatch");
  const turn2Client = new ScriptedClient([
    { name: "inspect_selection", args: { selection: "sel-1" } },
    { name: "run_script", args: { objectId: "cube", code: cubeGreen } },
    { name: "submit_proposal", args: { summary: "Recolour one top voxel green." } },
    "Proposed the recolour.",
  ]);
  const change = await runAgentTurn({
    store,
    userText: "Recolour the hatch voxel in pin 1.",
    selections: [pin],
    client: turn2Client,
  });
  assert.equal(change.run.status, "ok", change.run.error);
  assert.equal(change.run.toolCalls.every((t) => !t.error), true, JSON.stringify(change.run.toolCalls.map((t) => t.error)));
  assert.match(change.run.toolCalls[0].resultText ?? "", /semantic: door "Top hatch"/);
  // context listed the object's semantic parts and the snapped selection
  const ctx2 = JSON.stringify(turn2Client.seen[0]);
  assert.match(ctx2, /semantic parts \(2\): body\[box/);
  assert.match(ctx2, /hatch\[door/);
  assert.match(ctx2, /semantic: door/);
  const p2 = loadProposal(store, change.proposalId!);
  assert.ok(p2.focusBounds, "proposal carries focus bounds");
  // only voxel (0,0,1) changed → local box 0..0,0..0,1..1 at 50 mm/voxel from the origin
  assert.ok(Math.abs(p2.focusBounds!.min[0] - 0) < 1e-9);
  assert.ok(Math.abs(p2.focusBounds!.max[0] - 0.05) < 1e-9);
  assert.ok(Math.abs(p2.focusBounds!.min[1] - 0) < 1e-9);
  assert.ok(Math.abs(p2.focusBounds!.max[1] - 0.05) < 1e-9);
  assert.ok(Math.abs(p2.focusBounds!.min[2] - 0.05) < 1e-9);
  assert.ok(Math.abs(p2.focusBounds!.max[2] - 0.1) < 1e-9);
  assert.equal(store.info().currentRevision, 2, "accepted world unchanged while p2 is pending");

  // Turn 3: review comment → revise the pending proposal (locks released for it, old proposal superseded).
  const reviseClient = new ScriptedClient([
    { name: "run_script", args: { objectId: "cube", code: cubeBlue } },
    { name: "annotate_parts", args: { objectId: "cube", parts } },
    { name: "submit_proposal", args: { summary: "Revised: recolour the top voxel blue instead." } },
    "Revised proposal ready.",
  ]);
  const rev = await runAgentTurn({
    store,
    userText: "The hatch voxel should be blue, not green.",
    revisingProposalId: p2.id,
    client: reviseClient,
  });
  assert.equal(rev.run.status, "ok", rev.run.error);
  assert.equal(rev.run.toolCalls.every((t) => !t.error), true, JSON.stringify(rev.run.toolCalls.map((t) => t.error)));
  assert.ok(rev.proposalId && rev.proposalId !== p2.id);
  const p3 = loadProposal(store, rev.proposalId!);
  assert.equal(p3.supersedes, p2.id);
  assert.equal(p3.status, "pending");
  assert.ok(p3.focusBounds);
  const old = loadProposal(store, p2.id);
  assert.equal(old.status, "rejected");
  assert.equal(old.supersededBy, p3.id);
  assert.equal(old.changes[0].status, "rejected");
  assert.match(old.changes[0].decision?.note ?? "", /superseded by revised proposal/);
  // revision context and persisted metadata
  assert.match(JSON.stringify(reviseClient.seen[0]), /REVIEW COMMENT ON PENDING PROPOSAL/);
  assert.match(JSON.stringify(reviseClient.seen[0]), /Recolour one top voxel green/);
  assert.equal(rev.run.request.revisesProposalId, p2.id);
  const chat = store.loadChat();
  const commentMsg = chat.messages[chat.messages.length - 2];
  assert.equal(commentMsg.role, "user");
  assert.equal(commentMsg.revisesProposalId, p2.id);
  // the revised object version received its updated annotations
  assert.equal(p3.changes[0].object!.hash, p3.changes[0].object!.hash);
  assert.equal(store.getPartsForHash(p3.changes[0].object!.hash).length, 2);
});

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((p) => typeof p === "object" && p !== null && (p as Record<string, unknown>).type === "text")
      .map((p) => String((p as Record<string, unknown>).text ?? ""))
      .join("\n");
  }
  return "";
}

function firstUserText(messages: ModelMessage[]): string {
  return messageText(messages.find((m) => m.role === "user")?.content);
}

test("M1 plan workflow: plan_tasks saves a pending plan for user validation and does not build", async () => {
  const store = tempStore();
  const ref = store.addReference({
    bytes: encodePng(makeImage(8, 8, parseColor("#3366aa"))),
    mime: "image/png",
    kind: "upload",
    title: "Layout",
  });
  const client = new ScriptedClient([
    {
      name: "plan_tasks",
      args: {
        goal: "Build two small cubes",
        subtasks: [
          {
            id: "a",
            title: "Build red cube",
            instruction: "Build a red 0.1 m cube object `a_cube` (2×2×2 vox @ 20 vox/m) and place it at (0.5, 0.5, 0) m.",
          },
          {
            id: "b",
            title: "Build blue cube",
            instruction: "Build a blue 0.1 m cube object `b_cube` (2×2×2 vox @ 20 vox/m) and place it at (1.5, 0.5, 0) m.",
          },
        ],
      },
    },
  ]);
  const res = await runAgentTurn({
    store,
    userText: "Build two small cubes, step by step.",
    referenceIds: [ref.id],
    client,
    webEnabled: false,
  });
  assert.equal(res.run.status, "ok", res.run.error);
  assert.match(res.answer, /Review the 2 steps/);
  assert.equal(client.seen.length,1, "the plan card does not need another model call");
  assert.equal(res.proposalId, undefined);
  assert.equal(res.run.toolCalls.length, 1);
  assert.equal(res.run.toolCalls[0].name, "plan_tasks");
  assert.equal(res.run.toolCalls[0].error, undefined, res.run.toolCalls[0].error);
  assert.ok(client.toolNamesSeen[0].includes("plan_tasks"));
  const toolOut = JSON.parse(res.run.toolCalls[0].resultText ?? "{}");
  assert.equal(toolOut.ok, true);
  assert.equal(toolOut.status, "pending_user_approval");
  assert.equal(toolOut.subtaskCount, 2);
  assert.equal(res.run.planId, toolOut.planId);
  const plan = store.getPlan(toolOut.planId);
  assert.ok(plan);
  assert.equal(plan!.status, "pending_approval");
  assert.equal(plan!.goal, "Build two small cubes");
  assert.deepEqual(plan!.subtasks.map((s) => s.id), ["a", "b"]);
  assert.deepEqual(plan!.steps.map((s) => s.status), ["pending", "pending"]);
  assert.equal(plan!.request.text, "Build two small cubes, step by step.");
  assert.deepEqual(plan!.request.referenceIds, ["ref-0001"]);
  assert.equal(plan!.runId, res.run.id);
  assert.equal(store.listProposals().length, 0, "nothing is proposed by a planning turn");
  assert.equal(Object.keys(store.loadCurrentWorld().objects).length, 0);
  const chat = store.loadChat();
  assert.equal(chat.messages[chat.messages.length - 1].planId, plan!.id);
  assert.equal(chat.messages[chat.messages.length - 1].proposalId, undefined);

  // After planning, mutating tools are refused for the rest of the planning turn.
  const guardStore = tempStore();
  const guard = await runAgentTurn({
    store: guardStore,
    userText: "Build something big.",
    webEnabled: false,
    client: new ScriptedClient([
      { name: "plan_tasks", args: { goal: "Plan", subtasks: [{ title: "Step", instruction: "Do it" }] } },
      { name: "run_script", args: { name: "bad", code: `const s = stack({ w: 1, d: 1, h: 1 }); return s;` } },
      "Plan saved for approval.",
    ]),
  });
  assert.equal(guard.run.status, "ok", guard.run.error);
  assert.equal(guard.run.toolCalls[0].name, "plan_tasks");
  assert.equal(guard.run.toolCalls[1].name, "run_script");
  assert.match(guard.run.toolCalls[1].error ?? "", /plan was saved for user validation/);
  assert.equal(Object.keys(guardStore.loadCurrentWorld().objects).length, 0);
  assert.equal(guardStore.listProposals().length, 0);

  // Invalid plans are reported to the model without creating a plan.
  const badStore = tempStore();
  const bad = await runAgentTurn({
    store: badStore,
    userText: "Plan something.",
    webEnabled: false,
    client: new ScriptedClient([{ name: "plan_tasks", args: { goal: "bad", subtasks: [] } }, "No plan created.", "Still invalid."]),
  });
  assert.equal(bad.run.status, "error");
  assert.match(bad.run.error!, /No plan was saved/);
  assert.match(bad.run.toolCalls[0].error ?? "", /at least 1 subtask/);
  assert.equal(badStore.listPlans().length, 0);
});

test("M1 plan step execution: focused step turn with references, proposal and chat metadata", async () => {
  const store = tempStore();
  const ref = store.addReference({
    bytes: encodePng(makeImage(8, 8, parseColor("#ff0000"))),
    mime: "image/png",
    kind: "upload",
    title: "Red sample",
  });
  assert.equal(ref.id, "ref-0001");
  const now = new Date().toISOString();
  const plan: PlanRecord = {
    id: newId("plan"),
    createdAt: now,
    updatedAt: now,
    status: "approved",
    goal: "Build two cubes step by step",
    subtasks: [
      {
        id: "a",
        title: "Build red cube",
        instruction:
          "Use ref-0001 as colour reference. Build a red 0.1 m cube object `a_cube` (2×2×2 vox @ 20 vox/m) and place `a_cube#1` at ground-centre (0.5, 0.5, 0) m.",
      },
      {
        id: "b",
        title: "Build blue cube",
        instruction:
          "Build a blue 0.1 m cube object `b_cube` (2×2×2 vox @ 20 vox/m) and place `b_cube#1` at ground-centre (1.5, 0.5, 0) m.",
      },
    ],
    steps: [{ status: "pending" }, { status: "pending" }],
    request: { text: "Please build two small cubes in steps.", referenceIds: [] },
  };
  store.savePlan(plan);

  const client = new ScriptedClient([
    {
      name: "run_script",
      args: { name: "a_cube", code: `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;` },
    },
    { name: "edit_scene", args: { ops: [{ op: "place", objectId: "a_cube", id: "a_cube#1", at: [0.5, 0.5, 0] }] } },
    { name: "submit_proposal", args: { summary: "Step 1: added a red cube at (0.5, 0.5) m." } },
    "Step 1 complete: proposed a red cube.",
  ]);
  const res = await runAgentTurn({
    store,
    userText: plan.request.text,
    planStep: { planId: plan.id, index: 0 },
    client,
    webEnabled: false,
  });
  assert.equal(res.run.status, "ok", res.run.error);
  assert.ok(res.proposalId);
  assert.equal(res.run.planId, plan.id);
  assert.equal(res.run.request.planId, plan.id);
  assert.equal(res.run.request.subtaskId, "a");
  assert.deepEqual(res.run.toolCalls.map((t) => t.name), ["run_script", "edit_scene", "submit_proposal"]);
  assert.equal(res.run.toolCalls.every((t) => !t.error), true);
  const p1 = loadProposal(store, res.proposalId!);
  assert.equal(p1.summary, "Step 1: added a red cube at (0.5, 0.5) m.");

  assert.ok(!client.toolNamesSeen[0].includes("plan_tasks"), "step turns cannot create plans");
  assert.ok(!client.toolNamesSeen[0].includes("remember_instruction"));
  assert.ok(client.toolNamesSeen[0].includes("submit_proposal"));
  const sys = String(client.seen[0][0]?.content ?? "");
  assert.match(sys, /PLAN STEP EXECUTION MODE/);
  const stepUser = client.seen[0].find((m) => m.role === "user")!;
  const stepText = messageText(stepUser.content);
  assert.match(stepText, /Please build two small cubes in steps\./);
  assert.match(stepText, /PLAN STEP 1\/2/);
  assert.match(stepText, /CURRENT SUBTASK \[a\] Build red cube/);
  assert.match(stepText, /INSTRUCTION: Use ref-0001 as colour reference/);
  assert.ok(Array.isArray(stepUser.content), "ref-0001 mentioned in the step is attached as an image");
  assert.ok((stepUser.content as Array<Record<string, unknown>>).some((part) => part.type === "image_url"));

  const chat = store.loadChat();
  const stepUserMsg = chat.messages[chat.messages.length - 2];
  assert.equal(stepUserMsg.role, "user");
  assert.equal(stepUserMsg.planId, plan.id);
  assert.equal(stepUserMsg.planSubtaskId, "a");
  assert.equal(stepUserMsg.planStepIndex, 0);
  assert.match(stepUserMsg.text, /^Run plan step 1\/2 · Build red cube/);
  assert.deepEqual(stepUserMsg.referenceIds, ["ref-0001"]);
  const stepAssistantMsg = chat.messages[chat.messages.length - 1];
  assert.equal(stepAssistantMsg.planId, plan.id);
  assert.equal(stepAssistantMsg.planSubtaskId, "a");
  assert.equal(stepAssistantMsg.proposalId, res.proposalId);
  assert.equal(store.loadCurrentWorld().instances.length, 0, "step proposal is not accepted yet");

  assert.equal(acceptAllRemaining(store, res.proposalId!).ok, true);
  assert.equal(store.loadCurrentWorld().instances.length, 1);

  // Step 2: plan_tasks is refused inside a step; previous accepted step is in the accepted world.
  const client2 = new ScriptedClient([
    { name: "plan_tasks", args: { goal: "x", subtasks: [{ title: "t", instruction: "i" }] } },
    {
      name: "run_script",
      args: { name: "b_cube", code: `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#0000ff"); return s;` },
    },
    { name: "edit_scene", args: { ops: [{ op: "place", objectId: "b_cube", id: "b_cube#1", at: [1.5, 0.5, 0] }] } },
    { name: "submit_proposal", args: { summary: "Step 2: added a blue cube at (1.5, 0.5) m." } },
    "Step 2 complete.",
  ]);
  const res2 = await runAgentTurn({
    store,
    userText: plan.request.text,
    planStep: { planId: plan.id, index: 1 },
    client: client2,
    webEnabled: false,
  });
  assert.equal(res2.run.status, "ok", res2.run.error);
  assert.ok(res2.proposalId);
  assert.equal(res2.run.toolCalls[0].name, "plan_tasks");
  assert.match(res2.run.toolCalls[0].error ?? "", /not available while executing an approved plan step/);
  assert.deepEqual(res2.run.toolCalls.slice(1).map((t) => t.name), ["run_script", "edit_scene", "submit_proposal"]);
  const step2User = client2.seen[0].find((m) => m.role === "user")!;
  const step2Text = messageText(step2User.content);
  assert.match(step2Text, /PLAN STEP 2\/2/);
  assert.match(step2Text, /"a_cube"/, "accepted world with step 1's cube is included");
  assert.equal(typeof step2User.content, "string", "no images when no reference is attached or mentioned");
  assert.equal(acceptAllRemaining(store, res2.proposalId!).ok, true);
  const world = store.loadCurrentWorld();
  assert.deepEqual(world.instances.map((i) => i.id).sort(), ["a_cube#1", "b_cube#1"]);
});

test("M1 plan revision: a plan comment turn produces a superseding plan", async () => {
  const store = tempStore();
  const now = new Date().toISOString();
  const oldPlan: PlanRecord = {
    id: newId("plan"),
    createdAt: now,
    updatedAt: now,
    status: "pending_approval",
    goal: "Old goal",
    subtasks: [
      { id: "a", title: "Step A", instruction: "Do A" },
      { id: "b", title: "Step B", instruction: "Do B" },
    ],
    steps: [{ status: "pending" }, { status: "pending" }],
    request: { text: "Build things", referenceIds: [] },
  };
  store.savePlan(oldPlan);
  const client = new ScriptedClient([
    {
      name: "plan_tasks",
      args: {
        goal: "New goal",
        subtasks: [
          { id: "a", title: "Step A", instruction: "Do A" },
          { id: "b", title: "Step B1", instruction: "Do B1" },
          { id: "c", title: "Step B2", instruction: "Do B2" },
        ],
      },
    },
    "I updated the plan for your approval.",
  ]);
  const res = await runAgentTurn({
    store,
    userText: "Please split step B into two steps.",
    revisingPlanId: oldPlan.id,
    client,
    webEnabled: false,
  });
  assert.equal(res.run.status, "ok", res.run.error);
  assert.ok(res.run.planId);
  const fresh = store.getPlan(res.run.planId!);
  assert.ok(fresh);
  assert.equal(fresh!.supersedes, oldPlan.id);
  assert.equal(fresh!.status, "pending_approval");
  assert.equal(fresh!.subtasks.length, 3);
  const old = store.getPlan(oldPlan.id);
  assert.equal(old!.status, "rejected");
  assert.equal(old!.supersededBy, fresh!.id);
  assert.equal(res.run.request.revisesPlanId, oldPlan.id);
  const sysUser = firstUserText(client.seen[0]);
  assert.match(sysUser, /USER COMMENT ON PENDING PLAN/);
  assert.match(sysUser, /Old goal/);
  assert.match(sysUser, /Please split step B into two steps\./);
  const chat = store.loadChat();
  const commentMsg = chat.messages[chat.messages.length - 2];
  assert.equal(commentMsg.revisesPlanId, oldPlan.id);
  const planOut = JSON.parse(res.run.toolCalls[0].resultText ?? "{}");
  assert.equal(planOut.supersedes, oldPlan.id);
});

test("M1: web search, fetch, and showing a reference image", async t => {
  const store = tempStore();
  const png = encodePng(makeImage(4, 4, parseColor("#ff0000")));
  let bytes=png;
  stubImage(t,()=>bytes);
  const client = new ScriptedClient([
    { name: "web_search", args: { query: "scandinavian bedroom interior reference", count: 3 } },
    { name: "add_reference", args: { url: "https://example.com/pic.png", title: "Reference", caption: "Warm wood room" } },
    { name: "web_fetch", args: { url: "https://example.com/page" } },
    "Here are some references.",
  ]);
  const res = await runAgentTurn({
    store,
    userText: "Find a reference for a warm bedroom",
    client,
    webEnabled: true,
  });
  assert.equal(res.run.status, "ok");
  assert.equal(res.run.toolCalls.length, 3);
  assert.equal(res.run.toolCalls.every((t) => !t.error), true, JSON.stringify(res.run.toolCalls.map((t) => t.error)));
  // the model saw the search result on its next step
  assert.match(JSON.stringify(client.seen[1]), /Ref A/);
  assert.deepEqual(client.searchCalls, [{ query: "scandinavian bedroom interior reference", count: 3 }]);
  assert.deepEqual(client.fetchCalls, ["https://example.com/page"]);
  const refs = store.listReferences();
  assert.equal(refs.length, 1);
  assert.equal(refs[0].kind, "web");
  assert.equal(refs[0].title, "Reference");
  assert.equal(refs[0].sourceUrl, "https://example.com/pic.png");
  assert.ok(fs.existsSync(store.referencePath(refs[0])));
  const chat = store.loadChat();
  const assistant = chat.messages[chat.messages.length - 1];
  assert.deepEqual(assistant.referenceIds, [refs[0].id]);
  const commons="https://commons.wikimedia.org/wiki/Special:FilePath/D%C3%B4me_01.jpg?width=1280";
  const original="https://upload.wikimedia.org/wikipedia/commons/4/4c/D%C3%B4me_01.jpg";
  const other=encodePng(makeImage(8,8,parseColor("#333")));
  store.addReference({bytes:other,mime:"image/png",kind:"web",sourceUrl:commons});
  const larger=encodePng(makeImage(16,16,parseColor("#333")));
  bytes=larger;
  const repeats=new ScriptedClient([
    {name:"add_reference",args:{url:original}},
    {name:"add_reference",args:{url:original,keepVariant:true}},
    {name:"add_reference",args:{url:"https://example.com/another.png"}},
    "Reused."
  ]);
  const result=await runAgentTurn({store,userText:"Check similar photos",client:repeats,webEnabled:true});
  assert.match(result.run.toolCalls[0].resultText!,/Same Commons photo/);
  assert.match(result.run.toolCalls[2].resultText!,/Identical image/);
  assert.equal(store.listReferences().length,3);
  assert.deepEqual(store.loadChat().messages.at(-1)?.referenceIds,["ref-0002","ref-0003"]);
  // web tools disabled
  const disabled = new ScriptedClient([{ name: "web_search", args: { query: "x" } }, "No web."]);
  const res2 = await runAgentTurn({ store, userText: "search", client: disabled, webEnabled: false });
  assert.match(res2.run.toolCalls[0].error ?? "", /disabled/);
  // private-network image URLs are refused
  const blocked = new ScriptedClient([
    { name: "add_reference", args: { url: "http://127.0.0.1:4399/secret.png" } },
    "Could not add it.",
  ]);
  const res3 = await runAgentTurn({ store, userText: "show image", client: blocked });
  assert.match(res3.run.toolCalls[0].error ?? "", /private network/i);
});

test("M1: script errors, inspect_object ASCII slice, atomic edit_scene and empty proposals", async () => {
  const store = tempStore();
  const cube = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const res = await runAgentTurn({
    store,
    userText: "test the tools",
    client: new ScriptedClient([
      { name: "run_script", args: { name: "bad", code: `const s = stack(); s.set(0, 0, 0, "not-a-colour"); return s;` } },
      { name: "run_script", args: { name: "cube", code: cube } },
      { name: "inspect_object", args: { objectId: "cube", layer: 0 } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "cube", id: "ok", at: [1, 1, 0] }, { op: "move", instanceId: "missing", at: [0, 0, 0] }] } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "cube", id: "cube#1", at: [0, 0, 0] }] } },
      { name: "submit_proposal", args: { summary: "should work" } },
      "Done.",
    ]),
  });
  assert.equal(res.run.status, "ok");
  assert.match(res.run.toolCalls[0].error ?? "", /Script error/);
  assert.match(res.run.toolCalls[0].resultText ?? "", /line 1/);
  assert.equal(res.run.toolCalls[1].error, undefined);
  assert.match(res.run.toolCalls[2].resultText ?? "", /legend: A=#ff0000/);
  assert.match(res.run.toolCalls[2].resultText ?? "", /\nAA\nAA/);
  // the batch with an invalid op applied nothing, then the valid batch worked
  assert.match(res.run.toolCalls[3].error ?? "", /instance "missing" does not exist/);
  assert.equal(res.run.toolCalls[4].error, undefined);
  const p = loadProposal(store, res.proposalId!);
  assert.deepEqual(p.changes.map((c) => c.kind), ["add_object", "add_instance"]);
  assert.equal(p.changes[1].lock.id, "cube#1");

  // a turn with no draft changes cannot submit
  const empty = await runAgentTurn({
    store,
    userText: "just talk",
    client: new ScriptedClient([
      { name: "submit_proposal", args: { summary: "nothing" } },
      "Nothing to change.",
    ]),
  });
  assert.match(empty.run.toolCalls[0].error ?? "", /no changes to propose/);
  assert.equal(empty.proposalId, undefined);
});

async function setupAcceptedCube(store: ProjectStore, name = "cube"): Promise<string> {
  const res = await runAgentTurn({
    store,
    userText: `Build a red cube called ${name}.`,
    webEnabled: false,
    client: new ScriptedClient([
      {
        name: "run_script",
        args: { name, code: `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;` },
      },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: name, id: `${name}#1`, at: [0.5, 0.5, 0] }] } },
      { name: "submit_proposal", args: { summary: `Add ${name}.` } },
      "Built.",
    ]),
  });
  assert.ok(res.proposalId);
  assert.equal(acceptAllRemaining(store, res.proposalId).ok, true);
  return name;
}

test("M1 object-edit tab: sandboxed candidate, propose_object_edit, tool guards and persistence", async () => {
  const store = tempStore();
  const cubeId = await setupAcceptedCube(store);
  const acceptedBefore = store.loadCurrentWorld().objects[cubeId].hash;
  const mainChatBefore = store.loadChat().messages.length;
  const client = new ScriptedClient([
    {
      name: "run_script",
      args: {
        objectId: "cube",
        code: `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#00ff00"); return s;`,
      },
    },
    { name: "annotate_parts", args: { objectId: "cube", parts: [{ id: "body", kind: "box", label: "Cube body", boxes: [[0, 0, 0, 1, 1, 1]] }] } },
    { name: "propose_object_edit", args: { summary: "Recoloured the cube green.", suggestedName: "Green cube", suggestedId: "cube-green" } },
    "Green candidate is ready for review.",
  ]);
  const res = await runAgentTurn({
    store,
    userText: "Make the cube green.",
    objectEdit: { objectId: cubeId },
    client,
    webEnabled: false,
  });
  assert.equal(res.run.status, "ok", res.run.error);
  assert.equal(res.answer, "Green candidate is ready for review.");
  assert.equal(res.proposalId, undefined);
  assert.deepEqual(res.run.toolCalls.map((t) => t.name), ["run_script", "annotate_parts", "propose_object_edit"]);
  assert.equal(res.run.toolCalls.every((t) => !t.error), true, JSON.stringify(res.run.toolCalls));
  assert.equal(res.run.request.objectEditId, cubeId);
  // object-only tool set and prompt
  for (const forbidden of ["edit_scene", "submit_proposal", "plan_tasks", "remember_instruction", "inspect_selection", "measure", "probe", "profile"]) {
    assert.ok(!client.toolNamesSeen[0].includes(forbidden), `object-edit tools exclude ${forbidden}`);
  }
  for (const allowed of ["run_script", "annotate_parts", "inspect_object", "render_view", "propose_object_edit"]) {
    assert.ok(client.toolNamesSeen[0].includes(allowed), `object-edit tools include ${allowed}`);
  }
  assert.match(String(client.seen[0][0]?.content ?? ""), /OBJECT EDIT TAB MODE/);
  const ctx = firstUserText(client.seen[0]);
  assert.match(ctx, /OBJECT EDIT TAB/);
  assert.match(ctx, /USER REQUEST\s+Make the cube green\./);
  assert.match(ctx, /CURRENT SCRIPT/);
  assert.match(ctx, /const s = stack/);
  assert.match(ctx, /placements of this model in the scene \(1\): cube#1/);
  // candidate persisted separately; main chat untouched; accepted world untouched
  const rec = store.getObjectEdit(cubeId);
  assert.ok(rec?.candidate);
  assert.equal(rec!.messages.length, 2);
  assert.equal(rec!.candidate!.summary, "Recoloured the cube green.");
  assert.equal(rec!.candidate!.suggestedName, "Green cube");
  assert.equal(rec!.candidate!.suggestedId, "cube-green");
  assert.notEqual(rec!.candidate!.object.hash, acceptedBefore);
  assert.equal(store.getPartsForHash(rec!.candidate!.object.hash).length, 1);
  assert.equal(store.loadCurrentWorld().objects[cubeId].hash, acceptedBefore);
  assert.equal(store.loadChat().messages.length, mainChatBefore);

  // Second turn: forbidden tools are refused; candidate persists; summary can be updated.
  const guardClient = new ScriptedClient([
    { name: "run_script", args: { name: "other", code: `const s = stack({ w: 1, d: 1, h: 1 }); return s;` } },
    { name: "edit_scene", args: { ops: [] } },
    { name: "render_view", args: { of: "draft", view: "iso" } },
    { name: "propose_object_edit", args: { summary: "Kept green; refined.", suggestedName: "Green cube v2", suggestedId: "cube-green-v2" } },
    "Kept the green candidate.",
  ]);
  const res2 = await runAgentTurn({
    store,
    userText: "Keep it green and refine the summary.",
    objectEdit: { objectId: cubeId },
    client: guardClient,
    webEnabled: false,
  });
  assert.equal(res2.run.status, "ok", res2.run.error);
  assert.match(res2.run.toolCalls[0].error ?? "", /only model "cube" can be edited/);
  assert.match(res2.run.toolCalls[1].error ?? "", /not available in the Object-edit tab/);
  assert.match(res2.run.toolCalls[2].error ?? "", /render only the model/);
  const rec2 = store.getObjectEdit(cubeId);
  assert.equal(rec2?.messages.length, 4);
  assert.equal(rec2?.candidate?.summary, "Kept green; refined.");
  assert.equal(rec2?.candidate?.suggestedName, "Green cube v2");
  assert.equal(rec2?.candidate?.object.hash, rec!.candidate!.object.hash);
});

test("M1 scene model references: selected library model is included in context for placement/batch by words", async () => {
  const store = tempStore();
  await setupAcceptedCube(store);
  const client = new ScriptedClient(["Noted."]);
  const res = await runAgentTurn({
    store,
    userText: "Place two more of the selected model near pin 1, and all of its kind later.",
    modelRefs: ["cube"],
    client,
    webEnabled: false,
  });
  assert.equal(res.run.status, "ok", res.run.error);
  const ctx = firstUserText(client.seen[0]);
  assert.match(ctx, /SELECTED MODELS/);
  assert.match(ctx, /model "cube".*1 placement.*cube#1/);
  assert.match(ctx, /all placements of the referenced model/);
  assert.deepEqual(res.run.request.modelRefs, ["cube"]);
  const chat = store.loadChat();
  assert.deepEqual(chat.messages[chat.messages.length - 2].modelRefs, ["cube"]);
});

test("repeat placements, paged queries, shared archives and editing an After pin without losing other changes", async () => {
  const store = tempStore();
  const first = await runAgentTurn({ store, userText: "Make a row", client: new ScriptedClient([
    { name: "run_script", args: { name: "post", code: 'const s=stack({w:2,d:2,h:2});s.box([0,0,0],[1,1,1],"#ff0000");return s;' } },
    { name: "edit_scene", args: { ops: [{ op: "place", objectId: "post", at: [0,0,0], count: 61, spacing: [1,0,0] }] } },
    { name: "edit_scene", args: { ops: [{ op: "place", objectId: "post", at: [0,0,0], count: 45, spacing: [1,0,0] }] } },
    { name: "query_scene", args: { objectId: "post", offset: 40 } },
    { name: "query_scene", args: { bounds: [1.5,-1,0,2.5,1,1] } },
    { name: "submit_proposal", args: { summary: "Row of posts" } }, "Ready",
  ]) });
  assert.match(first.run.toolCalls[1].error!, /60/);
  assert.equal(JSON.parse(first.run.toolCalls[3].resultText!).rows.length, 5);
  assert.equal(JSON.parse(first.run.toolCalls[4].resultText!).rows[0].id, "post#3");
  const pending = loadProposal(store, first.proposalId!);
  assert.equal(pending.changes.length, 46);
  assert.equal(new Set(pending.changes.slice(1).map(c => c.previews.after)).size, 1);
  const after = buildPreviewWorld(store.loadCurrentWorld(), pending, m => store.loadObjectVersion(m));
  const camera = { yaw: 0, elevation: 90, centerMetres: [0,0,0.05], scalePxPerM: 500, width: 100, height: 100 };
  const pin = resolveSelection(after, { kind: "pin", camera, pixel: [49,49] }, 1, 1);
  const client = new ScriptedClient([
    { name: "inspect_selection", args: { selection: "sel-1", layer: 1 } },
    { name: "read_object_script", args: { objectId: "post" } },
    { name: "patch_script", args: { objectId: "post", find: "0", replace: "1" } },
    { name: "patch_script", args: { objectId: "post", find: "#ff0000", replace: "#00ff00" } },
    { name: "edit_scene", args: { ops: [{op:"move", instanceId:"post#1", at:[0,1,0]}] } },
    { name: "submit_proposal", args: { summary: "Adjusted row" } }, "Ready",
  ]);
  const revised = await runAgentTurn({ store, userText: "Adjust it", client, revisingProposalId: pending.id,
    selections: [{ ...pin, view: "proposal", proposalId: pending.id }] });
  assert.equal(revised.run.toolCalls[0].error, undefined);
  assert.match(revised.run.toolCalls[0].resultText!, /post#1/);
  assert.match(revised.run.toolCalls[1].resultText!, /#ff0000/);
  assert.match(revised.run.toolCalls[2].error!, /exactly once/);
  assert.equal(revised.run.toolCalls[3].error, undefined);
  assert.equal(store.loadCurrentWorld().instances.length, 0);
  assert.ok(acceptAllRemaining(store, revised.proposalId!).ok);
  const accepted = store.loadCurrentWorld();
  assert.equal(accepted.instances.length, 45);
  assert.equal(accepted.instances.find(i => i.id === "post#1")!.origin[1], 950);
  assert.match(accepted.objects.post.script, /#00ff00/);

  const move = new ScriptedClient([
    { name: "edit_scene", args: { ops: ["post#2", "post#3"].map((instanceId, i) =>
      ({ op: "move", instanceId, at: [i+1, 1, 0] })) } },
    { name: "submit_proposal", args: { summary: "Move two posts" } }, "Ready",
  ]);
  const selected = resolveSelection(accepted, { kind: "instances", instanceIds: accepted.instances.map(i => i.id) }, 1, store.info().currentRevision);
  const next = await runAgentTurn({ store, userText: "Continue the row", client: move, selections: [selected], modelRefs: ["post"] });
  assert.match(String(move.seen[0][1].content), /Placement details capped/);
  assert.match(String(move.seen[0][1].content), /query_scene/);
  assert.equal((String(move.seen[0][1].content).match(/": object "post" at ground-centre/g) ?? []).length, 40);
  assert.ok(move.toolNamesSeen[0].includes("query_scene"));
  const moves = loadProposal(store, next.proposalId!).changes;
  assert.equal(moves.length, 2);
  assert.ok(moves[0].previews.before && moves[0].previews.after);
  assert.deepEqual(moves[0].previews, moves[1].previews);
  assert.notEqual(moves[0].previews.before, moves[0].previews.after);
});

test("agent sees the user's perspective, keeps two renders and records every inspection", async () => {
  const store = tempStore();
  const demo = await runAgentTurn({ store, userText: "bedroom", client: new MockDeepSeekClient() });
  assert.ok(acceptAllRemaining(store, demo.proposalId!).ok);
  const client = new ScriptedClient([
    { name: "render_view", args: { view: "iso" } },
    { name: "render_view", args: { view: "top" } },
    { name: "render_view", args: { camera: "user" } }, "Inspected",
  ]);
  const result = await runAgentTurn({ store, client, userText: "Look from here",
    viewport: { projection: "perspective", eyeMetres: [2,2,1.65], yaw: 0, pitch: -40, fov: 70, width: 200, height: 150 } });
  assert.equal(JSON.parse(result.run.toolCalls[2].resultText!).projection, "perspective");
  assert.deepEqual(result.run.modelCalls?.map(c => c.images), [0,1,2,2]);
  assert.equal(result.run.toolCalls.filter(t => t.renders?.length).length, 3);
  assert.equal(client.seen.at(-1)?.filter(m => m.role === "tool").length, 3);
  assert.match(JSON.stringify(client.seen[0]), /USER VIEWPORT/);
});

test("identical voxels at another density still produce an object candidate", async () => {
  const store = tempStore();
  const code = 'const s=stack({w:2,d:2,h:2});s.box([0,0,0],[1,1,1],"#ff0000");return s;';
  const first = await runAgentTurn({ store, userText: "box", client: new ScriptedClient([
    { name: "run_script", args: { name: "box", code, density: 20 } },
    { name: "submit_proposal", args: { summary: "Box" } }, "Ready",
  ]) });
  assert.ok(acceptAllRemaining(store, first.proposalId!).ok);
  await runAgentTurn({ store, objectEdit: { objectId: "box" }, userText: "resize", client: new ScriptedClient([
    { name: "run_script", args: { objectId: "box", code, density: 40 } },
    { name: "propose_object_edit", args: { summary: "Resize" } }, "Ready",
  ]) });
  const cand = store.getObjectEdit("box")!.candidate!;
  assert.equal(cand.object.hash, cand.baseHash);
  assert.equal(cand.object.density, 40);
  assert.equal(cand.baseObject!.density, 20);
});

test("agent can measure and probe its pending draft through edits without touching accepted state", async () => {
  const store = tempStore();
  const ray = { origin: [0.25, 0.25, 4], direction: [0, 0, -1], maxDistance: 8 };
  const client = new ScriptedClient([
    { name: "run_script", args: { name: "block", density: 2,
      code: 'const s=stack({w:2,d:2,h:2});s.box([0,0,0],[1,1,1],"#ff0000");return s;' } },
    { name: "edit_scene", args: { ops: [{ op: "place", objectId: "block", id: "p", at: [0,0,0], anchor: "origin" }] } },
    { name: "measure", args: { a: "p", b: ray.origin } },
    { name: "probe", args: ray },
    { name: "edit_scene", args: { ops: [{ op: "move", instanceId: "p", at: [5,0,0], anchor: "origin" }] } },
    { name: "probe", args: ray },
    { name: "measure", args: { a: "p" } },
    { name: "probe", args: { ...ray, direction: [0,0,0] } },
    { name: "measure", args: { a: [5,0] } },
    { name: "profile", args: {from:[5,0,2],to:[5,0,0]} },
    "Done",
  ]);
  const result = await runAgentTurn({ store, client, userText: "Check the clearance" });
  for (const name of ["measure", "probe", "profile"]) assert.ok(client.toolNamesSeen[0].includes(name));
  const calls = result.run.toolCalls;
  assert.equal(JSON.parse(calls[2].resultText!).distance, 3);
  assert.equal(JSON.parse(calls[3].resultText!).instanceId, "p");
  assert.deepEqual(JSON.parse(calls[5].resultText!), { hit: false });
  assert.deepEqual(JSON.parse(calls[6].resultText!).min, [5,0,0]);
  assert.match(calls[7].error!, /nonzero/);
  assert.match(calls[8].error!, /numbers/);
  assert.deepEqual(JSON.parse(calls[9].resultText!).runs,[
    {lo:0,hi:1,length:1,ids:["p"]},{lo:1,hi:2,length:1,ids:[]}
  ]);
  assert.equal(store.loadCurrentWorld().instances.length, 0);
  assert.equal(store.listProposals().length, 0);
});

test("simulate placement batches, check the draft and repair a collision before submitting", async () => {
  const store = tempStore();
  const ops = [{ op: "place", objectId: "cube", at: [0,0,0], spacing: [0.09,0,0], count: 2 }];
  const client = new ScriptedClient([
    { name: "run_script", args: { name: "cube",
      code: 'const s=stack({w:2,d:2,h:2});s.box([0,0,0],[1,1,1],"#ff0000");return s;' } },
    { name: "edit_scene", args: { ops, dryRun: true, support: true } },
    { name: "edit_scene", args: { ops, dryRun: "false" } },
    { name: "query_scene", args: {} },
    { name: "edit_scene", args: { ops } },
    { name: "validate_scene", args: {} },
    { name: "edit_scene", args: { ops: [{ op: "move", instanceId: "cube#2", at: [0.15,0,0] }] } },
    { name: "validate_scene", args: { clearance: 0.05, support: true } },
    { name: "submit_proposal", args: { summary: "Two cubes, 5 cm apart" } },
    "Done",
  ]);
  const result = await runAgentTurn({ store, client, userText: "Place two cubes with a 5 cm gap" });
  assert.ok(client.toolNamesSeen[0].includes("validate_scene"));
  const calls = result.run.toolCalls;
  const trial = JSON.parse(calls[1].resultText!);
  assert.equal(trial.checks.issues[0].kind, "intersection");
  assert.match(calls[2].error!, /boolean/);
  assert.equal(JSON.parse(calls[3].resultText!).total, 0);
  assert.deepEqual(JSON.parse(calls[4].resultText!).created, trial.created);
  assert.equal(JSON.parse(calls[5].resultText!).counts.introduced, 1);
  assert.equal(JSON.parse(calls[7].resultText!).counts.introduced, 0);
  assert.ok(result.proposalId);
  assert.equal(store.loadCurrentWorld().instances.length, 0);
});

test("organization goes through preview, group locks, revision, review, undo and removal", async () => {
  const store = tempStore();
  const group = { id:"set", kind:"collection", label:"My set", instanceIds:["cube#1"] };
  const proposal = await runAgentTurn({ store, userText:"Make and group", client:new ScriptedClient([
    { name:"run_script", args:{ name:"cube", code:'const s=stack({w:1,d:1,h:1});s.box([0,0,0],[0,0,0],"#aa0000");return s;' } },
    { name:"edit_scene", args:{ ops:[{ op:"place", objectId:"cube", at:[0,0,0] }] } },
    { name:"organize_scene", args:{ upsert:[group] } },
    { name:"query_scene", args:{ groupId:"set" } },
    { name:"submit_proposal", args:{ summary:"New set" } }, "Ready",
  ]) });
  assert.equal(JSON.parse(proposal.run.toolCalls[3].resultText!).total,1);
  assert.equal(proposal.run.sceneContext?.version, "brief-v1");
  assert.ok(proposal.run.sceneContext!.overviewBytes > 0);
  assert.equal(proposal.run.sceneContext?.placements, 0);
  const p = loadProposal(store, proposal.proposalId!);
  assert.equal(store.loadCurrentWorld().groups,undefined);
  const after = buildPreviewWorld(store.loadCurrentWorld(),p,m => store.loadObjectVersion(m),true);
  assert.deepEqual(after.groups,[group]);
  assert.equal(reviewGroups(p).length,1);
  const change = p.changes.find(c => c.kind === "set_groups")!;
  assert.equal(acceptChange(store,p.id,change.id).ok,false);
  const attempt = await runAgentTurn({ store, userText:"Regroup", client:new ScriptedClient([
    { name:"organize_scene", args:{ remove:["set"] } }, "Locked",
  ]) });
  assert.match(attempt.run.toolCalls[0].error!,/locked/);
  const edit = new ScriptedClient([
    { name:"organize_scene", args:{ upsert:[{ ...group, label:"New name" }] } },
    { name:"submit_proposal", args:{ summary:"Rename" } }, "Ready",
  ]);
  const revised = await runAgentTurn({store, userText:"Rename", revisingProposalId:p.id, client:edit});
  assert.match(firstUserText(edit.seen[0]),/My set/);
  assert.ok(acceptAllRemaining(store,revised.proposalId!).ok);
  assert.equal(store.loadCurrentWorld().groups![0].label,"New name");
  store.undo();
  assert.equal(store.loadCurrentWorld().groups,undefined);
  store.redo();
  const removal = await runAgentTurn({store, userText:"Remove the cube", client:new ScriptedClient([
    { name:"edit_scene", args:{ ops:[{ op:"remove", instanceId:"cube#1" }] } },
    { name:"submit_proposal", args:{ summary:"Remove it" } },"Ready",
  ])});
  const pending = loadProposal(store,removal.proposalId!);
  assert.equal(reviewGroups(pending).length,1);
  const deleted = buildPreviewWorld(store.loadCurrentWorld(),pending,m => store.loadObjectVersion(m),true);
  assert.equal(deleted.instances.length,0);
  assert.ok(acceptAllRemaining(store,pending.id).ok);
  assert.deepEqual(store.loadCurrentWorld().groups,[{ ...group, label:"New name", instanceIds:[] }]);
});

const budgetEdit = { name:"run_script", args:{ name:"unit", code:
  'const s=stack({w:1,d:1,h:1});s.set(0,0,0,"#123456");return s;' } };
const budgetSubmit = { name:"submit_proposal", args:{ summary:"Submit one unit." } };

test("scene budgets allow 64 ordinary calls and reserve a separate submission after a full batch", async () => {
  for (const limit of [48,64]) {
    const store = tempStore();
    const seen: string[][] = [];
    const client: AgentClient = {
      backend:"test", model:"scripted",
      async chat(messages,tools) {
        seen.push((tools as {function:{name:string}}[]).map(t => t.function.name));
        const calls = seen.length === 1 ? [budgetEdit,...Array(limit-3).fill({name:"query_scene",args:{}})] :
          seen.length === 2 ? [{name:"query_scene",args:{}},{name:"query_scene",args:{}}] : [budgetSubmit];
        if (seen.length === 2) assert.match(String(messages.at(-1)?.content),/2 regular tool calls/);
        if (seen.length === 3) assert.match(String(messages.at(-1)?.content),/0 regular tool calls/);
        return {content:"",finish:"tool_calls",toolCalls:calls.map(({name,args},i) => ({
          id:"call_"+seen.length+"_"+i,type:"function" as const,function:{name,arguments:JSON.stringify(args)},
        }))};
      },
    };
    const result = await runAgentTurn({store,userText:"Build a unit.",client,
      ...(limit === 48 ? {budgets:{maxToolCalls:48}} : {})});
    assert.equal(result.run.status,"ok",result.error);
    assert.deepEqual(result.run.toolBudget,{limit,used:limit,reserveUsed:true});
    assert.equal(result.run.toolCalls.length,limit+1);
    assert.equal(result.run.toolCalls.some(c => c.error),false);
    assert.deepEqual(seen[2],["submit_proposal"]);
    assert.equal(loadProposal(store,result.proposalId!).status,"pending");
    assert.equal(store.info().currentRevision,1);
    assert.equal(store.loadChat().messages.at(-1)!.proposalId,result.proposalId);
  }
});

test("rejected edits in an oversized batch cannot consume the submission reserve", async () => {
  const store = tempStore();
  const client: AgentClient = {
    backend:"test",model:"scripted",
    async chat() {
      const extra = {name:"edit_scene",args:{ops:[{op:"place",objectId:"unit",at:[0,0,0]}]}};
      return {content:"",finish:"tool_calls",toolCalls:[budgetEdit,extra,budgetSubmit,budgetSubmit].map(({name,args},i) =>
        ({id:String(i),type:"function" as const,function:{name,arguments:JSON.stringify(args)}}))};
    },
  };
  const result = await runAgentTurn({store,client,userText:"Unit",budgets:{maxToolCalls:1,maxSteps:1}});
  assert.equal(result.run.status,"ok");
  assert.match(result.run.toolCalls[1].error!,/budget reached/);
  assert.equal(result.run.toolCalls.length,3);
  assert.deepEqual(result.run.skippedTools,[{id:"3",name:"submit_proposal",modelCall:1}]);
  assert.equal(store.listProposals().length,1);
  assert.equal(loadProposal(store,result.proposalId!).changes.length,1);
});

test("reserved submission still validates its arguments and reports an unsaved draft", async () => {
  const store = tempStore();
  const client = new ScriptedClient([budgetEdit,{name:"submit_proposal",args:{summary:""}}]);
  const result = await runAgentTurn({store,client,userText:"Unit",budgets:{maxToolCalls:1}});
  assert.equal(result.run.status,"error");
  assert.match(result.answer,/non-empty/);
  assert.match(result.answer,/No new proposal was saved/);
  assert.equal(store.listProposals().length,0);
});

test("budget exhaustion cannot promise unsubmitted work or turn questions into proposals", async () => {
  const store = tempStore();
  const result = await runAgentTurn({store,userText:"Unit",budgets:{maxToolCalls:1},
    client:new ScriptedClient([budgetEdit,"Say submit it next turn."])});
  assert.equal(result.run.status,"error");
  assert.match(result.answer,/Unsubmitted edits did not carry over/);
  assert.doesNotMatch(result.answer,/Say submit it/);
  const read = await runAgentTurn({store,userText:"What is in the scene?",budgets:{maxToolCalls:1},
    client:new ScriptedClient([{name:"query_scene",args:{}},"Empty."])});
  assert.equal(read.run.status,"ok");
  assert.equal(read.answer,"Empty.");
  assert.equal(store.listProposals().length,0);
});

test("review items keep swaps together and leave unrelated shared-model moves independent", async () => {
  const store = tempStore();
  const model = 'const s=stack({w:2,d:1,h:1});s.box([0,0,0],[1,0,0],"#ff0000");return s;';
  const base = await runAgentTurn({store,userText:"Furnish",client:new ScriptedClient([
    {name:"run_script",args:{name:"lamp",code:model}},
    {name:"edit_scene",args:{ops:["old","a","b"].map((id,i) => ({op:"place",id,objectId:"lamp",at:[i,0,0]}))}},
    {name:"submit_proposal",args:{summary:"Three lights"}}, "Done",
  ])});
  assert.ok(acceptAllRemaining(store,base.proposalId!).ok);
  const edit = await runAgentTurn({store,userText:"Swap and move",client:new ScriptedClient([
    {name:"run_script",args:{name:"pendant",code:model}},
    {name:"edit_scene",args:{ops:[
      {op:"remove",instanceId:"old"}, {op:"place",objectId:"pendant",id:"new",at:[0,0,1]},
      {op:"move",instanceId:"a",at:[1,0.2,0]}, {op:"move",instanceId:"b",at:[2,0.4,0]},
    ]}},
    {name:"submit_proposal",args:{summary:"Swap",replacements:[{from:"absent",to:"new"}]}},
    {name:"submit_proposal",args:{summary:"Swap",replacements:[{from:"old",to:"new"}]}}, "Done",
  ])});
  assert.match(edit.run.toolCalls[2].error!,/unique removed instance/);
  const p = loadProposal(store,edit.proposalId!);
  const world = store.loadCurrentWorld();
  const items = reviewItems(p,world);
  assert.equal(items.length,3);
  assert.equal(reviewGroups({...p,changes:p.changes.map(c => ({...c,replaces:undefined}))}).length,4);
  const swap = items.find(i => i.affected.includes("new"))!;
  assert.equal(swap.changeIds.length,3);
  assert.match(items.find(i => i.affected.includes("a"))!.detail,/Y \+20 cm/);
  assert.ok(acceptChanges(store,p.id,swap.changeIds).ok);
  assert.deepEqual(store.loadCurrentWorld().instances.map(i => i.id),["a","b","new"]);
  assert.deepEqual(store.loadCurrentWorld().instances[0],world.instances.find(i => i.id === "a"));
  assert.ok(rejectAllRemaining(store,p.id).ok);
  store.undo();
  assert.deepEqual(store.loadCurrentWorld().instances,world.instances);
});

test("the project brief records exact user clauses, supports replacement and undo without geometry", async () => {
  const store = tempStore();
  const rule = "Always use warm light";
  const revision = store.info().currentRevision;
  const save = (quote:string,scope = "project",replaceId?:string) =>
    ({ name:"remember_instruction", args:{quote,scope,replaceId} });
  const result = await runAgentTurn({store,userText:rule+". Try red here once.",client:new ScriptedClient([
    save("Invented"), save(rule,"model:missing"), save(rule), save(rule), "Saved.",
  ])});
  assert.equal(result.proposalId,undefined);
  assert.match(result.run.toolCalls[0].error!,/exactly/);
  assert.match(result.run.toolCalls[1].error!,/existing model/);
  const proposed = store.loadBrief();
  assert.equal(proposed.version,1);
  assert.equal(proposed.suggestions?.length,1);
  assert.deepEqual(proposed.entries,[]);
  assert.match(result.run.toolCalls[2].resultText ?? "",/pendingPlayerReview/);
  changeBrief(store,store.loadCurrentWorld(),{action:"save",suggestionId:proposed.suggestions![0].id});
  const first = store.loadBrief();
  assert.equal(first.version,2);
  assert.deepEqual(first.entries,[{id:first.entries[0].id,scope:"project",text:rule,source:store.loadChat().messages[0].id}]);
  const replacement = "Always use daylight";
  await runAgentTurn({store,userText:replacement,client:new ScriptedClient([
    save(replacement,"project",first.entries[0].id), "Replaced.",
  ])});
  assert.equal(store.loadBrief().entries[0].text,rule);
  const suggestion=store.loadBrief().suggestions![0];
  assert.equal(suggestion.replaces?.text,rule);
  changeBrief(store,store.loadCurrentWorld(),{action:"save",suggestionId:suggestion.id});
  assert.equal(store.loadBrief().entries[0].text,replacement);
  changeBrief(store,store.loadCurrentWorld(),{action:"undo"});
  assert.deepEqual(store.loadBrief().entries,first.entries);
  assert.equal(store.loadBrief().previous,undefined);
  assert.equal(store.info().currentRevision,revision);
});

test("50 alternating requests keep the brief scoped and retrieve older messages only on demand", async () => {
  const store = tempStore();
  await setupAcceptedCube(store,"lamp");
  await setupAcceptedCube(store,"chair");
  const w = store.loadCurrentWorld();
  w.groups = [{kind:"collection",id:"desk",label:"Writing desk",instanceIds:["lamp#1"]}];
  store.addRevision(w,{reason:"fixture"});
  for (const [scope,text] of [["project","Low contrast"],["group:desk","Brass trim"],["model:lamp","Frosted glass"]])
    changeBrief(store,w,{action:"save",scope,text});
  const lengths = new Set<number>();
  for (let i=0;i<50;i++) {
    const target = i%2 ? "chair#1" : "lamp#1";
    const client = new ScriptedClient(["Done "+i]);
    const r = await runAgentTurn({store,userText:"Change "+String(i).padStart(2,"0"),selection:{instanceId:target},client});
    const text = firstUserText(client.seen[0]);
    assert.match(text,/Low contrast/);
    assert.equal(text.includes("Brass trim"),i%2===0);
    assert.equal(text.includes("Frosted glass"),i%2===0);
    assert.equal(r.run.sceneContext?.historyBytes,0);
    lengths.add(r.run.sceneContext!.contextBytes!);
  }
  assert.equal(lengths.size,2,"prompt bytes depend on target, not conversation length");
  const follow = new ScriptedClient([{name:"read_history",args:{offset:2}},"Done"]);
  await runAgentTurn({store,userText:"What about the earlier one?",client:follow});
  const prompt = firstUserText(follow.seen[0]);
  assert.match(prompt,/Change 49/);
  assert.doesNotMatch(prompt,/Change 48/);
  assert.match(String(follow.seen[1].at(-1)?.content),/Change 48/);
  assert.doesNotMatch(String(follow.seen[1].at(-1)?.content),/What about|Change 49/);
  const tab = new ScriptedClient([{name:"read_history",args:{}},"Done"]);
  await runAgentTurn({store,userText:"Inspect",objectEdit:{objectId:"lamp"},client:tab});
  assert.match(firstUserText(tab.seen[0]),/Frosted glass/);
  assert.doesNotMatch(firstUserText(tab.seen[0]),/Brass trim|Change 49/);
  assert.equal(tab.seen[1].at(-1)?.content,"No earlier messages.");
});

test("older references stay addressable outside the initial catalog", async () => {
  const store = tempStore();
  const refs = Array.from({length:9},(_,i) => store.addReference({
    bytes:encodePng(makeImage(8,8,parseColor("#3366aa"))),mime:"image/png",kind:"upload",filename:i+".png",
  }).id);
  const client = new ScriptedClient([{name:"read_reference",args:{id:refs[2]}},"OK"]);
  await runAgentTurn({store,userText:"Compare ref-0001",referenceIds:[refs[1]],client});
  const text = firstUserText(client.seen[0]);
  assert.match(text,/ref-0001/);
  assert.match(text,/ref-0002/);
  assert.doesNotMatch(text,/ref-0003/);
  assert.match(text,/ref-0009/);
  assert.match(messageText(client.seen[1].at(-1)?.content),/ref-0003/);
});

const planCall = {name:"plan_tasks",args:{goal:"Fit the scene",subtasks:[
  {title:"Layout",instruction:"Use ref-0001 for the shell."},
  {title:"Review",instruction:"Check fit against all views."},
]}};

test("a complex kitchen request starts in planning mode, blocks edits and saves a reviewable card", async () => {
  const store = tempStore();
  const refs = Array.from({length:5},(_,i) => store.addReference({
    bytes:encodePng(makeImage(8,8,parseColor("#3366aa"))),mime:"image/png",kind:"upload",filename:i+".png",
  }).id);
  const request = "Now let's move on the very complicated kitchen scene. Hierarchical spatial planning and modeling. Add review and check phase as well.";
  const client = new ScriptedClient([{name:"run_script",args:{name:"forbidden"}},planCall]);
  const r = await runAgentTurn({store,userText:request,referenceIds:refs,client});
  assert.equal(r.run.planningReason,"explicit");
  assert.ok(!client.toolNamesSeen[0].includes("run_script"));
  assert.match(r.run.toolCalls[0].error!,/Planning only/);
  assert.match(String(client.seen[0][0].content),/distinct final verification/);
  const plan = store.getPlan(r.run.planId!)!;
  assert.equal(plan.status,"pending_approval");
  assert.deepEqual(plan.request.referenceIds,refs);
  assert.equal(plan.subtasks.at(-1)?.title,"Review");
  assert.equal(store.listProposals().length,0);
  assert.equal(planningReason("Build this entire forest scene",4),"multi-reference");
  const direct = new ScriptedClient(["Done."]);
  await runAgentTurn({store,userText:"Do not plan. Build the whole room.",referenceIds:refs,client:direct});
  assert.ok(!direct.toolNamesSeen[0].includes("plan_tasks"));
  for (const text of ["Why didn't it plan step by step?", "Use the floor plan to resize the table.",
    "Move the chair in this complicated kitchen scene", "No planning. Build a whole room."]) {
    assert.equal(planningReason(text,5),undefined,text);
  }
});

test("truncated replies can recover into a plan once, only before edits", async () => {
  class Truncated extends ScriptedClient {
    override async chat(messages:ModelMessage[],tools:unknown[]) {
      const r = await super.chat(messages,tools);
      if (r.content === "truncate") throw new OutputLengthError("output limit");
      return r;
    }
  }
  const store = tempStore();
  const client = new Truncated([{name:"query_scene",args:{}},"truncate",planCall]);
  const r = await runAgentTurn({store,userText:"Furnish this",client});
  assert.equal(r.run.planningReason,"output-limit");
  assert.equal(r.run.status,"ok");
  assert.ok(r.run.planId);
  assert.ok(!client.toolNamesSeen[2].includes("edit_scene"));
  const edited = await runAgentTurn({store,userText:"Add a cube",client:new Truncated([
    {name:"run_script",args:{name:"box",code:'const s=stack({w:1,d:1,h:1});s.box([0,0,0],[0,0,0],"#123456");return s;'}},
    "truncate",planCall,
  ])});
  assert.equal(edited.run.planId,undefined);
  assert.match(edited.run.error!,/Unsubmitted/);
});

test("requesting steps immediately after failure preserves the original references and current marks", async () => {
  const store = tempStore();
  await setupAcceptedCube(store);
  const mark = resolveSelection(store.loadCurrentWorld(),{kind:"instances",instanceIds:["cube#1"]},1,store.info().currentRevision);
  const ref = store.addReference({bytes:encodePng(makeImage(8,8,parseColor("#3366aa"))),mime:"image/png",kind:"upload",filename:"a.png"});
  const failed = await runAgentTurn({store,userText:"Furnish this area",referenceIds:[ref.id],selections:[mark],
    client:new ScriptedClient([])});
  assert.equal(failed.run.status,"error");
  const client = new ScriptedClient([planCall]);
  const r = await runAgentTurn({store,userText:"It is a complex task, you need to take steps.",client});
  const plan = store.getPlan(r.run.planId!)!;
  assert.match(plan.request.text,/Furnish this area/);
  assert.deepEqual(plan.request.referenceIds,[ref.id]);
  assert.equal(plan.request.selections?.[0].id,mark.id);
  assert.match(firstUserText(client.seen[0]),/cube#1/);
});

test("Ash can inspect a staged sky at the user camera while default renders stay authored", async () => {
  const store = tempStore();
  const demo = await runAgentTurn({store,userText:"bedroom",client:new MockDeepSeekClient()});
  assert.ok(acceptAllRemaining(store,demo.proposalId!).ok);
  const client = new ScriptedClient([
    {name:"scene_lighting",args:{action:"adjust",environment:{hour:17.75,clouds:.6,visible:true,seed:9}}},
    {name:"render_view",args:{camera:"user",appearance:"environment",size:[160,120]}},
    {name:"render_view",args:{camera:"user",size:[160,120]}}, "Preview ready",
  ]);
  const {run,proposalId} = await runAgentTurn({store,client,userText:"Show a cloudy sunset",
    viewport:{projection:"perspective",eyeMetres:[2,2,10],yaw:0,pitch:15,fov:70,width:160,height:120}});
  assert.equal(proposalId,undefined);
  assert.equal(store.loadSceneLight().version,0);
  assert.equal(run.lightPreview?.environment?.hour,17.75);
  const world = store.loadCurrentWorld();
  const perspective = {eye:[2000,2000,10000] as [number,number,number],yaw:0,pitch:15,fov:70,near:30,far:300000};
  for (const [i,appearance] of ["environment","authored"].entries()) {
    const call = run.toolCalls[i+1];
    const meta = JSON.parse(call.resultText!);
    assert.equal(meta.appearance,appearance);
    assert.equal(meta.sky,i===0 ? true : undefined);
    const expected = renderWorld(world,{perspective,size:[160,120],lighting:i===0 ? run.lightPreview : undefined});
    assert.ok(fs.readFileSync(path.join(store.root,call.renders![0])).equals(encodePng(expected)));
  }
});

function workPlan(store:ProjectStore) {
  const plan:PlanRecord = {id:newId("plan"),goal:"Improve the cathedral",status:"approved",
    request:{text:"Audit, build, then verify.",referenceIds:[]},createdAt:"now",updatedAt:"now",
    subtasks:[
      {id:"audit",title:"Audit",instruction:"Measure the square."},
      {id:"choir",title:"Choir",instruction:"Keep the footprint. Use ref-0001.",doneWhen:"Join is continuous."},
      {id:"verify",title:"Verify",instruction:"Verify the skyline."}
    ],steps:[{status:"pending"},{status:"pending"},{status:"pending"}]};
  store.savePlan(plan);
  return plan;
}
const splitChoir = {name:"refine_step",args:{reason:"Two separate elevations.",subtasks:[
  {title:"Side bays",instruction:"Patch windows."},{title:"Apse",instruction:"Check rear edge."}]}};

test("a long audit stays addressable by step, with scoped artifacts and no spill into unrelated requests",async()=>{
  const store = tempStore(), plan = workPlan(store);
  const step = (index:number,client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index},client});
  const audit = await step(0,new ScriptedClient([
    {name:"save_artifact",args:{id:"survey",summary:"Check the rear edge",rows:{edge:{y:302},other:"unrelated-data"}}},
    "## Measurements\n"+"x".repeat(9000)+"\nRisk for step 2: extension outside the square\n"+"y".repeat(2000)+"\nlate detail 717"
  ]));
  assert.equal(audit.run.status,"ok");
  assert.equal(store.info().currentRevision,1);
  plan.steps[0] = {status:"done",runId:audit.runId,summary:audit.answer.slice(0,500)};
  store.savePlan(plan);
  const client = new ScriptedClient([
    {name:"read_artifact",args:{step:"audit",find:"late detail"}},
    {name:"read_artifact",args:{id:"survey",keys:["edge"]}},
    {name:"read_artifact",args:{step:"verify"}},
    {name:"calculate",args:{input:"survey",code:"return 307-rows.edge.y;"}},
    {name:"save_artifact",args:{id:"survey",summary:"overwrite",rows:{bad:1}}},
    "Checked."
  ]);
  const work = await step(1,client);
  const text = firstUserText(client.seen[0]);
  assert.match(text,/extension outside the square/);
  assert.match(text,/Check the rear edge/);
  assert.doesNotMatch(text,/late detail|unrelated-data/);
  assert.ok(work.run.sceneContext!.workspaceBytes!<1500);
  const calls = work.run.toolCalls;
  assert.match(calls[0].resultText!,/late detail 717/);
  assert.match(calls[1].resultText!,/"y":302/);
  assert.doesNotMatch(calls[1].resultText!,/unrelated-data/);
  assert.ok(calls[2].error);
  assert.equal(calls[3].resultText,'{"value":5}');
  assert.match(calls[4].error!,/already saved/);
  const other = new ScriptedClient(["Done"]);
  await runAgentTurn({store,userText:"Describe the scene",client:other});
  assert.ok(!other.toolNamesSeen[0].includes("read_artifact"));
  assert.doesNotMatch(firstUserText(other.seen[0]),/Check the rear edge/);
  assert.deepEqual(store.planArtifacts(workPlan(store).id),[]);
});

test("output truncation before edits switches once to a small split-only context",async()=>{
  const store=tempStore(), plan=workPlan(store);
  plan.steps[0]={status:"done"};
  store.savePlan(plan);
  class Truncate extends ScriptedClient {
    override async chat(m:ModelMessage[],tools:unknown[]) {
      const r=await super.chat(m,tools);
      if (r.content==="cut") throw new OutputLengthError("truncated",{requestBytes:1234});
      return r;
    }
  }
  const task = (client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index:1},client});
  const client=new Truncate([{name:"query_scene",args:{}},"cut",{name:"edit_scene",args:{}},splitChoir]);
  const result=await task(client);
  assert.ok(result.refinement);
  assert.equal(result.run.refinement?.trigger,"output-limit");
  assert.equal(result.run.modelCalls![1].truncated,true);
  assert.equal(result.run.modelCalls![1].requestBytes,1234);
  assert.deepEqual(client.toolNamesSeen[2],["read_artifact","refine_step"]);
  assert.equal(client.seen[2].length,2);
  assert.match(result.run.toolCalls[1].error!,/Split only/);
  assert.deepEqual(result.refinement.children.map(c=>c.label),["2a","2b"]);
  assert.equal(store.listProposals().length,0);
  const twice=await task(new Truncate(["cut","cut",splitChoir]));
  assert.equal(twice.run.status,"error");
  assert.equal(twice.run.steps,2);
  assert.equal(twice.refinement,undefined);
  const edited=await task(new Truncate([{name:"run_script",args:{name:"box",code:'const s=stack({w:1,d:1,h:1});s.set(0,0,0,"#223344");return s;'}},splitChoir,"cut"]));
  assert.match(edited.run.toolCalls[1].error!,/before edits/);
  assert.match(edited.error!,/Unsubmitted/);
  assert.equal(edited.refinement,undefined);
  assert.equal(store.info().currentRevision,1);
});

test("a named survey survives index eviction, retains its long summary and pages only matching rows",async()=>{
  const store=tempStore(),plan=workPlan(store);
  plan.subtasks[1].instruction="Consult roof.v2 for the west seam.";
  store.savePlan(plan);
  const summary="Check seam. "+"x".repeat(730)+" Late warning about the parapet.";
  const rows={unrelated:"hidden-data",west:{mm:132,detail:"a".repeat(3000)},return:{label:"WEST",detail:"b".repeat(3000)}};
  const save={name:"save_artifact",args:{id:"roof.v2",summary,rows}};
  const task=(index:number,client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index},client});
  const survey=await task(0,new ScriptedClient([save,
    ...Array.from({length:6},(_,i)=>({name:"save_artifact",args:{id:"other"+i,summary:"Later item "+i,rows:{x:1}}})),
    "Survey complete."]));
  assert.equal(survey.error,undefined);
  const saved=JSON.parse(survey.run.toolCalls[0].resultText!).saved;
  assert.equal(saved.summaryTruncated,true);
  assert.equal(saved.summary.length,240);
  plan.steps[0]={status:"done",runId:survey.runId};
  store.savePlan(plan);
  const read={name:"read_artifact",args:{id:"roof.v2",find:"West"}};
  const reader=new ScriptedClient([read,{...read,args:{...read.args,offset:1}},
    {name:"calculate",args:{input:"roof.v2",code:"return rows.west.mm;"}},
    {name:"read_artifact",args:{find:"hidden-data"}},"Done."]);
  const next=await task(1,reader);
  const prompt=firstUserText(reader.seen[0]);
  assert.match(prompt,/"id":"roof.v2"/);
  assert.match(prompt,/"keys":"unrelated, west, return"/);
  assert.doesNotMatch(prompt,/hidden-data|Late warning|Later item 1/);
  const [first,second,calculated,index]=next.run.toolCalls.map(t=>JSON.parse(t.resultText!));
  assert.deepEqual(index.artifacts.map((a:{id:string})=>a.id),["roof.v2"]);
  assert.doesNotMatch(JSON.stringify(index),/hidden-data|Late warning/);
  assert.equal(first.runId,survey.runId);
  assert.equal(first.summary,summary);
  assert.equal(first.nextOffset,1);
  assert.deepEqual(first.rows,{west:rows.west});
  assert.deepEqual(second.rows,{return:rows.return});
  assert.equal(second.nextOffset,undefined);
  assert.equal(calculated.value,132);
});

test("draft handoffs stay provisional after review, preserve submission reserve and cannot feed calculations",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const note={name:"save_artifact",args:{id:"candidate",rowModels:{span:["panel"]},summary:"Unverified span 418",rows:{span:{mm:418}}}};
  const client=new ScriptedClient([
    {name:"run_script",args:{name:"panel",code:'const s=stack();s.set(0,0,0,"#abcdef");return s;'}},
    note,
    {name:"submit_proposal",args:{summary:"Review the panel."}}
  ]);
  const result=await runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index:0},client,
    budgets:{maxToolCalls:2}});
  assert.equal(result.error,undefined);
  assert.deepEqual(client.toolNamesSeen[2],["submit_proposal"]);
  const {saved}=JSON.parse(result.run.toolCalls[1].resultText!);
  assert.equal(saved.provisional,true);
  assert.equal(saved.stale,true);
  assert.equal(store.info().currentRevision,1);
  assert.ok(result.proposalId);
  acceptAllRemaining(store,result.proposalId);
  assert.ok(store.loadCurrentWorld().objects.panel);
  plan.steps[0]={status:"accepted",runId:result.runId,proposalId:result.proposalId};
  store.savePlan(plan);
  const reader=new ScriptedClient([
    {name:"read_artifact",args:{id:"candidate"}},
    {name:"calculate",args:{input:"candidate",inputKeys:["span"],code:"return rows.span;"}},
    {name:"save_artifact",args:{id:"measured",summary:"Checked",rows:{span:{mm:50}}}},
    {name:"calculate",args:{input:"measured",code:"return rows.span.mm;"}},"Done."]);
  const next=await runAgentTurn({store,userText:plan.request.text,client:reader,planStep:{planId:plan.id,index:1}});
  const prompt=firstUserText(reader.seen[0]);
  assert.match(prompt,/"provisional":true/);
  assert.doesNotMatch(prompt,/Unverified span 418/);
  const [read,blocked,,ok]=next.run.toolCalls;
  const page=JSON.parse(read.resultText!);
  assert.equal(page.provisional,true);
  assert.equal(page.stale,true);
  assert.equal(page.runId,result.runId);
  assert.deepEqual(page.rows,note.args.rows);
  assert.match(blocked.error!,/Draft observation/);
  assert.equal(JSON.parse(ok.resultText!).value,50);
});

test("an invalid handoff names the oversized row and a corrected retry can reuse the ID",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const base={name:"save_artifact",args:{id:"survey",summary:"Check doors",rows:{first:"ok",door:"界".repeat(1700)}}};
  const client=new ScriptedClient([base,{...base,args:{...base.args,rows:{door:12}}},"Done."]);
  const result=await runAgentTurn({store,userText:plan.request.text,client,planStep:{planId:plan.id,index:0}});
  assert.match(result.run.toolCalls[0].error!,/Row "door" is 51\d\d bytes/);
  assert.deepEqual(store.planArtifacts(plan.id).map(a=>a.rows),[{door:12}]);
});

test("reusing a revision number after undo cannot refresh a snapshot-wide survey",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store);
  const plan=workPlan(store);
  const world=store.loadCurrentWorld(),model=world.instances[0].objectId;
  const survey={summary:"Historical span",rows:{span:12}};
  const task=(index:number,client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index},client});
  const result=await task(0,new ScriptedClient([
    {name:"save_artifact",args:{id:"all",...survey}},
    {name:"save_artifact",args:{id:"local",models:[model],...survey}},"Measured."]));
  assert.equal(result.error,undefined);
  const before=store.snapshotId(),revision=store.info().currentRevision;
  store.undo();
  assert.equal(store.addRevision(world,{reason:"Equivalent model on a new branch"}),revision);
  assert.notEqual(store.snapshotId(),before);
  const use=(input:string)=>({name:"calculate",args:{input,code:"return rows.span;"}});
  const next=await task(1,new ScriptedClient([use("all"),use("local"),"Checked."]));
  assert.match(next.run.toolCalls[0].error!,/stale/);
  assert.equal(JSON.parse(next.run.toolCalls[1].resultText!).value,12);
});

test("independent measurements survive unrelated changes and derived rows inherit only the selected inputs",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store,"chair");
  await setupAcceptedCube(store,"table");
  const plan=workPlan(store);
  const step=(index:number,client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index},client});
  const rows={seat:50,top:50,gap:0,clearance:"check surroundings"};
  const rowModels={seat:["chair"],top:["table"],gap:["chair","table"]};
  const survey=await step(0,new ScriptedClient([
    {name:"save_artifact",args:{id:"room",summary:"Initial room measurements",rows,rowModels}},
    {name:"save_artifact",args:{id:"old",summary:"Shared measurements",rows,models:["chair","table"]}},
    {name:"calculate",args:{input:"room",inputKeys:["gap","clearance"],code:"return rows;",id:"combined",summary:"Include surroundings"}},
    "Measured."]));
  assert.equal(survey.error,undefined);
  assert.deepEqual(store.planArtifacts(plan.id).find(a=>a.id==="combined")!.models,[]);
  const world=store.loadCurrentWorld();
  world.instances.find(i=>i.objectId==="chair")!.origin[0]+=400;
  store.addRevision(world,{reason:"Move chair"});
  const read=(id:string)=>({name:"read_artifact",args:{id}});
  const use=(inputKeys?:string[])=>({name:"calculate",args:{input:"room",inputKeys,code:"return rows;"}});
  const reader=new ScriptedClient([
    read("room"),read("old"),use(),use(["top","gap"]),use(["top"]),
    {name:"calculate",args:{input:"room",inputKeys:["top"],code:"return {double:rows.top*2};",id:"derived",summary:"Twice the table height"}},
    {name:"calculate",args:{input:"old",inputKeys:["top"],code:"return rows;"}},
    {name:"read_artifact",args:{id:"room",find:"seat"}},
    "Checked."]);
  const next=await step(1,reader);
  assert.equal(next.error,undefined);
  assert.match(firstUserText(reader.seen[0]),/"freshCount":1/);
  const calls=next.run.toolCalls;
  const page=JSON.parse(calls[0].resultText!);
  assert.equal(page.stale,true);
  assert.deepEqual(page.freshKeys,["top"]);
  assert.deepEqual(page.rowModels,rowModels);
  assert.deepEqual(page.staleKeys,["seat","gap","clearance"]);
  assert.deepEqual(page.geometryChanges,{count:1,examples:["chair"]});
  assert.deepEqual(JSON.parse(calls[1].resultText!).geometryChanges,page.geometryChanges);
  assert.match(calls[2].error!,/stale/);
  assert.match(calls[3].error!,/Stale row: gap/);
  assert.deepEqual(JSON.parse(calls[4].resultText!).value,{top:50});
  assert.match(calls[6].error!,/stale/);
  assert.deepEqual(JSON.parse(calls[7].resultText!).staleKeys,["seat"]);
  assert.deepEqual(JSON.parse(calls[7].resultText!).rowModels,{seat:["chair"]});
  assert.deepEqual(store.planArtifacts(plan.id).find(a=>a.id==="derived")!.models,["table"]);
  const verify=await step(2,new ScriptedClient([
    {name:"calculate",args:{input:"derived",code:"return rows.double;"}},
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:"table#1",at:[2,2,0]}]}},
    use(["top"]),read("derived"),
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:"table#1",at:[.5,.5,0]}]}},
    use(["top"]),"Checked."]));
  assert.equal(JSON.parse(verify.run.toolCalls[0].resultText!).value,100);
  assert.match(verify.run.toolCalls[2].error!,/Current draft differs/);
  assert.equal(JSON.parse(verify.run.toolCalls[3].resultText!).stale,true);
  assert.deepEqual(JSON.parse(verify.run.toolCalls[5].resultText!).value,{top:50});
  world.instances.find(i=>i.objectId==="table")!.origin[2]+=100;
  store.addRevision(world,{reason:"Move table"});
  const changed=await step(2,new ScriptedClient([read("derived"),read("room"),"Checked."]));
  assert.equal(JSON.parse(changed.run.toolCalls[0].resultText!).stale,true);
  assert.equal(JSON.parse(changed.run.toolCalls[1].resultText!).freshCount,0);
});

test("unknown row scopes, empty selections and manual overrides of calculated dependencies fail closed",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store);
  const plan=workPlan(store);
  const save={id:"test",summary:"cube",rows:{height:100}};
  const run=await runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index:0},
    client:new ScriptedClient([
      {name:"save_artifact",args:{...save,rowModels:{missing:["cube"]}}},
      {name:"save_artifact",args:{...save,rowModels:{height:["missing"]}}},
      {name:"save_artifact",args:{...save,rowModels:{height:[]}}},
      {name:"save_artifact",args:{...save,models:["cube"],rowModels:{height:["cube"]}}},
      {name:"calculate",args:{...save,code:"return {height:10};",rowModels:{height:["cube"]}}},
      {name:"save_artifact",args:{...save,rowModels:{height:["cube"]}}},
      {name:"calculate",args:{input:"test",inputKeys:[],code:"return rows;"}},
      {name:"calculate",args:{input:"test",inputKeys:["missing"],code:"return rows;"}},
      {name:"calculate",args:{inputKeys:["height"],code:"return rows;"}},
      "Checked."])});
  assert.deepEqual(run.run.toolCalls.map(t=>!!t.error),[true,true,true,true,true,false,true,true,true]);
  assert.equal(store.planArtifacts(plan.id).length,1);
});

test("terrain arithmetic saves paged rows without calculator models and invalidates by dependency",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store);
  const plan=workPlan(store), before=store.snapshotId(), proposals=store.listProposals().length;
  const id=store.loadCurrentWorld().instances[0].objectId;
  const task=(client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index:0},client});
  const result = await task(new ScriptedClient([
    {name:"calculate",args:{id:"heights",summary:"Signed mm",models:[id],
      code:'return Object.fromEntries(Array.from({length:314},(_,i)=>["post-"+i,{z:Math.round((placements[0].min[2]+i/10-10)*1000)}]));'}},
    {name:"read_artifact",args:{id:"heights"}},
    {name:"read_artifact",args:{id:"heights",keys:["post-313"]}},
    {name:"calculate",args:{code:"return process.cwd();"}},
    {name:"calculate",args:{code:"return 1/0;"}},
    "Done."
  ]));
  const calls=result.run.toolCalls;
  assert.equal(JSON.parse(calls[0].resultText!).saved.count,314);
  assert.ok(JSON.parse(calls[1].resultText!).nextOffset>0);
  assert.match(calls[2].resultText!,/post-313/);
  assert.ok(calls[3].error && calls[4].error);
  assert.equal(store.snapshotId(),before);
  assert.equal(store.listProposals().length,proposals);
  const world = store.loadCurrentWorld();
  store.addRevision(world,{reason:"unchanged dependencies"});
  const read={name:"read_artifact",args:{id:"heights",keys:["post-1"]}};
  const same = await task(new ScriptedClient([read,"Done"]));
  assert.equal(JSON.parse(same.run.toolCalls[0].resultText!).stale,false);
  const draft=await task(new ScriptedClient([
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:world.instances[0].id,at:[2,2,2]}]}},
    {name:"calculate",args:{input:"heights",code:"return rows;"}},
    read,
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:world.instances[0].id,at:[.5,.5,0]}]}},
    "Checked."
  ]));
  assert.match(draft.run.toolCalls[1].error!,/stale/);
  assert.match(draft.run.toolCalls[2].resultText!,/Current draft differs/);
  world.instances[0].origin[2]+=100;
  store.addRevision(world,{reason:"moved"});
  const changed=await task(new ScriptedClient([read,{name:"calculate",args:{input:"heights",code:"return rows;"}},"Done"]));
  assert.equal(JSON.parse(changed.run.toolCalls[0].resultText!).stale,true);
  assert.match(changed.run.toolCalls[1].error!,/stale/);
});

test("script excerpts reach late functions and precise patches keep the rest of the model",async()=>{
  const store=tempStore();
  const preamble = "// beginning " + "x".repeat(7000) + "\n";
  const code=preamble+'function tint(){return "#226644";}\nconst s=stack({w:1,d:1,h:1});s.set(0,0,0,tint());return s;';
  const client=new ScriptedClient([
    {name:"run_script",args:{name:"piece",code}},
    {name:"read_object_script",args:{objectId:"piece",find:"function tint"}},
    {name:"patch_script",args:{objectId:"piece",find:"#226644",replace:"#332211"}},
    {name:"submit_proposal",args:{summary:"Small patch."}},"Done"
  ]);
  const result=await runAgentTurn({store,userText:"Change the tint.",client});
  const excerpt=result.run.toolCalls[1].resultText!;
  assert.match(excerpt,/function tint/);
  assert.doesNotMatch(excerpt,/beginning/);
  assert.ok(excerpt.length<700);
  assert.ok(acceptAllRemaining(store,result.proposalId!).ok);
  assert.equal(store.loadCurrentWorld().objects.piece.script,code.replace("#226644","#332211"));
});

test("revised step reports and hints follow the final proposal even with a legacy run pointer",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store);
  const plan=workPlan(store);
  const propose=(x:number,description:string)=>new ScriptedClient([
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:"cube#1",at:[x,0,0]}]}},
    {name:"submit_proposal",args:{summary:description}},
    description+"\n"+"x".repeat(300)+"\nRisk for step 2: "+description
  ]);
  const first=await runAgentTurn({store,userText:"Work",planStep:{planId:plan.id,index:0},client:propose(1,"obsolete height")});
  assert.ok(first.proposalId);
  plan.steps[0]={status:"awaiting_review",proposalId:first.proposalId,runId:first.runId};
  store.savePlan(plan);
  const last=await runAgentTurn({store,userText:"Move further",revisingProposalId:first.proposalId,client:propose(2,"revised height")});
  assert.ok(last.proposalId);
  assert.ok(acceptAllRemaining(store,last.proposalId).ok);
  const old=store.getPlan(plan.id)!;
  assert.equal(old.steps[0].runId,last.runId);
  old.steps[0].runId=first.runId;
  store.savePlan(old);
  const client=new ScriptedClient([{name:"read_artifact",args:{step:"audit"}},"Checked."]);
  const next=await runAgentTurn({store,userText:"Next",planStep:{planId:plan.id,index:1},client});
  const report=JSON.parse(next.run.toolCalls[0].resultText!);
  assert.equal(report.runId,last.runId);
  assert.equal(report.proposalId,last.proposalId);
  assert.equal(report.status,"accepted");
  assert.ok(!report.drift);
  assert.match(report.text,/revised height/);
  assert.doesNotMatch(report.text+firstUserText(client.seen[0]),/obsolete height/);
  assert.match(firstUserText(client.seen[0]),/Risk for step 2: revised height/);
  store.undo();
  const afterUndo=await runAgentTurn({store,userText:"Check",planStep:{planId:plan.id,index:1},
    client:new ScriptedClient([{name:"read_artifact",args:{step:"audit"}},"Checked."])});
  assert.deepEqual(JSON.parse(afterUndo.run.toolCalls[0].resultText!).drift.examples,["cube#1"]);
});

test("explicit follow-ups share only the matching workspace and never execute or advance its step",async()=>{
  const store=tempStore(),plan=workPlan(store);
  plan.steps[0]={status:"done"};
  store.savePlan(plan);
  const direct=new ScriptedClient([
    {name:"save_artifact",args:{id:"ring",summary:"survey coordinates",rows:{point:[4,7]}}},
    "Unusual contour recorded."
  ]);
  const original=markImage(store),ref=markImage(store);
  changeMarks(store,store.loadCurrentWorld(),{action:"save",ref,label:"Entrance",note:"Keep the rear lane clear"});
  const response=await runAgentTurn({store,userText:"For this step 2, review the footprint.",referenceIds:[ref],client:direct});
  assert.ok(direct.toolNamesSeen[0].includes("save_artifact"));
  assert.ok(!direct.toolNamesSeen[0].includes("refine_step"));
  assert.equal(store.getPlan(plan.id)?.steps[1].status,"pending");
  assert.equal(response.run.planId,undefined);
  const client=new ScriptedClient([
    {name:"read_artifact",args:{runId:response.runId}},
    {name:"read_artifact",args:{runId:"unrelated"}},
    {name:"calculate",args:{input:"ring",code:"return rows.point[0]"}},
    "Done."
  ]);
  const step=await runAgentTurn({store,userText:"Run",planStep:{planId:plan.id,index:1},client});
  assert.match(firstUserText(client.seen[0]),/Unusual contour/);
  assert.match(firstUserText(client.seen[0]),/Keep the rear lane clear/);
  assert.deepEqual(step.run.request.referenceIds,[original],"only the planned image is attached, follow-up contributes mark text");
  assert.match(step.run.toolCalls[0].resultText!,/review the footprint/);
  assert.ok(step.run.toolCalls[1].error);
  assert.equal(JSON.parse(step.run.toolCalls[2].resultText!).value,4);
  const second=workPlan(store);
  second.steps[0]={status:"done"};
  store.savePlan(second);
  const ambiguous=new ScriptedClient(["Done"]);
  await runAgentTurn({store,userText:"For step 2, look at the floor.",client:ambiguous});
  assert.ok(!ambiguous.toolNamesSeen[0].includes("read_artifact"));
  assert.doesNotMatch(firstUserText(ambiguous.seen[0]),/survey coordinates/);
});

test("semantic transfer requires explicit approval of unchanged occupancy and stale boxes remain inspectable",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store);
  const base=store.loadCurrentWorld().objects.cube;
  store.upsertPartsForObject(base,[{id:"face",kind:"wall",boxes:[[0,0,0,1,1,1]]}]);
  const client=new ScriptedClient([
    {name:"patch_script",args:{objectId:"cube",find:"#ff0000",replace:"#aabbcc"}},
    {name:"list_parts",args:{objectId:"cube",of:"base"}},
    {name:"annotate_parts",args:{objectId:"cube",reuseBase:true}},
    {name:"patch_script",args:{objectId:"cube",find:"[1, 1, 1]",replace:"[1, 1, 0]"}},
    {name:"annotate_parts",args:{objectId:"cube",reuseBase:true}},
    {name:"submit_proposal",args:{summary:"Changed structure."}},"Done"
  ]);
  const result=await runAgentTurn({store,userText:"Check parts",client});
  const calls=result.run.toolCalls;
  assert.match(calls[0].resultText!,/priorParts/);
  assert.match(calls[1].resultText!,/face/);
  assert.equal(JSON.parse(calls[2].resultText!).partCount,1);
  assert.match(calls[4].error!,/Occupancy/);
  assert.equal(store.loadCurrentWorld().objects.cube.hash,base.hash);
});


function markImage(store:ProjectStore) {
  return store.addReference({bytes:encodePng(makeImage(12,9,0xffcccccc)),mime:"image/png",kind:"upload"}).id;
}

test("reference geometry, intentions and peer links survive reopening without a scene revision",()=>{
  const store=tempStore(), w=store.loadCurrentWorld(), ref=markImage(store), photo=markImage(store);
  const a={action:"save",ref,label:"Entrance",shape:"arrow",points:[[5,48],[800,90]],intent:"layout",target:{worldMetres:[1,2,0]}};
  const [id]=changeMarks(store,w,a);
  const [peer]=changeMarks(store,w,{action:"save",ref:photo,label:"Brass trim",intent:"appearance",peer:id});
  const reopened=ProjectStore.open(store.root);
  const book=reopened.loadAnnotations();
  assert.equal(book.marks.length,2);
  assert.deepEqual(book.marks[0].points,a.points);
  assert.equal(book.marks[1].source,"user");
  assert.equal(store.info().currentRevision,1);
  for(const entry of [{points:[[0,1],[1,1001]]},{shape:"polygon"},{shape:"box",points:[[4,5],[4,2]]},
      {shape:"polygon",points:[[0,0],[1,1],[2,2]]},{shape:"line",points:[[1,2],[1,2]]},{intent:"force"},
      {peer:id},{target:{instanceIds:["missing"]}},{target:{objectId:"toString"}},{target:{partId:"foo"}},
      {target:{worldMetres:[0,Infinity,0]}},{ref:"unknown"},{note:"!".repeat(481)}]) {
    assert.throws(()=>changeMarks(store,w,{...a,...entry}));
  }
  assert.deepEqual(store.loadAnnotations(),book);
  const focus=sceneFocus(w,[]);
  assert.match(markContext(book,w,focus,[ref],""),/Brass trim/);
  assert.match(markContext(book,w,focus,[photo],""),/Entrance/);
  assert.equal(markContext(book,w,focus,[],"unrelated"),"");
  changeMarks(store,w,{action:"remove",ref,id});
  const only=store.loadAnnotations().marks[0];
  assert.equal(only.id,peer);
  assert.equal(only.peer,undefined);
});

test("agent marks require a viewed image and user review, support scratch JS and never modify geometry",async()=>{
  const store=tempStore(),ref=markImage(store);
  const item={shape:"point",points:[[32,60]],label:"Corner",source:"user",target:{worldMetres:[5,9,0]}};
  const suggest={name:"suggest_marks",args:{ref,marks:[item]}};
  const client=new ScriptedClient([
    suggest,{name:"read_reference",args:{id:ref,marksOnly:true}},suggest,
    {name:"read_reference",args:{id:ref}},
    {name:"suggest_marks",args:{ref,marks:[item,{label:"invalid",shape:"line"}]}},suggest,suggest,
    {name:"read_reference",args:{mark:"mark-1"}},
    {name:"calculate",args:{code:'return scene.mark("mark-1").points[0][0]*2;'}},
    "Review the corner."]);
  const result=await runAgentTurn({store,userText:"Mark the corner on "+ref,client});
  const calls=result.run.toolCalls;
  assert.equal(client.toolNamesSeen[0].includes("suggest_marks"),false);
  assert.equal(client.toolNamesSeen[4].includes("suggest_marks"),true);
  assert.deepEqual(calls.map(c=>!!c.error),[true,false,true,false,true,false,true,false,false]);
  assert.match(calls[7].resultText ?? "",/suggested/);
  assert.match(calls[8].resultText ?? "",/"value":64/);
  assert.equal(result.proposalId,undefined);
  assert.equal(store.info().currentRevision,1);
  assert.deepEqual(store.loadChat().messages.at(-1)?.referenceIds,[ref]);
  let [mark]=store.loadAnnotations().marks;
  assert.equal(mark.source,"suggested");
  assert.equal(mark.runId,result.run.id);
  changeMarks(store,store.loadCurrentWorld(),{action:"confirm",id:mark.id,ref});
  [mark]=store.loadAnnotations().marks;
  assert.equal(mark.source,"confirmed");
  assert.equal(mark.runId,result.run.id);
  assert.throws(()=>changeMarks(store,store.loadCurrentWorld(),{ref,marks:[item]},"other-run"));
});

test("link drift is visible across movement, deletion and undo, never silently re-approved",async()=>{
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const w=store.loadCurrentWorld();
  const item={ref,label:"Armrest",target:{instanceIds:["chair#1"]},intent:"match",action:"save"};
  changeMarks(store,w,item);
  const m=store.loadAnnotations().marks[0];
  w.instances[0].origin[0]+=1000;
  assert.match(JSON.stringify(evidence(m,w)),/"link":"changed"/);
  assert.throws(()=>changeMarks(store,w,{...item,id:m.id,note:"extra"}),/refresh/);
  changeMarks(store,w,{...item,id:m.id,relink:true});
  assert.match(JSON.stringify(evidence(store.loadAnnotations().marks[0],w)),/"link":"current"/);
  w.instances=[];
  assert.match(JSON.stringify(evidence(m,w)),/"link":"missing"/);
  assert.match(JSON.stringify(evidence(m,store.loadCurrentWorld())),/"link":"current"/);
});

test("scene focus, explicit mark, step and object edit retrieve the right evidence without implicit images",async()=>{
  const store=tempStore(),ref=markImage(store),other=markImage(store);
  await setupAcceptedCube(store,"chair");
  const world=store.loadCurrentWorld();
  const [id]=changeMarks(store,world,{action:"save",ref,label:"Velvet",target:{objectId:"chair"},note:"Soft blue weave",intent:"appearance"});
  changeMarks(store,world,{action:"save",ref:other,label:"Kitchen",note:"Copper utensils"});
  for(const options of [{selection:{instanceId:"chair#1"}},{objectEdit:{objectId:"chair"}},{userText:"Explain "+id}]) {
    const client=new ScriptedClient(["Done"]);
    await runAgentTurn({store,userText:"Adjust finish",...options,client});
    assert.match(firstUserText(client.seen[0]),/Soft blue weave/);
    assert.doesNotMatch(firstUserText(client.seen[0]),/Copper utensils/);
    assert.equal(typeof client.seen[0][1].content,"string");
  }
  const plan:PlanRecord={id:"plan-marks",goal:"Two rooms",status:"approved",createdAt:"now",updatedAt:"now",
    subtasks:[{id:"seat",title:"Seat",instruction:"Use "+id},{id:"cook",title:"Cook",instruction:"Check "+other}],
    steps:[{status:"pending"},{status:"pending"}],request:{text:"Two rooms",referenceIds:[]}};
  store.savePlan(plan);
  const client=new ScriptedClient(["OK"]);
  await runAgentTurn({store,userText:"Two rooms",planStep:{planId:plan.id,index:0},client});
  assert.match(firstUserText(client.seen[0]),/Soft blue weave/);
  assert.doesNotMatch(firstUserText(client.seen[0]),/Copper utensils/);
});

test("dense reference marks are paged, searchable, byte-bounded and prioritise explicit evidence",()=>{
  const store=tempStore(),world=store.loadCurrentWorld(),ref=markImage(store);
  for(let i=0;i<32;i++)changeMarks(store,world,{action:"save",ref,label:"Détail "+i,note:"字".repeat(480)});
  const book=store.loadAnnotations(),focus=sceneFocus(world,[]);
  const text=markContext(book,world,focus,[ref],"Use mark-32");
  assert(Buffer.byteLength(text)<6000);
  assert.match(text,/Détail 31/);
  assert.equal(searchMarks(book,"detail 31").marks[0].id,"mark-32");
  assert.equal(searchMarks(book,"detail").nextOffset,12);
  assert.equal(markPage(book,world,ref).nextOffset,5);
  assert.equal(markPage(book,world,ref,30).marks?.length,2);
  assert.throws(()=>markPage(book,world,ref,-1));
});

test("comparison sends actual scene evidence even for a direct answer, blocks writes including plan_tasks",async()=>{
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const w=store.loadCurrentWorld(),snapshot=store.snapshotId();
  changeMarks(store,w,{ref,action:"save",label:"Chair",intent:"layout",target:{instanceIds:["chair#1"]},decision:"intentional"});
  const client=new ScriptedClient([
    {name:"plan_tasks",args:planCall.args},
    {name:"suggest_marks",args:{ref,marks:[{label:"Unsafe correction"}]}},
    {name:"edit_scene",args:{ops:[{op:"remove",id:"chair#1"}]}},
    {name:"remember_instruction",args:{scope:"project",quote:"always plan"}},
    {name:"submit_proposal",args:{summary:"Changed chair"}},
    {name:"compare_reference",args:{ref}},
    {name:"reference_geometry",args:{ref,box:[[250,250],[750,750]],angle:23}},
    "This placement is intentional."
  ]);
  const result=await runAgentTurn({store,userText:"/compare "+ref+" mark-1 always plan step by step",client});
  assert.equal(result.run.status,"ok");
  assert.equal(result.run.modelCalls?.[0].images,2);
  assert.equal(result.run.comparison?.page.rows[0].status,"intentional");
  assert.equal(result.run.comparison?.snapshot,snapshot);
  assert.equal(result.run.comparison?.frame?.aligned,false);
  const file=store.resolveProjectFile(result.run.comparison!.frame!.path);
  assert(file && fs.existsSync(file));
  assert.equal(fs.readFileSync(file).toString("base64"),(client.seen[0][1].content as any)[2].image_url.url.split(",")[1]);
  await assert.rejects(runAgentTurn({store,userText:"/compare adjust the chair",client}),/Use \/compare/);
  await assert.rejects(runAgentTurn({store,userText:"/compare "+ref+" mark-99",client}),/Unknown mark/);
  assert.match(firstUserText(client.seen[0]),/accepted scene overhead/);
  assert.ok(!client.toolNamesSeen[0].includes("edit_scene"));
  assert.deepEqual(result.run.toolCalls.map(t=>!!t.error),[true,true,true,true,true,false,false]);
  assert.match(result.run.toolCalls[6].resultText! ,/polygon/);
  assert.equal(store.snapshotId(),snapshot);
  assert.equal(store.loadAnnotations().marks.length,1);
  assert.equal(store.listPlans().length,0);
  assert.equal(store.loadBrief().version,0);
  const direct=new ScriptedClient(["No measurement with this reference."]);
  await runAgentTurn({store,userText:"/compare "+ref,client:direct});
  assert.equal(direct.seen.length,1);
  assert.equal((direct.seen[0][1].content as unknown[]).length,3);
  assert.ok(String(direct.seen[0][0].content).length<1500);
});

test("inline correction uses the draft and linked bounds, blocks unrelated writes and leaves approval to the user",async()=>{
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const w=store.loadCurrentWorld(),snapshot=store.snapshotId();
  changeMarks(store,w,{ref,marks:[{label:"Corner",shape:"point",points:[[90,430]]}]},"ash-previous");
  changeMarks(store,w,{ref,action:"save",label:"Unrelated note"});
  const book=store.loadAnnotations(),chat=store.loadChat();
  const client=new ScriptedClient([
    {name:"plan_tasks",args:planCall.args},
    {name:"edit_scene",args:{ops:[{op:"remove",id:"chair#1"}]}},
    {name:"suggest_marks",args:{ref,marks:[{label:"Copy"}]}},
    {name:"revise_mark",args:{target:{instanceIds:["chair#1"]}}},
    {name:"revise_mark",args:{points:[[1200,480]]}},
    {name:"revise_mark",args:{points:[[140,480]]}},
  ]);
  const correction={id:"mark-1",ref,points:[[110,430]],label:"Corner",shape:"point",note:"Preserve this detail",
    target:{instanceIds:["chair#1"],worldMetres:[.5,.5,0]}};
  const result=await runAgentTurn({store,userText:"Move down toward the pin in two steps",correction,client});
  assert.equal(result.run.status,"ok");
  assert.deepEqual(result.run.toolCalls.map(c=>!!c.error),[true,true,true,true,true,false]);
  const input=JSON.parse(firstUserText(client.seen[0]));
  assert.deepEqual(input.draft.points,correction.points);
  assert.deepEqual(input.draft.target,correction.target);
  assert.match(input.feedback,/toward the pin/);
  assert.deepEqual(input.linkedBoundsMetres.min,[.5,.5,0]);
  assert.deepEqual(input.linkedBoundsMetres.min,input.linkedBoundsMetres.max);
  assert(!firstUserText(client.seen[0]).includes("Unrelated note"));
  assert.equal(result.run.modelCalls?.[0].images,1);
  assert(client.toolNamesSeen[0].includes("revise_mark"));
  assert(!client.toolNamesSeen[0].includes("suggest_marks"));
  const preview=store.getRun(result.runId)!.correction!.preview!;
  assert.deepEqual(preview.points,[[140,480]]);
  assert.equal(preview.note,correction.note);
  assert.deepEqual(preview.target,correction.target);
  assert.deepEqual(store.loadAnnotations(),book);
  assert.deepEqual(store.loadChat(),chat);
  assert.equal(store.snapshotId(),snapshot);
  const textOnly=new ScriptedClient([{name:"revise_mark",args:{label:"Right corner"}}]);
  const other=await runAgentTurn({store,client:textOnly,userText:"Use a better label",correction:{...correction,target:undefined}});
  assert.equal(other.run.correction?.preview?.label,"Right corner");
  assert.equal(other.run.correction?.preview?.target,undefined);
  assert.deepEqual(store.loadAnnotations(),book);
});

test("presentations reuse inspected base views, meter focus and pose without altering the project",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store,"chair");
  const snapshot=store.snapshotId();
  const focus={kind:"instances",instanceIds:["chair#1"]};
  const offer=(n:number)=>({name:"present_view",args:{viewId:"view-"+n,title:"Chair "+n,reason:"Check the seat."}});
  const client=new ScriptedClient([
    offer(1),
    {name:"render_view",args:{of:"base",focus,view:"top",widthMetres:2}},offer(1),offer(1),
    {name:"render_view",args:{of:"base",eye:[.5,2,.8],focus,fov:55}},offer(2),
    {name:"render_view",args:{of:"base",eye:[1,2,3],fov:5}},
    {name:"render_view",args:{of:"object",objectId:"chair"}},offer(3),
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:"chair#1",at:[1,2,0]}]}},
    {name:"render_view",args:{of:"draft",view:"top"}},offer(4),
    // Return the temporary draft experiment to its initial position.
    {name:"edit_scene",args:{ops:[{op:"move",instanceId:"chair#1",at:[.5,.5,0]}]}},
    "Two views."
  ]);
  const result=await runAgentTurn({store,userText:"Show the chair",client});
  const {toolCalls,presentation}=result.run;
  assert.equal(result.error,undefined);
  assert.deepEqual(toolCalls.map(c=>!!c.error),[true,false,false,true,false,false,true,false,true,false,false,true,false]);
  assert.equal(presentation?.snapshot,snapshot);
  const [a,b]=presentation!.views;
  assert(a.camera.projection!=="perspective" && b.camera.projection==="perspective");
  assert.equal(a.camera.scalePxPerM,240);
  assert.equal(a.camera.elevation,90);
  assert.deepEqual(a.highlight?.raw,focus);
  assert.deepEqual(b.camera.eyeMetres,[.5,2,.8]);
  assert.equal(b.camera.yaw,0);
  assert(b.camera.pitch<0);
  assert.equal(b.camera.fov,55);
  assert.deepEqual(store.loadChat().messages.at(-1)?.viewTitles,["Chair 1","Chair 2"]);
  assert.equal(store.snapshotId(),snapshot);
  assert.equal(store.listViews().length,0);
  assert.equal(result.run.modelCalls?.at(-1)?.images,2,"presentation respects rolling render limit");
  assert.equal(toolCalls.filter(t=>t.renders?.length).length,4,"sharing adds no renders");
});

test("alignment requests reuse the supplied frame and pass verified feedback without writing marks",async()=>{
  const {alignmentFeedback}=await import("../src/agent/alignment.ts");
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const w=store.loadCurrentWorld(),snapshot=store.snapshotId();
  changeMarks(store,w,{ref,action:"save",label:"Chair",intent:"layout",target:{instanceIds:["chair#1"]}});
  const offer={viewId:"comparison",ref,mark:"mark-1",title:"Layout",reason:"Chair on the west side.",question:"Is this the chair?"};
  const client=new ScriptedClient([
    {name:"present_alignment",args:{...offer,ref:"ref-9999"}},
    {name:"present_alignment",args:{...offer,mark:"mark-8"}},
    {name:"present_alignment",args:offer},"Review the chair."
  ]);
  const result=await runAgentTurn({store,userText:"/compare "+ref+" show me the match",client});
  assert.deepEqual(result.run.toolCalls.map(t=>!!t.error),[true,true,false]);
  const view=result.run.presentation!.views[0];
  assert.equal(view.path,result.run.comparison!.frame!.path);
  assert.equal(view.alignment?.mark?.id,"mark-1");
  assert(result.run.modelCalls?.every(c=>c.images===2));
  const input={ref,snapshot,gestures:[{id:"R3",points:[[6.51,402]]}],index:0,runId:result.runId,reason:"forged"};
  for(const invalid of [{index:1},{snapshot:"stale"},{gestures:[{id:"R1",points:[[0,-1]]}]},{gestures:input.gestures.concat(input.gestures)}])
    assert.throws(()=>alignmentFeedback(store,{...input,...invalid}));
  const alignment=alignmentFeedback(store,input);
  assert.equal(alignment.invitation?.reason,offer.reason);
  const next=new ScriptedClient(["I'll check R3."]);
  await runAgentTurn({store,userText:"Check R3",client:next,alignment});
  const prompt=firstUserText(next.seen[0]);
  assert.match(prompt,/R3/);
  assert.match(prompt,/Chair on the west side/);
  assert.doesNotMatch(prompt,/forged/);
  assert.deepEqual(store.loadChat().messages.at(-2)?.alignment,alignment);
  assert.equal(store.loadAnnotations().marks.length,1);
  assert.equal(store.snapshotId(),snapshot);
  changeMarks(store,w,{ref,action:"save",id:"mark-1",label:"Other chair",intent:"layout"});
  assert.throws(()=>alignmentFeedback(store,input),/mark changed/);
});

test("alignment checks stay local, preserve exceptions and recall exact picks without recalling photos",async()=>{
  const store=tempStore(),ref=markImage(store),other=markImage(store);
  await setupAcceptedCube(store,"chair");
  await setupAcceptedCube(store,"lamp");
  const w=store.loadCurrentWorld(),revision=store.info().currentRevision;
  const pick=(id:string)=>resolveSelection(w,{kind:"instances",instanceIds:[id+"#1"]},1,revision);
  const alignment={ref,snapshot:store.snapshotId(),gestures:[{id:"R1",shape:"point" as const,points:[[3,33]]}]};
  const selections=[pick("chair")];
  changeMarks(store,w,{ref:other,action:"save",label:"Lamp",intent:"layout",decision:"intentional",target:{instanceIds:["lamp#1"]}});
  const client=new ScriptedClient(["Check."]);
  const result=await runAgentTurn({store,userText:"R1 is the end of the bench",client,alignment,selections});
  assert.equal(result.run.modelCalls?.[0].images,1);
  assert.match(firstUserText(client.seen[0]),/"overlapXY":\["lamp#1"\]/);
  assert.match(firstUserText(client.seen[0]),/"decision":"intentional"/);
  assert(result.run.sceneContext!.alignmentBytes!<2500);
  assert.equal(result.run.toolCalls.length,0);
  for(const [id,refs,expect] of [["chair",[],true],["lamp",[],false],["chair",[other],false]] as const) {
    const next=new ScriptedClient(["OK"]);
    const r=await runAgentTurn({store,userText:"Inspect this",selections:[pick(id)],referenceIds:[...refs],client:next});
    assert.equal(r.run.modelCalls?.[0].images,refs.length);
    assert.equal(firstUserText(next.seen[0]).includes("end of the bench"),expect);
    assert.equal(!!r.run.sceneContext?.alignmentBytes,expect);
  }
  await assert.rejects(runAgentTurn({store,userText:"/compare "+other,alignment,client:new ScriptedClient([])}),/clear it first/);
  const now=new Date().toISOString();
  const plan:PlanRecord={id:newId("plan"),createdAt:now,updatedAt:now,status:"approved",goal:"Two rooms",
    subtasks:[{id:"a",title:"Room",instruction:"Examine "+other},{id:"b",title:"Chair",instruction:"Examine "+ref}],
    steps:[{status:"pending"},{status:"pending"}],request:{text:"Two rooms",referenceIds:[ref,other],alignment}};
  store.savePlan(plan);
  const step=await runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index:0},client:new ScriptedClient(["OK"])});
  assert.deepEqual(step.run.request.referenceIds,[other]);
  assert.equal(step.run.modelCalls?.[0].images,1);
  assert.equal(step.run.sceneContext?.alignmentBytes,undefined);
});

test("illustrated alignment fits square renders, tolerates verbose captions and verifies both sides",async()=>{
  const {alignmentFeedback}=await import("../src/agent/alignment.ts");
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const w=store.loadCurrentWorld(),snapshot=store.snapshotId();
  changeMarks(store,w,{ref,action:"save",label:"Backrest",shape:"point",points:[[400,300]],intent:"layout"});
  const offer={viewId:"view-2",ref,title:"Seat",reason:"The back of the chair. ".repeat(24),
    uncertainty:"The photo crops the feet. ".repeat(15)};
  const share=(...landmarks:unknown[])=>({name:"present_alignment",args:{...offer,landmarks}});
  const a={mark:"mark-1",instanceId:"chair#1",note:"Check the seat."},b={at:[150,330],worldMetres:[.5,.5,.1]};
  const client=new ScriptedClient([
    {name:"render_view",args:{of:"base",view:"top",target:[.5,.5,0],widthMetres:2,size:[640,640]}},
    share({...a,instanceId:"absent"}),share({...a,partId:"absent"}),share({...b,at:[1050,50]}),
    share({...a,mark:"mark-77"}),share(a,b),"Compare A and B."
  ]);
  const result=await runAgentTurn({store,userText:"/compare "+ref,client});
  assert.deepEqual(result.run.toolCalls.map(c=>!!c.error),[false,true,true,true,true,false]);
  const view=result.run.presentation!.views[0],links=view.alignment!.landmarks!;
  assert.equal(links.length,2);
  assert.equal(links[0].source,"Ash");
  assert.deepEqual(links[0].target,{instanceIds:["chair#1"]});
  assert.deepEqual(links[1].bounds?.min,b.worldMetres);
  assert(view.camera.projection!=="perspective" && view.camera.scalePxPerM===300);
  assert(view.reason.length<=400 && view.alignment!.uncertainty!.length<=240);
  const input={ref,snapshot,gestures:[],runId:result.runId,index:0,letter:"B",target:"fake"};
  const {invitation:invite,pairs}=alignmentFeedback(store,input);
  assert(invite);
  assert.deepEqual(pairs?.map(p=>p.letter),["A","B"]);
  assert.equal(invite.mark,undefined);
  assert.deepEqual(invite.landmark?.target,{worldMetres:b.worldMetres});
  assert.throws(()=>alignmentFeedback(store,{...input,letter:"C"}));
  assert.equal(store.loadAnnotations().marks.length,1);
  assert.equal(store.snapshotId(),snapshot);
});

test("a text-only comparison supplies a labelled fallback and never invents model links",async()=>{
  const {reviewPresentation,alignmentFeedback}=await import("../src/agent/alignment.ts");
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const world=store.loadCurrentWorld(),snapshot=store.snapshotId();
  const [id]=changeMarks(store,world,{ref,action:"save",label:"Seat",shape:"point",points:[[50,10]],
    intent:"layout",target:{instanceIds:["chair#1"]}});
  const version=store.loadAnnotations().version;
  const manual={ref,snapshot,gestures:[],mark:id,version};
  assert.equal(alignmentFeedback(store,manual).mark,id);
  assert.equal(alignmentFeedback(store,manual).pairs?.[0].source,"Linked");
  assert.throws(()=>alignmentFeedback(store,{...manual,version:version-1}));
  const client=new ScriptedClient(["Check mark-1."]);
  const result=await runAgentTurn({store,userText:"/compare "+ref,client});
  const view=reviewPresentation(store,result.run)!.views[0];
  assert.equal(view.path,result.run.comparison?.frame?.path);
  assert.match(view.reason,/Studio overview/);
  assert.equal(view.alignment?.landmarks?.[0].source,"Linked");
  assert.equal(result.run.toolCalls.length,0);
  assert.equal(client.seen.length,1);
  assert.equal(store.getRun(result.runId)!.presentation!.views[0].alignment?.landmarks,undefined);
  changeMarks(store,world,{ref,id,action:"save",label:"Replacement"});
  assert.throws(()=>alignmentFeedback(store,{ref,snapshot,gestures:[],runId:result.runId,index:0,letter:"A"}));
});

test("six disputed pairs and a new pair travel together, without promoting old matches or touching the scene",async()=>{
  const {alignmentFeedback,reviewPresentation}=await import("../src/agent/alignment.ts");
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const snapshot=store.snapshotId(),w=store.loadCurrentWorld();
  const ids=Array.from("ABCDEF",letter=>changeMarks(store,w,{ref,action:"save",label:"Original "+letter,
    shape:"point",points:[[5,letter.charCodeAt(0)]],intent:"layout"})[0]);
  const book=store.loadAnnotations();
  const offer={viewId:"comparison",ref,title:"Initial",reason:"Match?",landmarks:ids.map(mark=>({mark,instanceId:"chair#1"}))};
  const source=await runAgentTurn({store,userText:"/compare "+ref,client:new ScriptedClient([
    {name:"present_alignment",args:offer},"Review."])});
  const reference={shape:"polygon",points:[[100,100],[320,340],[130,420]]};
  const scene={kind:"instances",instanceIds:["chair#1"],boundsMetres:{min:[999,0,0]}};
  const corrections=[{letter:"A",reference,scene,concept:"Entrance",note:"Look across the terrace."},
    ...Array.from("BCDEF",letter=>({letter,verdict:"wrong"})),
    {letter:"G",newPair:true,reference:{shape:"point",points:[[40,550]]},concept:"Missing tree",verdict:"missing"}];
  const input={ref,snapshot,version:book.version,runId:source.runId,index:0,letter:"B",gestures:[],corrections};
  const feedback=alignmentFeedback(store,input);
  assert.equal(feedback.pairs?.length,6);
  assert.equal(feedback.corrections?.length,7);
  assert(!JSON.stringify(feedback).includes("999"));
  for(const invalid of [
    {version:book.version-1},{corrections:[...corrections,corrections[0]]},{corrections:[{letter:"A",newPair:true,note:"fake"}]},
    {corrections:[{letter:"A",scene:{...scene,instanceIds:["ghost"]}}]},
    {corrections:[{letter:"G",note:"not in the original"}]},{corrections:[{letter:"B",reference:{shape:"point",points:[[1,1001]]}}]},
    {corrections:[{letter:"B",scene:{kind:"line",pins:[]}}]},{corrections:[{letter:"A",note:""}]},
  ])assert.throws(()=>alignmentFeedback(store,{...input,...invalid}));
  const client=new ScriptedClient([
    {name:"edit_scene",args:{ops:[{op:"remove",id:"chair#1"}]}},
    {name:"present_alignment",args:{...offer,landmarks:[{pair:"A",note:"Shown as corrected."}]}},
    "Revised."
  ]);
  const run=await runAgentTurn({store,userText:"/compare "+ref,alignment:feedback,client});
  assert.deepEqual(run.run.toolCalls.map(t=>!!t.error),[true,false]);
  assert.match(firstUserText(client.seen[0]),/Missing tree/);
  assert.match(firstUserText(client.seen[0]),/Look across the terrace/);
  assert(run.run.modelCalls?.every(c=>c.images===2));
  assert.deepEqual(run.run.presentation!.views[0].alignment!.landmarks![0].drawing?.reference,reference);
  assert.deepEqual(store.loadChat().messages.at(-2)?.alignment,JSON.parse(JSON.stringify(feedback)));
  const fallback=await runAgentTurn({store,userText:"/compare "+ref,alignment:feedback,client:new ScriptedClient(["Check mark-1."])});
  const retained=reviewPresentation(store,fallback.run)?.views[0].alignment?.landmarks!;
  assert.deepEqual(retained.map(l=>l.letter),[..."ABCDEFG"]);
  assert.deepEqual(retained[0].drawing?.reference,reference);
  assert(retained.slice(1).every(l=>!l.bounds));
  assert.deepEqual(store.loadAnnotations(),book);
  assert.equal(store.snapshotId(),snapshot);
  const standalone={ref,snapshot,gestures:[],corrections:[{letter:"A",newPair:true,concept:"A new bench"}]};
  assert.equal(alignmentFeedback(store,standalone).corrections?.[0].concept,"A new bench");
  assert.throws(()=>alignmentFeedback(store,{...standalone,corrections:[{letter:"A",concept:"Unknown"}]}));
});

test("correction letters survive reordered replies, alternative targets, omissions and another review",async()=>{
  const {alignmentFeedback,alignmentOffer,alignmentContext,reviewEvidence}=await import("../src/agent/alignment.ts");
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const snapshot=store.snapshotId(),world=store.loadCurrentWorld();
  const ids=["Court","Garden","Alias"].map(label=>changeMarks(store,world,{ref,action:"save",label,
    shape:"box",points:[[5,25],[150,250]],intent:"layout"})[0]);
  const book=store.loadAnnotations(),seen=new Set([ref]);
  const source={ref,title:"First",reason:"Check the labels",viewId:"comparison",
    landmarks:ids.slice(0,2).map(mark=>({mark,instanceId:"chair#1"}))};
  const run=await runAgentTurn({store,userText:"/compare "+ref,client:new ScriptedClient([
    {name:"present_alignment",args:source},"Check."])});
  const reference={shape:"line",points:[[23,213],[34,290]]};
  const scene={kind:"instances",instanceIds:["chair#1"]};
  const corrections=[{letter:"A",reference,scene,note:"The court is only part of the block."},
    {letter:"B",note:"Only the north half."},{letter:"E",newPair:true,reference,concept:"Gate"}];
  const feedback=alignmentFeedback(store,{ref,snapshot,version:book.version,runId:run.runId,index:0,gestures:[],corrections});
  assert.deepEqual(reviewEvidence(book,feedback).marks.map(m=>m.id),ids.slice(2));
  const context=alignmentContext(feedback,snapshot,book.marks);
  assert(!context.includes(ids[0]) && !context.includes(ids[1]));
  assert.match(context,/Only the north half/);
  const target=[1,2,3];
  const args={...source,landmarks:[{pair:"B",instanceId:"chair#1",note:"Only a panel."},
    {pair:"A",mark:ids[1],worldMetres:target,next:"Check the entrance."},{mark:ids[2],instanceId:"chair#1"}]};
  const client=new ScriptedClient([{name:"present_alignment",args},"Recheck the entrance."]);
  const reviewed=await runAgentTurn({store,userText:"/compare "+ref,alignment:feedback,client});
  assert.match(reviewed.run.toolCalls[0].resultText!,/B scene unresolved/);
  assert.match(firstUserText(client.seen[0]),/priorCoveredPct/);
  const view=reviewed.run.presentation!.views[0].alignment!;
  assert.deepEqual(view.landmarks!.map(l=>l.letter),["A","B","E"]);
  const [a,b,e]=view.landmarks!;
  assert.deepEqual(a.drawing?.reference,reference);
  assert.deepEqual(a.drawing?.scene?.instanceIds,scene.instanceIds);
  assert.equal(a.mark,undefined);
  assert.deepEqual(a.alternative?.target.worldMetres,target);
  assert.equal(a.next,"Check the entrance.");
  assert.equal(b.bounds,undefined);
  assert.equal(e.drawing?.concept,"Gate");
  assert.equal(e.bounds,undefined);
  const follow={ref,snapshot,gestures:[],runId:reviewed.runId,index:0,version:book.version,letter:"E"};
  assert.deepEqual(alignmentFeedback(store,follow,true).corrections,feedback.corrections);
  assert.equal(alignmentFeedback(store,follow).invitation?.landmark?.letter,"E");
  const again=alignmentFeedback(store,{...follow,corrections:[{letter:"E",note:"Gate location?"},{letter:"C",newPair:true,note:"Path"}]});
  const againView=alignmentOffer({ref,landmarks:[{pair:"A",worldMetres:[3,2,1]}]},store,seen,world,again);
  assert.deepEqual(againView.landmarks!.map(l=>l.letter),["A","B","C","E"]);
  assert.deepEqual(againView.landmarks![0].drawing?.reference,reference);
  assert.deepEqual(againView.landmarks![0].drawing?.scene,a.drawing?.scene);
  const {min,max}=a.bounds!;
  const half=[min[0],min[1],max[0],(min[1]+max[1])/2];
  const subset=(sceneXY:number[])=>alignmentOffer({ref,landmarks:[{pair:"B",instanceId:"chair#1",sceneXY}]},store,seen,world,feedback);
  assert.equal(subset(half).landmarks![1].bounds?.max[1],half[3]);
  assert.throws(()=>subset([-100,-100,100,100]),/bounds/);
  assert.throws(()=>subset([1,1,1,1]),/bounds/);
  changeMarks(store,world,{ref,id:ids[2],action:"save",label:"Revision"});
  assert.throws(()=>alignmentFeedback(store,follow,true),/changed/);
});

test("geographic audit reuses project map and scratch geometry while blocking new downloads, writes and editing",async()=>{
  const {importMap}=await import("../src/agent/maps.ts");
  const store=tempStore();
  await setupAcceptedCube(store,"hall");
  const snapshot=store.snapshotId();
  const map=importMap(store,Buffer.from(JSON.stringify({elements:[{
    type:"way",id:9,tags:{building:"yes",name:"Hall"},
    geometry:[[0,0],[.00001,0],[.00001,.00001],[0,.00001],[0,0]].map(([lon,lat])=>({lon,lat}))
  }]}))).id;
  const anchors=[{mapXY:[0,0],sceneXY:[.5,.5]},{mapXY:[20,10],sceneXY:[20.5,10.5]}];
  const client=new ScriptedClient([
    {name:"load_map",args:{bbox:[0,0,.001,.001]}},
    {name:"align_map",args:{map,anchors,save:true}},
    {name:"edit_scene",args:{ops:[{op:"remove",id:"hall#1"}]}},
    {name:"calculate",args:{code:"return 1;",saveAs:"unexpected"}},
    {name:"query_map",args:{map,find:"hall"}},
    {name:"align_map",args:{map,anchors}},
    {name:"calculate",args:{code:'return scene.map("'+map+'",{id:"way/9",geometry:true}).rows[0].scenePaths[0].length;'}},
    {name:"compare_map",args:{map,pairs:[{id:"way/9",instanceIds:["hall#1"]}]}},
    {name:"procedures",args:{action:"api",topic:"map"}},
    {name:"procedures",args:{action:"watch",id:"bad@1"}},
    {name:"procedures",args:{action:"list"}},
    {name:"procedures",args:{action:"api",topic:"call"}},
    {name:"calculate",args:{code:"return 1;",uses:["bad@1"]}},
    "Verify the fit independently."
  ]);
  const result=await runAgentTurn({store,userText:"/map-audit "+map,webEnabled:true,client});
  assert.deepEqual(result.run.toolCalls.map(t=>!!t.error),[true,true,true,true,false,false,false,false,false,true,true,true,true]);
  assert.match(result.run.toolCalls[6].resultText!,/"value":5/);
  assert.match(result.run.toolCalls[7].resultText!,/silhouette/);
  assert.match(result.run.toolCalls[8].resultText!,/scenePaths/);
  for(const i of [9,10])assert.match(result.run.toolCalls[i].error!,/Only calculation help/);
  assert.match(result.run.toolCalls[11].error!,/Choose a method/);
  assert.match(result.run.toolCalls[12].error!,/scratch value/);
  assert(client.toolNamesSeen[0].includes("procedures"));
  assert(!client.toolNamesSeen[0].includes("apply_batch"));
  assert.match(firstUserText(client.seen[0]),new RegExp(map));
  assert.equal(store.loadChat().messages.at(-1)?.mapPreview?.id,map);
  assert(!client.toolNamesSeen[0].includes("load_map"));
  assert.equal(store.maps()[0].frame,undefined);
  assert.equal(store.snapshotId(),snapshot);
  assert.equal(store.procedures().length,0);
  const follow=new ScriptedClient([{name:"query_map",args:{map,audit:true}},
    {name:"align_map",args:{map,reusePreview:true,save:true}},
    {name:"align_map",args:{map,anchors:[...anchors,{mapXY:[1,1],sceneXY:[1.5,2.5],check:true}]}},
    {name:"align_map",args:{map,anchors}},"Saved."]);
  await runAgentTurn({store,userText:"Save that fit.",client:follow,webEnabled:false});
  assert.match(firstUserText(follow.seen[0]),/reusePreview:true/);
  assert.match(JSON.stringify(follow.seen[1]),/Verify the fit independently/);
  assert.match(JSON.stringify(follow.seen[3]),/previousCheckErrorsM.*?1/);
  assert.deepEqual(store.maps()[0].frame,store.loadChat().messages.at(-3)?.mapPreview?.frame);
  const savedCheck=new ScriptedClient([{name:"compare_map",args:{map,pairs:[{id:"way/9",instanceIds:["hall#1"]}]}},
    "Compared using saved alignment."]);
  await runAgentTurn({store,userText:"/map-audit "+map,webEnabled:false,client:savedCheck});
  assert.equal(store.loadChat().messages.at(-1)?.mapPreview?.snapshot,snapshot);
  assert.equal(store.snapshotId(),snapshot);
  assert.equal(result.proposalId,undefined);
});

test("large reconstruction and fine-grained planning route separately from local edits",()=>{
  assert.equal(planningReason("Propose a plan to rebuild the cathedral. State what is inferred.",3),"explicit");
  assert.equal(planningReason("Plan the front first. Explain why the two towers differ.",0),"explicit");
  assert.equal(planningReason("How can I create a plan for the cathedral?",3),undefined);
  assert.equal(planningReason("Propose a plan. Actually, skip planning.",0),undefined);
  assert.equal(planningReason("Re-engineer the cathedral",0),"reconstruction");
  assert.equal(planningReason("Rebuild the wings, facades and domes of this building",0),"reconstruction");
  assert.equal(planningReason("Please investigate and propose plan to fix the two wings.",0),"explicit");
  assert.equal(planningReason("Please further sub-task this area by area",0),"explicit");
  assert.equal(planningReason("Rebuild a door on the cathedral",0),undefined);
  assert.equal(planningReason("Please create a plan view of the cathedral",0),undefined);
  assert.equal(planningReason("No planning. Rebuild the whole castle",0),undefined);
});

test("an unedited step can spend its final reserve on a split, keeping approval and geometry intact",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const client=new ScriptedClient([{name:"query_scene",args:{}},splitChoir]);
  const result=await runAgentTurn({store,client,userText:plan.request.text,
    planStep:{planId:plan.id,index:0},budgets:{maxToolCalls:1}});
  assert.equal(result.error,undefined);
  assert.deepEqual(client.toolNamesSeen[1],["finish_step","save_artifact","refine_step"]);
  assert.match(JSON.stringify(client.seen[1].at(-1)),/refine_step alone now/);
  assert.equal(result.refinement?.children.length,2);
  assert.equal(store.listProposals().length,0);
});

test("a survey can checkpoint on its last call and report without a proposal, including on split leaves",async()=>{
  for(const leaf of [false,true]) {
    const store=tempStore(),plan=workPlan(store);
    if(leaf)plan.subtasks[0].parentId="original";
    store.savePlan(plan);
    const rows={assemblies:{details:"a".repeat(4520)},issues:"z".repeat(4500)};
    const client=new ScriptedClient([
      {name:"query_scene",args:{}},
      {name:"save_artifact",args:leaf?{id:"survey",summary:"Check seams",rows}:{key:"survey",value:rows}},
      "Survey saved. Check seams."
    ]);
    const result=await runAgentTurn({store,client,userText:plan.request.text,
      planStep:{planId:plan.id,index:0},budgets:{maxToolCalls:1}});
    assert.equal(result.error,undefined);
    assert.equal(result.answer,"Survey saved. Check seams.");
    assert.deepEqual(client.toolNamesSeen[1],leaf?["finish_step","save_artifact"]:["finish_step","save_artifact","refine_step"]);
    assert.deepEqual(client.toolNamesSeen[2],[]);
    assert.deepEqual(result.run.toolBudget,{limit:1,used:1,reserveUsed:true});
    assert.deepEqual(store.planArtifacts(plan.id)[0].rows,rows);
    assert.equal(store.listProposals().length,0);
    const reader=new ScriptedClient([{name:"read_artifact",args:{id:"survey"}},
      {name:"read_artifact",args:{id:"survey",offset:1}},"Checked."]);
    const next=await runAgentTurn({store,client:reader,userText:plan.request.text,planStep:{planId:plan.id,index:1}});
    const [page1,page2]=next.run.toolCalls.map(t=>JSON.parse(t.resultText!));
    assert.equal(page1.nextOffset,1);
    assert.deepEqual({...page1.rows,...page2.rows},rows);
  }
});

test("a failed final checkpoint reports the validation error, with no free extra calls or proposal",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const client=new ScriptedClient([{name:"query_scene",args:{}},
    {name:"save_artifact",args:{key:"bad",value:{row:"界".repeat(2000)}}}]);
  const result=await runAgentTurn({store,client,userText:plan.request.text,
    planStep:{planId:plan.id,index:0},budgets:{maxToolCalls:1}});
  assert.match(result.error!,/5 KB/);
  assert.doesNotMatch(result.error!,/without a submission/);
  assert.equal(store.planArtifacts(plan.id).length,0);
  assert.equal(client.seen.length,2);
});

test("retry recovers only the same step's blocked JSON as unverified, paged evidence",async()=>{
  const store=tempStore(),plan=workPlan(store),prior=newId("run");
  const blocked={key:"survey",value:{roof:{heightM:21},seams:["check"]}};
  store.saveRun({id:prior,createdAt:"now",finishedAt:"now",model:"test",backend:"test",
    request:{text:"Survey",referenceIds:[],planId:plan.id,subtaskId:"audit"},planId:plan.id,
    status:"error",steps:19,toolCalls:[{index:65,name:"save_artifact",ms:0,
      arguments:JSON.stringify(blocked),error:"Error: tool call budget reached (64)."}]});
  const task=(index:number,client:ScriptedClient)=>runAgentTurn({store,client,userText:plan.request.text,
    planStep:{planId:plan.id,index}});
  plan.steps[1].previousRuns=[prior];
  store.savePlan(plan);
  await task(1,new ScriptedClient(["No notes."]));
  assert.equal(store.planArtifacts(plan.id).length,0);
  plan.steps[0].previousRuns=[prior];
  store.savePlan(plan);
  const retry=new ScriptedClient([{name:"read_artifact",args:{id:"survey",keys:["roof"]}},
    {name:"calculate",args:{input:"survey",code:"return rows.roof.heightM;"}},"Reviewing recovered notes."]);
  const result=await task(0,retry);
  assert.match(firstUserText(retry.seen[0]),/Recovered notes/);
  const page=JSON.parse(result.run.toolCalls[0].resultText!);
  assert.equal(page.recoveredFrom,prior);
  assert.equal(page.stale,true);
  assert.deepEqual(page.rows,{roof:blocked.value.roof});
  assert.match(result.run.toolCalls[1].error!,/stale/);
  await task(0,new ScriptedClient(["Checked."]));
  assert.equal(store.planArtifacts(plan.id).length,1);
  assert.deepEqual(store.planArtifacts(plan.id)[0].rows,blocked.value);
  assert.equal(store.getRun(prior)?.status,"error");
  assert.equal(store.listProposals().length,0);
});

test("retry highlights this step's existing notes even if the draft predates checkpointing",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const old=await runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index:0},
    client:new ScriptedClient([{name:"save_artifact",args:{id:"joint",summary:"Check the joint",rows:{tray:{mm:132}}}}])});
  assert.ok(old.error);
  assert.equal(store.loadStepDraft(plan.id),null);
  const [joint]=store.planArtifacts(plan.id);
  store.savePlanArtifacts(plan.id,[joint,...Array.from({length:6},(_,i)=>({...joint,id:"other"+i,step:"choir"}))]);
  plan.steps[0].previousRuns=[old.runId];
  store.savePlan(plan);
  const client=new ScriptedClient(["Read only."]);
  await runAgentTurn({store,userText:plan.request.text,client,planStep:{planId:plan.id,index:0}});
  const prompt=firstUserText(client.seen[0]);
  assert.match(prompt,/Saved by earlier attempts at this step: joint/);
  assert.match(prompt,/"keys":"tray"/);
  assert.doesNotMatch(prompt,/PRIVATE DRAFT RESTORED|"id":"other0"/);
});

test("photo observations retain historical anchors and only inspected, qualified perspective estimates",async()=>{
  const {photoIndex,photoEvidence}=await import("../src/agent/photos.ts");
  const store=tempStore(),ref=markImage(store);
  await setupAcceptedCube(store,"chair");
  const snapshot=store.snapshotId();
  const client=new ScriptedClient(["Noted."]);
  await runAgentTurn({store,client,referenceIds:[ref],userText:"This was taken during daytime sitting on chair#1."});
  assert.match(JSON.stringify(client.seen[0]),/roughEyeGuessM/);
  const match={ref,photoMatch:true,title:"Doorway",reason:"The floor edge lines up.",uncertainty:"Unknown lens."};
  const angle=new ScriptedClient([
    {name:"present_alignment",args:{...match,viewId:"comparison"}},
    {name:"render_view",args:{of:"base",eye:[.5,2,.8],target:[.5,.5,.05],fov:55}},
    {name:"present_alignment",args:{...match,viewId:"view-2",uncertainty:undefined}},
    {name:"present_alignment",args:{...match,viewId:"view-2"}},"An estimate."
  ]);
  const result=await runAgentTurn({store,client:angle,userText:"/compare "+ref});
  assert.deepEqual(result.run.toolCalls.map(t=>!!t.error),[true,false,true,false]);
  assert.match(JSON.stringify(angle.seen[0]),/sitting on chair#1/);
  const current=()=>photoEvidence(photoIndex(ProjectStore.open(store.root).loadChat().messages).get(ref),store.snapshotId());
  assert.equal(current()?.ashEstimate?.needsRecheck,false);
  assert.deepEqual(current()?.ashEstimate?.camera.eyeMetres,[.5,2,.8]);
  assert.equal(store.snapshotId(),snapshot);
  assert.equal(store.loadAnnotations().marks.length,0);
  const w=store.loadCurrentWorld();
  w.instances[0].origin[0]+=3000;
  store.addRevision(w,{reason:"Move chair"});
  assert.deepEqual(current()?.observation?.anchor?.pointM,[.5,.5,0]);
  assert.equal(current()?.ashEstimate?.needsRecheck,true);
  const check=new ScriptedClient([{name:"read_reference",args:{id:ref,marksOnly:true}},"Done."]);
  const read=await runAgentTurn({store,client:check,userText:"Check the lamp."});
  assert.doesNotMatch(JSON.stringify(check.seen[0]),/PHOTO OBSERVATIONS/);
  assert.deepEqual(JSON.parse(read.run.toolCalls[0].resultText!).photo.roughGuess.eye,[.5,.5,1.2]);
  const fix=new ScriptedClient(["Understood."]);
  await runAgentTurn({store,client:fix,userText:ref+" was actually taken standing behind chair#1."});
  assert.doesNotMatch(JSON.stringify(fix.seen[0]),/roughEyeGuessM/);
  assert.equal(current()?.observation?.posture,"standing");
  assert.equal(current()?.ashEstimate,undefined);
  assert.equal(current()?.roughGuess,undefined);
});

test("Ash fits a portrait lens from a delivered perspective and presents at the photo aspect",async()=>{
  const store=tempStore();
  const ref=store.addReference({bytes:encodePng(makeImage(9,16,0xffcccccc)),mime:"image/png",kind:"upload"}).id;
  await setupAcceptedCube(store,"chair");
  const render={of:"base",eye:[.5,2,.05],yaw:0,pitch:0,photoRef:ref,focalMm:35};
  const anchors=[{at:[300,500],worldMetres:[.05,0,.05]},{at:[700,500],worldMetres:[.95,0,.05]},
    {at:[500,500],worldMetres:[.5,0,.05],check:true}];
  const result=await runAgentTurn({store,userText:"Compare my chair",referenceIds:[ref],client:new ScriptedClient([
    {name:"render_view",args:{...render,fov:50}},
    {name:"render_view",args:render},
    {name:"compare_reference",args:{ref,lens:{viewId:"view-1",anchors}}},
    {name:"present_alignment",args:{ref,viewId:"view-1",title:"Test",reason:"The back lines up.",photoMatch:true,uncertainty:"Lens uncertain."}},
    "Inspect the chair."
  ])});
  const calls=result.run.toolCalls;
  assert.deepEqual(calls.map(c=>!!c.error),[true,false,false,false]);
  assert.match(calls[0].error!,/focalMm/);
  const meta=JSON.parse(calls[1].resultText!);
  assert.deepEqual([meta.width,meta.height,meta.focalMm],[270,480,35]);
  const fit=JSON.parse(calls[2].resultText!);
  assert.equal(fit.verticalFov,90);
  assert.equal(fit.points[2].first.id,"chair#1");
  assert.equal(result.run.presentation?.views[0].camera.width,270);
});

test("a step can hand off a method before it repeats, then test and reuse a parameterized version",async()=>{
  const store=tempStore(), plan=workPlan(store);
  const step=(index:number,client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index},client});
  const code="const scratchSpan=scene.measure([0,0,0],[3,4,0]); return scratchSpan.distance;";
  const audit=await step(0,new ScriptedClient([
    {name:"calculate",args:{code,summary:"Measure corner diagonals in m. Replace fixed endpoints."}},
    {name:"calculate",args:{code:"throw Error('failed')",summary:"ignore broken example"}},
    "Surveyed."
  ]));
  assert.equal(store.procedures().length,0);
  plan.steps[0]={status:"done",runId:audit.runId};
  store.savePlan(plan);
  const client=new ScriptedClient([
    {name:"procedures",args:{action:"read",id:"repeat:1"}},
    {name:"calculate",args:{use:"repeat:1"}},
    {name:"calculate",args:{code:"return scene.measure(params.a,params.b).distance;",params:{a:[0,0,0],b:[3,4,0]},
      saveAs:"diagonal",summary:"Distance in metres between two world points a and b"}},
    {name:"calculate",args:{use:"diagonal@1",params:{a:[0,0,0],b:[5,12,0]}}},
    "Checked."
  ]);
  const build=await step(1,client);
  const context=firstUserText(client.seen[0]);
  assert.match(context,/Measure corner diagonals.*repeat:1/);
  assert.doesNotMatch(context,/scratchSpan|ignore broken example/);
  assert.equal(build.run.sceneContext?.calculationLead,"repeat:1");
  const calls=build.run.toolCalls;
  assert.equal(JSON.parse(calls[0].resultText!).text,code);
  assert.match(calls[1].error!,/Unknown procedure/);
  assert.equal(JSON.parse(calls[2].resultText!).value,5);
  assert.equal(JSON.parse(calls[3].resultText!).value,13);
  plan.steps[1]={status:"done",runId:build.runId};
  store.savePlan(plan);
  const verify=new ScriptedClient([
    {name:"procedures",args:{action:"read",id:"repeat:1"}},
    {name:"calculate",args:{use:"diagonal@1",params:{a:[0,0,0],b:[8,15,0]}}},"Done."
  ]);
  const check=await step(2,verify);
  assert.match(firstUserText(verify.seen[0]),/diagonal@1.*"paramKeys":\["a","b"\]/);
  assert.doesNotMatch(firstUserText(verify.seen[0]),/scratchSpan|Measure corner diagonals/);
  assert.ok(check.run.toolCalls[0].error);
  assert.equal(JSON.parse(check.run.toolCalls[1].resultText!).value,17);
  const outside=new ScriptedClient(["Done."]);
  await runAgentTurn({store,userText:"What is here?",client:outside});
  assert.doesNotMatch(firstUserText(outside.seen[0]),/scratchSpan|diagonal@1|Measure corner diagonals/);
});

test("a recurring method appears before coding, with distinct same-plan examples only on request",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const step=(index:number,client:ScriptedClient)=>runAgentTurn({store,userText:plan.request.text,planStep:{planId:plan.id,index},client});
  const scan=(x:number)=>({name:"calculate",args:{code:`const probesFromEarlier=[];
    for (let i=0;i<16;i++){
      const ray=scene.probe([${x},i/20,2],[0,0,-1],3);
      if(ray.hit)probesFromEarlier.push([i,ray.position[2],ray.objectId]);
    }
    return probesFromEarlier;`}});
  const first=await step(0,new ScriptedClient([scan(.2),scan(.3),"Measured."]));
  assert.equal(first.run.status,"ok");
  plan.steps[0]={status:"done",runId:first.runId};
  store.savePlan(plan);
  const second=await step(1,new ScriptedClient([scan(.4),"Verified."]));
  assert.equal(second.run.sceneContext?.calculationLead,undefined);
  assert.equal(JSON.parse(second.run.toolCalls[0].resultText!).reuseHint.turns,2);
  plan.steps[1]={status:"done",runId:second.runId};
  store.savePlan(plan);
  const client=new ScriptedClient([
    {name:"procedures",args:{action:"list",topic:"probe"}},
    {name:"procedures",args:{action:"read",id:"repeat:1"}},
    {name:"procedures",args:{action:"list",topic:"invalid"}},
    "Checked."
  ]);
  const third=await step(2,client);
  const context=firstUserText(client.seen[0]);
  assert.match(context,/probe in 3 programs across 2 turns/);
  assert.doesNotMatch(context,/probesFromEarlier|repeat:1/);
  assert.equal(third.run.sceneContext?.calculationLead,"probe");
  const calls=third.run.toolCalls;
  assert.equal(JSON.parse(calls[0].resultText!).examples.length,1);
  assert.doesNotMatch(calls[0].resultText!,/probesFromEarlier/);
  assert.equal(JSON.parse(calls[1].resultText!).text,scan(.4).args.code);
  assert.match(calls[2].error!,/scene query/);
  assert.equal(store.procedures().length,0);
  const other=new ScriptedClient([{name:"procedures",args:{action:"list",topic:"probe"}},"Checked."]);
  const outside=await runAgentTurn({store,userText:"What can I measure?",client:other});
  assert.deepEqual(JSON.parse(outside.run.toolCalls[0].resultText!).examples,[]);
});

test("the revision index follows replacement at the same number without caching world data",()=>{
  const store=tempStore(),world=store.loadCurrentWorld();
  store.addRevision(world,{reason:"first"});
  const reader=ProjectStore.readOnly(store.root);
  const old=reader.listRevisions()[1];
  assert(!("world" in old));
  old.reason="tampered";
  assert.equal(reader.listRevisions()[1].reason,"first");
  store.undo();
  store.addRevision(world,{reason:"other"});
  const changed=reader.listRevisions()[1];
  assert.equal(changed.reason,"other");
  assert.notEqual(changed.snapshotId,old.snapshotId);
  assert.equal(changed.snapshotId,store.snapshotId());
});

test("suggestions are inactive, editable and dismissible, and a stale replacement cannot overwrite a player edit",()=>{
  const store=tempStore(),world=store.loadCurrentWorld();
  const source={role:"user" as const,id:"original",createdAt:"now",text:"Keep the light warm. Keep the light cool."};
  const propose=(text:string,id?:string)=>changeBrief(store,world,{action:"save",scope:"project",text,id},source)!;
  const first=propose("Keep the light warm.");
  assert.equal(store.loadBrief().entries.length,0);
  changeBrief(store,world,{action:"save",suggestionId:first.id,text:"Use warm light at night."});
  const edited=store.loadBrief().entries[0];
  assert.equal(edited.source,undefined);
  assert.equal(edited.text,"Use warm light at night.");
  const second=propose("Keep the light cool.",edited.id);
  changeBrief(store,world,{action:"save",id:edited.id,text:"Use candlelight."});
  assert.throws(()=>changeBrief(store,world,{action:"save",suggestionId:second.id}),/original instruction changed/);
  changeBrief(store,world,{action:"dismiss",suggestionId:second.id});
  assert.throws(()=>changeBrief(store,world,{action:"save",suggestionId:second.id}),/Unknown instruction suggestion/);
  assert.equal(store.loadBrief().entries[0].text,"Use candlelight.");
  changeBrief(store,world,{action:"undo"});
  assert.deepEqual(store.loadBrief().entries,[edited]);
  assert.deepEqual(store.loadBrief().suggestions,[]);
});

test("Ash can render and present a bottom-up view",async()=>{
  const store=tempStore();
  await setupAcceptedCube(store);
  const client=new ScriptedClient([
    {name:"render_view",args:{of:"base",view:"bottom"}},
    {name:"present_view",args:{viewId:"view-1",title:"Below",reason:"Check the underside."}},
    "Here is the underside."
  ]);
  const {run}=await runAgentTurn({store,client,userText:"Show the underside."});
  assert.equal(run.error,undefined);
  assert.deepEqual(run.toolCalls.map(t=>t.error),[undefined,undefined]);
  const camera=run.presentation?.views[0].camera;
  assert.ok(camera && camera.projection!=="perspective");
  assert.equal(camera.elevation,-90);
});

test("offline and managed sessions cannot invoke unadvertised research even by name",async()=>{
  for(const settings of [{webEnabled:false},{codingWorkspace:"hybrid" as const},{codingWorkspace:"hybrid" as const,webEnabled:true,nativeTools:true}]) {
    const store=tempStore();
    const calls=[
      {name:"web_search",args:{query:"museum"}},
      {name:"web_fetch",args:{url:"https://example.com/"}},
      {name:"add_reference",args:{url:"https://example.invalid/photo.png"}},
      {name:"load_map",args:{bbox:[0,0,.001,.001]}},
    ];
    const client=Object.assign(new ScriptedClient([...calls,"No web."]),{nativeTools:settings.nativeTools});
    const result=await runAgentTurn({store,userText:"Find the map",client,...settings});
    assert.equal(result.error,undefined);
    assert.ok(client.toolNamesSeen[0].includes("query_map"));
    assert.deepEqual(client.toolNamesSeen[0].filter(n=>calls.some(c=>c.name===n)),[]);
    assert.equal(result.run.toolCalls.length,4);
    for(const c of result.run.toolCalls)assert.match(c.error!,/disabled/);
    assert.deepEqual(client.searchCalls,[]);
    assert.deepEqual(client.fetchCalls,[]);
    assert.deepEqual(store.listReferences(),[]);
    assert.deepEqual(store.maps(),[]);
  }
});

test("reopening a survey retires old artifact results even against unchanged geometry",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const prior=await runAgentTurn({store,planStep:{planId:plan.id,index:0},userText:"Audit",client:new ScriptedClient([
    {name:"save_artifact",args:{id:"old",summary:"OBSOLETE_SURVEY",rows:{missing:true}}},
    {name:"finish_step",args:{status:"done",summary:"Old report"}}
  ])});
  plan.reopenedRuns=[prior.runId];
  plan.steps[0]={status:"running",previousRuns:[prior.runId]};
  store.savePlan(plan);
  const client=new ScriptedClient([{name:"read_artifact",args:{id:"old"}},
    {name:"finish_step",args:{status:"blocked",summary:"Need map"}}]);
  const result=await runAgentTurn({store,planStep:{planId:plan.id,index:0},userText:"Audit",client});
  assert.equal(result.run.stepOutcome?.status,"blocked");
  assert.doesNotMatch(JSON.stringify(client.seen[0]),/OBSOLETE_SURVEY/);
  const entry=JSON.parse(result.run.toolCalls[0].resultText!);
  assert.equal(entry.stale,true);
  assert.match(entry.reason,/reopened/);
});

test("finishing a step cannot swallow an unsubmitted edit",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const client=new ScriptedClient([
    {name:"run_script",args:{name:"box",code:'const s=stack();s.box([0,0,0],[1,1,1],"#00f");return s;'}},
    {name:"finish_step",args:{status:"done",summary:"All done"}},
    {name:"finish_step",args:{status:"blocked",summary:"Need evidence"}},
    "Done."
  ]);
  const result=await runAgentTurn({store,userText:"Build",planStep:{planId:plan.id,index:0,requireOutcome:true},client});
  assert.equal(result.run.stepOutcome,undefined);
  assert.match(result.error!,/unfinished edits/);
  assert.ok(store.loadStepDraft(plan.id));
  for(const c of result.run.toolCalls.slice(1))assert.match(c.error!,/without edits/);
});

test("Studio can still declare a blocker after spending the last reserved call saving survey evidence",async()=>{
  const store=tempStore(),plan=workPlan(store);
  const client=new ScriptedClient([
    {name:"query_scene",args:{}},
    {name:"save_artifact",args:{id:"survey",summary:"Record gaps",rows:{missing:"camera"}}},
    {name:"finish_step",args:{status:"blocked",summary:"Supply the camera position."}}
  ]);
  const result=await runAgentTurn({store,client,userText:plan.request.text,
    planStep:{planId:plan.id,index:0,requireOutcome:true},budgets:{maxToolCalls:1}});
  assert.equal(result.error,undefined);
  assert.deepEqual(client.toolNamesSeen[2],["finish_step"]);
  assert.equal(result.run.stepOutcome?.status,"blocked");
  assert.equal(store.planArtifacts(plan.id)[0].id,"survey");
});
