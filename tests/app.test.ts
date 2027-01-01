import test from "node:test";
import {stubImage} from "./image-fixture.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startAppServer } from "../src/app/server.ts";
import { addObject, placeInstance } from "../src/core/model.ts";
import { runScript } from "../src/dsl/sandbox.ts";
import { clearDay } from "../src/core/environment.ts";
import { parseColor } from "../src/core/color.ts";
import { encodePng, makeImage } from "../src/core/png.ts";
import type { AgentClient, ModelMessage, ModelReply } from "../src/agent/deepseek.ts";
import { describeSelectionForContext } from "../src/agent/selection.ts";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ash-app-test-"));
}

async function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 8000, label = "condition"): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`timed out waiting for ${label}`);
}

class ScriptedClient implements AgentClient {
  readonly model = "scripted";
  readonly backend = "scripted";
  private replies: Array<{ name: string; args: unknown } | string>;
  private index = 0;
  seen: ModelMessage[][] = [];
  constructor(replies: Array<{ name: string; args: unknown } | string>) {
    this.replies = replies;
  }
  async chat(messages: ModelMessage[], _tools: unknown[]): Promise<ModelReply> {
    this.seen.push(JSON.parse(JSON.stringify(messages)) as ModelMessage[]);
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
}

function tinyPng(color = "#3366aa"): Buffer {
  const img = makeImage(24, 16, parseColor(color));
  img.pixels[0] = parseColor("#ff0000");
  return encodePng(img);
}

test("M1 app server: upload a layout plot, run the mock agent, review, accept, render, undo/redo", async () => {
  const app = await startAppServer({ projectDir: tempDir(), port: 0, mock: true });
  try {
    const page = await fetch(app.url + "/");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
    const html = await page.text();
    assert.match(html, /Ash · M1|\/api\/chat/);

    const s0 = await (await fetch(app.url + "/api/state")).json();
    assert.equal(s0.project.currentRevision, 1);
    assert.equal(s0.world.objects.length, 0);
    assert.equal(s0.chat.length, 0);
    assert.equal(s0.activeRun, null);
    assert.equal(s0.visionCapable, true, "mock backend reports vision-capable");

    // upload a 2D layout plot image
    const planPng = tinyPng("#ddccaa");
    const upload = await fetch(app.url + "/api/upload", {
      method: "POST",
      headers: { "Content-Type": "image/png", "x-filename": encodeURIComponent("layout plot.png") },
      body: new Uint8Array(planPng),
    });
    assert.equal(upload.status, 200);
    const up = (await upload.json()) as { ok: boolean; reference: { id: string; kind: string; url: string; filename: string } };
    assert.equal(up.ok, true);
    assert.equal(up.reference.kind, "upload");
    const refImage = await fetch(app.url + up.reference.url);
    assert.equal(refImage.status, 200);
    assert.equal(refImage.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await refImage.arrayBuffer()), planPng);

    // junk upload is rejected
    const badUpload = await fetch(app.url + "/api/upload", { method: "POST", body: new Uint8Array(Buffer.from("not an image")) });
    assert.equal(badUpload.status, 400);

    // accepted render fails cleanly while nothing is placed
    const emptyRender = await fetch(app.url + "/api/render?view=accepted&w=320&h=240&yaw=45&elevation=35.264");
    assert.equal(emptyRender.status, 400);

    // chat with the layout plot attached; mock agent runs asynchronously
    const chatRes = await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Here is my apartment layout plot. Start with the 4 m × 3 m bedroom.",
        referenceIds: [up.reference.id],
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatBody = (await chatRes.json()) as { ok: boolean; runId: string };
    assert.equal(chatBody.ok, true);

    const done = await waitFor(async () => {
      const s = await (await fetch(app.url + "/api/state")).json();
      return s.activeRun === null && s.proposals.length === 1 ? s : null;
    }, 10000, "mock turn to finish");
    assert.equal(done.project.currentRevision, 1, "draft does not touch the accepted world");
    assert.equal(done.world.objects.length, 0);
    const blocked = await fetch(app.url+"/api/placement",{method:"POST",
      body:JSON.stringify({projectId:done.project.id,snapshotId:done.revision.snapshotId,action:"delete",instanceId:"x"})});
    assert.equal(blocked.status,409);
    assert.match(await blocked.text(),/proposal review/);
    assert.equal(done.chat.length, 2);
    assert.equal(done.chat[0].role, "user");
    assert.deepEqual(done.chat[0].referenceIds, [up.reference.id]);
    assert.equal(done.chat[1].role, "assistant");
    assert.ok(done.chat[1].proposalId);
    const p = done.proposals[0];
    assert.equal(p.status, "pending");
    assert.equal(p.changes.length, 4);
    assert.equal(p.changes.every((c: { status: string }) => c.status === "pending"), true);

    // preview files are served
    const after = p.changes.find((c: { kind: string; lock: { id: string } }) => c.kind === "add_object" && c.lock.id === "bedroom").previews.after;
    const pvImg = await fetch(app.url + "/" + after);
    assert.equal(pvImg.status, 200);
    assert.equal(pvImg.headers.get("content-type"), "image/png");

    // proposal-preview viewport render (auto-fit and explicit camera)
    const pv = await fetch(app.url + `/api/render?view=proposal&proposalId=${p.id}&w=400&h=300&yaw=45&elevation=35.264`);
    assert.equal(pv.status, 200);
    assert.equal(pv.headers.get("content-type"), "image/png");
    const pvMeta = JSON.parse(pv.headers.get("x-ash-meta")!);
    assert.ok(pvMeta.opaquePixels > 1000);
    assert.ok(pvMeta.scale > 0);
    const pvPng = Buffer.from(await pv.arrayBuffer());
    assert.deepEqual([...pvPng.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pvExplicit = await fetch(
      app.url + `/api/render?view=proposal&proposalId=${p.id}&w=400&h=300&yaw=45&elevation=35.264&center=2,1.5,1.2&scale=45&clip=0,1.2`,
    );
    assert.equal(pvExplicit.status, 200);
    const em = JSON.parse(pvExplicit.headers.get("x-ash-meta")!);
    assert.deepEqual(em.center, [2, 1.5, 1.2]);
    assert.equal(em.scale, 45);
    assert.deepEqual(em.clipMetres, [0, 1.2]);
    assert.ok(em.sceneKey);

    // Item previews are strict snapshots. A whole-proposal selection must not
    // silently transfer to a different snapshot with the same revision.
    assert.equal(p.reviewItems.length, 2);
    const bedItem = p.reviewItems.find((i: { affected: string[] }) => i.affected.includes("bed"));
    assert.equal(bedItem.changeIds.length, 2);
    const scope = { proposalId:p.id, reviewId:bedItem.id };
    const preview = "/api/render?view=proposal&w=400&h=300&center=2,1.5,1.2&scale=45&" + new URLSearchParams(scope);
    const singleFrame = await fetch(app.url + preview);
    const scoped = JSON.parse(singleFrame.headers.get("x-ash-meta")!);
    assert.notEqual(scoped.sceneKey, em.sceneKey);
    const diff = await fetch(app.url + preview + "&diff=1");
    assert.equal(diff.status, 200);
    assert.deepEqual(JSON.parse(diff.headers.get("x-ash-meta")!).center, scoped.center);
    assert.notDeepEqual(await diff.arrayBuffer(), await singleFrame.arrayBuffer());
    const post = (url:string, body:object) => fetch(app.url + url, { method:"POST", body:JSON.stringify(body) });
    // The first addition has an empty Before. A scoped perspective comparison
    // must use the same camera and allow picks only on the displayed item.
    const angle = "&projection=perspective&eye=2.1,1.1,2.1&yaw=8&pitch=-89&fov=62&near=0.03&far=300&w=160&h=120";
    const view = "/api/render?view=proposal&" + new URLSearchParams(scope) + angle;
    const before = await fetch(app.url + "/api/render?view=accepted" + angle);
    assert.equal(JSON.parse(before.headers.get("x-ash-meta")!).opaquePixels,0);
    const afterBed = await fetch(app.url + view);
    const diffBed = await fetch(app.url + view + "&diff=1");
    const pm = JSON.parse(diffBed.headers.get("x-ash-meta")!);
    assert.equal(pm.diff,true);
    assert.equal(pm.sceneKey,scoped.sceneKey);
    assert.deepEqual(pm.eyeMetres,[2.1,1.1,2.1]);
    assert.ok(pm.opaquePixels > 100);
    const rawDiff = await diffBed.arrayBuffer();
    assert.notDeepEqual(await afterBed.arrayBuffer(),rawDiff);
    const lighting = {sky:.7,sun:.6,azimuth:0,elevation:35,haze:.2,shadows:true,
      lamp:{instanceId:"灯",on:true,power:1}};
    const style = "&"+new URLSearchParams({lighting:JSON.stringify(lighting),quality:"edges"});
    const many = {...lighting,lamp:undefined,lamps:Array.from({length:128},(_,i)=>({...lighting.lamp,instanceId:"lamp-"+i}))};
    const bulkShot = await post(view+"&capture=1&sceneKey="+encodeURIComponent(pm.sceneKey),{lighting:many});
    assert.equal(bulkShot.status,200);
    assert.ok(bulkShot.headers.get("x-ash-meta")!.length<2000);
    const bulk = Buffer.from(await bulkShot.arrayBuffer());
    assert.deepEqual(JSON.parse(bulk.toString("utf8",49,41+bulk.readUInt32BE(33))).lighting.lamps,many.lamps);
    const litBed = await fetch(app.url+view+style);
    const styled = JSON.parse(litBed.headers.get("x-ash-meta")!);
    assert.deepEqual(styled.lighting,lighting);
    assert.equal(styled.lampActive,false);
    assert.equal(styled.quality,"edges");
    assert.deepEqual(await (await fetch(app.url+view+style+"&diff=1")).arrayBuffer(),rawDiff);
    assert.equal((await fetch(app.url+view+"&lighting=bad")).status,400);
    assert.equal((await fetch(app.url+view+"&quality=bad")).status,400);
    const pick = await post("/api/pick",{...scope,sceneKey:pm.sceneKey,camera:pm,pixel:[80,60]});
    assert.equal((await pick.json()).hit.instanceId,"bed");
    const shot = await fetch(app.url + view + "&capture=1&sceneKey=" + encodeURIComponent(pm.sceneKey));
    const data = Buffer.from(await shot.arrayBuffer());
    assert.equal(data.toString("ascii",37,41),"iTXt");
    const settings = JSON.parse(data.toString("utf8",49,41+data.readUInt32BE(33)));
    assert.equal(settings.revision,1);
    assert.equal(settings.sceneKey,pm.sceneKey);
    assert.equal(settings.fov,62);
    const raw = Buffer.from(await (await fetch(app.url + view)).arrayBuffer());
    assert.deepEqual(data.subarray(45+data.readUInt32BE(33)),raw.subarray(33));
    assert.equal((await fetch(app.url + view + "&capture=1&sceneKey=stale")).status,409);
    const seed = { kind:"instances", instanceIds:["bedroom","bed"] };
    const multi = await post("/api/select", { proposalId:p.id, sceneKey:em.sceneKey, seed });
    const marks = (await multi.json()).selection.placements;
    assert.deepEqual(marks.map((m:{id:string}) => m.id), seed.instanceIds);
    assert.notDeepEqual(marks[0].bounds, marks[1].bounds);
    assert.equal((await post("/api/select", { ...scope, sceneKey:em.sceneKey, seed })).status,409);
    assert.equal((await post("/api/select", { ...scope, sceneKey:scoped.sceneKey, seed })).status,400);
    assert.equal((await post("/api/select", { ...scope, sceneKey:scoped.sceneKey,
      seed:{kind:"instances",instanceIds:["bed"]} })).status,200);
    assert.equal((await post(`/api/proposals/${p.id}/reject-changes`, {
      ...scope, sceneKey:scoped.sceneKey, changeIds:[bedItem.id],
    })).status,409);
    assert.equal((await post(`/api/proposals/${p.id}/accept-all`, {sceneKey:scoped.sceneKey})).status,409);
    assert.equal((await fetch(app.url + preview.replace("reviewId="+bedItem.id, "reviewId=c999"))).status,409);
    assert.equal(app.store.info().currentRevision,1);

    // review: accepting a single change moves the revision; accept-all finishes
    const single = await fetch(app.url + `/api/proposals/${p.id}/changes/c1/accept`, { method: "POST" });
    assert.equal(single.status, 200);
    const sMid = await (await fetch(app.url + "/api/state")).json();
    assert.equal(sMid.project.currentRevision, 2);
    const stale = await fetch(app.url + "/api/select", {
      method: "POST", body: JSON.stringify({ proposalId: p.id, sceneKey: em.sceneKey, seed: { kind: "instances", instanceIds: ["bed"] } }),
    });
    assert.equal(stale.status, 409);
    assert.equal(sMid.world.objects.length, 1);
    assert.equal(sMid.proposals[0].status, "pending");

    const batch = await fetch(app.url + `/api/proposals/${p.id}/accept-all`, { method: "POST" });
    assert.equal(batch.status, 200);
    const bj = await batch.json();
    assert.equal(bj.ok, true);
    const sAcc = await (await fetch(app.url + "/api/state")).json();
    assert.equal(sAcc.proposals[0].status, "accepted");
    assert.equal(sAcc.world.objects.length, 2);
    assert.equal(sAcc.world.instances.length, 2);
    const bed = sAcc.world.instances.find((i: { id: string }) => i.id === "bed");
    assert.ok(bed);
    assert.ok(Math.abs(bed.centreMetres[0] - 2.1) < 1e-9);
    assert.ok(Math.abs(bed.centreMetres[1] - 1.1) < 1e-9);
    assert.ok(Math.abs(bed.centreMetres[2] - 0.15) < 1e-9);

    // accepted world renders now
    const acc = await fetch(app.url + "/api/render?view=accepted&w=400&h=300&yaw=45&elevation=35.264");
    assert.equal(acc.status, 200);
    const accMeta = JSON.parse(acc.headers.get("x-ash-meta")!);
    assert.ok(accMeta.opaquePixels > 1000);

    // undo / redo via API
    const undo = await fetch(app.url + "/api/undo", { method: "POST" });
    assert.equal((await undo.json()).ok, true);
    const sUndo = await (await fetch(app.url + "/api/state")).json();
    assert.equal(sUndo.project.currentRevision, 2);
    assert.equal(sUndo.world.instances.length, 0);
    await fetch(app.url + "/api/redo", { method: "POST" });
    const sRedo = await (await fetch(app.url + "/api/state")).json();
    assert.equal(sRedo.project.currentRevision, 3);
    assert.equal(sRedo.world.instances.length, 2);

    // static path traversal is refused
    const trav = await fetch(app.url + "/previews/..%2Fproject.json");
    assert.ok(trav.status === 404 || trav.status === 400);
  } finally {
    await app.close();
  }
});

test("M1 app server: accept-changes/reject-changes group related changes atomically", async () => {
  const app = await startAppServer({ projectDir: tempDir(), port: 0, mock: true });
  try {
    await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "build bedroom" }),
    });
    const s = await waitFor(async () => {
      const st = await (await fetch(app.url + "/api/state")).json();
      return st.activeRun === null && st.proposals.length === 1 ? st : null;
    }, 10000, "mock proposal");
    const p = s.proposals[0];
    const byKey = (kind: string, id: string) => p.changes.find((c: { kind: string; lock: { id: string } }) => c.kind === kind && c.lock.id === id);
    const bedroomIds = [byKey("add_instance", "bedroom").id, byKey("add_object", "bedroom").id];
    const acc = await fetch(app.url + `/api/proposals/${p.id}/accept-changes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changeIds: bedroomIds }),
    });
    assert.equal(acc.status, 200);
    const aj = await acc.json();
    assert.equal(aj.ok, true, aj.error);
    assert.equal(aj.revision, 2);
    const s2 = await (await fetch(app.url + "/api/state")).json();
    assert.deepEqual(s2.world.objects.map((o: { id: string }) => o.id), ["bedroom"]);
    assert.deepEqual(s2.world.instances.map((i: { id: string }) => i.id), ["bedroom"]);
    assert.equal(s2.proposals[0].status, "pending");
    // reject the remaining bed group
    const bedIds = [byKey("add_object", "bed").id, byKey("add_instance", "bed").id];
    const rej = await fetch(app.url + `/api/proposals/${p.id}/reject-changes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changeIds: bedIds }),
    });
    const rj = await rej.json();
    assert.equal(rj.ok, true);
    const s3 = await (await fetch(app.url + "/api/state")).json();
    assert.equal(s3.proposals[0].status, "partial");
    assert.equal(s3.world.instances.length, 1);
    // bad payloads are rejected
    const bad = await fetch(app.url + `/api/proposals/${p.id}/accept-changes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changeIds: "nope" }),
    });
    assert.equal(bad.status, 400);
  } finally {
    await app.close();
  }
});

test("M1 app server: selection endpoints, picking, and selection context in chat", async () => {
  const app = await startAppServer({ projectDir: tempDir(), port: 0, mock: true });
  try {
    // build + accept the mock bedroom world
    await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "build bedroom" }),
    });
    const ready = await waitFor(async () => {
      const st = await (await fetch(app.url + "/api/state")).json();
      return st.activeRun === null && st.proposals.length === 1 ? st : null;
    }, 10000, "mock proposal");
    const accepted = await fetch(app.url + `/api/proposals/${ready.proposals[0].id}/accept-all`, { method: "POST" });
    assert.equal((await accepted.json()).ok, true);

    // camera metadata as returned by the viewport renderer
    const renderRes = await fetch(app.url + "/api/render?view=accepted&w=320&h=240&yaw=45&elevation=35.264");
    assert.equal(renderRes.status, 200);
    const meta = JSON.parse(renderRes.headers.get("x-ash-meta")!);
    const camera = {
      yaw: meta.yaw,
      elevation: meta.elevation,
      centerMetres: meta.center,
      scalePxPerM: meta.scale,
      width: meta.width,
      height: meta.height,
    };

    // area selection resolved server-side
    const areaRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "area", camera, rect: [20, 20, 300, 220] }, index: 1 }),
    });
    assert.equal(areaRes.status, 200);
    const areaJson = await areaRes.json();
    assert.equal(areaJson.ok, true);
    const area = areaJson.selection;
    assert.equal(area.kind, "area");
    assert.equal(area.label, "area 1");
    assert.ok(area.hits.length >= 1);
    assert.match(area.summary, /^Area · /);
    assert.deepEqual(area.snappedParts, []);
    assert.ok(area.boundsMetres);

    // pin selection via /api/select
    const pinRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "pin", camera, pixel: [160, 120] }, index: 2 }),
    });
    assert.equal(pinRes.status, 200);
    const pinJson = await pinRes.json();
    assert.equal(pinJson.selection.kind, "pin");
    assert.equal(pinJson.selection.label, "pin 2");
    assert.ok(pinJson.selection.pin.instanceId);

    // /api/pick finds the instance under a pixel
    const pickRes = await fetch(app.url + "/api/pick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ camera, pixel: [160, 120] }),
    });
    assert.equal(pickRes.status, 200);
    const pickJson = await pickRes.json();
    assert.equal(pickJson.ok, true);
    assert.ok(pickJson.hit);
    assert.ok(["bed", "bedroom"].includes(pickJson.hit.instanceId));
    assert.deepEqual(pickJson.hit.localVoxel.length, 3);

    // instance and object selections
    const instRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "instances", instanceIds: ["bed", "bedroom"] }, index: 3 }),
    });
    const instJson = await instRes.json();
    assert.equal(instJson.selection.summary, "Instances: bed, bedroom");
    assert.ok(instJson.selection.boundsMetres);
    const objRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "object", objectIds: ["bedroom"] }, index: 4 }),
    });
    const objJson = await objRes.json();
    assert.equal(objJson.selection.summary, "Objects: bedroom");

    // invalid selections fail cleanly
    const bad = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "pin", camera, pixel: [0, 0] }, index: 1 }),
    });
    assert.equal(bad.status, 400);

    // chat carrying a selection seed: resolved, stored on the user message, model sees SELECTION GROUPS
    const proposalsBefore = ready.proposals.length;
    const chatRes = await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Move the door in area 1 toward the bed.",
        selections: [{ kind: "area", camera, rect: [20, 20, 300, 220] }],
      }),
    });
    assert.equal(chatRes.status, 200);
    const done = await waitFor(async () => {
      const st = await (await fetch(app.url + "/api/state")).json();
      return st.activeRun === null && st.chat.length >= 4 ? st : null;
    }, 10000, "selection chat turn");
    const lastUser = done.chat[done.chat.length - 2];
    const lastAssistant = done.chat[done.chat.length - 1];
    assert.equal(lastUser.role, "user");
    assert.equal(lastUser.selections.length, 1);
    assert.equal(lastUser.selections[0].label, "area 1");
    assert.equal(lastUser.selections[0].raw.kind, "area");
    assert.ok(lastUser.selections[0].hits.length >= 1);
    assert.equal(lastAssistant.role, "assistant");
    assert.match(lastAssistant.text, /I see the selected item/);
    assert.equal(done.proposals.length, proposalsBefore, "selection-only mock reply creates no proposal");
    // run record retained the resolved selection groups
    const runFiles = fs.readdirSync(path.join(app.store.root, "runs")).filter((f) => f.endsWith(".json"));
    const runs = runFiles.map((f) => JSON.parse(fs.readFileSync(path.join(app.store.root, "runs", f), "utf8")) as { request: { selections?: unknown[] } });
    assert.ok(runs.some((r) => Array.isArray(r.request.selections) && r.request.selections.length === 1));
  } finally {
    await app.close();
  }
});

test("M1 app server: semantic parts, snapping, focus bounds and comment-to-revise", async () => {
  const cubeRed = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const cubeGreen = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); s.set(0, 0, 1, "#00ff00"); return s;`;
  const cubeBlue = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); s.set(0, 0, 1, "#0000ff"); return s;`;
  const parts = [
    { id: "body", kind: "box", label: "Cube body", boxes: [[0, 0, 0, 1, 1, 1]] },
    { id: "hatch", kind: "door", label: "Top hatch", parentId: "body", boxes: [[0, 0, 1, 1, 1, 1]] },
  ];
  const clients = [
    new ScriptedClient([
      { name: "run_script", args: { name: "cube", code: cubeRed } },
      { name: "annotate_parts", args: { objectId: "cube", parts } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "cube", id: "cube#1", at: [0.05, 0.05, 0] }] } },
      { name: "submit_proposal", args: { summary: "Add a red cube with a top hatch." } },
      "Done.",
    ]),
    new ScriptedClient([
      { name: "run_script", args: { objectId: "cube", code: cubeGreen } },
      { name: "submit_proposal", args: { summary: "Recolour one top voxel green." } },
      "Proposed.",
    ]),
    new ScriptedClient([
      { name: "run_script", args: { objectId: "cube", code: cubeBlue } },
      { name: "annotate_parts", args: { objectId: "cube", parts } },
      { name: "submit_proposal", args: { summary: "Revised: recolour the top voxel blue instead." } },
      "Revised.",
    ]),
  ];
  let nextClient = 0;
  const app = await startAppServer({
    projectDir: tempDir(),
    port: 0,
    mock: true,
    makeClient: () => clients[nextClient++],
  });
  try {
    // turn 1: build + annotate + place + submit
    await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "build a red cube with a top hatch" }),
    });
    const s1 = await waitFor(async () => {
      const st = await (await fetch(app.url + "/api/state")).json();
      return st.activeRun === null && st.proposals.length === 1 ? st : null;
    }, 10000, "turn 1");
    const p1 = s1.proposals[0];
    const acc = await fetch(app.url + `/api/proposals/${p1.id}/accept-all`, { method: "POST" });
    assert.equal((await acc.json()).ok, true);
    const s2 = await (await fetch(app.url + "/api/state")).json();
    const cubeObj = s2.world.objects.find((o: { id: string }) => o.id === "cube");
    assert.equal(cubeObj.parts.length, 2);
    assert.deepEqual(cubeObj.parts.map((p: { id: string }) => p.id), ["body", "hatch"]);

    // pick + part selection + pin snapping (top view, explicit camera)
    const camera = { yaw: 0, elevation: 90, centerMetres: [0.05, 0.05, 0.05], scalePxPerM: 500, width: 100, height: 100 };
    const pick = await (await fetch(app.url + "/api/pick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ camera, pixel: [49, 49] }),
    })).json();
    assert.equal(pick.hit.instanceId, "cube#1");
    assert.equal(pick.hit.part.partId, "hatch");
    assert.equal(pick.hit.part.kind, "door");
    assert.equal(pick.hit.part.label, "Top hatch");
    assert.equal(pick.hit.part.instanceId, "cube#1");

    const partSelRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "part", objectId: "cube", partId: "hatch" }, index: 1 }),
    });
    assert.equal(partSelRes.status, 200);
    const partSel = (await partSelRes.json()).selection;
    assert.equal(partSel.kind, "part");
    assert.equal(partSel.label, "Top hatch");
    assert.equal(partSel.snappedParts[0].partId, "hatch");
    assert.ok(Math.abs(partSel.boundsMetres.min[2] - 0.05) < 1e-9);
    assert.ok(Math.abs(partSel.boundsMetres.max[2] - 0.1) < 1e-9);

    // instance-scoped part selection on a specific placement
    const instPartRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "part", objectId: "cube", partId: "hatch", instanceId: "cube#1" }, index: 3 }),
    });
    assert.equal(instPartRes.status, 200);
    const instPart = (await instPartRes.json()).selection;
    assert.equal(instPart.raw.instanceId, "cube#1");
    assert.equal(instPart.snappedParts[0].instanceId, "cube#1");
    assert.match(instPart.summary, /on cube \(instance cube#1\)/);
    assert.match(describeSelectionForContext(instPart), /on cube\/cube#1/);
    const badInst = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "part", objectId: "cube", partId: "hatch", instanceId: "missing#1" }, index: 4 }),
    });
    assert.equal(badInst.status, 400);
    assert.match(await badInst.text(), /does not exist/);

    const pinRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "pin", camera, pixel: [49, 49] }, index: 2 }),
    });
    const pinSel = (await pinRes.json()).selection;
    assert.equal(pinSel.kind, "pin");
    assert.equal(pinSel.snappedParts[0].partId, "hatch");
    assert.match(pinSel.summary, /semantic: door "Top hatch"/);

    // turn 2: replace cube (one voxel differs) → pending proposal with focusBounds
    await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "recolour the hatch voxel green" }),
    });
    const s3 = await waitFor(async () => {
      const st = await (await fetch(app.url + "/api/state")).json();
      return st.activeRun === null && st.proposals.length === 2 ? st : null;
    }, 10000, "turn 2");
    const p2 = s3.proposals.find((p: { status: string }) => p.status === "pending");
    assert.ok(p2);
    assert.match(p2.reviewItems[0].detail, /1 recolored/);
    assert.ok(p2.focusBounds);
    assert.ok(Math.abs(p2.focusBounds.min[2] - 0.05) < 1e-9);
    assert.ok(Math.abs(p2.focusBounds.max[2] - 0.1) < 1e-9);
    assert.ok(Math.abs(p2.focusBounds.max[0] - 0.05) < 1e-9);

    const reviewKey=s3.revision.snapshotId+"|"+p2.id+"|"+p2.changes.length;
    const review={item:p2.reviewItems[0].id,view:"only",intent:"rework",text:"Change this",
      camera:{width:160,height:120,yaw:0,elevation:0,centerMetres:[0,0,0],scalePxPerM:50}};
    const postBatch=(sceneKey:string,row:unknown)=>fetch(app.url+"/api/proposals/"+p2.id+"/comment",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({sceneKey,projectId:s3.project.id,reviewNotes:[row]})});
    assert.equal((await postBatch("earlier",review)).status,409);
    assert.equal((await postBatch(reviewKey,{...review,instruction:"unknown"})).status,400);
    assert.equal((await postBatch(reviewKey,{...review,item:"obsolete"})).status,400);
    // comment on the pending proposal → agent revises; old proposal superseded
    const commentRes = await fetch(app.url + `/api/proposals/${p2.id}/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewId:p2.reviewItems[0].id, text: "The hatch voxel should be blue, not green." }),
    });
    assert.equal(commentRes.status, 200);
    assert.equal((await commentRes.json()).ok, true);
    const s4 = await waitFor(async () => {
      const st = await (await fetch(app.url + "/api/state")).json();
      if (st.activeRun !== null) return null;
      const revised = st.proposals.find((p: { supersedes?: string }) => p.supersedes === p2.id);
      return revised ? st : null;
    }, 10000, "revision turn");
    const p2after = s4.proposals.find((p: { id: string }) => p.id === p2.id);
    const p3 = s4.proposals.find((p: { supersedes?: string }) => p.supersedes === p2.id);
    assert.equal(p2after.status, "rejected");
    assert.equal(p2after.supersededBy, p3.id);
    assert.equal(p3.status, "pending");
    assert.ok(p3.focusBounds);
    const commentMsg = s4.chat.find((m: { revisesProposalId?: string }) => m.revisesProposalId === p2.id);
    assert.ok(commentMsg, "user comment message records revisesProposalId");
    assert.deepEqual(commentMsg.reviewChangeIds, p2.reviewItems[0].changeIds);
    assert.equal(commentMsg.role, "user");
    const reply = s4.chat[s4.chat.length - 1];
    assert.equal(reply.role, "assistant");
    assert.equal(reply.proposalId, p3.id);
    assert.ok(clients[2].seen[0]);
    assert.match(JSON.stringify(clients[2].seen[0]), /REVIEW COMMENT ON PENDING PROPOSAL/);
    assert.match(JSON.stringify(clients[2].seen[0]), /COMMENT TARGET.*Replace object/);
    assert.equal(app.store.getPartsForHash(p3.changes[0].object.hash).length, 2);

    // commenting on a resolved proposal is refused
    const again = await fetch(app.url + `/api/proposals/${p2.id}/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "again" }),
    });
    assert.equal(again.status, 400);
  } finally {
    await app.close();
  }
});

test("M1 app server: reject-all clears pending changes; a running turn blocks a second request", async () => {
  // slow client to observe the activeRun 409 window
  const slow: AgentClient = {
    model: "slow",
    backend: "slow",
    async chat(messages: ModelMessage[], _tools: unknown[]): Promise<ModelReply> {
      await new Promise((r) => setTimeout(r, 350));
      return { content: "All set — nothing changed.", toolCalls: [], finish: "stop" };
    },
  };
  const app = await startAppServer({
    projectDir: tempDir(),
    port: 0,
    mock: true,
    makeClient: () => slow,
  });
  try {
    const r1 = await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hello" }),
    });
    assert.equal(r1.status, 200);
    const busy = await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "again" }),
    });
    assert.equal(busy.status, 409);
    const mid = await (await fetch(app.url + "/api/state")).json();
    assert.ok(mid.activeRun && mid.activeRun.id);
    const finished = await waitFor(async () => {
      const s = await (await fetch(app.url + "/api/state")).json();
      return s.activeRun === null && s.chat.length === 2 ? s : null;
    }, 8000, "slow turn");
    assert.equal(finished.chat[1].text, "All set — nothing changed.");
    assert.equal(finished.proposals.length, 0);
  } finally {
    await app.close();
  }

  // fresh mock project: reject-all works without touching the world
  const app2 = await startAppServer({ projectDir: tempDir(), port: 0, mock: true });
  try {
    await fetch(app2.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "build bedroom" }),
    });
    const s = await waitFor(async () => {
      const st = await (await fetch(app2.url + "/api/state")).json();
      return st.activeRun === null && st.proposals.length === 1 ? st : null;
    }, 10000, "mock proposal");
    const pid = s.proposals[0].id;
    const rej = await fetch(app2.url + `/api/proposals/${pid}/reject-all`, { method: "POST" });
    const rj = await rej.json();
    assert.equal(rj.ok, true);
    const after = await (await fetch(app2.url + "/api/state")).json();
    assert.equal(after.proposals[0].status, "rejected");
    assert.equal(after.project.currentRevision, 1);
    assert.equal(after.world.instances.length, 0);
  } finally {
    await app2.close();
  }
});

test("M1 app server: user-validated plan workflow — approve, step runs, per-step proposals, revision", async () => {
  const cubeRed = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const cubeBlue = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#0000ff"); return s;`;
  const clients = [
    new ScriptedClient([
      {
        name: "plan_tasks",
        args: {
          goal: "Build two cubes",
          subtasks: [
            { id: "a", title: "Build red cube", instruction: "Build a red cube `a_cube` and place it at (0.5, 0.5, 0) m." },
            { id: "b", title: "Build blue cube", instruction: "Build a blue cube `b_cube` and place it at (1.5, 0.5, 0) m." },
          ],
        },
      },
      "Plan ready for your approval.",
    ]),
    new ScriptedClient([
      { name: "run_script", args: { name: "a_cube", code: cubeRed } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "a_cube", id: "a_cube#1", at: [0.5, 0.5, 0] }] } },
      { name: "submit_proposal", args: { summary: "Step 1: added the red cube." } },
      "Step 1 done.",
    ]),
    new ScriptedClient([{name:"plan_tasks",args:{goal:"Detail the red cube",subtasks:[
      {title:"Edges",instruction:"Review edge geometry."},{title:"Faces",instruction:"Review faces."}
    ]}}]),
    new ScriptedClient([
      { name: "run_script", args: { name: "b_cube", code: cubeBlue } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "b_cube", id: "b_cube#1", at: [1.5, 0.5, 0] }] } },
      { name: "submit_proposal", args: { summary: "Step 2: added the blue cube." } },
      "Step 2 done.",
    ]),
    new ScriptedClient([
      { name: "plan_tasks", args: { goal: "Plan v1", subtasks: [{ id: "a", title: "Build", instruction: "Do it" }, { id:"b", title:"Check", instruction:"Inspect it" }] } },
      "Plan v1 ready.",
    ]),
    new ScriptedClient([
      {
        name: "plan_tasks",
        args: {
          goal: "Plan v2",
          subtasks: [
            { id: "a", title: "First half", instruction: "Do first half" },
            { id: "b", title: "Second half", instruction: "Do second half" },
          ],
        },
      },
      "Plan v2 ready.",
    ]),
  ];
  let nextClient = 0;
  const app = await startAppServer({
    projectDir: tempDir(),
    port: 0,
    mock: true,
    makeClient: () => clients[nextClient++],
  });
  const post = async (path: string, body: unknown = {}) => {
    const res = await fetch(app.url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
    return { status: res.status, body: parsed };
  };
  const getState = async () => (await (await fetch(app.url + "/api/state")).json());
  try {
    // create a plan — no build, no proposal
    await post("/api/chat", { text: "Build two cubes step by step." });
    const s1 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.plans.length === 1 && st.plans[0].status === "pending_approval" ? st : null;
    }, 10000, "pending plan");
    const planId = s1.plans[0].id;
    assert.equal(s1.plans[0].goal, "Build two cubes");
    assert.deepEqual(s1.plans[0].steps.map((s: { status: string }) => s.status), ["pending", "pending"]);
    assert.equal(s1.proposals.length, 0);
    assert.equal(s1.world.objects.length, 0);
    assert.equal(s1.chat[s1.chat.length - 1].planId, planId);

    const early = await post(`/api/plans/${planId}/run-step`, {});
    assert.equal(early.status, 400);
    assert.match(String(early.body.error ?? ""), /approve the plan/i);

    // approve → starts step 1 and produces its own pending proposal
    const approve = await post(`/api/plans/${planId}/approve`);
    assert.equal(approve.status, 200);
    assert.equal(approve.body.ok, true);
    assert.ok(approve.body.runId);
    const s2 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.plans[0].steps[0].status === "awaiting_review" && st.proposals.length === 1 ? st : null;
    }, 10000, "step 1 review");
    const p1 = s2.proposals[0];
    assert.equal(s2.plans[0].status, "approved");
    assert.equal(s2.plans[0].steps[0].proposalId, p1.id);
    assert.equal(s2.plans[0].steps[1].status, "pending");
    assert.equal(p1.status, "pending");
    assert.equal(s2.world.instances.length, 0, "step 1 is proposed, not accepted");

    // next step cannot run until step 1's proposal is resolved
    const blocked = await post(`/api/plans/${planId}/run-step`, {});
    assert.equal(blocked.status, 409);
    assert.match(String(blocked.body.error ?? ""), /Review and accept or reject the proposal for step 1/);
    const blocked2 = await post(`/api/plans/${planId}/run-step`, { index: 1 });
    assert.equal(blocked2.status, 409);

    // A follow-up plan from a proposal comment cannot start on an
    // undecided draft, or allow the outer plan to advance mid-follow-up.
    assert.equal((await post(`/api/proposals/${p1.id}/comment`,{text:"Please further sub-task this area by area"})).status,200);
    const child=await waitFor(async()=>{
      const st=await getState();
      return !st.activeRun && st.plans.find((p:{goal:string})=>p.goal==="Detail the red cube");
    },8000,"child plan");
    assert.deepEqual(child.parentStep,{planId,subtaskId:"a"});
    assert.match(child.request.text,/Build red cube/);
    assert.equal((await post(`/api/plans/${child.id}/approve`)).status,409);
    // accept step 1's proposal → the follow-up remains active
    const acc1 = await post(`/api/proposals/${p1.id}/accept-all`);
    assert.equal(acc1.body.ok, true);
    const s3 = await waitFor(async () => {
      const st = await getState();
      return st.plans.find((p:{id:string})=>p.id===planId).steps[0].status === "accepted" ? st : null;
    }, 8000, "step 1 accepted");
    assert.equal(s3.world.instances.length, 1);
    assert.equal(s3.plans.find((p:{id:string})=>p.id===planId).blockedBy.id,child.id);
    for(const action of ["run-step","skip-step","split-step"])
      assert.equal((await post("/api/plans/"+planId+"/"+action,{index:1})).status,409);
    assert.equal((await post(`/api/plans/${child.id}/reject`)).status,200);
    const viewport={yaw:15,elevation:40,centerMetres:[1,2,3],scalePxPerM:50,width:800,height:600};
    assert.equal((await post(`/api/plans/${planId}/run-step`,{viewport,sceneKey:"stale"})).status,409);
    const run2 = await post(`/api/plans/${planId}/run-step`, {viewport,sceneKey:app.store.snapshotId()});
    assert.equal(run2.status, 200);
    assert.equal(run2.body.index, 1);
    const s4 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.plans.find((p:{id:string})=>p.id===planId).steps[1].status === "awaiting_review" && st.proposals.length === 2 ? st : null;
    }, 10000, "step 2 review");
    const p2 = s4.proposals.find((p: { id: string }) => p.id !== p1.id);
    assert.equal(app.store.getRun(String(run2.body.runId))?.request.viewport?.yaw,15);
    assert.equal(s4.plans.find((p:{id:string})=>p.id===planId).steps[1].proposalId, p2.id);
    assert.equal(p2.status, "pending");
    assert.equal(s4.world.objects.length, 1, "step 2 draft does not include its unaccepted item yet");

    // reject step 2's proposal → plan complete; no more steps
    const rej2 = await post(`/api/proposals/${p2.id}/reject-all`);
    assert.equal(rej2.body.ok, true);
    const s5 = await waitFor(async () => {
      const st = await getState();
      return st.plans.find((p:{id:string})=>p.id===planId).status === "done" ? st : null;
    }, 8000, "plan done");
    assert.equal(s5.plans.find((p:{id:string})=>p.id===planId).steps[1].status, "rejected");
    assert.deepEqual(s5.world.instances.map((i: { id: string }) => i.id), ["a_cube#1"]);
    const done = await post(`/api/plans/${planId}/run-step`, {});
    assert.equal(done.status, 400);
    assert.match(String(done.body.error ?? ""), /All plan steps are complete/);
    assert.ok(s5.chat.some((m: { planSubtaskId?: string }) => m.planSubtaskId === "a"));
    assert.ok(s5.chat.some((m: { planSubtaskId?: string }) => m.planSubtaskId === "b"));

    // plan comment → agent revises; new plan supersedes the old pending plan
    await post("/api/chat", { text: "Plan another job please." });
    const s6 = await waitFor(async () => {
      const st = await getState();
      const p = st.plans.find((x: { status: string; goal: string }) => x.status === "pending_approval" && x.goal === "Plan v1");
      return st.activeRun === null && p ? st : null;
    }, 10000, "plan v1");
    const oldPlanId = s6.plans.find((x: { goal: string }) => x.goal === "Plan v1").id;
    const comment = await post(`/api/plans/${oldPlanId}/comment`, { text: "Organize the two steps by area." });
    assert.equal(comment.status, 200);
    assert.equal(comment.body.ok, true);
    const s7 = await waitFor(async () => {
      const st = await getState();
      const revised = st.plans.find((p: { supersedes?: string }) => p.supersedes === oldPlanId);
      return st.activeRun === null && revised ? st : null;
    }, 10000, "plan v2");
    const newPlan = s7.plans.find((p: { supersedes?: string }) => p.supersedes === oldPlanId);
    const oldPlan = s7.plans.find((p: { id: string }) => p.id === oldPlanId);
    assert.equal(newPlan.goal, "Plan v2");
    assert.equal(newPlan.subtasks.length, 2);
    assert.equal(newPlan.status, "pending_approval");
    assert.equal(oldPlan.status, "rejected");
    assert.equal(oldPlan.supersededBy, newPlan.id);
    const planCommentMsg = s7.chat.find((m: { revisesPlanId?: string }) => m.revisesPlanId === oldPlanId);
    assert.ok(planCommentMsg);
    assert.match(JSON.stringify(clients[5].seen[0]), /USER COMMENT ON PENDING PLAN/);

    // reject the revised plan
    const rejPlan = await post(`/api/plans/${newPlan.id}/reject`);
    assert.equal(rejPlan.body.ok, true);
    const s8 = await getState();
    assert.equal(s8.plans.find((p: { id: string }) => p.id === newPlan.id).status, "rejected");
  } finally {
    await app.close();
  }
});

test("M1 app server: select objects in a proposal preview and attach them to a review comment", async () => {
  const cubeCode = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const clients = [
    new ScriptedClient([
      { name: "run_script", args: { name: "prop_cube", code: cubeCode } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "prop_cube", id: "prop_cube#1", at: [1, 1, 0] }] } },
      { name: "submit_proposal", args: { summary: "Add prop cube at (1, 1) m." } },
      "Proposed.",
    ]),
    new ScriptedClient(["Acknowledged the selected cube."]),
  ];
  let next = 0;
  const app = await startAppServer({
    projectDir: tempDir(),
    port: 0,
    mock: true,
    makeClient: () => clients[next++],
  });
  const post = async (path: string, body: unknown = {}) => {
    const res = await fetch(app.url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
    return { status: res.status, body: parsed };
  };
  const getState = async () => (await (await fetch(app.url + "/api/state")).json());
  try {
    await post("/api/chat", { text: "Add a red cube." });
    const s1 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.proposals.length === 1 ? st : null;
    }, 10000, "proposal");
    const pid = s1.proposals[0].id;
    assert.equal(s1.world.instances.length, 0, "accepted world has no cube yet");

    // Select the proposed instance/object in the After world (only exists in the proposal preview).
    const instSel = await post("/api/select", {
      seed: { kind: "instances", instanceIds: ["prop_cube#1"] },
      index: 1,
      proposalId: pid,
    });
    assert.equal(instSel.status, 200);
    const sel1 = instSel.body.selection as Record<string, unknown>;
    assert.equal(sel1.kind, "instances");
    assert.equal(sel1.view, "proposal");
    assert.equal(sel1.proposalId, pid);
    assert.match(String(sel1.summary), /prop_cube#1/);

    const objSel = await post("/api/select", {
      seed: { kind: "object", objectIds: ["prop_cube"] },
      index: 2,
      proposalId: pid,
    });
    assert.equal(objSel.status, 200);
    assert.equal((objSel.body.selection as Record<string, unknown>).view, "proposal");

    const camera = { yaw: 0, elevation: 90, centerMetres: [1, 1, 0.05], scalePxPerM: 500, width: 100, height: 100 };
    const pickPreview = await post("/api/pick", { camera, pixel: [49, 49], proposalId: pid });
    assert.equal(pickPreview.status, 200);
    assert.equal((pickPreview.body.hit as Record<string, unknown>).instanceId, "prop_cube#1");
    const pickAccepted = await post("/api/pick", { camera, pixel: [49, 49] });
    assert.equal(pickAccepted.body.hit, null, "accepted world has nothing at that pixel");

    const pinSel = await post("/api/select", {
      seed: { kind: "pin", camera, pixel: [49, 49] },
      index: 3,
      proposalId: pid,
    });
    assert.equal(pinSel.status, 200);
    assert.equal((pinSel.body.selection as Record<string, unknown>).view, "proposal");
    assert.match(String((pinSel.body.selection as Record<string, unknown>).summary), /prop_cube#1/);

    const missing = await post("/api/select", {
      seed: { kind: "instances", instanceIds: ["prop_cube#1"] },
      index: 1,
      proposalId: "p-does-not-exist",
    });
    assert.equal(missing.status, 404);

    // Comment on the proposal with the selected proposal-world instance attached.
    const comment = await post(`/api/proposals/${pid}/comment`, {
      text: "Move the selected red cube 0.5 m to the left.",
      selections: [{ kind: "instances", instanceIds: ["prop_cube#1"] }],
    });
    assert.equal(comment.status, 200);
    assert.equal(comment.body.ok, true);
    const s2 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.chat.some((m: { text?: string }) => /Move the selected red cube/.test(m.text || "")) ? st : null;
    }, 10000, "revision turn");
    const commentMsg = s2.chat.find((m: { text?: string }) => /Move the selected red cube/.test(m.text || ""));
    assert.equal(commentMsg.selections.length, 1);
    assert.equal(commentMsg.selections[0].view, "proposal");
    assert.deepEqual(commentMsg.selections[0].raw, { kind: "instances", instanceIds: ["prop_cube#1"] });
    const ctx = JSON.stringify(clients[1].seen[0]);
    assert.match(ctx, /SELECTION GROUPS/);
    assert.match(ctx, /selected in the proposed After view/);
    assert.match(ctx, /prop_cube#1/);
    assert.match(ctx, /proposed After world/);
    assert.match(ctx, /Move the selected red cube/);
  } finally {
    await app.close();
  }
});

test("M1 app server: object edit sandbox — candidate render, save update all placements, save as new object, discard", async () => {
  const cubeRed = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ff0000"); return s;`;
  const cubeGreen = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#00ff00"); return s;`;
  const cubeBlue = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#0000ff"); return s;`;
  const cubeYellow = `const s = stack({ w: 2, d: 2, h: 2 }); s.box([0, 0, 0], [1, 1, 1], "#ffff00"); return s;`;
  const parts = [{ id: "body", kind: "box", label: "Cube body", boxes: [[0, 0, 0, 1, 1, 1]] }];
  const clients = [
    // 0: build + place cube
    new ScriptedClient([
      { name: "run_script", args: { name: "cube", code: cubeRed } },
      { name: "edit_scene", args: { ops: [{ op: "place", objectId: "cube", id: "cube#1", at: [0.5, 0.5, 0] }] } },
      { name: "submit_proposal", args: { summary: "Add cube." } },
      "Built.",
    ]),
    // 1: object edit green
    new ScriptedClient([
      { name: "run_script", args: { objectId: "cube", code: cubeGreen } },
      { name: "annotate_parts", args: { objectId: "cube", parts } },
      { name: "propose_object_edit", args: { summary: "Recoloured cube green.", suggestedName: "Green cube", suggestedId: "cube-green" } },
      "Green candidate ready.",
    ]),
    // 2: object edit blue (for save as new)
    new ScriptedClient([
      { name: "run_script", args: { objectId: "cube", code: cubeBlue } },
      { name: "annotate_parts", args: { objectId: "cube", parts } },
      { name: "propose_object_edit", args: { summary: "Recoloured cube blue.", suggestedName: "Blue cube", suggestedId: "cube-blue" } },
      "Blue candidate ready.",
    ]),
    // 3: object edit yellow (discard)
    new ScriptedClient([
      { name: "run_script", args: { objectId: "cube", code: cubeYellow } },
      { name: "propose_object_edit", args: { summary: "Recoloured cube yellow." } },
      "Yellow candidate ready.",
    ]),
  ];
  let next = 0;
  const app = await startAppServer({
    projectDir: tempDir(),
    port: 0,
    mock: true,
    makeClient: () => clients[next++],
  });
  const post = async (path: string, body: unknown = {}) => {
    const res = await fetch(app.url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
    return { status: res.status, body: parsed };
  };
  const getState = async () => (await (await fetch(app.url + "/api/state")).json());
  try {
    await post("/api/chat", { text: "Build and place a red cube." });
    const s1 = await waitFor(async () => {
      const st = await getState();
      if (st.activeRun !== null || st.proposals.length !== 1) return null;
      if (st.proposals[0].status !== "pending") return null;
      return (await post(`/api/proposals/${st.proposals[0].id}/accept-all`)).body.ok ? st : null;
    }, 10000, "accepted cube");
    void s1;
    const s2 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.world.objects.length === 1 && st.world.instances.length === 1 && st.revision.current === 2 ? st : null;
    }, 10000, "world with cube");
    const redHash = s2.world.objects[0].hash;
    const chatCountBefore = s2.chat.length;

    // object edit chat (green): candidate appears, main chat untouched
    const chat1 = await post("/api/object-edits/cube/chat", { text: "Make the cube green." });
    assert.equal(chat1.status, 200);
    assert.equal(chat1.body.ok, true);
    const s3 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.objectEdits?.cube?.candidate ? st : null;
    }, 10000, "green candidate");
    assert.equal(s3.chat.length, chatCountBefore, "object-edit turns do not pollute the main chat");
    const cand = s3.objectEdits.cube.candidate;
    assert.equal(cand.summary, "Recoloured cube green.");
    assert.equal(cand.suggestedName, "Green cube");
    assert.equal(cand.suggestedId, "cube-green");
    assert.notEqual(cand.object.hash, redHash);
    assert.equal(s3.world.objects[0].hash, redHash, "accepted model untouched until saved");
    assert.equal(s3.objectEdits.cube.messages.length, 2);

    // isolated object renders: current and candidate
    const renderBase = await fetch(app.url + "/api/render?view=object&objectId=cube&variant=accepted&w=200&h=150&yaw=45&elevation=35");
    assert.equal(renderBase.status, 200);
    const metaBase = JSON.parse(renderBase.headers.get("X-Ash-Meta") || "{}");
    assert.equal(metaBase.view, "object");
    assert.equal(metaBase.objectId, "cube");
    assert.equal(metaBase.variant, "accepted");
    const renderCand = await fetch(app.url + "/api/render?view=object&objectId=cube&variant=candidate&w=200&h=150&yaw=45&elevation=35");
    assert.equal(renderCand.status, 200);
    const metaCand = JSON.parse(renderCand.headers.get("X-Ash-Meta") || "{}");
    assert.equal(metaCand.variant, "candidate");
    assert.equal(metaCand.width, 200);

    // save-update: version up model, all placements update, candidate cleared
    const upd = await post("/api/object-edits/cube/save-update");
    assert.equal(upd.status, 200);
    assert.equal(upd.body.ok, true);
    const s4 = await waitFor(async () => {
      const st = await getState();
      return st.world.objects.find((o: { id: string }) => o.id === "cube")?.hash !== redHash && !st.objectEdits.cube.candidate ? st : null;
    }, 8000, "saved update");
    const cubeNow = s4.world.objects.find((o: { id: string }) => o.id === "cube");
    assert.equal(cubeNow.hash, cand.object.hash);
    assert.deepEqual(s4.world.instances.map((i: { id: string }) => i.id), ["cube#1"]);
    assert.equal(cubeNow.parts.length, 1);
    assert.equal(cubeNow.parts[0].id, "body");
    assert.ok(s4.revision.revisions.some((r: { reason: string }) => /Update model cube/.test(r.reason)));
    assert.equal((await post("/api/object-edits/cube/save-update")).status, 400, "no candidate after save");

    // object edit chat (blue) → save as new object
    await post("/api/object-edits/cube/chat", { text: "Make the cube blue." });
    const s5 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.objectEdits.cube.candidate?.suggestedId === "cube-blue" ? st : null;
    }, 10000, "blue candidate");
    const blueHash = s5.objectEdits.cube.candidate.object.hash;
    await post("/api/undo");
    assert.equal((await post("/api/object-edits/cube/save-update")).status, 409, "refuse stale candidate");
    await post("/api/redo");
    const saveNew = await post("/api/object-edits/cube/save-new", {});
    assert.equal(saveNew.status, 200);
    assert.equal(saveNew.body.ok, true);
    assert.equal(saveNew.body.objectId, "cube-blue");
    assert.equal(saveNew.body.name, "Blue cube");
    const s6 = await waitFor(async () => {
      const st = await getState();
      return st.world.objects.some((o: { id: string }) => o.id === "cube-blue") && !st.objectEdits.cube.candidate ? st : null;
    }, 8000, "saved new object");
    const orig = s6.world.objects.find((o: { id: string }) => o.id === "cube");
    const variant = s6.world.objects.find((o: { id: string }) => o.id === "cube-blue");
    assert.equal(orig.hash, cand.object.hash, "original model keeps the green version");
    assert.equal(variant.hash, blueHash);
    assert.equal(variant.name, "Blue cube");
    assert.equal(variant.parts.length, 1, "candidate parts annotations carry to the new object");
    assert.deepEqual(s6.world.instances.map((i: { id: string }) => i.id), ["cube#1"], "saving new object does not place it");

    // discard clears candidate without touching world
    await post("/api/object-edits/cube/chat", { text: "Try yellow." });
    const s7 = await waitFor(async () => {
      const st = await getState();
      return st.activeRun === null && st.objectEdits.cube.candidate?.summary === "Recoloured cube yellow." ? st : null;
    }, 10000, "yellow candidate");
    const discard = await post("/api/object-edits/cube/discard");
    assert.equal(discard.body.ok, true);
    const s8 = await waitFor(async () => {
      const st = await getState();
      return !st.objectEdits.cube.candidate ? st : null;
    }, 5000, "discarded");
    assert.equal(s8.world.objects.find((o: { id: string }) => o.id === "cube").hash, orig.hash);
    assert.equal(s7.objectEdits.cube.messages.length, 6);
  } finally {
    await app.close();
  }
});

test("M1 app server: perspective render endpoint and walkthrough nav grid", async () => {
  const app = await startAppServer({ projectDir: tempDir(), port: 0, mock: true });
  try {
    // build the mock room first
    await fetch(app.url + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "build bedroom" }),
    });
    const st = await waitFor(async () => {
      const s = await (await fetch(app.url + "/api/state")).json();
      return s.activeRun === null && s.proposals.length === 1 && s.proposals[0].status === "pending" ? s : null;
    }, 10000, "mock proposal");
    const acc = await fetch(app.url + `/api/proposals/${st.proposals[0].id}/accept-all`, { method: "POST" });
    assert.equal((await acc.json()).ok, true);

    // perspective view inside the bedroom looking north toward the window wall
    const res = await fetch(
      app.url + "/api/render?view=accepted&projection=perspective&eye=2.0,2.0,1.65&yaw=0&pitch=0&fov=70&near=0.03&far=300&w=200&h=150",
    );
    assert.equal(res.status, 200);
    const meta = JSON.parse(res.headers.get("X-Ash-Meta") || "{}");
    assert.equal(meta.projection, "perspective");
    assert.deepEqual(meta.eyeMetres, [2, 2, 1.65]);
    assert.equal(meta.yaw, 0);
    assert.equal(meta.pitch, 0);
    assert.equal(meta.fov, 70);
    assert.equal(meta.width, 200);
    assert.equal(meta.height, 150);
    assert.ok(meta.opaquePixels > 1000, `perspective interior should render geometry (${meta.opaquePixels})`);

    const lensUrl=new URL(res.url);
    lensUrl.searchParams.set("focalMm",String(meta.focalMm));
    assert.equal((await fetch(lensUrl)).status,400);
    lensUrl.searchParams.delete("fov");
    const same=await fetch(lensUrl);
    assert.equal(same.status,200);
    assert.deepEqual(Buffer.from(await same.arrayBuffer()),Buffer.from(await res.arrayBuffer()));

    const missingEye = await fetch(app.url + "/api/render?view=accepted&projection=perspective&w=100&h=80");
    assert.equal(missingEye.status, 400);
    assert.match(await missingEye.text(), /eye=x,y,z/);
    const badFov = await fetch(app.url + "/api/render?view=accepted&projection=perspective&eye=2,2,1.65&fov=5&w=100&h=80");
    assert.equal(badFov.status, 400);
    const badPitch = await fetch(app.url + "/api/render?view=accepted&projection=perspective&eye=2,2,1.65&pitch=95&w=100&h=80");
    assert.equal(badPitch.status, 400);
    const objectPersp = await fetch(app.url + "/api/render?view=object&objectId=bedroom&projection=perspective&eye=0,0,0&w=100&h=80");
    assert.equal(objectPersp.status, 400);

    // perspective picking + selection (walk camera): look down at the floor
    const walkCamera = { projection: "perspective", eyeMetres: [2, 2, 1.65], yaw: 0, pitch: -60, fov: 70, width: 200, height: 150 };
    const pickPersp = await fetch(app.url + "/api/pick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ camera: walkCamera, pixel: [100, 75] }),
    });
    assert.equal(pickPersp.status, 200);
    const pickHit = (await pickPersp.json()).hit;
    assert.ok(pickHit, "perspective pick should hit the floor/room");
    assert.ok(["bed", "bedroom"].includes(pickHit.instanceId));
    const pinPerspRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "pin", camera: walkCamera, pixel: [100, 75] }, index: 7 }),
    });
    assert.equal(pinPerspRes.status, 200);
    const pinPersp = (await pinPerspRes.json()).selection;
    assert.equal(pinPersp.pin.instanceId, pickHit.instanceId);
    assert.equal(pinPersp.raw.camera.projection, "perspective");
    const areaPerspRes = await fetch(app.url + "/api/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: { kind: "area", camera: walkCamera, rect: [80, 60, 120, 90] }, index: 8 }),
    });
    assert.equal(areaPerspRes.status, 200);
    const areaPersp = (await areaPerspRes.json()).selection;
    assert.equal(areaPersp.kind, "area");
    assert.equal(areaPersp.raw.camera.projection, "perspective");
    assert.ok(areaPersp.hits.length > 0);
    const badPerspPick = await fetch(app.url + "/api/pick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ camera: { ...walkCamera, pitch: 120 }, pixel: [100, 75] }),
    });
    assert.equal(badPerspPick.status, 400);

    // navigation occupancy grid
    const navRes = await fetch(app.url + "/api/nav?cell=0.1");
    assert.equal(navRes.status, 200);
    const nav = await navRes.json();
    assert.equal(nav.ok, true);
    assert.equal(nav.cellMetres, 0.1);
    assert.ok(Array.isArray(nav.min) && nav.min.length === 3);
    assert.ok(Array.isArray(nav.dims) && nav.dims.length === 3);
    assert.ok(nav.dims[0] >= 40 && nav.dims[1] >= 30 && nav.dims[2] >= 25, `apartment grid dims ${nav.dims}`);
    const bits = Buffer.from(nav.occupancyBase64, "base64");
    assert.ok(bits.length >= Math.ceil((nav.dims[0] * nav.dims[1] * nav.dims[2]) / 8));
    assert.ok(bits.some((b: number) => b !== 0), "grid has occupied cells");
    const local = await (await fetch(app.url + "/api/nav?center=2,2,2")).json();
    assert.equal(local.local, true);
    assert.deepEqual(local.dims, [160, 160, 240]);
    assert.deepEqual(local.min, [-2, -2, -4]);
    assert.equal(local.snapshotId, meta.sceneKey);
    const activity = await (await fetch(app.url + "/api/activity")).json();
    assert.deepEqual(activity, { activeRun: null });
    const badCell = await fetch(app.url + "/api/nav?cell=0.9");
    assert.equal(badCell.status, 400);
  } finally {
    await app.close();
  }
});

test("M1 app server: list, create and open projects", async () => {
  const root = tempDir();
  const app = await startAppServer({ projectDir: path.join(root, "first"), projectsRoot: root, port: 0, mock: true });
  const post = async (p: string, body: unknown) => {
    const res = await fetch(app.url + p, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
    return { status: res.status, body: parsed };
  };
  const getState = async () => (await (await fetch(app.url + "/api/state")).json()) as Record<string, unknown>;
  try {
    const list1 = await (await fetch(app.url + "/api/projects")).json();
    assert.equal(list1.ok, true);
    assert.equal(list1.current, "first");
    assert.equal(list1.root, root);
    assert.deepEqual(list1.projects.map((p: { id: string; current: boolean }) => [p.id, p.current]), [["first", true]]);

    const lighting = {sky:.7,sun:.3,azimuth:210,elevation:40,haze:.2,shadows:true,environment:{...clearDay,hour:15,zenith:"#1122bb"}};
    const snapshotId = app.store.snapshotId();
    const save = {lighting,version:0,enabled:true,snapshotId,projectId:"first"};
    assert.equal((await post("/api/scene-light",{...save,lighting:{...lighting,sky:-1}})).status,400);
    const invalid = {...lighting,environment:{...clearDay,cloudScale:0}};
    assert.equal((await post("/api/scene-light",{...save,lighting:invalid})).status,400);
    assert.equal((await post("/api/scene-light",{...save,snapshotId:"stale"})).status,409);
    assert.equal((await post("/api/scene-light",save)).status,200);
    assert.equal((await post("/api/scene-light",save)).status,409);
    assert.equal(app.store.snapshotId(),snapshotId);
    const created = await post("/api/projects/new", { name: "Second World" });
    assert.equal(created.status, 200);
    assert.equal(created.body.ok, true);
    assert.deepEqual(created.body.project, { id: "second-world", name: "Second World" });
    const st2 = await getState();
    assert.deepEqual(st2.sceneLight,{version:0,enabled:false});
    assert.equal((st2.project as Record<string, unknown>).id, "second-world");
    assert.equal((st2.project as Record<string, unknown>).name, "Second World");
    assert.equal((st2.world as { objects: unknown[] }).objects.length, 0);
    assert.equal((st2.revision as { current: number }).current, 1);

    const list2 = await (await fetch(app.url + "/api/projects")).json();
    assert.equal(list2.current, "second-world");
    const byId = new Map(list2.projects.map((p: { id: string }) => [p.id, p]));
    assert.equal(byId.size, 2);
    assert.equal((byId.get("second-world") as { current: boolean }).current, true);
    assert.equal((byId.get("first") as { current: boolean }).current, false);

    const dup = await post("/api/projects/new", { name: "Second World" });
    assert.equal(dup.status, 409);
    const empty = await post("/api/projects/new", { name: "   " });
    assert.equal(empty.status, 400);

    const opened = await post("/api/projects/open", { id: "first" });
    assert.equal(opened.status, 200);
    assert.equal((opened.body.project as { id: string }).id, "first");
    const st1 = await getState();
    assert.deepEqual(st1.sceneLight,{lighting,enabled:true,version:1});
    assert.equal((st1.project as Record<string, unknown>).id, "first");
    assert.equal((st1.project as Record<string, unknown>).name, "first");

    const traversal = await post("/api/projects/open", { id: "../escape" });
    assert.equal(traversal.status, 400);
    const missing = await post("/api/projects/open", { id: "nope" });
    assert.equal(missing.status, 404);
  } finally {
    await app.close();
  }
});

test("review checks follow partial decisions and leave the accepted scene untouched", async () => {
  const client = new ScriptedClient([
    { name:"run_script", args:{ name:"unit", code:'const s=stack({w:1,d:1,h:1});s.box([0,0,0],[0,0,0],"#123456");return s;' } },
    { name:"edit_scene", args:{ ops:["a","b"].map(id => ({ op:"place", id, objectId:"unit", at:[0,0,0] })) } },
    { name:"organize_scene", args:{ upsert:[{ kind:"region", label:"Open", id:"open", keepClear:true,
      bounds:{ min:[-1,-1,-1], max:[1,1,1] } }] } },
    { name:"submit_proposal", args:{ summary:"Two identical units inside a protected space" } },
    "Done.",
  ]);
  const app = await startAppServer({ projectDir:tempDir(), port:0, mock:true, makeClient:() => client });
  const post = (url:string, body = {}) => fetch(app.url + url, {
    method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify(body),
  });
  const state = async () => (await fetch(app.url + "/api/state")).json();
  try {
    await post("/api/chat",{ text:"Place duplicate units and propose a region." });
    const p = await waitFor(async () => {
      const s = await state();
      return !s.activeRun && s.proposals.length ? s.proposals[0] : null;
    });
    const url = app.url + "/api/checks?proposalId=" + p.id;
    assert.equal((await fetch(url + "&offset=-1")).status,400);
    const first = await (await fetch(url)).json();
    assert.equal(first.counts.introduced,3);
    assert.ok(first.issues[0].bounds);
    assert.equal(first.issues[1].regionId,"open");
    assert.equal((await state()).world.instances.length,0);
    const group = p.changes.find((c:{kind:string}) => c.kind === "set_groups");
    await post("/api/proposals/" + p.id + "/reject-changes",{ changeIds:[group.id] });
    const second = await (await fetch(url)).json();
    assert.notEqual(first.sceneKey,second.sceneKey);
    assert.equal(second.counts.introduced,1);
    await post("/api/proposals/" + p.id + "/reject-all");
    assert.equal((await fetch(url)).status,409);
  } finally { await app.close(); }
});

test("brief changes reject stale or cross-project writes and cannot spoof a source", async () => {
  const app = await startAppServer({projectDir:tempDir(),port:0,mock:true});
  try {
    const state = async () => (await fetch(app.url+"/api/state")).json();
    const before = await state();
    const post = (body:Record<string,unknown>) => fetch(app.url+"/api/brief", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action:"save",scope:"project",text:"Use soft light",source:"fake",
        projectId:before.project.id,version:before.brief.version,...body}),
    });
    assert.equal((await post({projectId:"unrelated"})).status,409);
    assert.equal((await post({scope:"group:missing"})).status,400);
    assert.equal((await post({})).status,200);
    assert.equal((await post({})).status,409);
    const saved = await state();
    assert.equal(saved.brief.entries[0].source,undefined);
    assert.equal(saved.brief.previous,undefined);
    assert.equal(saved.brief.canUndo,true);
    assert.equal((await post({action:"remove",id:saved.brief.entries[0].id,version:saved.brief.version})).status,200);
    const after = await state();
    assert.deepEqual(after.brief.entries,[]);
    assert.equal(after.revision.snapshotId,before.revision.snapshotId);
  } finally { await app.close(); }
});

test("project viewpoints persist separately from scene history and reject invalid or stale cameras", async () => {
  const projectDir = tempDir();
  let app = await startAppServer({projectDir,port:0,mock:true});
  try {
    const state = async () => (await fetch(app.url+"/api/state")).json();
    const start = await state();
    assert.deepEqual(start.views,[]);
    assert.ok(!fs.existsSync(path.join(projectDir,"views.json")));
    const camera = {projection:"perspective",eyeMetres:[2,1,1.65],yaw:13,pitch:-15,fov:55,width:480,height:360};
    const save = (extra:Record<string,unknown>) => fetch(app.url+"/api/views",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action:"save",name:"Doorway",camera,mode:"walk",presetId:"adult",
        projectId:start.project.id,snapshotId:start.revision.snapshotId,...extra}),
    });
    for (const extra of [{lighting:{sky:4}},{quality:"full"},{mode:"orbit"},{name:"  "},{presetId:"bad"},{referenceId:"fake",opacity:1},
      {camera:{...camera,pitch:100}},{camera:{...camera,width:1500}}]) {
      assert.equal((await save(extra)).status,400);
    }
    assert.equal((await save({snapshotId:"stale"})).status,409);
    assert.equal((await save({projectId:"unrelated"})).status,409);
    const ref = app.store.addReference({bytes:tinyPng("#778899"),mime:"image/png",kind:"upload",filename:"view.png"});
    const linked = {referenceId:ref.id,opacity:0.35};
    assert.equal((await save({...linked,opacity:1.9})).status,400);
    assert.equal((await save(linked)).status,200);
    const orbit = {yaw:45,elevation:40,centerMetres:[2,1,3],width:800,height:600,scalePxPerM:50,clipMetres:[0,1.5]};
    assert.equal((await save({name:"Cutaway",mode:"orbit",camera:orbit})).status,200);
    await app.close();
    app = await startAppServer({projectDir,port:0,mock:true});
    const {views,revision} = await state();
    assert.equal(revision.snapshotId,start.revision.snapshotId);
    assert.equal(views.length,2);
    assert.deepEqual(views[0],{id:views[0].id,name:"Doorway",revision:1,camera,mode:"walk",presetId:"adult",...linked});
    assert.deepEqual(views[1].camera,orbit);
    assert.equal((await save({action:"remove",id:views[0].id})).status,200);
    assert.equal((await save({action:"remove",id:views[0].id})).status,404);
    assert.deepEqual((await state()).views,[views[1]]);
    assert.equal((await save({photoLocation:true})).status,400);
    assert.equal((await save({...linked,mode:"orbit",camera:orbit,photoLocation:true})).status,400);
    assert.equal((await save({...linked,photoLocation:true})).status,200);
    assert.equal((await save({...linked,photoLocation:true,camera:{...camera,yaw:25}})).status,200);
    const pins=(await state()).views;
    assert.equal(pins.length,2);
    assert.equal(pins[1].photoLocation,true);
    assert.equal(pins[1].camera.yaw,25);
    assert.deepEqual(pins[0],views[1]);
  } finally { await app.close(); }
});

test("placement edits guard stale snapshots, preserve models and undo collection changes",async()=>{
  const dir = tempDir();
  const app = await startAppServer({projectDir:dir,port:0,mock:true});
  try {
    const {store} = app;
    const base = store.loadCurrentWorld();
    const obj = runScript('const s=stack({w:4,d:2,h:2}); s.box([0,0,0],[3,1,1],"#ddeeff"); return s;',
      {name:"rack",density:20});
    addObject(base,obj);
    placeInstance(base,{id:"rack#1",objectId:obj.id,yaw:90,at:[0,0,0]});
    placeInstance(base,{id:"rack#2",objectId:obj.id,at:[500,0,0]});
    base.groups = [{kind:"collection",id:"pair",label:"Pair",instanceIds:["rack#1","rack#2"]}];
    store.addRevision(base,{reason:"two racks"});
    const snapshotId = store.snapshotId();
    const post = (body:Record<string,unknown>,suffix="")=>fetch(app.url+"/api/placement"+suffix,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"move",instanceId:"rack#1",snapshotId:store.snapshotId(),projectId:path.basename(dir),...body})});
    for (const deltaMetres of [[],[0,0,0],[1,null,0],[0,0,0,0],[-10001,0,0]]) {
      assert.equal((await post({deltaMetres})).status,400);
    }
    assert.equal((await post({action:"delete",projectId:"another"})).status,409);
    assert.equal((await post({action:"delete",instanceId:"absent"})).status,400);
    const preview = (body:Record<string,unknown>)=>post({...body,confirmWarnings:true},"/preview");
    assert.equal((await preview({action:"delete"})).status,400);
    assert.equal((await preview({snapshotId:"stale",deltaMetres:[0,1,0]})).status,409);
    const landing = await (await preview({action:"copy",deltaMetres:[.5,0,.11],snapMetres:.02})).json();
    assert.equal(landing.snapped,true);
    assert.deepEqual(landing.supports,["rack#2"]);
    assert.deepEqual(landing.deltaMetres,[.5,0,.1]);
    const conflict = await (await preview({deltaMetres:[.5,0,0]})).json();
    assert.equal(conflict.issues[0].kind,"intersection");
    assert.equal(conflict.issues[0].other,"rack#2");
    assert.ok(conflict.issues[0].point[0]>.5);
    assert.equal(store.snapshotId(),snapshotId);
    assert.equal(store.loadCurrentWorld().instances.length,2);
    const collision = await (await post({deltaMetres:[.5,0,0]})).json();
    assert.equal(collision.ok,false);
    assert.match(collision.warnings[0],/intersection/);
    assert.equal(store.snapshotId(),snapshotId);
    const moved = await (await post({deltaMetres:[-.2,.11,0]})).json();
    assert.equal(moved.revision,3);
    assert.deepEqual(store.loadCurrentWorld().instances[0],{...base.instances[0],origin:[-200,110,0]});
    assert.equal((await post({action:"delete",snapshotId})).status,409);
    const copy = await (await post({action:"copy",deltaMetres:[0,1,0]})).json();
    const next = store.loadCurrentWorld();
    assert.equal(next.instances.length,3);
    assert.deepEqual(next.instances[2],{...base.instances[0],id:copy.selected,origin:[-200,1110,0]});
    assert.deepEqual(next.groups,base.groups);
    assert.equal((await post({action:"delete"})).status,200);
    const reduced = store.loadCurrentWorld();
    assert.equal(reduced.instances.length,2);
    assert.deepEqual(reduced.groups,[{...base.groups[0],instanceIds:["rack#2"]}]);
    assert.equal(reduced.objects[obj.id].hash,obj.hash);
    store.undo();
    assert.deepEqual(store.loadCurrentWorld().groups,base.groups);
    const branching = await (await post({action:"delete"})).json();
    assert.match(branching.warnings[0],/redo history/);
    assert.equal(store.info().currentRevision,4);
    assert.equal((await (await post({action:"delete",confirmWarnings:true})).json()).revision,5);
    assert.equal(store.listProposals().length,0);
  } finally { await app.close(); }
});

test("failed milestone can split without replaying the accepted work or renumbering later steps", async()=>{
  const split = new ScriptedClient([{name:"refine_step",args:{reason:"Two independent checks",subtasks:[
    {title:"Inside",instruction:"Check the inside."},{title:"Outside",instruction:"Check the outside."}
  ]}}]);
  const check = new ScriptedClient(["Checks complete."]);
  const clients = [split,check];
  const app = await startAppServer({projectDir:tempDir(),port:0,mock:true,makeClient:()=>clients.shift()!});
  try {
    const {store}=app;
    const before=store.snapshotId();
    const ref=store.addReference({bytes:tinyPng(),mime:"image/png",kind:"upload",title:"A"});
    store.savePlan({id:"old",goal:"Inspect",status:"approved",createdAt:"now",updatedAt:"now",
      request:{text:"Audit this model",referenceIds:[]},steps:[
        {status:"done",summary:"Previously done"},{status:"failed",error:"Output too long",runId:"old-failure"},{status:"pending"}],
      subtasks:[{id:"initial",title:"Initial",instruction:"Read"},
        {id:"audit",title:"Audit",instruction:"Check both sides with "+ref.id,doneWhen:"Both sides checked."},
        {id:"verify",title:"Verify",instruction:"Verify"}]});
    const post = (action:string,index:number,subtaskId:string)=>fetch(app.url+"/api/plans/old/"+action,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({index,subtaskId})});
    assert.equal((await post("split-step",2,"verify")).status,409);
    assert.equal((await post("split-step",1,"audit")).status,200);
    const plan=await waitFor(async()=>{
      const p=store.getPlan("old")!;
      return p.splits?.length ? p : null;
    });
    assert.deepEqual(plan.subtasks.map(s=>s.label),["1","2a","2b","3"]);
    assert.equal(plan.steps[0].summary,"Previously done");
    assert.equal(plan.subtasks[3].id,"verify");
    assert.deepEqual(plan.steps.map(s=>s.status),["done","pending","pending","pending"]);
    assert.equal(store.getRun(plan.splits![0].runId)?.refinement?.trigger,"user");
    assert.deepEqual(plan.splits![0].previousRuns,["old-failure"]);
    assert.equal((await post("run-step",1,"audit")).status,409);
    assert.equal((await post("split-step",1,"audit.a")).status,400);
    assert.equal((await post("run-step",1,"audit.a")).status,200);
    await waitFor(async()=>store.getPlan("old")!.steps[1].status==="done" ? true : null);
    const prompt=JSON.stringify(check.seen[0]);
    assert.match(prompt,/Both sides checked/);
    assert.match(prompt,/PLAN STEP 2a\/3/);
    assert.match(prompt,/image_url/);
    assert.equal(store.snapshotId(),before);
    assert.equal(store.listProposals().length,0);
  } finally { await app.close(); }
});

test("reference editor rejects stale writes and reuses identical uploads without losing marks",async()=>{
  const app=await startAppServer({projectDir:tempDir(),port:0,mock:true});
  try {
    const upload=async()=> (await fetch(app.url+"/api/upload",{method:"POST",
      headers:{"x-reuse":"true"},body:new Uint8Array(tinyPng())})).json();
    const ref=(await upload()).reference.id;
    const url=app.url+"/api/annotations";
    const read=async()=> (await fetch(url+"?ref="+ref)).json();
    const edit=async(data:unknown)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    const first={...await read(),action:"save",label:"Entry",intent:"layout"};
    assert.equal((await edit({...first,projectId:"unrelated"})).status,409);
    assert.equal((await edit({...first,snapshot:"old"})).status,409);
    assert.equal((await edit({...first,shape:"point"})).status,400);
    assert.equal((await edit(first)).status,200);
    assert.equal((await edit(first)).status,409);
    const again=await upload();
    assert.equal(again.reused,true);
    assert.equal(again.reference.id,ref);
    assert.equal(app.store.listReferences().length,1);
    const next=await read();
    assert.equal(next.marks[0].source,"user");
    const hits=await (await fetch(url+"/search?q=entry")).json();
    assert.equal(hits.marks[0].ref,ref);
    assert.equal((await edit({...next,action:"remove",id:next.marks[0].id})).status,200);
    assert.deepEqual((await read()).marks,[]);
  } finally { await app.close(); }
});

const roofRepair = [
  {name:"save_artifact",args:{id:"joint",summary:"East seam measured",rows:{gap:{mm:132}}}},
  {name:"run_script",args:{name:"tray-stop",density:50,code:'const s=stack({w:30,d:10,h:15});s.box([0,0,0],[29,9,14],"#45515e");return s;'}},
  {name:"edit_scene",args:{ops:[{op:"place",objectId:"tray-stop",at:[133.6,265.6,19.468],anchor:"origin"}]}}
];

async function interruptedStep(dir:string) {
  const app=await startAppServer({projectDir:dir,port:0,makeClient:()=>new ScriptedClient(roofRepair)});
  try {
    const {store}=app;
    store.addRevision(store.loadCurrentWorld(),{reason:"Baseline"});
    store.savePlan({id:"roof",createdAt:"now",updatedAt:"now",goal:"Roof",status:"approved",
      request:{text:"Fit the roof.",referenceIds:[]},steps:[{status:"pending"}],
      subtasks:[{id:"t5.c",title:"Join",instruction:"Check the returns and close any slot."}]});
    const response=await fetch(app.url+"/api/plans/roof/run-step",{method:"POST",body:"{}"});
    assert.equal(response.status,200);
    const {runId}=await response.json();
    await waitFor(async()=>store.getPlan("roof")!.steps[0].status==="failed"?true:null);
    const run=store.getRun(runId)!;
    assert.equal(run.stepDraft?.savedChanges,2);
    assert.match(run.error!,/draft saved privately/);
    assert.equal(store.listProposals().length,0);
    assert.equal(store.loadCurrentWorld().instances.length,0);
    assert.equal(store.loadStepDraft("roof")?.runId,runId);
    assert.equal(fs.readdirSync(path.join(dir,"workspace","drafts","roof.json.blobs")).length,1);
    assert.deepEqual(fs.readdirSync(path.join(dir,"objects")),[]);
    return runId as string;
  } finally {await app.close()}
}

test("recover a plan after placement and restart without replaying tools or accepting the draft",async()=>{
  const dir=tempDir();
  const source=await interruptedStep(dir);
  const resumed=new ScriptedClient([
    {name:"inspect_object",args:{objectId:"tray-stop"}},
    {name:"render_view",args:{of:"draft",view:"top"}},
    {name:"validate_scene",args:{}},
    {name:"submit_proposal",args:{summary:"Review the recovered repair."}},"Review it."
  ]);
  const app=await startAppServer({projectDir:dir,port:0,makeClient:()=>resumed});
  const get=async()=> (await (await fetch(app.url+"/api/state")).json()).plans[0];
  const post=(resumeRunId:string)=>fetch(app.url+"/api/plans/roof/run-step",{
    method:"POST",body:JSON.stringify({index:0,subtaskId:"t5.c",resumeRunId})});
  try {
    const {store}=app;
    const plan=store.getPlan("roof")!;
    plan.steps[0].status="running"; // process died before the final plan write
    store.savePlan(plan);
    assert.deepEqual((await get()).recovery,{index:0,runId:source,count:2,revision:2});
    assert.equal((await post("different-attempt")).status,409);
    assert.equal(resumed.seen.length,0);
    const response=await post(source);
    assert.equal(response.status,200);
    const {runId}=await response.json();
    await waitFor(async()=>store.getPlan("roof")!.steps[0].status==="awaiting_review"?true:null);
    assert.match(JSON.stringify(resumed.seen[0]),/PRIVATE DRAFT RESTORED/);
    assert.match(JSON.stringify(resumed.seen[0]),/tray-stop/);
    assert.equal(store.getRun(runId)?.stepDraft?.resumedFrom,source);
    assert.deepEqual(store.getRun(runId)?.toolCalls.filter(t=>t.error),[]);
    assert.equal(store.loadStepDraft("roof"),null);
    assert.deepEqual(fs.readdirSync(path.join(dir,"workspace","drafts")),[]);
    assert.equal(store.planArtifacts("roof").length,1);
    assert.equal(store.info().currentRevision,2);
    assert.deepEqual(store.loadCurrentWorld().instances,[]);
    const proposals=store.listProposals();
    assert.equal(proposals.length,1);
    const proposal=proposals[0] as unknown as import("../src/agent/changes.ts").ProposalRecord;
    assert.equal(proposal.status,"pending");
    assert.equal(proposal.changes.length,2);
    assert.deepEqual(proposal.changes.find(c=>c.instance)?.instance?.origin,[133600,265600,19468]);
    // Crash window after submission but before linking the review card.
    plan.steps[0]={status:"running",runId};
    store.savePlan(plan);
    assert.equal((await get()).steps[0].proposalId,proposal.id);
    assert.equal((await post(runId)).status,400);
  } finally {await app.close()}
});

test("recovery respects pending locks, exact snapshots after undo, and start fresh",async()=>{
  const dir=tempDir();
  const source=await interruptedStep(dir);
  const fresh=new ScriptedClient([{name:"finish_step",args:{status:"done",summary:"No further edits needed."}}]);
  const app=await startAppServer({projectDir:dir,port:0,makeClient:()=>fresh});
  const post=(resumeRunId?:string)=>fetch(app.url+"/api/plans/roof/run-step",{
    method:"POST",body:JSON.stringify({index:0,subtaskId:"t5.c",resumeRunId})});
  try {
    const {store}=app;
    const lock={id:"p-lock",runId:"other",status:"pending",createdAt:"now",summary:"other",
      changes:[{id:"test",kind:"add_object",status:"pending",lock:{type:"object",id:"tray-stop"}}]};
    store.saveProposal(lock);
    assert.equal((await post(source)).status,409);
    store.saveProposal({...lock,status:"rejected",changes:[]});
    store.undo();
    store.addRevision(store.loadCurrentWorld(),{reason:"Divergent history"});
    assert.equal(store.info().currentRevision,2);
    assert.equal((await post(source)).status,409);
    assert.equal(fresh.seen.length,0);
    assert.equal((await post()).status,200);
    await waitFor(async()=>store.getPlan("roof")!.steps[0].status==="done"?true:null);
    assert.doesNotMatch(JSON.stringify(fresh.seen[0]),/PRIVATE DRAFT RESTORED/);
    assert.equal(store.loadStepDraft("roof"),null);
    assert.equal(store.loadCurrentWorld().instances.length,0);
  } finally {await app.close()}
});

test("Hybrid loop protection saves private edits and resumes the original request once, with snapshot checks",
  {skip:!fs.existsSync("/usr/bin/bwrap")},async t=>{
  const root=tempDir();
  const fail={name:"inspect_object",args:{objectId:"missing"}};
  const first=new ScriptedClient([
    {name:"bash",args:{command:`echo 'const s=stack();s.box([0,0,0],[1,1,1],"#00f");return s;' > cube.js`}},
    {name:"build_object",args:{name:"cube",file:"cube.js"}},
    {name:"edit_scene",args:{ops:[{op:"place",objectId:"cube",id:"cube1",at:[0,0,0]}]}},
    fail,fail,fail
  ]);
  const second=new ScriptedClient([{name:"submit_proposal",args:{summary:"Blue cube"}},"Ready"]);
  const clients=[first,second];
  const app=await startAppServer({projectDir:root,port:0,backend:"deepseek",codingWorkspace:"hybrid",makeClient:()=>clients.shift()!});
  t.after(async()=>{await app.close();fs.rmSync(root,{recursive:true,force:true})});
  const post=(body:unknown)=>fetch(app.url+"/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const idle=()=>waitFor(async()=>{
    const s=await (await fetch(app.url+"/api/state")).json();
    return s.activeRun?null:s;
  });
  const start=await (await post({text:"Place a blue cube."})).json();
  const state=await idle();
  assert.equal(app.store.getRun(start.runId)?.resources?.stop,"repeated-failure");
  assert.equal(state.sceneDrafts.length,1);
  assert.equal(state.sceneDrafts[0].count,2);
  assert.equal(state.proposals.length,0);
  assert.equal(state.world.instances.length,0);
  const resume={resumeDraft:state.sceneDrafts[0].id,runId:start.runId,projectId:state.project.id,text:"Injected replacement"};
  assert.equal((await post({...resume,projectId:"elsewhere"})).status,409);
  app.store.addRevision(app.store.loadCurrentWorld(),{reason:"other edit"});
  assert.equal((await post(resume)).status,409);
  app.store.undo();
  assert.equal((await post(resume)).status,200);
  const done=await idle();
  assert.equal(done.sceneDrafts.length,0);
  assert.equal(done.proposals.length,1);
  assert.equal(done.world.instances.length,0);
  assert.match(JSON.stringify(second.seen[0]),/PRIVATE DRAFT RESTORED/);
  assert.doesNotMatch(JSON.stringify(second.seen[0]),/Injected replacement/);
  assert.equal((await post(resume)).status,409);
});

test("during a build, metadata stays editable while stale writes, revisions and a second model call are blocked",async()=>{
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  const app=await startAppServer({projectDir:tempDir(),port:0,mock:true,makeClient:()=>({
    model:"paused",backend:"fixture",async chat(){
      await gate;
      return {content:"Done",toolCalls:[],finish:"stop"};
    },
  })});
  try {
    const {store}=app;
    const world=store.loadCurrentWorld();
    addObject(world,runScript('const s=stack();s.box([0,0,0],[1,1,1],"#aaa");return s;', {name:"floor",density:20}));
    placeInstance(world,{id:"floor",objectId:"floor",at:[0,0,0]});
    store.addRevision(world,{reason:"floor"});
    const ref=store.addReference({bytes:tinyPng(),mime:"image/png",kind:"upload",filename:"floor.png"}).id;
    const get=async(path="state")=>(await fetch(app.url+"/api/"+path)).json();
    const post=async(path:string,data:object)=>fetch(app.url+"/api/"+path,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),
    });
    assert.equal((await post("chat",{text:"Check the floor"})).status,200);
    const mid=await get();
    assert.ok(mid.activeRun?.id);
    const projectId=mid.project.id,snapshotId=mid.revision.snapshotId;
    const marks=()=>get("annotations?ref="+ref);
    const link={...await marks(),action:"save",shape:"whole",label:"Entry",intent:"layout",target:{instanceIds:["floor"]}};
    assert.equal((await post("annotations",link)).status,200);
    assert.equal((await post("annotations",link)).status,409);
    assert.equal((await post("annotations",{...await marks(),action:"preview",feedback:"Move it"})).status,409);
    const instruction={action:"save",projectId,version:mid.brief.version,scope:"project",text:"Use soft light"};
    assert.equal((await post("brief",instruction)).status,200);
    assert.equal((await post("brief",instruction)).status,409);
    const pin={action:"save",projectId,snapshotId,name:"Floor",mode:"walk",presetId:"adult",
      referenceId:ref,opacity:.5,photoLocation:true,previousPin:null,
      camera:{projection:"perspective",eyeMetres:[2,1,1.65],yaw:13,pitch:-15,fov:55,width:480,height:360}};
    assert.equal((await post("views",pin)).status,200);
    assert.equal((await post("views",pin)).status,409);
    assert.equal((await post("chat",{text:"Again"})).status,409);
    assert.equal((await post("undo",{})).status,409);
    assert.equal((await get()).activeRun.id,mid.activeRun.id);
    release();
    await waitFor(async()=>!(await get()).activeRun);
    assert.equal(store.snapshotId(),snapshotId);
    assert.deepEqual((await marks()).marks[0].target.instanceIds,["floor"]);
    assert.equal(store.loadBrief().entries[0].text,"Use soft light");
    assert.equal(store.listViews().length,1);
  } finally {release();await app.close()}
});

test("a later step can be edited during a build without changing the running step or losing a newer edit", async()=>{
  let release!:()=>void;
  const gate=new Promise<void>(r=>{release=r});
  const prompts:string[]=[];
  const app=await startAppServer({projectDir:tempDir(),port:0,mock:true,makeClient:()=>({
    model:"fixture",backend:"scripted",async chat(messages){
      prompts.push(JSON.stringify(messages));
      await gate;
      return {content:"Done",toolCalls:[],finish:"stop"};
    }
  })});
  const state=async()=>await (await fetch(app.url+"/api/state")).json();
  const post=(route:string,data:object={})=>fetch(app.url+"/api/plans/revise/"+route,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
  });
  try {
    app.store.savePlan({id:"revise",goal:"Survey",createdAt:"now",updatedAt:"now",status:"pending_approval",
      request:{text:"Check two sides",referenceIds:[]},steps:[{status:"pending"},{status:"pending"}],
      subtasks:[{id:"north",title:"North",instruction:"See north"},{id:"south",title:"South",instruction:"See south"}]});
    const projectId=(await state()).project.id;
    const change={projectId,index:1,subtaskId:"south",previousInstruction:"See south",previousDoneWhen:"",
      previousRun:null,instruction:"Measure roof opening",doneWhen:"Report the span"};
    assert.equal((await post("edit-step",{...change,projectId:"elsewhere"})).status,409);
    assert.equal((await post("edit-step",{...change,instruction:"  "})).status,400);
    assert.equal((await post("approve")).status,200);
    const before=await state();
    const active={...change,index:0,subtaskId:"north",previousInstruction:"See north",previousRun:before.activeRun.id};
    assert.equal((await post("edit-step",active)).status,409);
    assert.equal((await post("edit-step",change)).status,200);
    assert.equal((await post("edit-step",change)).status,409);
    assert.equal(prompts.length,1);
    release();
    await waitFor(async()=>!(await state()).activeRun);
    assert.equal((await post("edit-step",active)).status,409);
    assert.equal((await post("run-step",{index:1,expectedUpdate:"now"})).status,409);
    assert.equal((await post("run-step",{index:1})).status,200);
    await waitFor(async()=>!(await state()).activeRun);
    assert.match(prompts[1],/Measure roof opening/);
    assert.match(prompts[1],/Report the span/);
    assert.doesNotMatch(prompts[1],/See south/);
  } finally {release();await app.close()}
});

test("Studio pauses incomplete surveys, retries them and safely reopens a legacy survey after rejection",async t=>{
  const dir=tempDir();
  const clients=[
    new ScriptedClient(["T1 stopped. Missing evidence.","Unable to continue."]),
    new ScriptedClient([{name:"finish_step",args:{status:"blocked",summary:"Need a map."}}]),
    new ScriptedClient([{name:"finish_step",args:{status:"done",summary:"Verified the map."}}])
  ];
  const app=await startAppServer({projectDir:dir,port:0,makeClient:()=>clients.shift()!});
  t.after(async()=>{await app.close();fs.rmSync(dir,{recursive:true,force:true})});
  const {store}=app;
  const post=(action:string,data:object={})=>fetch(app.url+"/api/plans/place/"+action,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const idle=()=>waitFor(async()=>{
    const s=await (await fetch(app.url+"/api/state")).json();
    return s.activeRun?null:s.plans[0];
  });
  store.savePlan({id:"place",goal:"Survey then build",createdAt:"now",updatedAt:"now",status:"pending_approval",
    request:{text:"Model the plaza",referenceIds:[]},steps:[{status:"pending"},{status:"pending"},{status:"pending"}],
    subtasks:[{id:"survey",title:"Survey",instruction:"Find a map"}, {id:"build",title:"Build",instruction:"Use the survey"},
      {id:"check",title:"Check",instruction:"Review"}]});
  assert.equal((await post("approve")).status,200);
  let view=await idle();
  assert.equal(view.steps[0].status,"blocked");
  assert.match(view.steps[0].summary,/without a confirmed outcome/);
  for(const action of ["run-step","skip-step","split-step"])
    assert.equal((await post(action,{index:1})).status,409);
  assert.equal((await post("skip-step",{index:0})).status,400);
  assert.equal((await post("run-step")).status,200);
  view=await idle();
  assert.equal(view.steps[0].status,"blocked");
  assert.equal(view.steps[0].summary,"Need a map.");
  const projectId=path.basename(dir);
  assert.equal((await post("edit-step",{index:0,projectId,subtaskId:"survey",previousRun:view.steps[0].runId,
    previousInstruction:"Find a map",previousDoneWhen:"",instruction:"Check the imported map",doneWhen:"Coverage verified"})).status,200);
  assert.equal((await post("run-step",{index:0})).status,200);
  view=await idle();
  assert.equal(view.steps[0].status,"done");
  assert.equal(view.steps[0].previousRuns.length,2);
  const plan=store.getPlan("place")!;
  plan.steps[0].summary="Stopped for missing evidence";
  plan.steps[1]={status:"awaiting_review",proposalId:"p-test",runId:"build-run"};
  store.savePlan(plan);
  const reopen={index:0,projectId,subtaskId:"survey",expectedUpdate:plan.updatedAt};
  for(const status of ["pending","accepted","partial","rejected"]) {
    store.saveProposal({id:"p-test",runId:"build-run",status,createdAt:"now",summary:"Scaffold",changes:[]});
    if(status!=="rejected") {
      assert.deepEqual((await idle()).reopenable,[]);
      assert.equal((await post("reopen-step",reopen)).status,409);
    }
  }
  assert.deepEqual((await idle()).reopenable,[0]);
  assert.equal((await post("reopen-step",{...reopen,expectedUpdate:"old"})).status,409);
  assert.equal((await post("reopen-step",reopen)).status,200);
  view=await idle();
  assert.deepEqual(view.steps.map((s:{status:string})=>s.status),["pending","pending","pending"]);
  assert.deepEqual(view.steps[1].previousRuns,["build-run"]);
  assert.ok(view.reopenedRuns.includes(plan.steps[0].runId));
  assert.equal(store.getProposal("p-test")?.status,"rejected");
  assert.equal((await post("run-step",{index:1})).status,409);
});

test("Hybrid Studio brokers public evidence during a step and the next shell sees the imported image",
  {skip:!fs.existsSync("/usr/bin/bwrap")},async t=>{
  const root=tempDir(),prior=process.env.DEEPSEEK_WEB_TOOLS;
  process.env.DEEPSEEK_WEB_TOOLS="1";
  t.after(()=>{if(prior===undefined)delete process.env.DEEPSEEK_WEB_TOOLS;else process.env.DEEPSEEK_WEB_TOOLS=prior});
  const calls:string[]=[];
  const image="https://example.com/place.png";
  const request=globalThis.fetch;
  const bbox=[2.33,48.86,2.34,48.87];
  const street={type:"way",id:2,tags:{name:"Test road",highway:"residential"},nodes:[1,2],
    geometry:[{lon:2.331,lat:48.861},{lon:2.332,lat:48.862}]};
  const client=Object.assign(new ScriptedClient([
    {name:"bash",args:{command:"ls /scene/refs"}},
    {name:"web_search",args:{query:"museum"}},
    {name:"web_fetch",args:{url:"https://example.com/"}},
    {name:"add_reference",args:{url:image}},
    {name:"bash",args:{command:"test -s /scene/refs/ref-0001.png && grep ref-0001 /scene/references.json"}},
    {name:"load_map",args:{bbox}},
    {name:"query_map",args:{}},
    {name:"finish_step",args:{status:"done",summary:"Found a street and a photo."}}
  ]),{
    async search(){calls.push("search");return [{url:"https://example.com/",title:"Museum"}]},
    async fetchPage(){calls.push("fetch");return {title:"Museum",content:image}}
  });
  const app=await startAppServer({projectDir:root,port:0,backend:"deepseek",codingWorkspace:"hybrid",makeClient:()=>client});
  t.after(async()=>{await app.close();fs.rmSync(root,{recursive:true,force:true})});
  stubImage(t,url=>{assert.equal(String(url),image);return tinyPng()});
  t.mock.method(globalThis,"fetch",async(input:URL|string)=>{
    assert.equal(new URL(input).hostname,"overpass-api.de");
    calls.push("osm");
    return Response.json({elements:[street]});
  });
  const state=()=>request(app.url+"/api/state").then(r=>r.json());
  assert.equal((await state()).providers.deepseek.web,true);
  app.store.savePlan({id:"plaza",goal:"Museum",createdAt:"now",updatedAt:"now",status:"approved",
    request:{text:"Build the plaza",referenceIds:[]},steps:[{status:"pending"},{status:"pending"}],
    subtasks:[{id:"survey",title:"Survey",instruction:"Obtain OSM and photos"},{id:"build",title:"Build",instruction:"Use the survey"}]});
  const start=await (await request(app.url+"/api/plans/plaza/run-step",{method:"POST",body:"{}"})).json();
  const done=await waitFor(async()=>{const s=await state();return s.activeRun?null:s});
  const run=app.store.getRun(start.runId)!;
  assert.deepEqual(run.toolCalls.filter(c=>c.error).map(c=>c.error),[]);
  assert.deepEqual(calls,["search","fetch","osm"]);
  assert.equal(done.maps.length,1);
  assert.equal(done.references.length,1);
  assert.match(run.toolCalls[6].resultText!,new RegExp(done.maps[0].id));
  assert.equal(done.plans[0].steps[0].status,"done");
});

test("live scene controls bind to one active run, keep preview bytes out of polling and wait for cancellation",async t=>{
  const dir=tempDir();
  let called=0,cancels=0;
  let finish!:(r:ModelReply)=>void;
  const app=await startAppServer({projectDir:dir,port:0,makeClient:()=>({
    model:"fixture",backend:"test",
    cancel(){cancels++},
    async chat(){
      if(++called===1)return {content:"UPDATE: Checking the floor.",finish:"tool_calls",toolCalls:[
        {type:"function",id:"a",function:{name:"render_view",arguments:'{"of":"base","view":"top"}'}}
      ]};
      return new Promise<ModelReply>(resolve=>{finish=resolve});
    }
  })});
  t.after(async()=>{finish?.({content:"",toolCalls:[],finish:"stop"});await app.close();fs.rmSync(dir,{recursive:true,force:true})});
  const w=app.store.loadCurrentWorld();
  addObject(w,runScript('const s=stack();s.box([0,0,0],[4,4,0],"#fff");return s;',{name:"floor"}));
  placeInstance(w,{id:"floor",objectId:"floor",at:[0,0,0]});
  app.store.addRevision(w,{reason:"fixture"});
  const post=(path:string,data:object)=>fetch(app.url+"/api/"+path,{method:"POST",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const activity=async()=>(await (await fetch(app.url+"/api/activity")).json()).activeRun;
  const {runId}=await (await post("chat",{text:"Check the floor"})).json();
  const active=await waitFor(async()=>{const r=await activity();return r?.live?.preview?r:null});
  assert.equal(active.live.caption,"Checking the floor.");
  assert.doesNotMatch(JSON.stringify(active),/base64|iVBOR/);
  const preview=app.url+"/api/activity/preview?runId="+runId+"&index="+active.live.preview.index;
  assert.equal((await fetch(preview)).headers.get("content-type"),"image/png");
  assert.equal((await fetch(preview+"0")).status,404);
  assert.equal((await post("activity/stop",{runId:"old"})).status,409);
  assert.equal((await post("activity/guide",{runId,id:"A",text:"x".repeat(1201)})).status,409);
  const note={runId,id:"n1",text:"Keep the doorway"};
  for(let i=0;i<2;i++)assert.equal((await post("activity/guide",note)).status,200);
  assert.equal((await activity()).live.guidance.length,1);
  assert.equal((await post("activity/stop",{runId})).status,200);
  assert.equal((await post("activity/stop",{runId})).status,200);
  assert.equal(cancels,1);
  assert.ok((await activity()).live.stopping);
  assert.equal((await post("activity/guide",{...note,id:"n2"})).status,409);
  assert.equal((await post("chat",{text:"Second build"})).status,409);
  finish({content:"Done",toolCalls:[],finish:"stop"});
  await waitFor(async()=>await activity()?null:true);
  assert.equal((await fetch(preview)).status,404);
  const record=app.store.getRun(runId)!;
  assert.equal(record.interrupted,true);
  assert.equal(record.guidance?.[0].state,"queued");
  assert.equal(record.answer,"Stopped by you.");
  assert.equal((await post("activity/guide",note)).status,409);
});
