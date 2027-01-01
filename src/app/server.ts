import {checkCodingRuntime} from "../agent/coding-workspace.ts";
import {photoIndex,photoEvidence} from "../agent/photos.ts";
import {importMap} from "../agent/maps.ts";
import {candidateLandmarks} from "../agent/landmarks.ts";
import { compareMarks, comparisonImage } from "../agent/comparison.ts";
import { alignmentFeedback,reviewPresentation } from "../agent/alignment.ts";
import { changeMarks, evidence, searchMarks } from "../agent/annotations.ts";
// M1 app server: serves the browser app, project state, chat, review actions,
// uploads, preview/reference images and live viewport renders.

import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyChangeToWorld, buildPreviewWorld, pendingLockMap, type ProposalChange, type ProposalRecord } from "../agent/changes.ts";
import {
  DeepSeekClient,
  DEFAULT_DEEPSEEK_MODEL,
  configuredDeepSeekModel,
  modelSupportsVision,
  webToolsEnabledFromEnv,
  type AgentClient,
} from "../agent/deepseek.ts";
import { hybridSettings } from "../agent/resources.ts";
import { readSceneDraft, readStepDraft } from "../agent/recovery.ts";
import { changeBrief } from "../agent/context.ts";
import { LiveBuild } from "../agent/live-build.ts";
import { runAgentTurn, type ActivityEntry } from "../agent/harness.ts";
import { canSplit, installRefinement, isResolvedStepStatus, planBlocker, planView, type PlanRecord, type PlanStepState } from "../agent/plan.ts";
import {CODEX_DEEPSEEK_MODEL} from "../agent/codex-deepseek.ts";
import { CodexClient, configuredCodexModel, CODEX_EFFORT } from "../agent/codex.ts";
import { MockDeepSeekClient } from "../agent/mock.ts";
import {
  acceptAllRemaining,
  acceptChange,
  acceptChanges,
  rejectAllRemaining,
  rejectChange,
  rejectChanges,
} from "../agent/review.ts";
import { pickWithSelectionCamera, resolveSelection, validateSelectionCameraMetres, type SelectionCameraMetres, type SelectionGroup } from "../agent/selection.ts";
import { ILLUSTRATED_FAR_M, resolvePerspectiveCamera, equivalentLens, verticalFov, type CameraSpec, type Vec3 } from "../core/camera.ts";
import { instanceScale, rotatedDims, type ObjectVersion, type World } from "../core/model.ts";
import { encodePng, withCameraMetadata } from "../core/png.ts";
import { previousDraft, prepareReview, type ReviewBatch } from "../agent/revision.ts";
import { reviewGroups, reviewItems } from "../agent/review-items.ts";
import { editPlacement, previewPlacement } from "./placements.ts";
import { prepareSketch } from "../agent/sketch.ts";
import { ViewportRenderer } from "./viewport.ts";
import { groupSummaries } from "../core/groups.ts";
import { compositeSky } from "../core/sky.ts";
import { poster } from "../core/illustration.ts";
import { validateLighting, type Lighting } from "../core/lighting.ts";
import { WALK_PRESETS } from "../core/walk.ts";
import { instanceBoundsMetres, probe } from "../core/spatial.ts";
import { validateScene } from "../core/validation.ts";
import { buildNavGrid } from "../core/navigate.ts";
import { partContainsVoxel, partVolume } from "../core/semantic.ts";
import { ProjectStore, newId, objectMeta, sameObjectMeta, sniffImageMime, type ReferenceMeta } from "../store/project.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INDEX_HTML_PATH = path.join(HERE, "index.html");

export type Backend="deepseek"|"codex"|"codex-deepseek";
export function isBackend(value:unknown):value is Backend {
  return value==="deepseek" || value==="codex" || value==="codex-deepseek";
}

export interface AppServerOptions {
  projectDir: string;
  /** Folder that contains project folders for the UI Open/Create menu (default: parent of projectDir). */
  projectsRoot?: string;
  port?: number;
  host?: string;
  /** Use the scripted mock agent instead of DeepSeek (keyless demo/tests). */
  mock?: boolean;
  codingWorkspace?:boolean | "sdk" | "hybrid";
  trialPrompts?:Record<string,[string,string]>;
  trialGuide?:{label:string;projects:Record<string,{prompts:[string,string];followupRef?:string;round:1|2|"both"}>};
  backend?: Backend;
  /** Optional injected client factory (tests). */
  makeClient?: (backend:Backend) => AgentClient;
}

export interface AppServerHandle {
  server: http.Server;
  port: number;
  url: string;
  store: ProjectStore;
  close(): Promise<void>;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(text)),
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function sendText(res: http.ServerResponse, status: number, text: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

async function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, "Request body is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", (err) => reject(err));
  });
}

async function readJsonBody(req: http.IncomingMessage, limit = 512 * 1024): Promise<Record<string, unknown>> {
  const buf = await readBody(req, limit);
  if (buf.length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(buf.toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON body.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, "JSON body must be an object.");
  }
  return parsed as Record<string, unknown>;
}

function floatParam(url: URL, key: string): number | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new HttpError(400, `invalid ${key}`);
  return n;
}

function presentation(light: unknown, quality: unknown) {
  const settings: { lighting?: Lighting; quality?: "edges" | "full" } = {};
  if (light !== undefined) {
    try { settings.lighting = validateLighting(light); }
    catch (e) { throw new HttpError(400, String(e)); }
  }
  if (quality !== undefined) {
    if (quality !== "edges" && quality !== "full") throw new HttpError(400, "Invalid sampling quality");
    // Ink and contact shading need a single visible cell per pixel.
    if (!settings.lighting?.illustrated) settings.quality = quality;
  }
  return settings;
}

function intParam(url: URL, key: string, fallback: number): number {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new HttpError(400, `invalid ${key}`);
  return n;
}

function tripleParam(url: URL, key: string): Vec3 | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) throw new HttpError(400, `invalid ${key}`);
  return [parts[0], parts[1], parts[2]];
}

function clipParam(url: URL, key: string): [number, number] | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) throw new HttpError(400, `invalid ${key}`);
  if (parts[0] >= parts[1]) throw new HttpError(400, "clip range is empty");
  return [parts[0], parts[1]];
}

function contentTypeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "application/octet-stream";
}

function headerDecoded(req: http.IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name];
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function startAppServer(options: AppServerOptions): Promise<AppServerHandle> {
  const host = options.host ?? "127.0.0.1";
  const portWanted = options.port ?? 4400;
  if (!Number.isInteger(portWanted) || portWanted < 0 || portWanted > 65535) {
    throw new Error(`invalid port ${portWanted}`);
  }
  const codingWorkspace=!options.mock && (options.codingWorkspace ?? false);
  // Keep the controlled study runners on their original prompt and tool surface.
  const studioHybrid=codingWorkspace==="hybrid" && !options.trialGuide && !options.trialPrompts
    ? hybridSettings(configuredDeepSeekModel()) : undefined;
  if(codingWorkspace) {
    if(!["localhost","127.0.0.1","::1"].includes(host))throw Error("The coding workspace requires a loopback host.");
    await checkCodingRuntime();
  }
  let projectDir = path.resolve(options.projectDir);
  let store = ProjectStore.open(projectDir, { createIfMissing: true, name: path.basename(projectDir) });
  const projectsRoot = path.resolve(options.projectsRoot ?? path.dirname(projectDir));
  const mock = options.mock === true;
  const backend=options.backend ?? process.env.ASH_BACKEND ?? "deepseek";
  if(!isBackend(backend))throw Error("ASH_BACKEND must be deepseek, codex or codex-deepseek.");
  const codexModel=configuredCodexModel(),deepseekModel=configuredDeepSeekModel();
  const model = mock ? "mock-apartment" : backend==="codex" ? codexModel : backend==="codex-deepseek" ? CODEX_DEEPSEEK_MODEL : deepseekModel;
  const visionCapable = mock ? true : modelSupportsVision(model);
  // The app brokers research. The shell still runs without networking.
  const webEnabled = !mock && !options.trialGuide && !options.trialPrompts &&
    codingWorkspace!=="sdk" && webToolsEnabledFromEnv();
  const environmentModule = stripTypeScriptTypes(fs.readFileSync(path.join(HERE, "../core/environment.ts"), "utf8"));
  const fixturesModule = stripTypeScriptTypes(fs.readFileSync(path.join(HERE, "../core/fixtures.ts"), "utf8"));
  const cameraModule = stripTypeScriptTypes(fs.readFileSync(path.join(HERE, "../core/camera.ts"), "utf8"));
  const walkModule = stripTypeScriptTypes(fs.readFileSync(path.join(HERE, "../core/walk.ts"), "utf8"));
  const geometryModule = stripTypeScriptTypes(fs.readFileSync(path.join(HERE,"../core/reference-geometry.ts"),"utf8"));
  const minimapModule=fs.readFileSync(path.join(HERE,"minimap.js"),"utf8");
  const mentionsModule=fs.readFileSync(path.join(HERE,"mentions.js"),"utf8");
  const mapsModule=fs.readFileSync(path.join(HERE,"maps.js"),"utf8");
  const pairModule=fs.readFileSync(path.join(HERE,"pair-review.js"),"utf8");
  const alignmentModule=fs.readFileSync(path.join(HERE,"alignment.js"),"utf8");
  const reviewModule = fs.readFileSync(path.join(HERE,"visual-review.js"),"utf8");
  const liveModule = fs.readFileSync(path.join(HERE,"live.js"),"utf8");
  const annotationModule = fs.readFileSync(path.join(HERE,"annotations.js"),"utf8");
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  let codex:CodexClient|undefined;
  function makeClient(req:http.IncomingMessage):AgentClient {
    const selected=req.headers["x-ash-backend"] ?? backend;
    if(!isBackend(selected))throw new HttpError(400,"Unknown Ash backend.");
    if(options.makeClient)return options.makeClient(selected);
    if(mock)return new MockDeepSeekClient();
    if(selected==="codex-deepseek")return codex=new CodexClient({deepseek:true});
    if(selected==="codex")return codex=new CodexClient({model:codexModel});
    return new DeepSeekClient({model:deepseekModel});
  }

  function liveBuild(client:AgentClient){
    if(options.trialGuide || options.trialPrompts)return;
    return new LiveBuild(!client.nativeTools && !mock,()=>{
      if(client.nativeTools)client.close?.();
      else client.cancel?.();
    });
  }
  let activeRun: { live?:LiveBuild; id: string; startedAt: string; request: string; activity: ActivityEntry[]; planId?: string; subtaskId?: string; objectEditId?: string } | null = null;
  let navCache: {
    key: string;
    cellMetres: number;
    grid: { min: [number, number, number]; dims: [number, number, number]; bits: Uint8Array };
  } | null = null;

  function buildState(): Record<string, unknown> {
    const info = store.info();
    const world = store.loadCurrentWorld();
    const mpu = world.metersPerUnit ?? 1;
    const objects = Object.values(world.objects)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((o) => ({
        id: o.id,
        name: o.name,
        w: o.w,
        d: o.d,
        h: o.h,
        density: o.density,
        metres: [o.w / o.density, o.d / o.density, o.h / o.density],
        voxels: o.stats.voxels,
        colors: o.stats.colors,
        hash: o.hash,
        seed: o.seed,
        parts: (o.parts ?? []).map((p) => ({
          id: p.id,
          kind: p.kind,
          label: p.label,
          parentId: p.parentId,
          source: p.source,
        })),
      }));
    let maxHeightM = 0;
    const instances = world.instances.map((inst) => {
      const obj = world.objects[inst.objectId];
      if (!obj) {
        return {
          id: inst.id,
          objectId: inst.objectId,
          yaw: inst.yaw,
          centreMetres: [0, 0, 0],
          footprintMetres: [0, 0],
          heightMetres: 0,
          missing: true,
        };
      }
      const { rw, rd } = rotatedDims(obj, inst.yaw);
      const scale = instanceScale(obj, world);
      const cx = (inst.origin[0] + (rw * scale) / 2) * mpu;
      const cy = (inst.origin[1] + (rd * scale) / 2) * mpu;
      const cz = inst.origin[2] * mpu;
      const heightM = obj.h * scale * mpu;
      maxHeightM = Math.max(maxHeightM, cz + heightM);
      return {
        id: inst.id,
        objectId: inst.objectId,
        yaw: inst.yaw,
        originMetres: [inst.origin[0] * mpu, inst.origin[1] * mpu, inst.origin[2] * mpu],
        centreMetres: [cx, cy, cz],
        footprintMetres: [rw * scale * mpu, rd * scale * mpu],
        heightMetres: heightM,
      };
    });
    const proposals = (store.listProposals() as unknown as ProposalRecord[])
      .slice()
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const counts=new Map<string,{marks:number,suggested:number}>();
    for (const m of store.loadAnnotations().marks) {
      const row=counts.get(m.ref) ?? {marks:0,suggested:0};
      row.marks++;
      if(m.source==="suggested") row.suggested++;
      counts.set(m.ref,row);
    }
    const chat = store.loadChat();
    const snapshotId=store.snapshotId();
    const photos=photoIndex(chat.messages);
    const references = store.listReferences().map((r) => ({ ...r, ...counts.get(r.id),
      photo:photoEvidence(photos.get(r.id),snapshotId),url: `/references/${r.filename}` }));
    const proposalStatusById = new Map(proposals.map((p) => [p.id, p.status]));
    const locks=pendingLockMap(proposals);
    const sceneDrafts=studioHybrid && !activeRun ? store.sceneDraftKeys().flatMap(id=>{
      try{
        const draft=store.loadStepDraft(id);
        if(!draft || proposals.some(p=>p.runId===draft.runId))return [];
        readSceneDraft(store,id,draft.runId,snapshotId,locks);
        return [{id,runId:draft.runId,messageId:draft.stepId,count:draft.changes.length}];
      }catch{return []}
    }):[];
    const plans = store
      .listPlans()
      .slice()
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map(plan => {
        reconcileRunning(plan,proposals);
        const view=planView(plan,proposalStatusById);
        const index=view.steps.findIndex(step=>step.status==="failed");
        const runId=view.steps[index]?.runId;
        if(!runId || view.status!=="approved")return view;
        try {
          const draft=readStepDraft(store,view,index,runId,snapshotId,locks);
          return {...view,recovery:{index,runId,count:draft.changes.length,revision:draft.revision}};
        } catch {return view}
      });
    const objectEdits: Record<string, unknown> = {};
    for (const rec of store.listObjectEdits()) objectEdits[rec.objectId] = rec;
    const brief = store.loadBrief();
    const trial=options.trialGuide?.projects[path.basename(projectDir)];
    return {
      trialGuide:trial && {...trial,label:options.trialGuide!.label},
      views: store.listViews(),
      sceneLight:store.loadSceneLight(),
      brief: {
        version: brief.version, entries: brief.entries, suggestions: brief.suggestions ?? [], canUndo: !!brief.previous,
        groups: (world.groups ?? []).map(({ id, label }) => ({ id, label })),
      },
      project: {
        id: path.basename(projectDir),
        name: info.name,
        metersPerUnit: mpu,
        defaultDensity: info.defaultDensity,
        currentRevision: info.currentRevision,
        maxRevision: info.maxRevision,
      },
      revision: { snapshotId, current: info.currentRevision, max: info.maxRevision, revisions: store.listRevisions() },
      world: { metersPerUnit: mpu, objects, instances, maxHeightM, groupCount: world.groups?.length ?? 0 },
      proposals: proposals.map(p => ({ ...p, reviewItems: reviewItems(p, world) })),
      plans:plans.map(p=>({...p,blockedBy:planBlocker(plans,p),reopenable:reopenable(p)})),
      objectEdits,
      chat: chat.messages,sceneDrafts,
      references,maps:store.maps(),
      activeRun,
      mock,
      model,
      codingWorkspace,
      trialPrompts:options.trialPrompts?.[path.basename(projectDir)],
      backend:mock?"mock":backend,
      providers:mock?undefined:{
        deepseek:{model:deepseekModel,vision:modelSupportsVision(deepseekModel),web:webEnabled},
        "codex-deepseek":{model:CODEX_DEEPSEEK_MODEL,effort:CODEX_EFFORT,vision:true,web:false},
        codex:{model:codexModel,effort:CODEX_EFFORT,vision:true,web:false}
      },
      defaultModel: DEFAULT_DEEPSEEK_MODEL,
      visionCapable,
      webEnabled:backend==="deepseek" && webEnabled,
    };
  }

  function itemId(value: unknown): string | undefined {
    if (value == null) return undefined;
    if (typeof value !== "string" || !/^c[0-9]+$/.test(value)) throw new HttpError(400, "Invalid review item");
    return value;
  }

  function scopedProposal(p: ProposalRecord, item?: string): ProposalRecord {
    if (!item) return p;
    const changes = reviewGroups(p).find(group => group[0].id === item && group[0].status === "pending");
    if (!changes) throw new HttpError(409, "Review item no longer pending. Refresh the scene.");
    return { ...p, changes };
  }

  function sceneKey(proposalId?: string | null, item?: string): string {
    const base = store.snapshotId();
    if (!proposalId) return base;
    const proposal = store.getProposal(proposalId) as ProposalRecord | null;
    if (!proposal) throw new HttpError(404, "proposal not found");
    return base + "|" + proposalId + "|" + proposal.changes.filter((c) => c.status === "pending").length + (item ? "|" + item : "");
  }

  function checkFrame(key: unknown, proposalId?: string, item?: string): void {
    if (key !== undefined && key !== sceneKey(proposalId, item)) {
      throw new HttpError(409, "The scene changed. Refresh and select again.");
    }
  }

  const viewportRenderer = new ViewportRenderer();
  async function renderForUI(url: URL, postedLighting?: unknown) {
    const view = url.searchParams.get("view") ?? "accepted";
    if (view !== "accepted" && view !== "proposal" && view !== "object") {
      throw new HttpError(400, "view must be accepted, proposal or object");
    }
    const w = intParam(url, "w", 800);
    const h = intParam(url, "h", 600);
    if (w < 64 || w > 1024 || h < 64 || h > 1024) throw new HttpError(400, "size must be 64..1024 per side");
    const accepted = store.loadCurrentWorld();
    let world: World;
    const item = itemId(url.searchParams.get("reviewId"));
    let proposalId: string | null = null;
    let objectId: string | null = null;
    let variant: string | null = null;
    const previous=view==="proposal" && url.searchParams.get("previous")==="1";
    if (view === "proposal") {
      proposalId = url.searchParams.get("proposalId") ?? "";
      if(previous) {
        const p=store.getProposal(proposalId) as ProposalRecord|null;
        if(!p || item)throw new HttpError(400,"Choose a revised proposal.");
        try {world=previousDraft(store,p,accepted)}
        catch(e) {throw new HttpError(409,(e as Error).message)}
      } else world = previewWorldFor(proposalId, item, accepted);
    } else if (view === "object") {
      objectId = url.searchParams.get("objectId") ?? "";
      variant = url.searchParams.get("variant") ?? "accepted";
      if (!objectId) throw new HttpError(400, "view=object needs objectId");
      if (variant !== "accepted" && variant !== "candidate") throw new HttpError(400, "variant must be accepted or candidate");
      let obj: ObjectVersion | undefined;
      if (variant === "candidate") {
        const rec = store.getObjectEdit(objectId);
        if (!rec?.candidate) throw new HttpError(404, "no candidate for this object");
        obj = store.loadObjectVersion(rec.candidate.object);
      } else {
        obj = accepted.objects[objectId];
      }
      if (!obj) throw new HttpError(404, "object not found");
      const mpu = accepted.metersPerUnit ?? 1;
      world = {
        ...(accepted.metersPerUnit !== undefined ? { metersPerUnit: mpu } : {}),
        palette: accepted.palette,
        objects: { [objectId]: obj },
        instances: [{ id: "__object_preview__", objectId, origin: [0, 0, 0], yaw: 0 }],
      };
    } else {
      world = accepted;
    }
    const diff = view === "proposal" && url.searchParams.get("diff") === "1";
    if (world.instances.length === 0 && url.searchParams.get("projection") !== "perspective" && !(diff && accepted.instances.length) &&
        !(url.searchParams.has("center") && url.searchParams.has("scale"))) {
      throw new HttpError(400, "No placed geometry yet — ask the agent to build and place something first.");
    }
    let light = postedLighting;
    if (postedLighting === undefined && url.searchParams.has("lighting")) {
      try { light = JSON.parse(url.searchParams.get("lighting")!); }
      catch { throw new HttpError(400, "Invalid lighting JSON"); }
    }
    const settings = presentation(diff ? undefined : light, diff ? undefined : url.searchParams.get("quality") ?? undefined);
    const transparent = settings.lighting?.illustrated && url.searchParams.get("transparent")==="1";
    const style = transparent ? {...settings,transparent} : settings;
    if (view === "object" && style.lighting?.environment) style.lighting.environment.visible = false;
    function emptyFrame(elevation: number, perspective?: {yaw:number;pitch:number;fov:number}) {
      const frame = {width:w, height:h, pixels:new Uint32Array(w*h)};
      if (!transparent) compositeSky(frame,{elevation,perspective},style.lighting);
      return encodePng(style.lighting?.illustrated ? poster(frame) : frame);
    }
    const mpu = world.metersPerUnit ?? 1;
    const key = sceneKey(proposalId, item)+(previous?"|previous":"");
    const object = objectId ? world.objects[objectId] : undefined;
    // Part boxes may change independently from the geometry snapshot.
    const parts = Object.values(world.objects).map(o=>o.parts?.map(p=>[p.id,p.kind,p.boxes]));
    const renderKey = JSON.stringify([projectDir, key, objectId, variant, object?.hash, object?.density,parts]);
    const projection = url.searchParams.get("projection") ?? "orthographic";
    if (projection !== "orthographic" && projection !== "perspective") {
      throw new HttpError(400, "projection must be orthographic or perspective");
    }
    if (projection === "perspective") {
      if (view === "object") throw new HttpError(400, "perspective rendering is available for world views only");
      const eyeM = tripleParam(url, "eye");
      if (!eyeM) throw new HttpError(400, "perspective render needs eye=x,y,z in metres");
      const yaw = floatParam(url, "yaw") ?? 0;
      const pitch = floatParam(url, "pitch") ?? 0;
      const mm=floatParam(url,"focalMm");
      if(mm!==undefined && (mm<=0 || url.searchParams.has("fov")))throw new HttpError(400,"Use a positive focalMm or vertical fov.");
      const fov=mm!==undefined ? verticalFov(mm,w/h) : floatParam(url,"fov") ?? 70;
      if(fov<10 || fov>150)throw new HttpError(400,"Choose a lens giving 10–150 degrees vertical field of view.");
      const focalMm=equivalentLens(fov,w/h);
      const nearM = floatParam(url, "near") ?? 0.03;
      const farM = floatParam(url, "far") ?? (style.lighting?.illustrated ? ILLUSTRATED_FAR_M : 1000);
      if (!(nearM > 0) || !(farM > nearM)) throw new HttpError(400, "near must be > 0 and far must be > near");
      const clipM = clipParam(url, "clip");
      const clip = clipM ? ([clipM[0] / mpu, clipM[1] / mpu] as [number, number]) : undefined;
      const eye = eyeM.map(n => n / mpu) as Vec3;
      const perspective = { eye, yaw, pitch, fov, near: nearM / mpu, far: farM / mpu };
      const t0 = performance.now();
      let img;
      try {
        if (!world.instances.length && !(diff && accepted.instances.length)) {
          const cam = resolvePerspectiveCamera(perspective);
          return { png: emptyFrame(0,cam),
            meta:{ ...style, view, proposalId, sceneKey:key, projection:"perspective", eyeMetres:eyeM,
              yaw:cam.yaw, pitch:cam.pitch, fov:cam.fov, focalMm, nearMetres:nearM, farMetres:farM,
              width:w, height:h, opaquePixels:0, ms:0, diff } };
        }
        img = await viewportRenderer.render(renderKey, world, {
          ...style, perspective, size: [w, h], ...(clip ? { clip } : {}),
        }, diff ? accepted : undefined);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
      const ms = performance.now() - t0;
      const png = img.png;
      const pmeta = img.meta.perspective!;
      const obstruction = world.metersPerUnit && probe(world, eyeM, [1,0,0], 0.000001);
      return {
        png,
        meta: {
          ...style, lampActive:img.meta.lampActive, activeLamps:img.meta.activeLamps,
          view,
          proposalId,
          sceneKey: key,
          projection: "perspective",
          diff,
          eyeBlocked: !!(obstruction && obstruction.hit && obstruction.distance === 0),
          eyeMetres: eyeM,
          yaw: pmeta.yaw,
          pitch: pmeta.pitch,
          fov: pmeta.fov, focalMm,
          nearMetres: nearM,
          farMetres: farM,
          width: img.width,
          height: img.height,
          opaquePixels: img.meta.opaquePixels,
          ms: Math.round(ms),
        },
      };
    }
    const camera: CameraSpec = {};
    const yaw = floatParam(url, "yaw");
    const elevation = floatParam(url, "elevation");
    const center = tripleParam(url, "center");
    const scalePerM = floatParam(url, "scale");
    const clipM = clipParam(url, "clip");
    if (yaw !== undefined) camera.yaw = yaw;
    if (elevation !== undefined) camera.elevation = elevation;
    if (center) camera.target = [center[0] / mpu, center[1] / mpu, center[2] / mpu];
    if (scalePerM !== undefined) {
      if (scalePerM <= 0) throw new HttpError(400, "scale must be > 0");
      camera.scale = scalePerM * mpu;
    }
    const clip: [number, number] | undefined = clipM ? [clipM[0] / mpu, clipM[1] / mpu] : undefined;
    if (!world.instances.length && !(diff && accepted.instances.length) && center && scalePerM) {
      return { png: emptyFrame(elevation ?? 35),
        meta: { ...style, sceneKey:key, view, proposalId, width:w, height:h, yaw:yaw ?? 45,
          elevation:elevation ?? 35, scale:scalePerM, center, opaquePixels:0, ms:0, clipMetres:clipM } };
    }
    const t0 = performance.now();
    let img;
    try {
      img = await viewportRenderer.render(renderKey, world, { ...style, camera, size: [w, h], clip, exactFit: true }, diff ? accepted : undefined);
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : String(e));
    }
    const ms = performance.now() - t0;
    const png = img.png;
    const meta = {
      ...style, lampActive:img.meta.lampActive, activeLamps:img.meta.activeLamps,
      diff,
      sceneKey: key,
      ...(clipM ? { clipMetres: clipM } : {}),
      view,
      proposalId,
      ...(objectId ? { objectId, variant } : {}),
      width: img.width,
      height: img.height,
      yaw: img.meta.yaw,
      elevation: img.meta.elevation,
      scale: img.meta.scale / mpu,
      center: img.meta.target.map((v) => v * mpu),
      opaquePixels: img.meta.opaquePixels,
      ms: Math.round(ms),
    };
    return { png, meta };
  }

  function previewWorldFor(proposalId: string, item?: string, accepted = store.loadCurrentWorld()): World {
    const raw = store.getProposal(proposalId);
    if (!raw) throw new HttpError(404, "proposal not found");
    const proposal = raw as unknown as ProposalRecord;
    if (!Array.isArray(proposal.changes)) proposal.changes = [];
    try {
      return buildPreviewWorld(accepted, scopedProposal(proposal, item), meta => store.loadObjectVersion(meta), true);
    } catch (e) {
      throw new HttpError(409, e instanceof Error ? e.message : "Cannot preview change.");
    }
  }

  function proposalStatusMap(): Map<string, string> {
    const map = new Map<string, string>();
    for (const p of store.listProposals() as unknown as ProposalRecord[]) map.set(p.id, p.status);
    return map;
  }

  function restoreSketch(sketch:import("../agent/sketch.ts").Sketch){
    const {path:rel,...trace}=sketch;
    try {return {...trace,png:store.readSketch(rel)}}
    catch {throw new HttpError(409,"The original sketch is unavailable.")}
  }

  function messageContext(body: Record<string, unknown>, proposalId?: string) {
    let viewport;
    if (body.viewport !== undefined) {
      checkFrame(body.sceneKey, body.view === "proposal" ? proposalId : undefined, itemId(body.reviewId));
      try {
        viewport = validateSelectionCameraMetres(body.viewport);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : "Invalid viewport.");
      }
    }
    const refIds: string[] = [];
    if (body.referenceIds !== undefined) {
      if (!Array.isArray(body.referenceIds) || !body.referenceIds.every((r) => typeof r === "string")) {
        throw new HttpError(400, "referenceIds must be an array of strings");
      }
      for (const id of body.referenceIds as string[]) {
        if (store.getReference(id)) refIds.push(id);
      }
    }
    const modelRefs: string[] = [];
    if (body.modelRefs !== undefined) {
      if (!Array.isArray(body.modelRefs) || body.modelRefs.length > 8) {
        throw new HttpError(400, "modelRefs must be an array of at most 8 object ids");
      }
      const world = store.loadCurrentWorld();
      for (const rawId of body.modelRefs) {
        if (typeof rawId !== "string" || !rawId.trim()) throw new HttpError(400, "modelRefs must be object id strings");
        const id = rawId.trim();
        if (!world.objects[id]) throw new HttpError(400, `modelRef "${id}" does not exist in the accepted world`);
        if (!modelRefs.includes(id)) modelRefs.push(id);
      }
    }
    const selectionGroups: SelectionGroup[] = [];
    if (body.selections !== undefined) {
      if (!Array.isArray(body.selections) || body.selections.length > 8) {
        throw new HttpError(400, "selections must be an array of at most 8 selection groups");
      }
      if (body.selections.length > 0) {
        const world = store.loadCurrentWorld();
        const preview = proposalId ? previewWorldFor(proposalId, itemId(body.reviewId), world) : world;
        const rev = store.info().currentRevision;
        for (let i = 0; i < body.selections.length; i++) {
          try {
            const seed = body.selections[i] as Record<string, unknown>;
            const after = proposalId && seed?.view !== "accepted";
            checkFrame(seed?.sceneKey, after ? proposalId : undefined, itemId(body.reviewId));
            const group = resolveSelection(after ? preview : world, seed, i + 1, rev);
            selectionGroups.push(after ? { ...group, view: "proposal", proposalId } : group);
          } catch (e) {
            if (e instanceof HttpError) throw e;
            throw new HttpError(400, `selection ${i + 1}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
    }
    let alignment;
    if(body.alignment!==undefined) {
      try {alignment=alignmentFeedback(store,body.alignment,/^\/compare\b/i.test(String(body.text).trim()));}
      catch(e) {throw new HttpError(400,e instanceof Error?e.message:"Invalid alignment.");}
      if(alignment.corrections && (proposalId || !String(body.text).trim().toLowerCase().startsWith("/compare "+alignment.ref)))
        throw new HttpError(400,"Review pair corrections together in a read-only comparison.");
      if(!refIds.includes(alignment.ref))refIds.push(alignment.ref);
    }
    let sketch;
    if (body.sketch !== undefined) {
      if (!viewport || typeof body.sceneKey !== "string" ||
          !(body.view === "accepted" || (body.view === "proposal" && proposalId)) ||
          /^\/compare\b/i.test(String(body.text).trim()))
        throw new HttpError(400,"Send a sketch with its original view in scene chat or a proposal comment.");
      try { sketch = prepareSketch(body.sketch, viewport, body.sceneKey, body.view); }
      catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "Invalid sketch."); }
    }
    return { viewport, refIds, modelRefs, selectionGroups, alignment, sketch };
  }

  // Opening a project must not write it. Reconcile an interrupted process
  // on the in-memory copy, including the window just after durable submission.
  function reconcileRunning(plan:PlanRecord,proposals:ProposalRecord[]) {
    for(const [index,step] of plan.steps.entries()) {
      if(step.status!=="running" || (activeRun?.planId===plan.id && activeRun.subtaskId===plan.subtasks[index].id))continue;
      const proposal=step.runId && proposals.find(p=>p.runId===step.runId);
      if(proposal) {
        step.proposalId=proposal.id;
        step.status="awaiting_review";
        step.summary=clipServer(proposal.summary,500);
      } else {
        step.status="failed";
        step.error="Step interrupted before review.";
      }
    }
  }

  // Re-run a survey and its dependent work only where no scene decisions
  // would be undone. Evaluate proposal statuses again on the mutation.
  function reopenable(plan:PlanRecord) {
    if(plan.status!=="approved" || plan.steps.some(s=>s.status==="running" || s.status==="awaiting_review"))return [];
    const start=plan.steps.findLastIndex(s=>s.status==="accepted" || s.status==="partial" ||
      (s.proposalId && s.status!=="rejected"));
    return plan.steps.flatMap((step,i)=>i>start && step.status==="done" && !step.proposalId ? [i] : []);
  }

  function planViewFor(plan: PlanRecord): PlanRecord {
    return planView(plan, proposalStatusMap());
  }

  function clipServer(text: string, max: number): string {
    return text.length <= max ? text : text.slice(0, max) + "…";
  }

  function launchPlanStep(req:http.IncomingMessage,plan: PlanRecord, index: number, splitOnly=false, viewport?:SelectionCameraMetres,resumeRunId?:string): string {
    const client=makeClient(req);
    const now = new Date().toISOString();
    const runId = newId("run");
    const prev = plan.steps[index] ?? { status: "pending" as const };
    plan.steps[index] = {
      ...prev,
      ...(prev.runId ? {previousRuns:[...prev.previousRuns ?? [],prev.runId]} : {}),
      status: "running",
      startedAt: now,
      finishedAt: undefined,
      error: undefined,
      proposalId: undefined,
      summary: undefined,
      runId,
    };
    plan.updatedAt = now;
    store.savePlan(plan);
    activeRun = {
      live:liveBuild(client), id: runId,
      startedAt: now,
      request: `Plan ${plan.id} step ${plan.subtasks[index].label ?? index + 1}: ${plan.subtasks[index].title}`.slice(0, 300),
      activity: [],
      planId: plan.id,
      subtaskId: plan.subtasks[index].id,
    };
    const myActive = activeRun;
    const finishStep = (patch: Partial<PlanStepState>): void => {
      const fresh = store.getPlan(plan.id);
      if (!fresh || !fresh.steps[index]) return;
      const at = new Date().toISOString();
      fresh.steps[index] = { ...fresh.steps[index], ...patch, runId, finishedAt: at };
      fresh.updatedAt = at;
      store.savePlan(fresh);
    };
    void runAgentTurn({codingWorkspace,...studioHybrid,live:myActive.live,
      store,
      runId,
      userText: plan.request.text,
      viewport,
      planStep: { planId: plan.id, index, splitOnly, resumeRunId, requireOutcome:!mock && codingWorkspace!=="sdk" },
      client,
      webEnabled,
      onActivity: (entry) => {
        if (activeRun && activeRun.id === runId) activeRun.activity.push(entry);
      },
    })
      .then((result) => {
        const proposal = result.proposalId
          ? (store.getProposal(result.proposalId) as unknown as ProposalRecord | null)
          : null;
        if (result.refinement) {
          const fresh = store.getPlan(plan.id);
          if (!fresh) throw Error("Plan not found after split.");
          installRefinement(fresh,index,result.refinement);
          store.savePlan(fresh);
          return;
        }
        // A post-submit reply can fail without invalidating the proposal.
        if (result.error && !result.proposalId) {
          finishStep({
            status: "failed",
            error: clipServer(result.error, 500),
            ...(result.answer ? { summary: clipServer(result.answer, 500) } : {}),
          });
        } else if (result.proposalId) {
          finishStep({
            status: "awaiting_review",
            proposalId: result.proposalId,
            summary: clipServer(proposal?.summary ?? result.answer ?? "", 500),
          });
        } else {
          const outcome=result.run.stepOutcome;
          finishStep({ status: outcome?.status ?? (mock || codingWorkspace==="sdk" ? "done" : "blocked"),
            summary: clipServer(outcome?.summary ?? result.answer ?? "", 500) });
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        finishStep({ status: "failed", error: clipServer(msg, 500) });
        store.appendChatMessage({
          id: newId("m"),
          role: "assistant",
          text: `Agent error: ${msg}`,
          createdAt: new Date().toISOString(),
          runId,
          planId: plan.id,
          planSubtaskId: plan.subtasks[index].id,
          planStepIndex: index,
          error: msg,
        });
        store.saveRun({
          id: runId,
          createdAt: myActive.startedAt,
          finishedAt: new Date().toISOString(),
          model: client.model,
          backend: client.backend,
          request: { text: plan.request.text, referenceIds: [], planId: plan.id, subtaskId: plan.subtasks[index].id },
          status: "error",
          error: msg,
          steps: 0,
          toolCalls: [],
          planId: plan.id,
        });
      })
      .finally(() => {
        if (activeRun && activeRun.id === runId) activeRun = null;
      });
    return runId;
  }

  function objectEditLockMessage(objectId: string): string | null {
    const pending = pendingLockMap(store.listProposals() as unknown as ProposalRecord[]);
    const world = store.loadCurrentWorld();
    const instIds = new Set(world.instances.filter((i) => i.objectId === objectId).map((i) => i.id));
    for (const [key, holder] of pending.entries()) {
      if (key === `object:${objectId}`) {
        return `Model "${objectId}" is locked by pending change ${holder.changeId} in proposal ${holder.proposalId}.`;
      }
      if (key.startsWith("instance:")) {
        const iid = key.slice("instance:".length);
        if (instIds.has(iid)) {
          return `Placement "${iid}" is locked by pending change ${holder.changeId} in proposal ${holder.proposalId}; resolve it before updating the model.`;
        }
      }
    }
    return null;
  }

  function clearObjectEditCandidate(objectId: string): void {
    const rec = store.getObjectEdit(objectId);
    if (!rec) return;
    rec.candidate = undefined;
    rec.updatedAt = new Date().toISOString();
    store.saveObjectEdit(rec);
  }

  function slugifyObjectId(raw: string, fallback: string): string {
    let slug = String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    if (!slug || !/^[a-z0-9]/.test(slug)) slug = fallback;
    if (!slug || !/^[a-z0-9]/.test(slug)) slug = "model-variant";
    return slug;
  }

  function objectEditSaveUpdate(objectId: string): Record<string, unknown> {
    const rec = store.getObjectEdit(objectId);
    const cand = rec?.candidate;
    if (!cand) throw new HttpError(400, "No candidate to save.");
    const lockMsg = objectEditLockMessage(objectId);
    if (lockMsg) throw new HttpError(409, lockMsg);
    const world = store.loadCurrentWorld();
    const current = world.objects[objectId];
    if (!current) throw new HttpError(404, `model "${objectId}" no longer exists in the accepted world`);
    if (cand.baseObject ? !sameObjectMeta(cand.baseObject, current) : cand.baseHash !== current.hash) {
      throw new HttpError(409, "This model changed since editing began. Save as a new object or discard and start from the current model.");
    }
    if (sameObjectMeta(cand.object, current)) throw new HttpError(400, "Candidate matches the current model version; nothing to save.");
    const candidateObj = store.loadObjectVersion(cand.object);
    store.saveObjectBlob(candidateObj);
    const change = {
      id: "object-edit-update",
      kind: "replace_object" as const,
      summary: cand.summary || `Update model ${objectId}`,
      lock: { type: "object" as const, id: objectId },
      status: "pending" as const,
      baseObject: objectMeta(current),
      object: cand.object,
      previews: {},
    } as ProposalChange;
    const res = applyChangeToWorld(world, change, (meta) => store.loadObjectVersion(meta));
    if (!res.ok) throw new HttpError(400, res.reason);
    const revision = store.addRevision(world, {
      reason: `Update model ${objectId}: ${clipServer(cand.summary || "saved object edit", 200)}`,
    });
    clearObjectEditCandidate(objectId);
    return { ok: true, objectId, revision };
  }

  function objectEditSaveNew(objectId: string, body: Record<string, unknown>): Record<string, unknown> {
    const rec = store.getObjectEdit(objectId);
    const cand = rec?.candidate;
    if (!cand) throw new HttpError(400, "No candidate to save.");
    const world = store.loadCurrentWorld();
    const rawName = typeof body.name === "string" && body.name.trim()
      ? body.name.trim()
      : cand.suggestedName || `${objectId} variant`;
    const name = rawName.slice(0, 80) || `${objectId} variant`;
    const baseId = slugifyObjectId(
      typeof body.id === "string" && body.id.trim() ? body.id.trim() : cand.suggestedId || (cand.suggestedName ? slugifyObjectId(cand.suggestedName, `${objectId}-variant`) : `${objectId}-variant`),
      `${objectId}-variant`,
    );
    let newId = baseId;
    let n = 2;
    while (world.objects[newId]) {
      const suffix = `-${n}`;
      newId = baseId.slice(0, 48 - suffix.length) + suffix;
      n += 1;
    }
    const candidateObj = store.loadObjectVersion(cand.object);
    const newObj: ObjectVersion = { ...candidateObj, id: newId, name };
    store.saveObjectBlob(newObj);
    const change = {
      id: "object-edit-new",
      kind: "add_object" as const,
      summary: `Save new object "${newId}" (${name})`,
      lock: { type: "object" as const, id: newId },
      status: "pending" as const,
      object: objectMeta(newObj),
      previews: {},
    } as ProposalChange;
    const res = applyChangeToWorld(world, change, (meta) => store.loadObjectVersion(meta));
    if (!res.ok) throw new HttpError(400, res.reason);
    const revision = store.addRevision(world, {
      reason: `Save as new object "${newId}" (from ${objectId})`,
    });
    clearObjectEditCandidate(objectId);
    return { ok: true, objectId: newId, name, revision, sourceObjectId: objectId };
  }

  interface ProjectListEntry {
    id: string;
    name: string;
    currentRevision: number;
    maxRevision: number;
    createdAt: string;
    modifiedAt: string;
    current: boolean;
  }

  function validProjectId(id: string): boolean {
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(id) && !id.includes("..");
  }

  function projectList(): ProjectListEntry[] {
    const entries: ProjectListEntry[] = [];
    let dirents: fs.Dirent[] = [];
    try {
      dirents = fs.readdirSync(projectsRoot, { withFileTypes: true });
    } catch {
      return entries;
    }
    for (const dirent of dirents) {
      if (!dirent.isDirectory() || dirent.name.startsWith(".")) continue;
      const dir = path.join(projectsRoot, dirent.name);
      const projectFile = path.join(dir, "project.json");
      if (!fs.existsSync(projectFile)) continue;
      let name = dirent.name;
      let createdAt = "";
      try {
        const pf = JSON.parse(fs.readFileSync(projectFile, "utf8")) as { name?: string; createdAt?: string };
        if (typeof pf.name === "string" && pf.name.trim()) name = pf.name;
        if (typeof pf.createdAt === "string") createdAt = pf.createdAt;
      } catch {
        // keep defaults
      }
      let currentRevision = 1;
      let maxRevision = 1;
      try {
        const sf = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8")) as {
          currentRevision?: number;
          maxRevision?: number;
        };
        if (Number.isInteger(sf.currentRevision)) currentRevision = sf.currentRevision as number;
        if (Number.isInteger(sf.maxRevision)) maxRevision = sf.maxRevision as number;
      } catch {
        // keep defaults
      }
      let modifiedMs = Date.parse(createdAt) || 0;
      try {
        modifiedMs = Math.max(modifiedMs, fs.statSync(projectFile).mtimeMs);
      } catch {
        // ignore
      }
      entries.push({
        id: dirent.name,
        name,
        currentRevision,
        maxRevision,
        createdAt: createdAt || new Date(modifiedMs).toISOString(),
        modifiedAt: new Date(modifiedMs).toISOString(),
        current: path.resolve(dir) === projectDir,
      });
    }
    entries.sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0) || b.modifiedAt.localeCompare(a.modifiedAt));
    return entries;
  }

  function openProjectById(id: string, createIfMissing: boolean, displayName?: string): { id: string; name: string } {
    if (!validProjectId(id)) throw new HttpError(400, "invalid project id");
    const dir = path.join(projectsRoot, id);
    if (createIfMissing) {
      if (fs.existsSync(dir)) throw new HttpError(409, `project folder "${id}" already exists`);
      fs.mkdirSync(projectsRoot, { recursive: true });
      projectDir = dir;
      store = ProjectStore.open(dir, { createIfMissing: true, name: displayName || id });
    } else {
      if (!fs.existsSync(path.join(dir, "project.json"))) throw new HttpError(404, "project not found");
      projectDir = dir;
      store = ProjectStore.open(dir, { createIfMissing: false });
    }
    navCache = null;
    return { id, name: store.info().name };
  }

  function slugifyProjectFolder(name: string): string {
    const slug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    return slug || "project";
  }

  // Check again after awaiting the request body. Another tab could have
  // switched projects or started a turn while this request was uploading.
  // Only opt in for independent, synchronous metadata writes. Keep the scene,
  // review decisions, project switch and agent slot exclusive by default.
  async function mutationBody(req: http.IncomingMessage, scope: "exclusive" | "metadata" = "exclusive", limit?:number) {
    const original = store;
    const body = await readJsonBody(req,limit);
    if (original !== store) throw new HttpError(409, "Project changed. Refresh and retry.");
    if (activeRun && scope === "exclusive") throw new HttpError(409, "Wait for Ash to finish the current request.");
    return body;
  }

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if(codingWorkspace) {
      const authority=req.headers.host;
      if(!authority || !["127.0.0.1","localhost","[::1]"].some(h=>authority===h+":"+req.socket.localPort) ||
        (req.headers.origin && req.headers.origin!=="http://"+authority) || (req.method==="POST" && req.headers["sec-fetch-site"]==="cross-site"))
        throw new HttpError(403,"Use the local Studio origin.");
    }
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? host}`);
    const method = req.method ?? "GET";

    // Large lighting setups cannot safely travel in a URL or HTTP header.
    const renderPost = method === "POST" && url.pathname === "/api/render";
    let postedLighting: unknown;
    if (renderPost) {
      const original = store;
      const body = await readJsonBody(req);
      if (original !== store) throw new HttpError(409,"Project changed");
      if (!body.lighting) throw new HttpError(400,"Expected lighting settings");
      postedLighting = body.lighting;
    }
    if (method === "GET" || method === "HEAD" || renderPost) {
      if (url.pathname === "/" || url.pathname === "/index.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(indexHtml);
        return;
      }
      if (url.pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === "/api/presentation") {
        const run=store.getRun(url.searchParams.get("runId")??"");
        if(!run?.presentation)throw new HttpError(404,"Presentation unavailable.");
        // Chat shows the original render, even when the live scene has moved on.
        const frame=url.searchParams.get("frame");
        if(frame!==null) {
          const file=run.presentation.views[Number(frame)]?.path;
          if(!file || !/^renders\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.png$/.test(file))
            throw new HttpError(404,"Missing view.");
          res.writeHead(302,{Location:"/"+file,"Cache-Control":"no-store"});
          res.end();
          return;
        }
        let presentation;
        try {presentation=reviewPresentation(store,run);}
        catch(e) {throw new HttpError(409,e instanceof Error?e.message:"Reopen alignment.");}
        if(!presentation)throw new HttpError(409,"The scene has changed since Ash inspected this view.");
        sendJson(res,200,{...presentation,markVersion:store.loadAnnotations().version});
        return;
      }
      if (url.pathname === "/api/light-preview") {
        const run = store.getRun(url.searchParams.get("runId") ?? "");
        if (!run?.lightPreview) throw new HttpError(404,"Lighting preview unavailable");
        sendJson(res,200,{lighting:run.lightPreview});
        return;
      }
      if (url.pathname === "/api/annotations/compare") {
        const ref=url.searchParams.get("ref"), mark=url.searchParams.get("mark") ?? undefined;
        if(!ref || !store.getReference(ref))throw new HttpError(404,"Unknown reference.");
        const {version,marks}=store.loadAnnotations();
        if(url.searchParams.get("snapshot")!==store.snapshotId() || intParam(url,"version",-1)!==version ||
          url.searchParams.get("projectId")!==path.basename(projectDir)) throw new HttpError(409,"Reopen the reference to compare the latest scene.");
        const world=store.loadCurrentWorld(), report=compareMarks(world,marks.filter(m=>m.ref===ref));
        const frame=comparisonImage(world,report,new Set(),mark);
        sendJson(res,200,{revision:store.info().currentRevision,calibration:report.calibration,rows:report.rows,frame});
        return;
      }
      if(url.pathname==="/minimap.js") {
        res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});
        res.end(minimapModule);return;
      }
      if(url.pathname==="/mentions.js") {
        res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});
        res.end(mentionsModule);return;
      }
      if(url.pathname==="/maps.js") {
        res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});
        res.end(mapsModule);return;
      }
      if(url.pathname==="/api/maps") {
        const id=url.searchParams.get("id");
        if(url.searchParams.get("project")!==path.basename(projectDir) || !id || !store.maps().some(m=>m.id===id))
          throw new HttpError(404,"Unknown project map.");
        sendJson(res,200,store.mapSheet(id));return;
      }
      if (url.pathname === "/reference-geometry.js") {
        res.writeHead(200, { "Content-Type":"text/javascript","Cache-Control":"no-store" });
        res.end(geometryModule);
        return;
      }
      if (url.pathname === "/visual-review.js") {
        res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});
        res.end(reviewModule);
        return;
      }
      if (url.pathname === "/live.js") {
        res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});
        res.end(liveModule);
        return;
      }
      if (url.pathname === "/annotations.js" || url.pathname === "/alignment.js" || url.pathname === "/pair-review.js") {
        res.writeHead(200, { "Content-Type":"text/javascript","Cache-Control":"no-store" });
        res.end(url.pathname==="/pair-review.js"?pairModule:url.pathname==="/alignment.js"?alignmentModule:annotationModule);
        return;
      }
      if (url.pathname === "/api/annotations/focus") {
        const {version,marks}=store.loadAnnotations();
        const mark=marks.find(m=>m.id===url.searchParams.get("id"));
        if(!mark)throw new HttpError(404,"This mark is no longer available.");
        const world=store.loadCurrentWorld();
        sendJson(res,200,{ref:mark.ref,projectId:path.basename(projectDir),snapshot:store.snapshotId(),version,
          mark:evidence(mark,world),landmarks:candidateLandmarks(mark.id,world,[mark],"")});
        return;
      }
      if (url.pathname === "/api/annotations/search") {
        const query=url.searchParams.get("q") ?? "";
        try {
          sendJson(res,200,searchMarks(store.loadAnnotations(),query,undefined,intParam(url,"offset",0)));
        } catch(e) { throw new HttpError(400,e instanceof Error ? e.message : "Invalid search."); }
        return;
      }
      if (url.pathname === "/api/annotations") {
        const ref=url.searchParams.get("ref");
        if (!ref || !store.getReference(ref)) throw new HttpError(404,"Unknown reference.");
        const {version,marks}=store.loadAnnotations(), world=store.loadCurrentWorld();
        sendJson(res,200,{ref,projectId:path.basename(projectDir),snapshot:store.snapshotId(),version,
          marks:marks.filter(m=>m.ref===ref).map(m=>evidence(m,world)),
          peers:marks.filter(m=>m.ref!==ref).map(({ref,id,label,peer,source})=>({ref,id,label,peer,source}))});
        return;
      }
      if (url.pathname === "/camera.js" || url.pathname === "/walk.js" || url.pathname === "/fixtures.js" || url.pathname === "/environment.js") {
        res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
        res.end(url.pathname === "/camera.js" ? cameraModule : url.pathname === "/walk.js" ? walkModule : url.pathname === "/fixtures.js" ? fixturesModule : environmentModule);
        return;
      }
      if (url.pathname === "/api/checks") {
        const id = url.searchParams.get("proposalId");
        const offset = intParam(url, "offset", 0);
        if (!id || offset < 0 || !Number.isSafeInteger(offset)) throw new HttpError(400, "Expected proposalId and nonnegative offset");
        const item = itemId(url.searchParams.get("reviewId"));
        const key = sceneKey(id, item);
        const proposal = store.getProposal(id) as ProposalRecord;
        if (proposal.status !== "pending") throw new HttpError(409, "Proposal is no longer pending.");
        const base = store.loadCurrentWorld();
        let draft: World;
        try {
          draft = buildPreviewWorld(base, scopedProposal(proposal, item), meta => store.loadObjectVersion(meta), true);
        } catch (e) {
          throw new HttpError(409, e instanceof Error ? e.message : "Cannot apply all pending changes.");
        }
        const report = validateScene(base, draft, { offset });
        const issues = report.complete ? report.issues.map(issue => {
          if (issue.kind !== "duplicate") return issue;
          const world = issue.status === "resolved" ? base : draft;
          const inst = world.instances.find(i => i.id === issue.ids[0])!;
          return { ...issue, bounds: instanceBoundsMetres(world.objects[inst.objectId], inst, world) };
        }) : undefined;
        sendJson(res, 200, { sceneKey: key, ...report, issues });
        return;
      }
      if (url.pathname === "/api/groups") {
        const id = url.searchParams.get("proposalId") || undefined;
        const item = itemId(url.searchParams.get("reviewId"));
        const key = sceneKey(id, item);
        const snapshot = id ? previewWorldFor(id, item) : store.loadCurrentWorld();
        sendJson(res, 200, { sceneKey: key, groups: groupSummaries(snapshot) });
        return;
      }
      if (url.pathname === "/api/activity/preview") {
        const png=activeRun && activeRun.id===url.searchParams.get("runId") ?
          activeRun.live?.png(Number(url.searchParams.get("index"))) : undefined;
        if(!png)throw new HttpError(404,"Preview superseded.");
        res.writeHead(200,{"Content-Type":"image/png","Content-Length":png.length,"Cache-Control":"no-store"});
        res.end(png);
        return;
      }
      if (url.pathname === "/api/activity") {
        sendJson(res, 200, { activeRun });
        return;
      }
      if (url.pathname === "/api/state") {
        sendJson(res, 200, buildState());
        return;
      }
      if (url.pathname === "/api/render") {
        const capture = url.searchParams.get("capture") === "1";
        const revision = capture ? store.info().currentRevision : undefined;
        const { png: frame, meta } = await renderForUI(url,postedLighting);
        if (capture && url.searchParams.get("sceneKey") !== meta.sceneKey) {
          throw new HttpError(409, "View changed. Capture again.");
        }
        const { ms: _renderTime, ...settings } = meta;
        const png = capture ? withCameraMetadata(frame, { revision, ...settings }) : frame;
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": String(png.length),
          "Cache-Control": "no-store",
          // An instance ID in a lamp anchor may contain non-ASCII text.
          "X-Ash-Meta": JSON.stringify(renderPost ? {...meta,lighting:undefined} : meta).replace(/[^\x20-\x7e]/g, c => "\\u"+c.charCodeAt(0).toString(16).padStart(4,"0")),
        });
        res.end(png);
        return;
      }
      if (url.pathname === "/api/nav") {
        const rev = store.info().currentRevision;
        const cellRaw = floatParam(url, "cell");
        const cellMetres = cellRaw ?? 0.05;
        if (!(cellMetres >= 0.02 && cellMetres <= 0.25)) throw new HttpError(400, "cell must be between 0.02 and 0.25 m");
        const center = tripleParam(url, "center");
        const snapshotId = store.snapshotId();
        const key = JSON.stringify([snapshotId, cellMetres, center]);
        if (!navCache || navCache.key !== key) {
          try {
            const grid = buildNavGrid(store.loadCurrentWorld(), { cellMetres, center });
            navCache = {
              key,
              cellMetres,
              grid: { min: grid.min, dims: grid.dims, bits: grid.bits },
            };
          } catch (e) {
            throw new HttpError(400, e instanceof Error ? e.message : String(e));
          }
        }
        sendJson(res, 200, {
          ok: true,
          revision: rev,
          snapshotId,
          local: !!center,
          cellMetres: navCache.cellMetres,
          min: navCache.grid.min,
          dims: navCache.grid.dims,
          occupancyBase64: Buffer.from(navCache.grid.bits).toString("base64"),
        });
        return;
      }
      if (url.pathname === "/api/procedures") {
        if (url.searchParams.get("projectId")!==path.basename(projectDir)) throw new HttpError(409,"Project changed.");
        sendJson(res,200,{items:store.procedures().reverse()});
        return;
      }
      if (url.pathname === "/api/projects") {
        sendJson(res, 200, { ok: true, root: projectsRoot, current: path.basename(projectDir), projects: projectList() });
        return;
      }
      const staticPrefixes = ["previews/", "renders/", "references/"];
      const rel = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
      const prefix = staticPrefixes.find((p) => rel.startsWith(p));
      if (prefix) {
        const segments = rel.split("/");
        const badSegment = segments.some((seg) => seg === "" || seg === "." || seg === "..");
        const full = badSegment ? null : store.resolveProjectFile(rel);
        const baseDir = path.resolve(store.root, prefix);
        if (
          !full ||
          !(full === baseDir || full.startsWith(baseDir + path.sep)) ||
          !fs.existsSync(full) ||
          !fs.statSync(full).isFile()
        ) {
          sendText(res, 404, "not found");
          return;
        }
        const bytes = fs.readFileSync(full);
        res.writeHead(200, {
          "Content-Type": contentTypeFor(full),
          "Content-Length": String(bytes.length),
          "Cache-Control": "no-store",
        });
        res.end(bytes);
        return;
      }
      sendText(res, 404, "not found");
      return;
    }

    if (method !== "POST") {
      sendText(res, 405, "method not allowed");
      return;
    }

    if(url.pathname==="/api/activity/guide" || url.pathname==="/api/activity/stop"){
      const body=await mutationBody(req,"metadata");
      const live=activeRun?.live;
      if(!live || activeRun?.id!==body.runId || live.closed)
        throw new HttpError(409,"This build has ended. Check the latest result before sending a follow-up.");
      if(url.pathname==="/api/activity/stop")live.stop();
      else if(typeof body.id!=="string" || typeof body.text!=="string" || !live.enqueue(body.id,body.text.trim()))
        throw new HttpError(409,"Guidance unavailable. Use up to 1,200 characters and 20 messages per build.");
      sendJson(res,200,{activeRun});
      return;
    }

    if (url.pathname === "/api/projects/open" || url.pathname === "/api/projects/new") {
      if (activeRun) throw new HttpError(409, "The agent is working — wait for it to finish before switching projects.");
      const body = await mutationBody(req);
      if (url.pathname === "/api/projects/open") {
        const id = typeof body.id === "string" ? body.id.trim() : "";
        if (!id) throw new HttpError(400, "project id is required");
        const project = openProjectById(id, false);
        sendJson(res, 200, { ok: true, project });
        return;
      }
      const rawName = typeof body.name === "string" ? body.name.trim() : "";
      if (!rawName) throw new HttpError(400, "Write a project name first.");
      if (rawName.length > 80) throw new HttpError(400, "Project name is too long (max 80 characters).");
      const id = slugifyProjectFolder(rawName);
      const project = openProjectById(id, true, rawName);
      sendJson(res, 200, { ok: true, project });
      return;
    }

    if(url.pathname==="/api/maps") {
      const original=store;
      const bytes=await readBody(req,8388608);
      if(store!==original || url.searchParams.get("project")!==path.basename(projectDir) || activeRun)
        throw new HttpError(409,"Wait for the current turn or refresh this project.");
      try {sendJson(res,200,importMap(store,bytes))}
      catch(e){throw new HttpError(400,e instanceof Error?e.message:"Invalid map.")}
      return;
    }
    if (url.pathname === "/api/upload") {
      const original = store;
      const bytes = await readBody(req, 8 * 1024 * 1024);
      if (store !== original) throw new HttpError(409, "Project changed during upload.");
      if (bytes.length === 0) throw new HttpError(400, "empty upload");
      const mime = sniffImageMime(bytes);
      if (!mime) throw new HttpError(400, "only PNG, JPEG, WebP or GIF images are supported");
      const rawName = headerDecoded(req, "x-filename") ?? "upload";
      const caption = headerDecoded(req, "x-caption");
      // Studio can reuse an upload without merging independently captioned sources.
      if (req.headers["x-reuse"]==="true" && !caption) {
        const same=store.listReferences().find(r=>r.kind==="upload" && !r.caption && r.size===bytes.length &&
          fs.existsSync(store.referencePath(r)) && store.readReferenceBytes(r).equals(bytes));
        if(same) {
          sendJson(res,200,{ok:true,reused:true,reference:{...same,url:"/references/"+same.filename}});
          return;
        }
      }
      const meta = store.addReference({
        bytes,
        mime,
        kind: "upload",
        filename: path.basename(rawName).slice(0, 120),
        ...(caption ? { caption: caption.slice(0, 500) } : {}),
      });
      const info: ReferenceMeta & { url: string } = { ...meta, url: `/references/${meta.filename}` };
      sendJson(res, 200, { ok: true, reference: info });
      return;
    }

    if (url.pathname === "/api/procedures/unwatch") {
      const body=await mutationBody(req);
      const items=store.procedures();
      const item=items.find(p=>p.id===body.id && p.runId===body.runId && p.kind==="check");
      if (body.projectId!==path.basename(projectDir) || !item) throw new HttpError(409,"Project or procedure changed.");
      item.watched=false;
      store.saveProcedures(items);
      sendJson(res,200,{ok:true});
      return;
    }

    if (url.pathname === "/api/scene-light") {
      const body = await mutationBody(req, "metadata");
      const current = store.loadSceneLight();
      if (body.projectId !== path.basename(projectDir) || body.snapshotId !== store.snapshotId() ||
          body.version !== current.version) throw new HttpError(409,"Scene lighting changed. Refresh and retry.");
      if (typeof body.enabled !== "boolean" || !body.lighting) throw new HttpError(400,"Expected scene lighting");
      const sceneLight = {version:current.version+1, enabled:body.enabled,
        lighting:presentation(body.lighting,undefined).lighting};
      store.saveSceneLight(sceneLight);
      sendJson(res,200,{sceneLight});
      return;
    }

    if (url.pathname === "/api/views") {
      const body = await mutationBody(req, "metadata");
      if (body.projectId !== path.basename(projectDir) || body.snapshotId !== store.snapshotId()) {
        throw new HttpError(409, "Project changed. Refresh the view.");
      }
      const views = store.listViews();
      if (body.action === "remove") {
        const index = views.findIndex(v => v.id === body.id);
        if (index < 0) throw new HttpError(404, "View no longer exists.");
        views.splice(index, 1);
      } else if (body.action === "save") {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 80) throw new HttpError(400, "Name the view in 1–80 characters.");
        let camera: SelectionCameraMetres;
        try { camera = validateSelectionCameraMetres(body.camera); }
        catch (e) { throw new HttpError(400, String(e)); }
        const {mode, referenceId, opacity} = body;
        const preset = WALK_PRESETS.find(p => p.id === body.presetId);
        if ((mode !== "orbit" && mode !== "walk" && mode !== "fly") ||
            (camera.projection === "perspective"
          ? (!preset || camera.width/camera.height<.25 || camera.width/camera.height>4 || (mode !== "walk" && mode !== "fly"))
          : mode !== "orbit" || camera.width*3 !== camera.height*4)) {
          throw new HttpError(400, "Use a 4:3 orbit or a perspective camera between 1:4 and 4:1 matching the mode.");
        }
        if (referenceId !== undefined && (typeof referenceId !== "string" || !store.getReference(referenceId) ||
            typeof opacity !== "number" || !(opacity >= 0 && opacity <= 1))) {
          throw new HttpError(400, "Invalid reference overlay.");
        }
        const {lighting,quality} = presentation(body.lighting,body.quality);
        if (quality === "full") throw new HttpError(400, "Full sampling is for export only");
        if (body.photoLocation===true) {
          if (!referenceId || camera.projection!=="perspective") throw new HttpError(400,"Pin a perspective view with a photo.");
          // Only an explicit pin replaces the map position. Preserve other bookmarks.
          const index=views.findIndex(v=>v.photoLocation && v.referenceId===referenceId);
          if (body.previousPin !== undefined && body.previousPin !== (views[index]?.id ?? null))
            throw new HttpError(409,"The photo position changed. Refresh before replacing it.");
          if(index>=0)views.splice(index,1);
        }
        views.push({ id:newId("view"), name, camera, mode,
          ...(body.photoLocation===true ? {photoLocation:true} : {}),
          lighting,quality,
          ...(mode !== "orbit" && preset ? {presetId:preset.id} : {}),
          ...(typeof referenceId === "string" && typeof opacity === "number" ? {referenceId,opacity} : {}),
          revision:store.info().currentRevision });
      } else throw new HttpError(400, "Choose save or remove.");
      store.saveViews(views);
      sendJson(res,200,{ok:true,views});
      return;
    }

    if (url.pathname === "/api/annotations") {
      const body=await mutationBody(req, "metadata");
      if (body.projectId!==path.basename(projectDir) || body.snapshot!==store.snapshotId() ||
          body.version!==store.loadAnnotations().version) throw new HttpError(409,"Project, scene or marks changed. Reopen this reference.");
      if(body.action==="preview") {
        if(activeRun)throw new HttpError(409,"Ash is working. You can save the mark now or request a correction after this build.");
        const feedback=typeof body.feedback==="string"?body.feedback.trim():"";
        if(!feedback || feedback.length>800)throw new HttpError(400,"Give Ash a short correction.");
        const runId=newId("run");
        activeRun={id:runId,startedAt:new Date().toISOString(),request:"Correct reference mark",activity:[]};
        try {
          const result=await runAgentTurn({store,runId,client:makeClient(req),webEnabled:false,userText:feedback,correction:body,
            budgets:{maxSteps:6,maxToolCalls:10,maxRenders:2},onActivity:entry=>activeRun?.activity.push(entry)});
          if(result.error)throw new HttpError(502,result.error);
          sendJson(res,200,{preview:result.run.correction?.preview,answer:result.answer});
        } finally {activeRun=null;}
        return;
      }
      try {
        const ids=changeMarks(store,store.loadCurrentWorld(),body);
        sendJson(res,200,{ok:true,ids});
      } catch(e) { throw new HttpError(400,e instanceof Error ? e.message : "Invalid mark."); }
      return;
    }
    if (url.pathname === "/api/brief") {
      const body = await mutationBody(req, "metadata");
      if (body.projectId !== path.basename(projectDir) || body.version !== store.loadBrief().version) {
        throw new HttpError(409, "Project or instructions changed. Reopen Instructions before saving.");
      }
      try {
        changeBrief(store, store.loadCurrentWorld(), body);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : "Invalid instruction.");
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (url.pathname === "/api/select") {
      const body = await readJsonBody(req);
      const proposalId = typeof body.proposalId === "string" && body.proposalId.trim() ? body.proposalId.trim() : undefined;
      const item = itemId(body.reviewId);
      checkFrame(body.sceneKey, proposalId, item);
      const world = proposalId ? previewWorldFor(proposalId, item) : store.loadCurrentWorld();
      const index = typeof body.index === "number" && Number.isInteger(body.index) && body.index >= 1 ? body.index : 1;
      const seed = body.seed !== undefined ? body.seed : body;
      try {
        const selection = {
          ...resolveSelection(world, seed, index, store.info().currentRevision),
          ...(proposalId ? { view: "proposal" as const, proposalId } : {}),
        };
        sendJson(res, 200, { ok: true, selection });
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
      return;
    }

    if (url.pathname === "/api/pick") {
      const body = await readJsonBody(req);
      let camera;
      try {
        camera = validateSelectionCameraMetres(body.camera);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
      if (!Array.isArray(body.pixel) || body.pixel.length !== 2) throw new HttpError(400, "pixel must be [x, y]");
      const px = Math.round(Number(body.pixel[0]));
      const py = Math.round(Number(body.pixel[1]));
      if (!Number.isFinite(px) || !Number.isFinite(py)) throw new HttpError(400, "pixel must be numbers");
      if (px < 0 || py < 0 || px >= camera.width || py >= camera.height) throw new HttpError(400, "pixel is outside the image");
      const proposalId = typeof body.proposalId === "string" && body.proposalId.trim() ? body.proposalId.trim() : undefined;
      const item = itemId(body.reviewId);
      checkFrame(body.sceneKey, proposalId, item);
      const world = proposalId ? previewWorldFor(proposalId, item) : store.loadCurrentWorld();
      if (world.instances.length === 0) {
        sendJson(res, 200, { ok: true, hit: null });
        return;
      }
      const mpu = world.metersPerUnit ?? 1;
      try {
        const picks = pickWithSelectionCamera(world, camera, [px, py, px, py], { step: 1 });
        if (picks.length === 0) {
          sendJson(res, 200, { ok: true, hit: null });
          return;
        }
        const pick = picks[0];
        const hitObj = world.objects[pick.objectId];
        let part: Record<string, unknown> | null = null;
        if (hitObj && hitObj.parts && hitObj.parts.length > 0) {
          let best: { part: (typeof hitObj.parts)[number]; volume: number } | null = null;
          for (const p of hitObj.parts) {
            if (!partContainsVoxel(p, pick.local)) continue;
            const volume = partVolume(p);
            if (!best || volume < best.volume) best = { part: p, volume };
          }
          if (best) {
            part = {
              objectId: pick.objectId,
              instanceId: pick.instanceId,
              objectHash: hitObj.hash,
              partId: best.part.id,
              kind: best.part.kind,
              ...(best.part.label ? { label: best.part.label } : {}),
            };
          }
        }
        sendJson(res, 200, {
          ok: true,
          hit: {
            instanceId: pick.instanceId,
            objectId: pick.objectId,
            localVoxel: pick.local,
            worldMetres: [pick.world[0] * mpu, pick.world[1] * mpu, pick.world[2] * mpu],
            ...(part ? { part } : {}),
          },
        });
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
      return;
    }

    if (url.pathname === "/api/chat") {
      if (activeRun) throw new HttpError(409, "The agent is already working on a request. Wait for it to finish.");
      const body = await mutationBody(req);
      let resumeScene,prior;
      if(body.resumeDraft!==undefined){
        if(!studioHybrid || (req.headers["x-ash-backend"]??backend)!=="deepseek")
          throw new HttpError(409,"Choose direct DeepSeek in Hybrid to resume a private draft.");
        if(typeof body.resumeDraft!=="string" || typeof body.runId!=="string" || body.projectId!==path.basename(projectDir))
          throw new HttpError(409,"Project or draft changed. Refresh first.");
        const proposals=store.listProposals() as unknown as ProposalRecord[];
        if(proposals.some(p=>p.runId===body.runId))throw new HttpError(409,"This draft was submitted.");
        resumeScene={id:body.resumeDraft,runId:body.runId};
        try{
          prior=readSceneDraft(store,resumeScene.id,resumeScene.runId,store.snapshotId(),pendingLockMap(proposals)).sceneRequest;
        }catch(e){throw new HttpError(409,e instanceof Error?e.message:"Cannot resume this draft.")}
      }
      const text = prior?.text ?? (typeof body.text === "string" ? body.text.trim() : "");
      if (!text) throw new HttpError(400, "Write a request first.");
      if (text.length > 12000) throw new HttpError(400, "Request is too long.");
      let selection: { instanceId?: string; objectId?: string } | undefined = prior?.selection;
      if (!prior && typeof body.selection === "object" && body.selection !== null) {
        const sel = body.selection as Record<string, unknown>;
        const next: { instanceId?: string; objectId?: string } = {};
        if (typeof sel.instanceId === "string" && sel.instanceId) next.instanceId = sel.instanceId;
        if (typeof sel.objectId === "string" && sel.objectId) next.objectId = sel.objectId;
        if (next.instanceId || next.objectId) selection = next;
      }
      const { selectionGroups, modelRefs, refIds, viewport, alignment, sketch } = prior ? {
        selectionGroups:prior.selections??[],modelRefs:prior.modelRefs??[],refIds:prior.referenceIds,
        viewport:prior.viewport,alignment:prior.alignment,sketch:prior.sketch?restoreSketch(prior.sketch):undefined
      } : messageContext(body);
      if(alignment && /^\/compare\b/i.test(text) && text.match(/^\/compare\s+(ref-\d+)\b/i)?.[1]?.toLowerCase()!==alignment.ref)
        throw new HttpError(400,"Compare the attached alignment reference or clear it first.");
      const {lighting} = presentation(prior?prior.lighting:body.lighting,undefined);
      const runId = newId("run");
      const client = makeClient(req);
      activeRun = { live:liveBuild(client), id: runId, startedAt: new Date().toISOString(), request: text.slice(0, 300), activity: [] };
      const myActive = activeRun;
      void runAgentTurn({codingWorkspace,...studioHybrid,live:myActive.live,resumeScene,
        store,
        runId,
        userText: text,
        referenceIds: refIds,alignment,sketch,
        viewport,lighting,
        ...(selection ? { selection } : {}),
        ...(selectionGroups.length ? { selections: selectionGroups } : {}),
        ...(modelRefs.length ? { modelRefs } : {}),
        client,
        webEnabled,
        onActivity: (entry) => {
          if (activeRun && activeRun.id === runId) activeRun.activity.push(entry);
        },
      })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          store.appendChatMessage({
            id: newId("m"),
            role: "assistant",
            text: `Agent error: ${msg}`,
            createdAt: new Date().toISOString(),
            runId,
            error: msg,
          });
          store.saveRun({
            id: runId,
            createdAt: myActive.startedAt,
            finishedAt: new Date().toISOString(),
            model: client.model,
            backend: client.backend,
            request: {
              text,
              referenceIds: refIds,
              ...(selection ? { selection } : {}),
              ...(selectionGroups.length ? { selections: selectionGroups } : {}),
              ...(modelRefs.length ? { modelRefs } : {}),
            },
            status: "error",
            error: msg,
            steps: 0,
            toolCalls: [],
          });
        })
        .finally(() => {
          if (activeRun && activeRun.id === runId) activeRun = null;
        });
      sendJson(res, 200, { ok: true, runId });
      return;
    }

    if (url.pathname === "/api/placement" || url.pathname === "/api/placement/preview") {
      const body = await mutationBody(req);
      if (body.projectId!==path.basename(projectDir) || body.snapshotId!==store.snapshotId()) {
        throw new HttpError(409,"The scene changed. Select again.");
      }
      if (store.listProposals().some(p=>p.status==="pending")) {
        throw new HttpError(409,"Finish proposal review before editing placements.");
      }
      const world = store.loadCurrentWorld();
      let edit;
      try {
        if (url.pathname === "/api/placement/preview") {
          sendJson(res,200,previewPlacement(world,body));
          return;
        }
        edit = editPlacement(world,body);
      }
      catch (err) { throw new HttpError(400,err instanceof Error ? err.message : "Invalid placement."); }
      const info = store.info();
      if (info.currentRevision<info.maxRevision) edit.warnings.unshift("This edit replaces redo history");
      if (edit.warnings.length && body.confirmWarnings!==true) {
        sendJson(res,200,{ok:false,warnings:edit.warnings});
        return;
      }
      const revision = store.addRevision(edit.world,{reason:edit.reason});
      sendJson(res,200,{ok:true,revision,selected:edit.selected,snapshotId:store.snapshotId()});
      return;
    }

    if (url.pathname === "/api/undo" || url.pathname === "/api/redo") {
      if (activeRun) throw new HttpError(409, "Wait for the agent to finish before changing revisions.");
      if (url.pathname === "/api/undo") store.undo();
      else store.redo();
      sendJson(res, 200, { ok: true, revision: store.info() });
      return;
    }

    const objectEditRoute = /^\/api\/object-edits\/([A-Za-z0-9_-]+)\/(chat|save-update|save-new|discard)$/.exec(url.pathname);
    if (objectEditRoute) {
      if (activeRun) throw new HttpError(409, "The agent is already working on a request. Wait for it to finish.");
      const [, objectId, action] = objectEditRoute;
      const body = await mutationBody(req);
      if (action === "chat") {
        const world = store.loadCurrentWorld();
        if (!world.objects[objectId]) throw new HttpError(404, "model not found in the accepted world");
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) throw new HttpError(400, "Write a request first.");
        if (text.length > 8000) throw new HttpError(400, "Request is too long.");
        const refIds: string[] = [];
        if (body.referenceIds !== undefined) {
          if (!Array.isArray(body.referenceIds) || !body.referenceIds.every((r) => typeof r === "string")) {
            throw new HttpError(400, "referenceIds must be an array of strings");
          }
          for (const id of body.referenceIds as string[]) if (store.getReference(id)) refIds.push(id);
        }
        const runId = newId("run");
        const client = makeClient(req);
        activeRun = {
          id: runId,
          startedAt: new Date().toISOString(),
          request: `Edit model ${objectId}: ${text.slice(0, 220)}`,
          activity: [],
          objectEditId: objectId,
        };
        const myActive = activeRun;
        void runAgentTurn({codingWorkspace,...studioHybrid,
          store,
          runId,
          userText: text,
          referenceIds: refIds,
          objectEdit: { objectId },
          client,
          webEnabled,
          onActivity: (entry) => {
            if (activeRun && activeRun.id === runId) activeRun.activity.push(entry);
          },
        })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            const at = new Date().toISOString();
            const rec = store.getObjectEdit(objectId) ?? { objectId, createdAt: at, updatedAt: at, messages: [] };
            if (!Array.isArray(rec.messages)) rec.messages = [];
            rec.messages.push({ id: newId("m"), role: "assistant", text: `Agent error: ${msg}`, createdAt: at, runId, error: msg });
            rec.updatedAt = at;
            store.saveObjectEdit(rec);
            store.saveRun({
              id: runId,
              createdAt: myActive.startedAt,
              finishedAt: at,
              model: client.model,
              backend: client.backend,
              request: { text, referenceIds: refIds, objectEditId: objectId },
              status: "error",
              error: msg,
              steps: 0,
              toolCalls: [],
            });
          })
          .finally(() => {
            if (activeRun && activeRun.id === runId) activeRun = null;
          });
        sendJson(res, 200, { ok: true, runId });
        return;
      }
      if (action === "save-update") {
        sendJson(res, 200, objectEditSaveUpdate(objectId));
        return;
      }
      if (action === "save-new") {
        sendJson(res, 200, objectEditSaveNew(objectId, body));
        return;
      }
      if (action === "discard") {
        clearObjectEditCandidate(objectId);
        sendJson(res, 200, { ok: true, objectId });
        return;
      }
    }

    const planRoute = /^\/api\/plans\/([A-Za-z0-9_-]+)\/(approve|reject|run-step|split-step|skip-step|cancel|comment|edit-step|reopen-step)$/.exec(url.pathname);
    if (planRoute) {
      const [, planId, action] = planRoute;
      const editing=action==="edit-step";
      const body = await mutationBody(req,editing ? "metadata" : "exclusive");
      const raw = store.getPlan(planId);
      if (!raw) throw new HttpError(404, "plan not found");
      if(raw.steps.some(s=>s.status==="running"))reconcileRunning(raw,store.listProposals() as ProposalRecord[]);
      if (editing) {
        // A running step installs its result on a fresh plan from disk.
        // Permit edits only to other steps in that plan, never the active one.
        const index=typeof body.index==="number" && Number.isInteger(body.index) ? body.index : -1;
        const sub=raw.subtasks[index],step=raw.steps[index];
        if (body.projectId!==path.basename(projectDir) || !sub || sub.id!==body.subtaskId ||
            (activeRun && (activeRun.planId!==planId || activeRun.subtaskId===sub.id)) ||
            !["pending_approval","approved"].includes(raw.status) ||
            !["pending","failed","blocked"].includes(step.status) || step.proposalId ||
            (step.runId??null)!==body.previousRun || sub.instruction!==body.previousInstruction ||
            (sub.doneWhen??"")!==body.previousDoneWhen) {
          throw new HttpError(409,"This step changed or is no longer editable. Reopen the plan before saving.");
        }
        const instruction=typeof body.instruction==="string" ? body.instruction.trim() : "";
        if (!instruction || instruction.length>6000 || typeof body.doneWhen!=="string" || body.doneWhen.length>600)
          throw new HttpError(400,"Write an instruction of 1–6000 characters and a completion check of up to 600.");
        sub.instruction=instruction;
        sub.doneWhen=body.doneWhen.trim() || undefined;
        raw.updatedAt=new Date().toISOString();
        store.savePlan(raw);
        sendJson(res,200,{ok:true});
        return;
      }
      if(body.expectedUpdate!==undefined && raw.updatedAt!==body.expectedUpdate)
        throw new HttpError(409,"The plan has changed. Check the latest instructions and try again.");
      if (typeof body.index==="number" && body.subtaskId!==undefined && raw.subtasks[body.index]?.id!==body.subtaskId) {
        throw new HttpError(409,"This step has changed. Refresh the plan.");
      }
      if (["approve","run-step","split-step","skip-step","reopen-step"].includes(action)) {
        const statuses=proposalStatusMap();
        const plans=store.listPlans().map(p=>planView(p,statuses));
        const blocker=planBlocker(plans,raw);
        if(blocker)throw new HttpError(409,blocker.reason+" "+blocker.id);
      }
      if(action==="reopen-step") {
        const index=body.index;
        const view=planViewFor(raw);
        if(body.projectId!==path.basename(projectDir) || body.expectedUpdate!==raw.updatedAt ||
            typeof index!=="number" || !reopenable(view).includes(index) ||
            raw.subtasks[index].id!==body.subtaskId || store.loadStepDraft(planId))
          throw new HttpError(409,"Cannot reopen this step. Check the plan, proposal decisions and any saved draft.");
        const reopened=new Set(raw.reopenedRuns);
        for(let i=index;i<raw.steps.length;i++) {
          const s=raw.steps[i];
          if(s.status==="pending" || s.status==="skipped")continue;
          const previousRuns=[...(s.previousRuns??[])];
          if(s.runId)previousRuns.push(s.runId);
          for(const id of previousRuns)reopened.add(id);
          raw.steps[i]={status:"pending",previousRuns};
        }
        raw.reopenedRuns=[...reopened];
        raw.updatedAt=new Date().toISOString();
        store.savePlan(raw);
        sendJson(res,200,{ok:true,planId,index});
        return;
      }
      if (action === "approve") {
        if (raw.status !== "pending_approval") throw new HttpError(400, "plan is not awaiting approval");
        raw.status = "approved";
        raw.updatedAt = new Date().toISOString();
        const runId = launchPlanStep(req,raw, 0, false, body.viewport!==undefined ? messageContext(body).viewport : undefined);
        sendJson(res, 200, { ok: true, planId, runId, index: 0 });
        return;
      }
      if (action === "reject") {
        if (raw.status !== "pending_approval") throw new HttpError(400, "plan is not awaiting approval");
        raw.status = "rejected";
        raw.updatedAt = new Date().toISOString();
        store.savePlan(raw);
        sendJson(res, 200, { ok: true, planId });
        return;
      }
      if (action === "cancel") {
        if (raw.status !== "pending_approval" && raw.status !== "approved") {
          throw new HttpError(400, "plan cannot be cancelled in its current state");
        }
        const now = new Date().toISOString();
        for (const step of raw.steps) {
          if (step.status === "pending" || step.status === "failed" || step.status === "blocked") {
            step.status = "skipped";
            step.summary = "Plan cancelled";
            step.finishedAt = now;
          }
        }
        store.clearStepDraft(planId);
        raw.status = "cancelled";
        raw.updatedAt = now;
        store.savePlan(raw);
        sendJson(res, 200, { ok: true, planId });
        return;
      }
      if (action === "run-step" || action === "split-step") {
        if (raw.status === "pending_approval") throw new HttpError(400, "approve the plan before running steps");
        if (raw.status !== "approved") throw new HttpError(400, `plan is ${planViewFor(raw).status}`);
        const eff = planViewFor(raw);
        let target: number | undefined;
        if (body.index !== undefined) {
          if (typeof body.index !== "number" || !Number.isInteger(body.index) || body.index < 0 || body.index >= raw.subtasks.length) {
            throw new HttpError(400, "invalid step index");
          }
          target = body.index;
        }
        if (target === undefined) {
          for (let i = 0; i < eff.steps.length; i++) {
            const st = eff.steps[i].status;
            if (st === "pending" || st === "failed" || st === "blocked") {
              target = i;
              break;
            }
            if (st !== "running" && !isResolvedStepStatus(st)) {
              throw new HttpError(
                409,
                st === "awaiting_review"
                  ? `Review and accept or reject the proposal for step ${i + 1} before running the next step.`
                  : `Step ${i + 1} is not ready (${st}).`,
              );
            }
            if (st === "running") throw new HttpError(409, `Step ${i + 1} is already running.`);
          }
          if (target === undefined) throw new HttpError(400, "All plan steps are complete.");
        } else {
          for (let i = 0; i < target; i++) {
            const prev = eff.steps[i].status;
            if (!isResolvedStepStatus(prev)) {
              throw new HttpError(
                409,
                prev === "awaiting_review"
                  ? `Review and accept or reject the proposal for step ${i + 1} before running step ${target + 1}.`
                  : prev === "failed"
                    ? `Retry or skip step ${i + 1} before running step ${target + 1}.`
                    : `Step ${i + 1} is not resolved yet (${prev}).`,
              );
            }
          }
          const st = eff.steps[target].status;
          if (st === "running") throw new HttpError(409, `Step ${target + 1} is already running.`);
          if (st === "awaiting_review") throw new HttpError(400, `Review the pending proposal for step ${target + 1} first.`);
          if (isResolvedStepStatus(st)) throw new HttpError(400, `Step ${target + 1} is already complete (${st}).`);
          if (st !== "pending" && st !== "failed" && st !== "blocked") throw new HttpError(400, `Step ${target + 1} cannot run (${st}).`);
        }
        if (action==="split-step" && !canSplit(eff,target)) throw new HttpError(400,"This step cannot be split.");
        const viewport=action==="run-step" && body.viewport!==undefined ? messageContext(body).viewport : undefined;
        const source=body.resumeRunId;
        if(source!==undefined) {
          if(action!=="run-step" || typeof source!=="string" || !source || eff.steps[target].status!=="failed" ||
              source!==eff.steps[target].runId || body.subtaskId!==eff.subtasks[target].id)
            throw new HttpError(409,"This step attempt has changed. Refresh the plan.");
          try {
            readStepDraft(store,eff,target,source,store.snapshotId(),pendingLockMap(store.listProposals() as ProposalRecord[]));
          } catch(e) {throw new HttpError(409,e instanceof Error?e.message:"Cannot resume this draft.")}
        }
        const runId = launchPlanStep(req,raw, target, action==="split-step",viewport,source);
        sendJson(res, 200, { ok: true, planId, runId, index: target });
        return;
      }
      if (action === "skip-step") {
        if (raw.status !== "approved") throw new HttpError(400, "plan is not approved");
        const eff = planViewFor(raw);
        let target: number | undefined;
        if (body.index !== undefined) {
          if (typeof body.index !== "number" || !Number.isInteger(body.index) || body.index < 0 || body.index >= raw.subtasks.length) {
            throw new HttpError(400, "invalid step index");
          }
          target = body.index;
        } else {
          for (let i = 0; i < eff.steps.length; i++) {
            const st = eff.steps[i].status;
            if (st === "pending" || st === "failed") {
              target = i;
              break;
            }
            if (!isResolvedStepStatus(st)) {
              throw new HttpError(409, st === "awaiting_review" ? `Review the proposal for step ${i + 1} before skipping later steps.` : `Step ${i + 1} is ${st}.`);
            }
          }
          if (target === undefined) throw new HttpError(400, "No pending step to skip.");
        }
        for (let i = 0; i < target; i++) {
          if (!isResolvedStepStatus(eff.steps[i].status)) throw new HttpError(409, `Finish step ${i + 1} first.`);
        }
        const st = eff.steps[target].status;
        if (st !== "pending" && st !== "failed") throw new HttpError(400, `Step ${target + 1} cannot be skipped (${st}).`);
        const now = new Date().toISOString();
        raw.steps[target] = { ...raw.steps[target], status: "skipped", summary: "Skipped by user", finishedAt: now };
        raw.updatedAt = now;
        store.savePlan(raw);
        sendJson(res, 200, { ok: true, planId, index: target });
        return;
      }
      if (action === "comment") {
        if (raw.status !== "pending_approval") throw new HttpError(400, "only plans awaiting approval can be revised");
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) throw new HttpError(400, "Write a comment first.");
        if (text.length > 4000) throw new HttpError(400, "Comment is too long (max 4000 characters).");
        const runId = newId("run");
        const client = makeClient(req);
        const { selectionGroups, modelRefs, refIds, viewport, alignment, sketch } = messageContext(body);
        activeRun = { live:liveBuild(client), id: runId, startedAt: new Date().toISOString(), request: `Revise plan ${planId}: ${text.slice(0, 240)}`, activity: [] };
        const myActive = activeRun;
        void runAgentTurn({codingWorkspace,...studioHybrid,live:myActive.live,
          store,
          runId,
          userText: text,
          referenceIds: refIds,alignment,sketch,
          viewport,
          ...(selectionGroups.length ? { selections: selectionGroups } : {}),
          ...(modelRefs.length ? { modelRefs } : {}),
          revisingPlanId: planId,
          client,
          webEnabled,
          onActivity: (entry) => {
            if (activeRun && activeRun.id === runId) activeRun.activity.push(entry);
          },
        })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            store.appendChatMessage({
              id: newId("m"),
              role: "assistant",
              text: `Agent error: ${msg}`,
              createdAt: new Date().toISOString(),
              runId,
              error: msg,
            });
            store.saveRun({
              id: runId,
              createdAt: myActive.startedAt,
              finishedAt: new Date().toISOString(),
              model: client.model,
              backend: client.backend,
              request: { text, referenceIds: [], revisesPlanId: planId },
              status: "error",
              error: msg,
              steps: 0,
              toolCalls: [],
            });
          })
          .finally(() => {
            if (activeRun && activeRun.id === runId) activeRun = null;
          });
        sendJson(res, 200, { ok: true, runId });
        return;
      }
    }

    const comment = /^\/api\/proposals\/([A-Za-z0-9_-]+)\/comment$/.exec(url.pathname);
    if (comment) {
      if (activeRun) throw new HttpError(409, "The agent is already working on a request. Wait for it to finish.");
      const proposalId = comment[1];
      const raw = store.getProposal(proposalId);
      if (!raw) throw new HttpError(404, "proposal not found");
      const proposal = raw as unknown as ProposalRecord;
      if (proposal.status !== "pending") throw new HttpError(400, "only pending proposals can be revised");
      const body = await mutationBody(req,"exclusive",6*1024*1024);
      let reviewBatch:ReviewBatch|undefined;
      if(body.reviewNotes!==undefined) {
        if(body.projectId!==path.basename(projectDir))throw new HttpError(409,"Project changed. Open the proposal again.");
        if(typeof body.sceneKey!=="string" || body.reviewId || body.sketch)throw new HttpError(400,"Review the current proposal before sending.");
        checkFrame(body.sceneKey,proposalId);
        try {
          reviewBatch=prepareReview(proposal,body.reviewNotes,body.sceneKey,id=>!!store.getReference(id));
          const brief=store.loadBrief();
          for(const [index,note] of reviewBatch.notes.entries()) {
            const id=(body.reviewNotes as {instruction?:string}[])[index].instruction;
            if(id!==undefined) {
              const entry=brief.entries.find(e=>e.id===id);
              if(!entry || body.briefVersion!==brief.version)throw Error("Instructions changed. Check this review again.");
              note.instruction={id:entry.id,scope:entry.scope,text:entry.text};
            }
          }
          if(reviewBatch.notes.some(n=>n.view==="previous") && (proposal.revision?.snapshot!==store.snapshotId() ||
             proposal.changes.some(c=>c.status!=="pending")))throw Error("Previous draft comparison expired.");
        } catch(e) {throw new HttpError(400,(e as Error).message)}
      }
      const text = reviewBatch?.text ?? (typeof body.text === "string" ? body.text.trim() : "");
      if (!text) throw new HttpError(400, "Write a comment first.");
      if (!reviewBatch && text.length > 4000) throw new HttpError(400, "Comment is too long (max 4000 characters).");
      const item = itemId(body.reviewId);
      const reviewChangeIds = reviewBatch ? reviewBatch.notes.flatMap(n=>scopedProposal(proposal,n.item).changes.map(c=>c.id)) : item ? scopedProposal(proposal, item).changes.map(c => c.id) : undefined;
      const { selectionGroups: commentSelections, modelRefs, refIds, viewport, alignment, sketch } = messageContext(body, proposalId);
      for(const note of reviewBatch?.notes ?? [])if(note.ref && !refIds.includes(note.ref))refIds.push(note.ref);
      const {lighting} = presentation(body.lighting,undefined);
      const runId = newId("run");
      const client = makeClient(req);
      activeRun = { live:liveBuild(client), id: runId, startedAt: new Date().toISOString(), request: `Revise ${proposalId}: ${text.slice(0, 240)}`, activity: [] };
      const myActive = activeRun;
      void runAgentTurn({codingWorkspace,...studioHybrid,live:myActive.live,
        store,
        runId,
        userText: text,
        referenceIds: refIds,alignment,sketch,
        viewport, modelRefs, lighting,
        revisingProposalId: proposalId, reviewChangeIds, reviewBatch,
        ...(commentSelections.length ? { selections: commentSelections } : {}),
        client,
        webEnabled,
        onActivity: (entry) => {
          if (activeRun && activeRun.id === runId) activeRun.activity.push(entry);
        },
      })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          store.appendChatMessage({
            id: newId("m"),
            role: "assistant",
            text: `Agent error: ${msg}`,
            createdAt: new Date().toISOString(),
            runId,
            error: msg,
          });
          store.saveRun({
            id: runId,
            createdAt: myActive.startedAt,
            finishedAt: new Date().toISOString(),
            model: client.model,
            backend: client.backend,
            request: {
              text,
              referenceIds: [],
              revisesProposalId: proposalId,
              ...(commentSelections.length ? { selections: commentSelections } : {}),
            },
            status: "error",
            error: msg,
            steps: 0,
            toolCalls: [],
          });
        })
        .finally(() => {
          if (activeRun && activeRun.id === runId) activeRun = null;
        });
      sendJson(res, 200, { ok: true, runId });
      return;
    }

    const single = /^\/api\/proposals\/([A-Za-z0-9_-]+)\/changes\/([A-Za-z0-9_-]+)\/(accept|reject)$/.exec(url.pathname);
    if (single) {
      if (activeRun) throw new HttpError(409, "Wait for the agent to finish before reviewing changes.");
      const body = await mutationBody(req);
      const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : undefined;
      const [, proposalId, changeId, action] = single;
      const result = action === "accept"
        ? acceptChange(store, proposalId, changeId, note ? { note } : {})
        : rejectChange(store, proposalId, changeId, note ? { note } : {});
      sendJson(res, 200, result);
      return;
    }
    const multi = /^\/api\/proposals\/([A-Za-z0-9_-]+)\/(accept-changes|reject-changes)$/.exec(url.pathname);
    if (multi) {
      if (activeRun) throw new HttpError(409, "Wait for the agent to finish before reviewing changes.");
      const body = await mutationBody(req);
      const ids = body.changeIds;
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string")) {
        throw new HttpError(400, "changeIds must be a non-empty array of change ids");
      }
      const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : undefined;
      const [, proposalId, action] = multi;
      if (body.reviewId !== undefined) {
        const p = store.getProposal(proposalId) as ProposalRecord | null;
        if (!p) throw new HttpError(404, "Proposal not found");
        const item = itemId(body.reviewId);
        if (!item || !body.sceneKey) throw new HttpError(400, "A scoped decision needs its review item and scene key.");
        checkFrame(body.sceneKey, proposalId, item);
        const expected = scopedProposal(p, item).changes;
        if (expected.length !== ids.length || expected.some(c => !ids.includes(c.id))) {
          throw new HttpError(409, "Decision does not match the displayed review item.");
        }
      }
      const result =
        action === "accept-changes"
          ? acceptChanges(store, proposalId, ids as string[], note ? { note } : {})
          : rejectChanges(store, proposalId, ids as string[], note ? { note } : {});
      sendJson(res, 200, result);
      return;
    }
    const batch = /^\/api\/proposals\/([A-Za-z0-9_-]+)\/(accept-all|reject-all)$/.exec(url.pathname);
    if (batch) {
      if (activeRun) throw new HttpError(409, "Wait for the agent to finish before reviewing changes.");
      const [, proposalId, action] = batch;
      const body = await mutationBody(req);
      checkFrame(body.sceneKey, proposalId);
      const result = action === "accept-all" ? acceptAllRemaining(store, proposalId) : rejectAllRemaining(store, proposalId);
      sendJson(res, 200, result);
      return;
    }

    sendText(res, 404, "not found");
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) {
        sendText(res, status, message);
      } else {
        res.end();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error): void => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = (): void => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(portWanted, host);
  });

  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : portWanted;
  const urlHost = host.includes(":") ? `[${host}]` : host;
  return {
    server,
    port,
    url: `http://${urlHost}:${port}`,
    store,
    async close(): Promise<void> {
      codex?.close();
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
      await viewportRenderer.close();
    },
  };
}
