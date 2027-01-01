import type {MapRecord} from "../agent/maps.ts";
import type {MapSheet} from "../agent/geography.ts";
import type { Annotations } from "../agent/annotations.ts";
// Local project store: revisions, object blobs, proposals, chat, references,
// runs and preview images live in one project folder as JSON + binary files.

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_DENSITY, type Instance, type ObjectVersion, type PaletteEntry, type World } from "../core/model.ts";
import type { SemanticPart } from "../core/semantic.ts";
import type { SelectionGroup, SelectionCameraMetres } from "../agent/selection.ts";
import type { Brief } from "../agent/context.ts";
import type { Procedure } from "../agent/procedures.ts";
import type { Artifact } from "../agent/workspace.ts";
import type { StepDraft } from "../agent/recovery.ts";
import type { PlanRecord } from "../agent/plan.ts";

export type ObjectMeta = Omit<ObjectVersion, "voxels" | "parts">;

export interface WorldSnapshot {
  groups?: World["groups"];
  metersPerUnit?: number;
  palette: PaletteEntry[];
  objects: Record<string, ObjectMeta>;
  instances: Instance[];
}

export interface RevisionRecord {
  snapshotId?: string;
  number: number;
  createdAt: string;
  reason: string;
  proposalId?: string;
  changeId?: string;
  world: WorldSnapshot;
}

type RevisionSummary=Omit<RevisionRecord,"world">;

export interface ReferenceMeta {
  id: string;
  kind: "upload" | "web";
  filename: string;
  mime: string;
  size: number;
  title?: string;
  caption?: string;
  sourceUrl?: string;
  createdAt: string;
}

export interface SceneLight {
  version: number;
  enabled: boolean;
  lighting?: import("../core/lighting.ts").Lighting;
}

export interface SavedView {
  id: string;
  name: string;
  camera: SelectionCameraMetres;
  lighting?: import("../core/lighting.ts").Lighting;
  quality?: "edges";
  mode: "orbit" | "walk" | "fly";
  presetId?: string;
  referenceId?: string;
  photoLocation?: boolean;
  opacity?: number;
  revision: number;
}

export interface ChatMessage {
  interrupted?:boolean;
  guidance?:import("../agent/live-build.ts").Guidance[];
  /** Accepted scene when this reply started. Older replies may lack it. */
  baseSnapshot?:string;
  photoNotes?:import("../agent/photos.ts").PhotoNote[];
  photoEstimates?:import("../agent/photos.ts").PhotoEstimate[];
  provider?:{backend:string;model:string;effort?:string};
  mapPreview?:{id:string;frame:import("../agent/geography.ts").Frame;snapshot:string};
  sketch?:import("../agent/sketch.ts").Sketch;
  alignment?:import("../agent/alignment.ts").AlignmentFeedback;
  workspaceStep?: {planId:string;subtaskId:string};
  viewTitles?:string[];
  viewRefs?:string[];
  lightPreview?: boolean;
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  referenceIds?: string[];
  /** Selection groups attached to a user message (resolved at send time). */
  selections?: SelectionGroup[];
  /** Set when the user's message is a review comment on a pending proposal. */
  revisesProposalId?: string;
  reviewChangeIds?: string[];
  reviewNotes?: import("../agent/revision.ts").ReviewNote[];
  /** Set when the assistant message created a plan for user validation. */
  planId?: string;
  /** Set on messages produced by executing one plan step. */
  planSubtaskId?: string;
  planStepIndex?: number;
  planStepLabel?: string;
  /** Set when the user's message is a change request on a pending plan. */
  revisesPlanId?: string;
  /** Library model references (objectIds) attached to a scene message for placing/editing. */
  modelRefs?: string[];
  proposalId?: string;
  runId?: string;
  error?: string;
}

export interface ChatRecord {
  messages: ChatMessage[];
}

export interface RunRecord {
  imagePolicy?:import("../agent/image-window.ts").ImagePolicy;
  proposalReply?:"summary";
  interrupted?:boolean;
  guidance?:import("../agent/live-build.ts").Guidance[];
  priorGuidance?:string[];
  updates?:import("../agent/live-build.ts").PublicUpdate[];
  progressEnabled?:boolean;
  contextRenewals?:{afterCall:number;reason:"pressure"|"recovery"|"voluntary";draft:boolean}[];
  baseSnapshot?:string;
  codingWorkspace?:boolean | "sdk" | "hybrid";
  gitBefore?:string;
  gitAfter?:string;
  diagnostics?:import("../agent/deepseek.ts").ProviderDiagnostics;
  stepDraft?:{resumedFrom?:string; savedChanges?:number};
  effort?:string;
  presentation?:import("../agent/presentation.ts").Presentation;
  correction?:{draft:import("../agent/annotations.ts").Mark;preview?:import("../agent/annotations.ts").Mark};
  comparison?:{ref:string;revision:number;snapshot:string;version:number;
    frame?:{viewId?:string;aligned:boolean;centerM?:number[];yaw:number;pixelsPerM?:number;path:string};
    page:ReturnType<typeof import("../agent/comparison.ts").comparisonPage>};
  lightPreview?: import("../core/lighting.ts").Lighting;
  id: string;
  createdAt: string;
  finishedAt?: string;
  model: string;
  backend: string;
  request: {
    alignment?:import("../agent/alignment.ts").AlignmentFeedback;
    text: string;
    sketch?:import("../agent/sketch.ts").Sketch;
    viewport?: SelectionCameraMetres;
    referenceIds: string[];
    selection?: { instanceId?: string; objectId?: string };
    selections?: SelectionGroup[];
    revisesProposalId?: string;
    reviewChangeIds?: string[];
    reviewNotes?: import("../agent/revision.ts").ReviewNote[];
    planId?: string;
    subtaskId?: string;
    revisesPlanId?: string;
    objectEditId?: string;
    modelRefs?: string[];
  };
  status: "ok" | "error";
  error?: string;
  /** A durable proposal exists, but its optional closing reply failed. */
  reportWarning?: string;
  /** Requested after successful submission. These never reached the dispatcher. */
  skippedTools?: Array<{id:string;name:string;modelCall:number}>;
  steps: number;
  resources?:ReturnType<typeof import("../agent/resources.ts").usageSummary> & {
    windowTokens:number;peakEstimate:number;warnings:number;maxMs:number;elapsedMs:number;toolMs:number;
    stop?:"time"|"repeated-failure"|"user";handoffCalls:number;
  };
  toolBudget?: { limit: number|null; used: number; reserveUsed: boolean };
  stepOutcome?: {status:"done"|"blocked"; summary:string};
  refinement?: {reason:string; children:string[]; trigger:"agent"|"user"|"output-limit"};
  planningReason?: "explicit" | "multi-reference" | "reconstruction" | "output-limit";
  sceneContext?: {
    version: string;
    overviewBytes: number;
    briefBytes?: number;
    contextBytes?: number;
    workspaceBytes?: number;
    calculationLead?: string;
    historyBytes?: number;
    referenceBytes?: number;
    alignmentBytes?: number;
    models: number;
    placements: number;
    groups: number;
  };
  modelCalls?: Array<{ ms: number; images: number; imagesEvicted?:number; imagesDeduplicated?:number; imagesRewritten?:number; menuChanged?:boolean; truncated?: boolean; requestBytes?: number; usage?: Record<string, number> }>;
  toolCalls: Array<{
    index: number;
    name: string;
    arguments: unknown;
    resultText?: string;
    error?: string;
    ms: number;
    /** One-based reply that requested this action. Multiple tools may share it. */
    modelCall?:number;
    previewPath?:string;
    renders?: string[];
  }>;
  /** Plan created by this run (plan_tasks) or executed as a plan step. */
  planId?: string;
  proposalId?: string;
  answer?: string;
}

export interface ObjectEditCandidate {
  /** Candidate object version (voxels stored as a normal content-addressed blob). */
  object: ObjectMeta;
  /** Hash of the accepted model version this candidate was edited from. */
  baseHash: string;
  baseObject?: ObjectMeta;
  summary: string;
  suggestedName?: string;
  suggestedId?: string;
  updatedAt: string;
}

export interface ObjectEditRecord {
  objectId: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  candidate?: ObjectEditCandidate;
}

export interface ProjectInfo {
  name: string;
  createdAt: string;
  metersPerUnit: number;
  defaultDensity: number;
  currentRevision: number;
  maxRevision: number;
}

interface ProjectFile {
  name: string;
  createdAt: string;
  metersPerUnit: number;
  defaultDensity: number;
}

interface StateFile {
  currentRevision: number;
  maxRevision: number;
}

const REVISION_PAD = 6;

export function objectMeta(obj: ObjectVersion): ObjectMeta {
  const { voxels: _voxels, parts: _parts, ...meta } = obj;
  return meta;
}

export function cloneInstance(inst: Instance): Instance {
  return { id: inst.id, objectId: inst.objectId, origin: [...inst.origin] as [number, number, number], yaw: inst.yaw };
}

export function worldSnapshot(world: World): WorldSnapshot {
  const objects: Record<string, ObjectMeta> = {};
  for (const [id, obj] of Object.entries(world.objects)) objects[id] = objectMeta(obj);
  const snap: WorldSnapshot = {
    ...(world.groups?.length ? { groups: structuredClone(world.groups) } : {}),
    palette: world.palette.map((p) => ({ ...p })),
    objects,
    instances: world.instances.map(cloneInstance),
  };
  if (world.metersPerUnit !== undefined) snap.metersPerUnit = world.metersPerUnit;
  return snap;
}

/** Compare the stable identity of two object versions (content + provenance + density). */
export function sameObjectMeta(a: ObjectMeta | undefined, b: ObjectMeta | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.hash === b.hash &&
    a.density === b.density &&
    a.script === b.script &&
    a.seed === b.seed &&
    a.dslVersion === b.dslVersion &&
    a.w === b.w &&
    a.d === b.d &&
    a.h === b.h
  );
}

export function sameInstance(a: Instance | undefined, b: Instance | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.id === b.id &&
    a.objectId === b.objectId &&
    a.yaw === b.yaw &&
    a.origin[0] === b.origin[0] &&
    a.origin[1] === b.origin[1] &&
    a.origin[2] === b.origin[2]
  );
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(2).toString("hex")}`;
}

export function sniffImageMime(bytes: Buffer): "image/png" | "image/jpeg" | "image/webp" | "image/gif" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (bytes.length >= 6 && bytes.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  return null;
}

export function mimeToExt(mime: string): string {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return "bin";
  }
}

function readJson<T>(file: string, fallback: T): T {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

function writeBytesAtomic(file: string, bytes: Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
}

export class ProjectStore {
  readonly root: string;
  private revisionSummaries = new Map<number,{stamp:string;row:RevisionSummary}>();
  private voxelCache = new Map<string, Uint32Array>();

  private constructor(root: string) {
    this.root = root;
  }

  /** Existing project only. Unlike open(), never initialize missing folders. */
  static readOnly(root: string): Pick<ProjectStore, "info" | "loadSceneLight" | "loadWorldAtRevision" | "loadObjectVersion" | "getRun" | "loadChat" | "listPlans" | "getProposal" | "listProposals" | "getRevision" | "listRevisions"> {
    const resolved = path.resolve(root);
    if (!fs.existsSync(path.join(resolved, "project.json"))) throw new Error("No Ash project at " + resolved);
    return new ProjectStore(resolved);
  }

  static open(root: string, opts: { name?: string; createIfMissing?: boolean } = {}): ProjectStore {
    const resolved = path.resolve(root);
    const store = new ProjectStore(resolved);
    const projectFile = path.join(resolved, "project.json");
    if (!fs.existsSync(projectFile)) {
      if (!opts.createIfMissing) {
        throw new Error(`no Ash project at ${resolved} (start the app to create one)`);
      }
      store.init(opts.name ?? path.basename(resolved));
    }
    for (const dir of ["objects", "revisions", "references", "proposals", "runs", "previews", "renders"]) {
      fs.mkdirSync(path.join(resolved, dir), { recursive: true });
    }
    return store;
  }

  private init(name: string): void {
    for (const dir of ["objects", "revisions", "references", "proposals", "runs", "previews", "renders"]) {
      fs.mkdirSync(path.join(this.root, dir), { recursive: true });
    }
    const project: ProjectFile = {
      name,
      createdAt: new Date().toISOString(),
      metersPerUnit: 0.001, // millimetre world
      defaultDensity: DEFAULT_DENSITY,
    };
    writeJsonAtomic(path.join(this.root, "project.json"), project);
    writeJsonAtomic(path.join(this.root, "state.json"), { currentRevision: 1, maxRevision: 1 });
    writeJsonAtomic(path.join(this.root, "references.json"), []);
    writeJsonAtomic(path.join(this.root, "chat.json"), { messages: [] });
    writeJsonAtomic(path.join(this.root, "revisions", this.revisionFile(1)), {
      snapshotId: newId("snapshot"),
      number: 1,
      createdAt: new Date().toISOString(),
      reason: "initial empty world",
      world: { metersPerUnit: project.metersPerUnit, palette: [], objects: {}, instances: [] },
    } satisfies RevisionRecord);
  }

  private revisionFile(n: number): string {
    return `rev-${String(n).padStart(REVISION_PAD, "0")}.json`;
  }

  private project(): ProjectFile {
    return readJson<ProjectFile>(path.join(this.root, "project.json"), {
      name: path.basename(this.root),
      createdAt: new Date().toISOString(),
      metersPerUnit: 0.001,
      defaultDensity: DEFAULT_DENSITY,
    });
  }

  private state(): StateFile {
    const s = readJson<StateFile>(path.join(this.root, "state.json"), { currentRevision: 1, maxRevision: 1 });
    return { currentRevision: Math.max(1, s.currentRevision), maxRevision: Math.max(1, s.maxRevision) };
  }

  private setState(s: StateFile): void {
    writeJsonAtomic(path.join(this.root, "state.json"), s);
  }

  info(): ProjectInfo {
    const p = this.project();
    const s = this.state();
    return { ...p, currentRevision: s.currentRevision, maxRevision: s.maxRevision };
  }

  // --- objects & worlds ----------------------------------------------------

  private blobFile(hash: string): string {
    return path.join(this.root, "objects", `${hash}.bin`);
  }

  saveObjectBlob(object: ObjectVersion): void {
    this.writeBlob(this.blobFile(object.hash),object);
  }

  private writeBlob(file:string, object:ObjectVersion) {
    if (fs.existsSync(file)) return;
    const buf = Buffer.alloc(object.voxels.length * 4);
    for (let i = 0; i < object.voxels.length; i++) buf.writeUInt32LE(object.voxels[i], i * 4);
    writeBytesAtomic(file, buf);
  }

  loadObjectBlob(hash: string): Uint32Array {
    const cached = this.voxelCache.get(hash);
    if (cached) return cached;
    const file = this.blobFile(hash);
    if (!fs.existsSync(file)) throw new Error(`missing object blob ${hash}`);
    const arr = this.readBlob(file);
    this.voxelCache.set(hash, arr);
    return arr;
  }

  private readBlob(file:string) {
    const buf = fs.readFileSync(file);
    if(buf.length % 4) throw Error("Damaged voxel data.");
    const arr = new Uint32Array(buf.length / 4);
    for (let i = 0; i < arr.length; i++) arr[i] = buf.readUInt32LE(i * 4);
    return arr;
  }

  loadObjectVersion(meta: ObjectMeta, records = this.semanticRecords()): ObjectVersion {
    const voxels = this.loadObjectBlob(meta.hash);
    const parts = this.getPartsForHash(meta.hash, records);
    return parts.length > 0 ? { ...meta, voxels, parts } : { ...meta, voxels };
  }

  // --- semantic parts (derived annotations, keyed by object content hash) -

  private semanticRecords(): Record<string, { hash: string; objectId: string; objectName?: string; w: number; d: number; h: number; density: number; updatedAt: string; parts: SemanticPart[] }> {
    return readJson(path.join(this.root, "semantics.json"), {});
  }

  private saveSemanticRecords(records: Record<string, { hash: string; objectId: string; objectName?: string; w: number; d: number; h: number; density: number; updatedAt: string; parts: SemanticPart[] }>): void {
    writeJsonAtomic(path.join(this.root, "semantics.json"), records);
  }

  getPartsForHash(hash: string, records = this.semanticRecords()): SemanticPart[] {
    const rec = records[hash];
    if (!rec || !Array.isArray(rec.parts)) return [];
    return rec.parts.map((p) => ({
      ...p,
      boxes: p.boxes.map((b) => [...b] as [number, number, number, number, number, number]),
    }));
  }

  upsertPartsForObject(
    object: Pick<ObjectVersion, "id" | "name" | "hash" | "w" | "d" | "h" | "density">,
    incoming: Array<Pick<SemanticPart, "id" | "kind" | "label" | "parentId" | "boxes">>,
    opts: { replace?: boolean; runId?: string } = {},
  ): SemanticPart[] {
    const records = this.semanticRecords();
    const existing = records[object.hash]?.parts ?? [];
    const now = new Date().toISOString();
    const byId = new Map<string, SemanticPart>();
    if (!opts.replace) {
      for (const p of existing) {
        byId.set(p.id, { ...p, boxes: p.boxes.map((b) => [...b] as [number, number, number, number, number, number]) });
      }
    }
    for (const p of incoming) {
      const prev = byId.get(p.id);
      byId.set(p.id, {
        ...p,
        source: "agent",
        createdAt: prev?.createdAt ?? now,
        ...(opts.runId ? { runId: opts.runId } : {}),
      });
    }
    for (const p of byId.values()) {
      if (p.parentId && !byId.has(p.parentId)) {
        throw new Error(`part "${p.id}" references missing parent "${p.parentId}"`);
      }
    }
    const parts = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
    records[object.hash] = {
      hash: object.hash,
      objectId: object.id,
      objectName: object.name,
      w: object.w,
      d: object.d,
      h: object.h,
      density: object.density,
      updatedAt: now,
      parts,
    };
    this.saveSemanticRecords(records);
    return parts.map((p) => ({ ...p, boxes: p.boxes.map((b) => [...b] as [number, number, number, number, number, number]) }));
  }

  snapshotToWorld(snapshot: WorldSnapshot): World {
    const objects: Record<string, ObjectVersion> = {};
    const records = this.semanticRecords();
    for (const [id, meta] of Object.entries(snapshot.objects)) objects[id] = this.loadObjectVersion(meta, records);
    const world: World = {
      palette: (snapshot.palette ?? []).map((p) => ({ ...p })),
      objects,
      instances: (snapshot.instances ?? []).map(cloneInstance),
      ...(snapshot.groups?.length ? { groups: structuredClone(snapshot.groups) } : {}),
    };
    if (snapshot.metersPerUnit !== undefined) world.metersPerUnit = snapshot.metersPerUnit;
    return world;
  }

  getRevision(n: number): RevisionRecord {
    const file = path.join(this.root, "revisions", this.revisionFile(n));
    if (!fs.existsSync(file)) throw new Error(`revision ${n} not found`);
    const rec = readJson<RevisionRecord>(file, null as unknown as RevisionRecord);
    if (!rec) throw new Error(`revision ${n} could not be read`);
    return rec;
  }

  // Both polling and the Hybrid history index need headers only. Keep the
  // world out of this cache and detect replacement after undo, even on disk.
  listRevisions(): RevisionSummary[] {
    const out: RevisionSummary[] = [];
    for (let n = 1, max = this.state().maxRevision; n <= max; n++) {
      const file = path.join(this.root, "revisions", this.revisionFile(n));
      const stat = fs.statSync(file,{throwIfNoEntry:false,bigint:true});
      if (!stat) continue;
      const stamp = [stat.ino,stat.ctimeNs,stat.size].join("/");
      let item = this.revisionSummaries.get(n);
      if (item?.stamp !== stamp) {
        const {number,createdAt,reason,proposalId,changeId,snapshotId} = this.getRevision(n);
        item = {stamp,row:{number,createdAt,reason,proposalId,changeId,snapshotId:snapshotId ?? `${number}-${createdAt}`}};
        this.revisionSummaries.set(n,item);
      }
      out.push({...item.row});
    }
    return out;
  }

  loadWorldAtRevision(n: number): World {
    return this.snapshotToWorld(this.getRevision(n).world);
  }

  snapshotId(): string {
    const revision = this.getRevision(this.state().currentRevision);
    return revision.snapshotId ?? `${revision.number}-${revision.createdAt}`;
  }

  loadCurrentWorld(): World {
    return this.loadWorldAtRevision(this.state().currentRevision);
  }

  /** Append a revision from the current pointer, truncating any redo branch. */
  addRevision(world: World, info: { reason: string; proposalId?: string; changeId?: string }): number {
    const st = this.state();
    const latest = st.currentRevision;
    for (let n = latest + 1; n <= st.maxRevision; n++) {
      const file = path.join(this.root, "revisions", this.revisionFile(n));
      if (fs.existsSync(file)) fs.unlinkSync(file);
      this.revisionSummaries.delete(n);
    }
    for (const obj of Object.values(world.objects)) this.saveObjectBlob(obj);
    const number = latest + 1;
    const rec: RevisionRecord = {
      snapshotId: newId("snapshot"),
      number,
      createdAt: new Date().toISOString(),
      reason: info.reason,
      ...(info.proposalId ? { proposalId: info.proposalId } : {}),
      ...(info.changeId ? { changeId: info.changeId } : {}),
      world: worldSnapshot(world),
    };
    writeJsonAtomic(path.join(this.root, "revisions", this.revisionFile(number)), rec);
    this.setState({ currentRevision: number, maxRevision: number });
    return number;
  }

  undo(): ProjectInfo {
    const st = this.state();
    if (st.currentRevision > 1) {
      st.currentRevision -= 1;
      this.setState(st);
    }
    return this.info();
  }

  redo(): ProjectInfo {
    const st = this.state();
    if (st.currentRevision < st.maxRevision) {
      st.currentRevision += 1;
      this.setState(st);
    }
    return this.info();
  }

  // --- proposals -----------------------------------------------------------

  listProposals(): Array<Record<string, unknown>> {
    const dir = path.join(this.root, "proposals");
    if (!fs.existsSync(dir)) return [];
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort();
    const out = files.map((f) => readJson<Record<string, unknown>>(path.join(dir, f), {}));
    out.sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
    return out;
  }

  getProposal(id: string): Record<string, unknown> | null {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`invalid proposal id "${id}"`);
    const file = path.join(this.root, "proposals", `${id}.json`);
    if (!fs.existsSync(file)) return null;
    return readJson<Record<string, unknown>>(file, {});
  }

  saveProposal(proposal: Record<string, unknown> & { id: string }): void {
    writeJsonAtomic(path.join(this.root, "proposals", `${proposal.id}.json`), proposal);
  }

  maps():MapRecord[] {
    return readJson(path.join(this.root,"maps","index.json"),[]);
  }
  saveMaps(records:MapRecord[]) {
    writeJsonAtomic(path.join(this.root,"maps","index.json"),records);
  }
  private mapPath(id:string) {
    if(!/^map-[0-9a-f]{12}$/.test(id))throw Error("Invalid map ID.");
    return path.join(this.root,"maps",id+".json");
  }
  mapSheet(id:string):MapSheet {
    return JSON.parse(fs.readFileSync(this.mapPath(id),"utf8"));
  }
  saveMapSheet(id:string,sheet:MapSheet) {
    writeBytesAtomic(this.mapPath(id),Buffer.from(JSON.stringify(sheet)));
  }

  // --- plans ---------------------------------------------------------------

  procedures():Procedure[] {
    return readJson<Procedure[]>(path.join(this.root,"workspace","procedures.json"),[]);
  }

  saveProcedures(items:Procedure[]) {
    writeJsonAtomic(path.join(this.root,"workspace","procedures.json"),items);
  }

  private stepDraftPath(id:string) {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw Error("Invalid plan ID.");
    return path.join(this.root,"workspace","drafts",id+".json");
  }

  sceneDraftKeys(){
    const dir=path.join(this.root,"workspace","drafts");
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f=>/^scene-[a-zA-Z0-9_-]+\.json$/.test(f)).map(f=>f.slice(0,-5)) : [];
  }

  loadStepDraft(id:string):StepDraft|null {
    return readJson<StepDraft|null>(this.stepDraftPath(id),null);
  }

  loadDraftObject(id:string,meta:ObjectMeta):ObjectVersion {
    if (!/^[a-f0-9]{16}$/.test(meta.hash)) throw Error("Invalid draft object hash.");
    const file=path.join(this.stepDraftPath(id)+".blobs",meta.hash+".bin");
    const parts=this.getPartsForHash(meta.hash);
    return {...meta,voxels:this.readBlob(file),...(parts.length?{parts}:{})};
  }

  // Write immutable buffers first. Keep the previous set usable until the
  // manifest switches, without adding intermediate edits to the project library.
  saveStepDraft(draft:StepDraft,objects:World["objects"]) {
    const file=this.stepDraftPath(draft.planId);
    const keep=new Set<string>();
    for(const {object} of draft.changes) if(object) {
      const name=object.hash+".bin";
      this.writeBlob(path.join(file+".blobs",name),objects[object.id]);
      keep.add(name);
    }
    writeJsonAtomic(file,draft);
    this.pruneDraft(file+".blobs",keep);
  }

  private pruneDraft(dir:string,keep:Set<string>) {
    if(!fs.existsSync(dir)) return;
    for(const name of fs.readdirSync(dir)) {
      if(/^[a-f0-9]{16}\.bin$/.test(name) && !keep.has(name)) fs.unlinkSync(path.join(dir,name));
    }
    if(!keep.size && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }

  clearStepDraft(id:string) {
    const file=this.stepDraftPath(id);
    fs.rmSync(file,{force:true});
    this.pruneDraft(file+".blobs",new Set());
  }

  private artifactPath(id:string) {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw Error("Invalid plan ID.");
    return path.join(this.root,"workspace",id+".json");
  }

  planArtifacts(id:string):Artifact[] {
    return readJson<Artifact[]>(this.artifactPath(id),[]);
  }

  savePlanArtifacts(id:string, items:Artifact[]) {
    writeJsonAtomic(this.artifactPath(id),items);
  }

  private planRecords(): Record<string, PlanRecord> {
    return readJson<Record<string, PlanRecord>>(path.join(this.root, "plans.json"), {});
  }

  listPlans(): PlanRecord[] {
    const out = Object.values(this.planRecords());
    out.sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
    return out;
  }

  getPlan(id: string): PlanRecord | null {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`invalid plan id "${id}"`);
    return this.planRecords()[id] ?? null;
  }

  savePlan(plan: PlanRecord): void {
    const records = this.planRecords();
    records[plan.id] = plan;
    writeJsonAtomic(path.join(this.root, "plans.json"), records);
  }

  // --- sandboxed object edit sessions -------------------------------------

  private objectEditRecords(): Record<string, ObjectEditRecord> {
    return readJson<Record<string, ObjectEditRecord>>(path.join(this.root, "object-edits.json"), {});
  }

  listObjectEdits(): ObjectEditRecord[] {
    return Object.values(this.objectEditRecords()).sort((a, b) =>
      String(a.updatedAt).localeCompare(String(b.updatedAt)),
    );
  }

  getObjectEdit(objectId: string): ObjectEditRecord | null {
    if (!/^[A-Za-z0-9_-]+$/.test(objectId)) throw new Error(`invalid object id "${objectId}"`);
    const rec = this.objectEditRecords()[objectId];
    return rec ? { ...rec, messages: Array.isArray(rec.messages) ? rec.messages : [] } : null;
  }

  saveObjectEdit(record: ObjectEditRecord): void {
    const records = this.objectEditRecords();
    records[record.objectId] = record;
    writeJsonAtomic(path.join(this.root, "object-edits.json"), records);
  }

  // Scene lighting is independent of geometry revisions and camera bookmarks.
  loadSceneLight(): SceneLight {
    return readJson(path.join(this.root,"lighting.json"),{version:0,enabled:false});
  }

  saveSceneLight(value: SceneLight): void {
    writeJsonAtomic(path.join(this.root,"lighting.json"),value);
  }

  listViews(): SavedView[] {
    return readJson(path.join(this.root, "views.json"), []);
  }

  saveViews(views: SavedView[]): void {
    writeJsonAtomic(path.join(this.root, "views.json"), views);
  }

  // The brief is independent of geometry revisions. Existing projects do not
  // gain a file until a user instruction is actually saved.
  loadBrief(): Brief {
    return readJson(path.join(this.root,"brief.json"), {version:0, entries:[]});
  }

  saveBrief(brief: Brief): void {
    writeJsonAtomic(path.join(this.root,"brief.json"),brief);
  }

  // --- chat ----------------------------------------------------------------

  loadChat(): ChatRecord {
    const rec = readJson<ChatRecord>(path.join(this.root, "chat.json"), { messages: [] });
    if (!Array.isArray(rec.messages)) rec.messages = [];
    return rec;
  }

  saveChat(chat: ChatRecord): void {
    writeJsonAtomic(path.join(this.root, "chat.json"), chat);
  }

  appendChatMessage(message: ChatMessage): void {
    const chat = this.loadChat();
    chat.messages.push(message);
    this.saveChat(chat);
  }

  // --- references ----------------------------------------------------------

  loadAnnotations(): Annotations {
    return readJson(path.join(this.root,"annotations.json"),{version:0,marks:[]});
  }

  saveAnnotations(book:Annotations) {
    writeJsonAtomic(path.join(this.root,"annotations.json"),book);
  }

  listReferences(): ReferenceMeta[] {
    const refs = readJson<ReferenceMeta[]>(path.join(this.root, "references.json"), []);
    return Array.isArray(refs) ? refs : [];
  }

  private saveReferences(refs: ReferenceMeta[]): void {
    writeJsonAtomic(path.join(this.root, "references.json"), refs);
  }

  getReference(id: string): ReferenceMeta | null {
    return this.listReferences().find((r) => r.id === id) ?? null;
  }

  referencePath(meta: ReferenceMeta): string {
    return path.join(this.root, "references", meta.filename);
  }

  readReferenceBytes(meta: ReferenceMeta): Buffer {
    return fs.readFileSync(this.referencePath(meta));
  }

  addReference(input: {
    bytes: Buffer;
    mime: string;
    kind: "upload" | "web";
    filename?: string;
    title?: string;
    caption?: string;
    sourceUrl?: string;
  }): ReferenceMeta {
    const refs = this.listReferences();
    let n = refs.length + 1;
    let id = `ref-${String(n).padStart(4, "0")}`;
    while (refs.some((r) => r.id === id)) {
      n += 1;
      id = `ref-${String(n).padStart(4, "0")}`;
    }
    const ext = mimeToExt(input.mime);
    const filename = `${id}.${ext}`;
    writeBytesAtomic(path.join(this.root, "references", filename), input.bytes);
    const meta: ReferenceMeta = {
      id,
      kind: input.kind,
      filename,
      mime: input.mime,
      size: input.bytes.length,
      createdAt: new Date().toISOString(),
      ...(input.title ? { title: input.title } : {}),
      ...(input.caption ? { caption: input.caption } : {}),
      ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
    };
    refs.push(meta);
    this.saveReferences(refs);
    return meta;
  }

  referenceDataUrl(meta: ReferenceMeta): string {
    const bytes = this.readReferenceBytes(meta);
    return `data:${meta.mime};base64,${bytes.toString("base64")}`;
  }

  // --- previews & renders --------------------------------------------------

  savePreview(proposalId: string, name: string, bytes: Buffer): string {
    const safeName = name.replace(/[^A-Za-z0-9_.-]/g, "_");
    const rel = path.join("previews", proposalId, safeName);
    writeBytesAtomic(path.join(this.root, rel), bytes);
    return rel.split(path.sep).join("/");
  }

  /** Resolve a project-relative file safely (must stay inside the project root). */
  resolveProjectFile(rel: string): string | null {
    const cleaned = rel.replace(/\\/g, "/").replace(/^\/+/, "");
    const full = path.resolve(this.root, cleaned);
    const root = path.resolve(this.root);
    if (full !== root && !full.startsWith(root + path.sep)) return null;
    return full;
  }

  readSketch(rel:string):Buffer {
    const file=this.resolveProjectFile(rel);
    if(file && /^renders\/[A-Za-z0-9_-]+\/sketch\.png$/.test(rel) && fs.existsSync(file) &&
        fs.realpathSync(file)===path.join(fs.realpathSync(this.root),rel) && fs.statSync(file).size<=1024*1024) {
      const png=fs.readFileSync(file);
      if(sniffImageMime(png)==="image/png")return png;
    }
    throw Error("The original sketch is unavailable. Restore its saved frame or supply a new drawing.");
  }

  saveRender(runId: string, name: string, bytes: Buffer): string {
    const safeRun = runId.replace(/[^A-Za-z0-9_.-]/g, "_");
    const safeName = name.replace(/[^A-Za-z0-9_.-]/g, "_");
    const rel = `renders/${safeRun}/${safeName}`;
    writeBytesAtomic(path.join(this.root, rel), bytes);
    return rel;
  }

  // --- runs ----------------------------------------------------------------

  saveRun(run: RunRecord): void {
    const id = run.id.replace(/[^A-Za-z0-9_.-]/g, "_");
    writeJsonAtomic(path.join(this.root, "runs", `${id}.json`), run);
  }

  getRun(id: string): RunRecord | null {
    if (!/^[A-Za-z0-9_.-]+$/.test(id)) return null;
    const file = path.join(this.root, "runs", `${id}.json`);
    if (!fs.existsSync(file)) return null;
    return readJson<RunRecord>(file, null as unknown as RunRecord);
  }
}
