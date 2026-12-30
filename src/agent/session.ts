import {commonsPhoto} from "./reference-source.ts";
import {referencePixels} from "./reference-pixels.ts";
import {photoSize} from "./photo-size.ts";
import {fitLens} from "../core/optics.ts";
import {photoEvidence,photoIndex} from "./photos.ts";
import { changeMarks, markPage, evidence, coordinates, searchMarks } from "./annotations.ts";
import { alignmentOffer,reviewEvidence } from "./alignment.ts";
import { inspectedView, offerView, sceneFocusGroup, type PresentedView, type InspectedView } from "./presentation.ts";
import { textPage } from "./context.ts";
import { daylight } from "../core/fixtures.ts";
import type { Lighting } from "../core/lighting.ts";
// One turn's working draft and tool runtime. Everything the agent edits lives
// here, against a frozen base world; only submit_proposal turns the draft diff
// into reviewable changes. Nothing in this file touches committed state.

import { instanceBoundsMetres, measure, probe, profile } from "../core/spatial.ts";
import { compactSuggestion, describeSuggestion, nestRegions, suggestGroups, type Suggestion } from "./suggestions.ts";
import { groupSummaries, resolveGroups, updateGroups, type SceneGroup } from "../core/groups.ts";
import { validateScene, type CheckOptions } from "../core/validation.ts";
import { fitColour, rotateBox } from "../core/reference-geometry.ts";
import { compareMarks, comparisonPage, comparisonImage } from "./comparison.ts";
import { encodePng } from "../core/png.ts";
import { toHex } from "../core/color.ts";
import {
  instanceScale,
  rotatedDims,
  type AABB,
  type Instance,
  type ObjectVersion,
  type World,
  type Yaw,
} from "../core/model.ts";
import { CAMERA_PRESETS, cameraBasis, verticalFov, equivalentLens } from "../core/camera.ts";
import { boxesWorldBoundsMetres, partVolume, validatePartInputs, type SemanticPart } from "../core/semantic.ts";
import { reviewCamera } from "./review-camera.ts";
import { renderObject, renderWorld } from "../core/render.ts";
import { runScript, ScriptError } from "../dsl/sandbox.ts";
import {
  ProjectStore,
  cloneInstance,
  newId,
  objectMeta,
  sameInstance,
  sameObjectMeta,
  sniffImageMime,
  type ObjectMeta,
} from "../store/project.ts";
import {
  describeSelectionForContext,
  findSelection,
  hitsFromPicks,
  picksForSelection,
  selectionFocusBoundsMetres,
  type SelectionGroup,
  type SelectionCameraMetres,
} from "./selection.ts";
import {
  lockKey,
  pendingLockMap,
  proposalStatus,
  type LockEntry,
  type LockMap,
  type ProposalChange,
  type ProposalRecord,
} from "./changes.ts";

export interface ToolResult {
  text: string;
  imageDataUrl?: string;
  error?: boolean;
}

export interface TurnBudgets {
  maxRenders: number;
  maxScripts: number;
  maxReferences: number;
}

export const DEFAULT_BUDGETS: TurnBudgets = {
  maxRenders: 12,
  maxScripts: 16,
  maxReferences: 6,
};

export interface TurnSessionOptions {
  declined?: Set<string>;
  promotions?: ProposalChange["promotions"];
  userText?: string;
  modelRefs?: string[];
  store: ProjectStore;
  runId: string;
  baseRevision: number;
  baseWorld: World;
  initialWorld?: World;
  viewport?: SelectionCameraMetres;
  locked: LockMap;
  /** Selection groups the user attached to this message (resolved at turn start). */
  selections?: SelectionGroup[];
  /** When revising a pending proposal, its locks are ignored and it is superseded on submit. */
  revisingProposalId?: string;
  budgets?: Partial<TurnBudgets>;
}

const OBJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;
const INSTANCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_#.-]{0,63}$/;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function err(text: string): ToolResult {
  return { text, error: true };
}

function ok(text: string, imageDataUrl?: string): ToolResult {
  return imageDataUrl ? { text, imageDataUrl } : { text };
}

function checkOptions(args: Record<string, unknown>): CheckOptions {
  const { scope, support, groundZ, clearance, offset } = args;
  if (scope !== undefined && scope !== "changes" && scope !== "scene" && scope !== "targets") throw new Error("scope must be changes, targets or scene.");
  if (support !== undefined && typeof support !== "boolean") throw new Error("support must be a boolean.");
  if (groundZ !== undefined && (typeof groundZ !== "number" || !Number.isFinite(groundZ))) throw new Error("groundZ must be finite.");
  if (clearance !== undefined && (typeof clearance !== "number" || !Number.isFinite(clearance) || clearance < 0)) {
    throw new Error("clearance must be a nonnegative distance.");
  }
  if (offset !== undefined && (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0)) throw new Error("Invalid offset.");
  return { scope, support, groundZ, clearance, offset };
}

function parseNumberTriple(v: unknown, label: string): [number, number, number] {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error(`${label} must be [x, y, z] numbers`);
  }
  return [v[0] as number, v[1] as number, v[2] as number];
}

function parseYaw(v: unknown, fallback: Yaw = 0): Yaw {
  if (v === undefined || v === null) return fallback;
  if (v !== 0 && v !== 90 && v !== 180 && v !== 270) {
    throw new Error(`yaw must be 0, 90, 180 or 270 (got ${JSON.stringify(v)})`);
  }
  return v;
}

function parseAnchor(v: unknown, fallback: "origin" | "ground-center" = "ground-center"): "origin" | "ground-center" {
  if (v === undefined || v === null) return fallback;
  if (v !== "origin" && v !== "ground-center") {
    throw new Error(`anchor must be "origin" or "ground-center" (got ${JSON.stringify(v)})`);
  }
  return v;
}

function fmtMetres(n: number): string {
  return (Math.round(n * 1000) / 1000).toString();
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "::1" || host.endsWith(".localhost")) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || host === "0.0.0.0") {
    return true;
  }
  const m = /^172\.(\d+)\./.exec(host);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return false;
}

export class TurnSession {
  private readonly declined?: Set<string>;
  private promotions: NonNullable<ProposalChange["promotions"]>;
  private readonly userText: string;
  private readonly modelRefs: string[];
  readonly store: ProjectStore;
  readonly runId: string;
  readonly baseRevision: number;
  readonly baseWorld: World;
  readonly initialWorld: World;
  readonly viewport?: SelectionCameraMetres;
  readonly budgets: TurnBudgets;
  readonly locked: LockMap;
  readonly selections: SelectionGroup[];
  readonly revisingProposalId?: string;

  objects: Record<string, ObjectVersion>;
  instances: Instance[];
  groups: SceneGroup[];
  submitted: ProposalRecord | null = null;
  addedReferenceIds: string[] = [];
  private pixelCache?:{id:string;image:Awaited<ReturnType<typeof referencePixels>>};
  readonly seenReferences = new Set<string>();
  // Object editing uses an isolated one-model world. Links still describe the scene.
  referenceWorld?: World;
  // The initial comparison PNG is already in the user message. Fit its
  // full rectangle into Studio's 4:3 canvas without stretching either axis.
  comparisonView(frame:NonNullable<ReturnType<typeof comparisonImage>>,path:string,ref:string,version:number,reason:string) {
    if(!frame.opaquePixels)return;
    const [w,h]=frame.size;
    this.inspected.set("comparison",{path,camera:{width:800,height:600,elevation:90,yaw:frame.yaw,
      centerMetres:frame.centerM,scalePxPerM:frame.pixelsPerM*Math.min(800/w,600/h)},
      registration:frame.aligned?{ref,version,reason}:undefined});
    this.deliveredRenders.add(path);
    return "comparison";
  }
  ensureComparison(ref:string,mark?:string) {
    if(this.views.some(v=>v.alignment?.ref===ref))return;
    const frame=this.inspected.get("comparison");
    if(!frame || !this.deliveredRenders.has(frame.path))return;
    const view=offerView(frame,{title:"Scene overview",reason:"Studio overview for inspection. Ash did not select a matching view."});
    view.alignment=this.alignmentFeedback?.ref===ref ?
      alignmentOffer({ref},this.store,this.seenReferences,this.baseWorld,this.alignmentFeedback) : {ref};
    const m=mark && this.store.loadAnnotations().marks.find(m=>m.id===mark && m.ref===ref);
    if(m)view.alignment.mark={id:m.id,label:m.label,shape:m.shape,points:m.points};
    const same=this.views.findIndex(v=>v.path===frame.path && !v.alignment);
    if(same>=0)this.views[same]=view;
    else if(this.views.length<4)this.views.push(view);
    else this.views[3]=view;
  }
  private readonly draftAngles:{yaw:number;elevation:number}[]=[];
  private readonly inspected=new Map<string,InspectedView>();
  readonly deliveredRenders=new Set<string>();
  readonly views:PresentedView[]=[];
  alignmentFeedback?:import("./alignment.ts").AlignmentFeedback;
  renderCount = 0;
  scriptCount = 0;
  private referenceCount = 0;

  constructor(opts: TurnSessionOptions) {
    this.declined = opts.declined;
    this.promotions = opts.promotions ?? [];
    this.userText = opts.userText ?? "";
    this.modelRefs = opts.modelRefs ?? [];
    this.store = opts.store;
    this.runId = opts.runId;
    this.baseRevision = opts.baseRevision;
    this.baseWorld = opts.baseWorld;
    this.locked = opts.locked;
    this.selections = opts.selections ?? [];
    this.revisingProposalId = opts.revisingProposalId;
    this.budgets = { ...DEFAULT_BUDGETS, ...(opts.budgets ?? {}) };
    this.viewport = opts.viewport;
    this.initialWorld = opts.initialWorld ?? opts.baseWorld;
    this.objects = { ...this.initialWorld.objects };
    this.instances = this.initialWorld.instances.map(cloneInstance);
    this.groups = structuredClone(this.initialWorld.groups ?? []);
  }

  // --- units ----------------------------------------------------------------

  private get mpu(): number {
    return this.baseWorld.metersPerUnit ?? 1;
  }

  private toMetres(worldUnits: number): number {
    return worldUnits * this.mpu;
  }

  private fromMetres(metres: number): number {
    return metres / this.mpu;
  }

  currentWorld(): World {
    const world: World = {
      palette: this.baseWorld.palette,
      objects: this.objects,
      instances: this.instances,
      ...(this.groups.length ? { groups: this.groups } : {}),
    };
    if (this.baseWorld.metersPerUnit !== undefined) world.metersPerUnit = this.baseWorld.metersPerUnit;
    return world;
  }

  private lockedBy(type: "object" | "instance", id: string): LockEntry | undefined {
    return this.locked.get(lockKey({ type, id }));
  }

  // --- run_script -----------------------------------------------------------

  runScriptTool(args: Record<string, unknown>, compiled?:ObjectVersion): ToolResult {
    if (this.submitted) return err("A proposal was already submitted this turn; finish with a final message.");
    if (this.scriptCount >= this.budgets.maxScripts) {
      return err(`Script budget reached (${this.budgets.maxScripts} runs this turn). Continue with what you have.`);
    }
    const code = args.code;
    if (typeof code !== "string" || code.trim().length === 0) {
      return err("run_script needs a non-empty `code` string (the script body; end it with `return s;`).");
    }
    let objectId: string;
    let replacing = false;
    let existing: ObjectVersion | undefined;
    const existingId = typeof args.objectId === "string" && args.objectId.trim() ? args.objectId.trim() : null;
    const nameArg = typeof args.name === "string" && args.name.trim() ? args.name.trim() : null;
    if (existingId) {
      if (!OBJECT_ID_RE.test(existingId)) return err(`invalid objectId "${existingId}"`);
      existing = this.objects[existingId];
      if (!existing) {
        if (this.lockedBy("object", existingId)) {
          return err(`object "${existingId}" has a pending change in another proposal and is locked.`);
        }
        return err(`object "${existingId}" does not exist — pass \`name\` to create a new object, or check the world summary for ids.`);
      }
      if (this.lockedBy("object", existingId)) {
        return err(`object "${existingId}" has a pending change in another proposal and is locked.`);
      }
      objectId = existingId;
      replacing = true;
    } else {
      if (!nameArg) return err("run_script needs `name` for a new object, or `objectId` to replace an existing object.");
      if (!OBJECT_ID_RE.test(nameArg)) {
        return err("object names must be short slugs: letters, digits, '-' or '_' (max 48 chars).");
      }
      if (this.objects[nameArg]) {
        return err(`object "${nameArg}" already exists — pass objectId:"${nameArg}" to replace it, or pick another name.`);
      }
      if (this.lockedBy("object", nameArg)) return err(`object "${nameArg}" is locked by another pending proposal.`);
      objectId = nameArg;
    }

    let seed = 0;
    if (args.seed !== undefined && args.seed !== null) {
      if (typeof args.seed !== "number" || !Number.isFinite(args.seed)) return err("seed must be a number.");
      seed = args.seed;
    } else if (existing) {
      seed = existing.seed;
    }
    let density: number;
    if (args.density !== undefined && args.density !== null) {
      if (typeof args.density !== "number" || !Number.isFinite(args.density) || args.density <= 0) {
        return err("density must be a positive number of voxels per metre.");
      }
      density = args.density;
    } else {
      density = existing?.density ?? this.store.info().defaultDensity;
    }

    let obj: ObjectVersion;
    try {
      if(compiled && (compiled.id!==objectId || compiled.density!==density || compiled.seed!==seed || compiled.script!==code))
        return err("Compiled model metadata mismatch.");
      obj = compiled ?? runScript(code, { name: objectId, id: objectId, seed, density });
    } catch (e) {
      if (e instanceof ScriptError) {
        return err(`Script error (${e.sourceName}${e.line !== null ? `:${e.line}` : ""}): ${e.message}`);
      }
      return err(`Script failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const existingParts = this.store.getPartsForHash(obj.hash);
    if (existingParts.length > 0) obj = { ...obj, parts: existingParts };
    this.objects[objectId] = obj;
    this.scriptCount++;
    const wx = obj.w / obj.density;
    const wy = obj.d / obj.density;
    const wz = obj.h / obj.density;
    return ok(
      JSON.stringify({
        ok: true,
        objectId,
        replaced: replacing,
        voxels: [obj.w, obj.d, obj.h],
        density: obj.density,
        metres: [Number(wx.toFixed(3)), Number(wy.toFixed(3)), Number(wz.toFixed(3))],
        voxelCount: obj.stats.voxels,
        colors: obj.stats.colors,
        hash: obj.hash,
        ...(!existingParts.length && this.baseWorld.objects[objectId]?.parts?.length ? {
          priorParts:this.baseWorld.objects[objectId].parts!.length,
          annotationHint:"New hash has no parts. Review list_parts({objectId,of:'base'}). Reannotate changed geometry or use annotate_parts with reuseBase:true for a verified recolour."
        } : {}),
        note: replacing
          ? "Draft version replaced; existing instances of this object now use it in the draft."
          : "New object in the draft. Preview with render_view (of:'object', objectId) or place it with edit_scene.",
      }),
    );
  }

  private photoSizes=new Map<string,[number,number]|undefined>();
  private referenceSize(id:unknown) {
    if(typeof id!=="string" || !this.seenReferences.has(id))throw Error("View the photo first.");
    if(!this.photoSizes.has(id)) {
      const ref=this.store.getReference(id);
      this.photoSizes.set(id,ref && photoSize(this.store.readReferenceBytes(ref)) || undefined);
    }
    return this.photoSizes.get(id);
  }

  // --- render_view ----------------------------------------------------------

  renderViewTool(args: Record<string, unknown>, setup?: Lighting): ToolResult {
    const appearance = args.appearance ?? "authored";
    if (appearance !== "authored" && appearance !== "environment") return err("Choose authored or environment appearance.");
    const lighting = appearance === "environment" ? setup ?? this.store.loadSceneLight().lighting ?? daylight : undefined;
    if (this.renderCount >= this.budgets.maxRenders) {
      return err(`Render budget reached (${this.budgets.maxRenders} per turn). Continue with what you have and submit.`);
    }
    const objectIdArg = typeof args.objectId === "string" && args.objectId.trim() ? args.objectId.trim() : null;
    let of = typeof args.of === "string" ? args.of : objectIdArg ? "object" : "draft";
    if (of !== "draft" && of !== "base" && of !== "object") {
      return err('render_view `of` must be "draft", "base" or "object".');
    }
    let size: [number, number] = [480, 360];
    if (args.size !== undefined) {
      if (
        !Array.isArray(args.size) ||
        args.size.length !== 2 ||
        args.size.some((n) => !Number.isInteger(n) || (n as number) < 64 || (n as number) > 640)
      ) {
        return err("size must be [width, height] integers between 64 and 640.");
      }
      size = [args.size[0] as number, args.size[1] as number];
    }
    const view = args.view === undefined ? undefined : String(args.view);
    const validViews = ["iso", "front", "back", "left", "right", "top"];
    if (view !== undefined && !validViews.includes(view)) {
      return err(`view must be one of ${validViews.join(", ")}.`);
    }
    const yaw = typeof args.yaw === "number" ? args.yaw : undefined;
    const elevation = typeof args.elevation === "number" ? args.elevation : undefined;
    let focusGroup: SelectionGroup | undefined;
    if (args.selection !== undefined) {
      if (typeof args.selection !== "string" || !args.selection.trim()) {
        return err('render_view `selection` must be a selection id (e.g. "sel-1") or label (e.g. "area 1").');
      }
      focusGroup = findSelection(this.selections, args.selection);
      if (!focusGroup) {
        return err(
          `selection "${args.selection}" not found (available: ${this.selections.map((g) => `${g.id} "${g.label}"`).join(", ") || "none"}).`,
        );
      }
      if (of === "object") {
        return err('render_view selection focus applies to world renders (of:"draft" or of:"base"), not of:"object".');
      }
    }

    let result;
    let metaText: Record<string, unknown>;
    try {
      if(args.focus!==undefined) {
        if(focusGroup || of==="object")return err("Use one selection or focus on a scene render.");
        focusGroup=sceneFocusGroup(of==="base"?this.baseWorld:this.currentWorld(),args.focus,this.baseRevision);
      }
      if(args.widthMetres!==undefined && (typeof args.widthMetres!=="number" || !(args.widthMetres>=.01 && args.widthMetres<=1e6)
        || of==="object" || args.camera!==undefined || args.eye!==undefined))return err("Use widthMetres 0.01–1000000 on orbit scene views.");
      if(args.photoRef!==undefined) {
        if(args.eye===undefined || args.size!==undefined)return err("Use photoRef with eye, without size.");
        const frame=this.referenceSize(args.photoRef);
        if(!frame)return err("Unknown photo dimensions. Specify size manually instead.");
        const ratio=frame[0]/frame[1];
        if(ratio<.25 || ratio>4)return err("Use a narrower crop for this panoramic photo.");
        size=ratio>=1?[480,Math.round(480/ratio)]:[Math.round(480*ratio),480];
      }
      if(args.focalMm!==undefined && (args.eye===undefined || args.fov!==undefined || typeof args.focalMm!=="number"))
        return err("With eye, choose either focalMm (35 mm equivalent) or vertical fov.");
      if(args.eye===undefined && (args.pitch!==undefined || args.fov!==undefined))return err("Pitch and fov require eye.");
      if(args.eye!==undefined) {
        if(of==="object" || args.camera!==undefined || args.clip || view || args.elevation!==undefined)
          return err("Use eye with target, focus, selection or yaw/pitch on a scene view.");
        const eye=parseNumberTriple(args.eye,"eye");
        const world=of==="base"?this.baseWorld:this.currentWorld();
        const b=focusGroup && selectionFocusBoundsMetres(world,focusGroup);
        const aim=args.target!==undefined?parseNumberTriple(args.target,"target"):b?.min.map((v,i)=>(v+b.max[i])/2);
        let heading=yaw??0, pitch=args.pitch??0;
        if(aim) {
          if(args.yaw!==undefined || args.pitch!==undefined)return err("Choose a look target or explicit yaw/pitch.");
          const [dx,dy,dz]=aim.map((v,i)=>v-eye[i]);
          if(Math.hypot(dx,dy,dz)<.001)return err("Move eye away from the target.");
          heading=Math.atan2(-dx,-dy)*180/Math.PI;
          pitch=Math.atan2(dz,Math.hypot(dx,dy))*180/Math.PI;
        }
        if(typeof pitch!=="number" || (args.fov!==undefined && typeof args.fov!=="number"))return err("Use degrees for pitch and fov.");
        const aspect=size[0]/size[1];
        const fov=typeof args.focalMm==="number"?verticalFov(args.focalMm,aspect):args.fov??70;
        result=renderWorld(world,{lighting,size,perspective:{
          eye:eye.map(v=>this.fromMetres(v)) as [number,number,number],yaw:heading,pitch,fov,
          near:this.fromMetres(.03),far:this.fromMetres(300)}});
        metaText={of,eye,yaw:result.meta.yaw,pitch,fov,focalMm:+equivalentLens(fov,aspect).toFixed(2),opaquePixels:result.meta.opaquePixels};
      } else if (args.camera !== undefined) {
        const cam = this.viewport;
        if (!cam || args.camera !== "user") return err("No user camera is available for this turn.");
        if (of === "object" || focusGroup || view || args.target || args.clip || yaw !== undefined || elevation !== undefined) {
          return err("camera:user is for draft/base alone, without any other camera settings.");
        }
        const world = of === "base" ? this.baseWorld : this.currentWorld();
        const scale = Math.min(size[0] / cam.width, size[1] / cam.height);
        size = [Math.max(1, Math.round(cam.width * scale)), Math.max(1, Math.round(cam.height * scale))];
        if (cam.projection === "perspective") {
          result = renderWorld(world, { lighting, size, perspective: {
            eye: cam.eyeMetres.map(v => this.fromMetres(v)) as [number, number, number],
            yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov, near: this.fromMetres(0.03), far: this.fromMetres(300),
          } });
        } else {
          result = renderWorld(world, { lighting, size, camera: {
            yaw: cam.yaw, elevation: cam.elevation,
            target: cam.centerMetres.map(v => this.fromMetres(v)) as [number, number, number],
            scale: cam.scalePxPerM * this.mpu * size[0] / cam.width,
          }, clip: cam.clipMetres?.map(v => this.fromMetres(v)) as [number, number] | undefined });
        }
        metaText = { of, camera: "user", projection: cam.projection ?? "orthographic", opaquePixels: result.meta.opaquePixels };
      } else if (of === "object") {
        if (!objectIdArg) return err('render_view with of:"object" needs an objectId.');
        const obj = this.objects[objectIdArg];
        if (!obj) return err(`object "${objectIdArg}" not found in the draft.`);
        let target: [number, number, number] | undefined;
        if (args.target !== undefined) target = parseNumberTriple(args.target, "target");
        let clip: [number, number] | undefined;
        if (args.clip !== undefined) {
          if (!Array.isArray(args.clip) || args.clip.length !== 2 || !args.clip.every((n) => typeof n === "number")) {
            return err("clip must be [z0, z1] layer indices for object renders.");
          }
          clip = [args.clip[0] as number, args.clip[1] as number];
        }
        const camera: Record<string, unknown> = {};
        if (view !== undefined) camera.preset = view;
        if (yaw !== undefined) camera.yaw = yaw;
        if (elevation !== undefined) camera.elevation = elevation;
        if (target !== undefined) camera.target = target;
        result = renderObject(obj, {
          lighting,
          camera: camera as { preset?: "iso"; yaw?: number; elevation?: number; target?: [number, number, number] },
          size,
          clip,
        });
        metaText = {
          of: "object",
          objectId: objectIdArg,
          yaw: Number(result.meta.yaw.toFixed(2)),
          elevation: Number(result.meta.elevation.toFixed(2)),
          pixelsPerVoxel: Number(result.meta.scale.toFixed(3)),
          opaquePixels: result.meta.opaquePixels,
        };
      } else {
        const world = of === "base" ? this.baseWorld : this.currentWorld();
        if (world.instances.length === 0) {
          return err("The world has no placed instances to render. Use render_view of:'object' with an objectId to preview an object alone.");
        }
        let target: [number, number, number] | undefined;
        if (args.target !== undefined) {
          const t = parseNumberTriple(args.target, "target");
          target = [this.fromMetres(t[0]), this.fromMetres(t[1]), this.fromMetres(t[2])];
        }
        let clip: [number, number] | undefined;
        if (args.clip !== undefined) {
          if (
            !Array.isArray(args.clip) ||
            args.clip.length !== 2 ||
            !args.clip.every((n) => typeof n === "number" && Number.isFinite(n))
          ) {
            return err("clip must be [z0, z1] metres for world renders.");
          }
          clip = [this.fromMetres(args.clip[0] as number), this.fromMetres(args.clip[1] as number)];
        }
        const camera: Record<string, unknown> = {};
        if (focusGroup) {
          const b = selectionFocusBoundsMetres(world, focusGroup);
          const padM = focusGroup.kind === "pin" ? 0.5 : 0.15;
          const minM: [number, number, number] = [b.min[0] - padM, b.min[1] - padM, b.min[2] - padM];
          const maxM: [number, number, number] = [b.max[0] + padM, b.max[1] + padM, b.max[2] + padM];
          const minW: [number, number, number] = [this.fromMetres(minM[0]), this.fromMetres(minM[1]), this.fromMetres(minM[2])];
          const maxW: [number, number, number] = [this.fromMetres(maxM[0]), this.fromMetres(maxM[1]), this.fromMetres(maxM[2])];
          const centerW: [number, number, number] = [
            (minW[0] + maxW[0]) / 2,
            (minW[1] + maxW[1]) / 2,
            (minW[2] + maxW[2]) / 2,
          ];
          const presetKey = (view ?? "iso") as keyof typeof CAMERA_PRESETS;
          const camYaw = yaw ?? CAMERA_PRESETS[presetKey].yaw;
          const camElev = elevation ?? CAMERA_PRESETS[presetKey].elevation;
          const basis = cameraBasis(camYaw, camElev);
          let minSx = Infinity;
          let maxSx = -Infinity;
          let minSy = Infinity;
          let maxSy = -Infinity;
          for (const cx of [minW[0], maxW[0]]) {
            for (const cy of [minW[1], maxW[1]]) {
              for (const cz of [minW[2], maxW[2]]) {
                const px = cx - centerW[0];
                const py = cy - centerW[1];
                const pz = cz - centerW[2];
                const sx = px * basis.right[0] + py * basis.right[1] + pz * basis.right[2];
                const sy = px * basis.up[0] + py * basis.up[1] + pz * basis.up[2];
                if (sx < minSx) minSx = sx;
                if (sx > maxSx) maxSx = sx;
                if (sy < minSy) minSy = sy;
                if (sy > maxSy) maxSy = sy;
              }
            }
          }
          const spanX = Math.max(1e-6, maxSx - minSx);
          const spanY = Math.max(1e-6, maxSy - minSy);
          const fit = Math.min((size[0] * 0.85) / spanX, (size[1] * 0.85) / spanY);
          camera.yaw = camYaw;
          camera.elevation = camElev;
          camera.target = target ?? centerW;
          camera.scale = fit;
        } else {
          if (view !== undefined) camera.preset = view;
          if (yaw !== undefined) camera.yaw = yaw;
          if (elevation !== undefined) camera.elevation = elevation;
          if (target !== undefined) camera.target = target;
        }
        if(typeof args.widthMetres==="number")camera.scale=size[0]*this.mpu/args.widthMetres;
        result = renderWorld(world, {
          lighting,
          camera: camera as { preset?: "iso"; yaw?: number; elevation?: number; target?: [number, number, number]; scale?: number },
          size,
          clip,
          exactFit: true,
        });
        metaText = {
          of,
          yaw: Number(result.meta.yaw.toFixed(2)),
          elevation: Number(result.meta.elevation.toFixed(2)),
          pixelsPerMetre: Number((result.meta.scale / this.mpu).toFixed(2)),
          opaquePixels: result.meta.opaquePixels,
          ...(focusGroup ? { selection: focusGroup.id, selectionLabel: focusGroup.label } : {}),
        };
      }
    } catch (e) {
      return err(`Render failed: ${e instanceof Error ? e.message : String(e)}`);
    }

    const png = encodePng(result);
    this.renderCount++;
    const rel = this.store.saveRender(this.runId, `render-${this.renderCount}.png`, png);
    const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
    if(of==="draft" && !result.meta.perspective && result.meta.opaquePixels && this.hasNewEdits() &&
       result.meta.elevation>=0 && result.meta.elevation<=90) {
      this.draftAngles.push({yaw:result.meta.yaw,elevation:result.meta.elevation});
    }
    let viewId:string|undefined;
    if(!this.referenceWorld && result.meta.opaquePixels && (result.meta.perspective || result.meta.elevation>=0 && result.meta.elevation<=90) && (of==="base" ||
        (of==="draft" && !this.revisingProposalId && !this.hasNewEdits())) && !focusGroup?.proposalId) {
      const clip=args.camera==="user" && this.viewport?.projection!=="perspective"?this.viewport?.clipMetres:args.clip;
      viewId="view-"+this.renderCount;
      this.inspected.set(viewId,inspectedView(result.meta,this.mpu,rel,clip,focusGroup,lighting));
    }
    const meta = {
      ok: true,viewId,
      width: result.width,
      height: result.height,
      ...metaText,
      appearance,
      ...(lighting ? {hour:lighting.environment?.hour,activeLamps:result.meta.activeLamps ?? 0,
        sky:!!lighting.environment?.visible && of!=="object" && result.meta.elevation!==90} : {}),
      saved: rel,
    };
    return ok(JSON.stringify(meta), dataUrl);
  }

  // --- inspect_object -------------------------------------------------------

  inspectObjectTool(args: Record<string, unknown>): ToolResult {
    const objectId = typeof args.objectId === "string" ? args.objectId.trim() : "";
    if (!objectId) return err("inspect_object needs an objectId.");
    const obj = this.objects[objectId];
    if (!obj) return err(`object "${objectId}" not found in the draft.`);
    const layers = typeof args.layer === "number" ? args.layer : undefined;
    const summary = {
      objectId,
      voxels: [obj.w, obj.d, obj.h],
      density: obj.density,
      metres: [
        Number((obj.w / obj.density).toFixed(3)),
        Number((obj.d / obj.density).toFixed(3)),
        Number((obj.h / obj.density).toFixed(3)),
      ],
      voxelCount: obj.stats.voxels,
      colors: obj.stats.colors,
      seed: obj.seed,
      hash: obj.hash,
      layerRange: [0, obj.h - 1],
    };
    if (layers === undefined) {
      return ok(JSON.stringify({ ...summary, note: "Pass layer (and optional region [x0,y0,x1,y1]) for an ASCII slice." }));
    }
    if (!Number.isInteger(layers) || layers < 0 || layers >= obj.h) {
      return err(`layer must be an integer in 0..${obj.h - 1}.`);
    }
    let x0 = 0;
    let y0 = 0;
    let x1 = obj.w - 1;
    let y1 = obj.d - 1;
    if (args.region !== undefined) {
      if (
        !Array.isArray(args.region) ||
        args.region.length !== 4 ||
        !args.region.every((n) => Number.isInteger(n))
      ) {
        return err("region must be [x0, y0, x1, y1] integers (inclusive).");
      }
      x0 = Math.max(0, args.region[0] as number);
      y0 = Math.max(0, args.region[1] as number);
      x1 = Math.min(obj.w - 1, args.region[2] as number);
      y1 = Math.min(obj.d - 1, args.region[3] as number);
      if (x0 > x1 || y0 > y1) return err("region is empty.");
    }
    const rw = x1 - x0 + 1;
    const rh = y1 - y0 + 1;
    if (rw > 120 || rh > 100) {
      return err(`layer window is ${rw}×${rh}; max 120×100 — pass a smaller region [x0,y0,x1,y1].`);
    }
    const counts = new Map<number, number>();
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = obj.voxels[x + obj.w * (y + obj.d * layers)];
        if (c !== 0) counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const charOf = new Map<number, string>();
    const legend: string[] = [];
    sorted.slice(0, ALPHABET.length).forEach(([color, count], i) => {
      const ch = ALPHABET[i];
      charOf.set(color, ch);
      legend.push(`${ch}=${toHex(color)}(${count})`);
    });
    const rows: string[] = [];
    for (let y = y0; y <= y1; y++) {
      let row = "";
      for (let x = x0; x <= x1; x++) {
        const c = obj.voxels[x + obj.w * (y + obj.d * layers)];
        if (c === 0) row += ".";
        else row += charOf.get(c) ?? "?";
      }
      rows.push(row);
    }
    const header = [
      `object "${objectId}" layer z=${layers} region x=${x0}..${x1}, y=${y0}..${y1} (row y=0 is north/back, +x east)`,
      `summary: ${JSON.stringify(summary)}`,
      `legend: ${legend.join(" ")}`,
    ];
    return ok(header.join("\n") + "\n" + rows.join("\n"));
  }

  // --- edit_scene -----------------------------------------------------------

  private originFor(object: ObjectVersion, atMetres: [number, number, number], yaw: Yaw, anchor: "origin" | "ground-center"): [number, number, number] {
    const x = Math.round(this.fromMetres(atMetres[0]));
    const y = Math.round(this.fromMetres(atMetres[1]));
    const z = Math.round(this.fromMetres(atMetres[2]));
    if (![x,y,z].every(Number.isSafeInteger)) throw new Error("Placement outside the supported coordinate range.");
    if (anchor === "origin") return [x, y, z];
    const { rw, rd } = rotatedDims(object, yaw);
    const scale = instanceScale(object, this.baseWorld);
    return [x - Math.floor((rw * scale) / 2), y - Math.floor((rd * scale) / 2), z];
  }

  private validateTool(args:Record<string,unknown>) {
    const options=checkOptions(args);
    const revision=args.sinceRevision ?? this.baseRevision;
    if (typeof revision!=="number" || !Number.isSafeInteger(revision) || revision<1 || revision>this.baseRevision) {
      throw Error("sinceRevision must be an accepted revision up to "+this.baseRevision+".");
    }
    const base=revision===this.baseRevision ? this.baseWorld : this.store.loadWorldAtRevision(revision);
    const draft=this.currentWorld();
    const {models,instanceIds,groupId}=args;
    if (options.scope==="targets") {
      const selected=new Set<string>();
      const placements=[...base.instances,...draft.instances];
      for (const [ids,key] of [[models,"objectId"],[instanceIds,"id"]] as const) {
        if (ids===undefined) continue;
        if (!Array.isArray(ids) || !ids.length || ids.length>512) throw Error("Provide 1–512 target IDs.");
        for (const id of ids) {
          const matches=placements.filter(i=>i[key]===id);
          if (!matches.length) throw Error("No placements for "+String(id)+". Check query_scene.");
          for (const i of matches) selected.add(i.id);
        }
      }
      if (groupId!==undefined) {
        const groups=[base,draft].map(w=>resolveGroups(w).find(g=>g.group.id===groupId));
        if (!groups.some(g=>g?.members.size)) throw Error("Group has no placements. Select model or instance IDs.");
        for (const g of groups) g?.members.forEach(id=>selected.add(id));
      }
      options.instanceIds=[...selected];
    } else if (models!==undefined || instanceIds!==undefined || groupId!==undefined) {
      throw Error("Use scope:'targets' with models, instanceIds or groupId.");
    }
    const report=validateScene(base,draft,options);
    const comparison={sinceRevision:revision,currentRevision:this.baseRevision};
    if (!report.coverage.placements && !report.coverage.changedAreas) {
      return ok(JSON.stringify({...comparison,status:"not_checked",complete:false,coverage:report.coverage,
        reason:"No geometry in scope. For existing work use scope:'targets' with models, instanceIds or groupId, or scope:'scene'. No conclusion about scene integrity."}));
    }
    return ok(JSON.stringify({...comparison,status:report.complete ? "checked" : "incomplete",...report}));
  }

  editSceneTool(args: Record<string, unknown>, generated=false): ToolResult {
    if (this.submitted) return err("A proposal was already submitted this turn; finish with a final message.");
    if (args.dryRun !== undefined && typeof args.dryRun !== "boolean") return err("dryRun must be boolean.");
    const input = args.ops;
    if (!Array.isArray(input) || input.length === 0) return err("edit_scene needs a non-empty `ops` array.");
    const limit = generated ? 512 : 60;
    const ops: Record<string, unknown>[] = [];
    const instances = this.instances.map(cloneInstance);
    const usedIds = new Set(instances.map(inst => inst.id));
    const created: string[] = [];
    const updated: string[] = [];
    const removed: string[] = [];
    try {
      for (const op of input) {
        if (!isRecord(op)) throw new Error("each op must be an object");
        const count = op.count ?? 1;
        if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || ops.length + count > limit) {
          throw new Error(`at most ${limit} ops per edit_scene call, with positive integer counts`);
        }
        if (count === 1) { ops.push(op); continue; }
        if (op.op !== "place" || op.id !== undefined) throw new Error("Only place without an explicit id can repeat.");
        const start = parseNumberTriple(op.at, "at");
        const spacing = parseNumberTriple(op.spacing, "spacing");
        if (!spacing.some(Boolean)) throw new Error("Repeated placements need nonzero spacing.");
        for (let j = 0; j < count; j++) ops.push({ ...op, at: start.map((v, k) => v + j * spacing[k]) });
      }
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        const kind = op.op;
        if (kind === "place") {
          const objectId = typeof op.objectId === "string" ? op.objectId : "";
          const object = this.objects[objectId];
          if (!Object.hasOwn(this.objects, objectId) || !object) {
            if (this.lockedBy("object", objectId)) {
              throw new Error(`ops[${i}]: object "${objectId}" is locked by a pending change and cannot be used by new instances`);
            }
            throw new Error(`ops[${i}]: object "${objectId}" does not exist in the draft`);
          }
          if (this.lockedBy("object", objectId)) {
            throw new Error(`ops[${i}]: object "${objectId}" is locked by a pending change and cannot be used by new instances`);
          }
          const at = parseNumberTriple(op.at, `ops[${i}].at`);
          const yaw = parseYaw(op.yaw);
          const anchor = parseAnchor(op.anchor, "ground-center");
          let id: string;
          if (op.id !== undefined) {
            if (typeof op.id !== "string" || !INSTANCE_ID_RE.test(op.id)) throw new Error(`ops[${i}]: invalid instance id`);
            if (usedIds.has(op.id)) throw new Error(`ops[${i}]: instance "${op.id}" already exists`);
            if (this.lockedBy("instance", op.id)) throw new Error(`ops[${i}]: instance "${op.id}" is locked by a pending change`);
            id = op.id;
          } else {
            let n = 1;
            while (usedIds.has(`${objectId}#${n}`) || this.lockedBy("instance", `${objectId}#${n}`)) n++;
            id = `${objectId}#${n}`;
          }
          const origin = this.originFor(object, at, yaw, anchor);
          instances.push({ id, objectId, origin, yaw });
          usedIds.add(id);
          created.push(id);
        } else if (kind === "move") {
          const instanceId = typeof op.instanceId === "string" ? op.instanceId : "";
          const idx = instances.findIndex((inst) => inst.id === instanceId);
          if (idx < 0) throw new Error(`ops[${i}]: instance "${instanceId}" does not exist`);
          if (this.lockedBy("instance", instanceId)) {
            throw new Error(`ops[${i}]: instance "${instanceId}" is locked by a pending change`);
          }
          const current = instances[idx];
          const object = this.objects[current.objectId];
          if (!object) throw new Error(`ops[${i}]: object "${current.objectId}" no longer exists`);
          const at = parseNumberTriple(op.at, `ops[${i}].at`);
          const yaw = parseYaw(op.yaw, current.yaw);
          const anchor = parseAnchor(op.anchor, "ground-center");
          const origin = this.originFor(object, at, yaw, anchor);
          instances[idx] = { id: current.id, objectId: current.objectId, origin, yaw };
          updated.push(instanceId);
        } else if (kind === "remove") {
          const instanceId = typeof op.instanceId === "string" ? op.instanceId : "";
          const idx = instances.findIndex((inst) => inst.id === instanceId);
          if (idx < 0) throw new Error(`ops[${i}]: instance "${instanceId}" does not exist`);
          if (this.lockedBy("instance", instanceId)) {
            throw new Error(`ops[${i}]: instance "${instanceId}" is locked by a pending change`);
          }
          instances.splice(idx, 1);
          usedIds.delete(instanceId);
          removed.push(instanceId);
        } else {
          throw new Error(`ops[${i}]: unknown op "${String(kind)}" (use place, move or remove)`);
        }
      }
      const groups = removed.length ? this.groups.map(g => g.kind === "collection" ?
        { ...g, instanceIds: g.instanceIds.filter(id => usedIds.has(id)) } : g) : this.groups;
      const membershipChanged = groups !== this.groups && JSON.stringify(groups) !== JSON.stringify(this.groups);
      if (membershipChanged && this.locked.has("groups:scene")) return err("Collection membership is locked by another proposal.");
      const summary = { created, updated, removed, instanceCount: instances.length,
        ...(membershipChanged ? { collectionMembershipChanged: true } : {}) };
      if (args.dryRun) {
        const current = this.currentWorld();
        const checks = validateScene(current, { ...current, instances }, checkOptions(args));
        return ok(JSON.stringify({ dryRun: true, ...summary, checks }));
      }
      if (["support", "groundZ", "clearance", "offset", "scope"].some(key => args[key] !== undefined)) {
        return err("Check options require dryRun:true. No edits applied.");
      }
      // Re-evaluate only for substantive batches, before committing either
      // the placements or their membership changes. Simulations stay silent.
      const touched = new Set([...created,...updated]);
      const hints = touched.size < 2 ? [] : this.suggestions({ ...this.currentWorld(), instances, groups })
        .filter(c => c.instanceIds.some(id => touched.has(id)) &&
          (c.evidence.includes("translated") || c.evidence.includes("built") ||
           c.kind === "region" && c.instanceIds.filter(id=>touched.has(id)).length >= 2))
        .slice(0,2).map(compactSuggestion);
      this.groups = groups;
      this.instances = instances;
      return ok(JSON.stringify({ ok: true, ...summary, ...(hints.length ? { candidates:hints } : {}) }));
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e));
    }
  }

  // --- references -----------------------------------------------------------

  readReferenceTool(args: Record<string, unknown>): ToolResult {
    const id = typeof args.id === "string" && args.id.trim() ? args.id.trim() : null;
    const book=reviewEvidence(this.store.loadAnnotations(),this.alignmentFeedback);
    const world=this.referenceWorld ?? this.currentWorld();
    if (typeof args.find==="string") {
      try { return ok(JSON.stringify(searchMarks(book,args.find,id ?? undefined,Number(args.offset ?? 0)))); }
      catch(e) { return err(e instanceof Error ? e.message : String(e)); }
    }
    if (args.mark!==undefined) {
      const m=book.marks.find(m=>m.id===args.mark && (!id || m.ref===id));
      return m ? ok(JSON.stringify({coordinates,mark:evidence(m,world)})) : err("Unknown mark.");
    }
    if (!id) {
      const counts=new Map<string,number>();
      for(const m of book.marks) counts.set(m.ref,(counts.get(m.ref)??0)+1);
      const refs = this.store.listReferences().map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        caption: r.caption,
        sourceUrl: r.sourceUrl,
        mime: r.mime,
        size: r.size, marks:counts.get(r.id),
      }));
      return ok(JSON.stringify({ references: refs }));
    }
    const meta = this.store.getReference(id);
    if (!meta) return err(`reference "${id}" not found.`);
    const { filename: _filename, ...info } = meta;
    if (args.offset!==undefined && (!Number.isInteger(args.offset) || Number(args.offset)<0)) return err("Invalid mark offset.");
    const page=markPage(book,world,id,Number(args.offset ?? 0));
    const image=args.marksOnly===true ? undefined : this.store.referenceDataUrl(meta);
    if(image) this.seenReferences.add(id);
    const photo=photoEvidence(photoIndex(this.store.loadChat().messages).get(id),this.store.snapshotId(),
      this.store.listViews().find(v=>v.photoLocation && v.referenceId===id));
    return ok(JSON.stringify({...info,photo,...(page.total ? page : {})}),image);
  }

  async addReferenceTool(args: Record<string, unknown>): Promise<ToolResult> {
    if (this.referenceCount >= this.budgets.maxReferences) {
      return err(`Reference budget reached (${this.budgets.maxReferences} per turn).`);
    }
    const rawUrl = args.url;
    if (typeof rawUrl !== "string" || rawUrl.length > 2048) return err("add_reference needs an image URL.");
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return err("add_reference: invalid URL.");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return err("add_reference: only http/https URLs are allowed.");
    if (url.username || url.password) return err("add_reference: URL must not contain credentials.");
    if (isPrivateHost(url.hostname)) return err("add_reference: local/private network URLs are not allowed.");
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "follow" });
    } catch (e) {
      return err(`add_reference: could not fetch image (${e instanceof Error ? e.message : String(e)})`);
    }
    if (!res.ok) return err(`add_reference: image URL returned HTTP ${res.status}.`);
    const lenHeader = Number(res.headers.get("content-length") ?? "0");
    if (lenHeader > 5 * 1024 * 1024) return err("add_reference: image is larger than 5 MB.");
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      return err(`add_reference: could not read image (${e instanceof Error ? e.message : String(e)})`);
    }
    if (bytes.length > 5 * 1024 * 1024) return err("add_reference: image is larger than 5 MB.");
    const mime = sniffImageMime(bytes);
    if (!mime) return err("add_reference: URL did not return a PNG/JPEG/WebP/GIF image. Use web_fetch to find a direct image URL.");
    const base = url.pathname.split("/").filter(Boolean).pop() || "web-image";
    const title = typeof args.title === "string" ? args.title.slice(0, 200) : undefined;
    const caption = typeof args.caption === "string" ? args.caption.slice(0, 500) : undefined;
    const titleKey=commonsPhoto(rawUrl);
    const existing=this.store.listReferences().filter(r=>r.kind==="web");
    const same=existing.find(r=>r.size===bytes.length && this.store.readReferenceBytes(r).equals(bytes));
    const reuse=same ?? (titleKey && args.keepVariant!==true
      ? existing.find(r=>commonsPhoto(r.sourceUrl)===titleKey) : undefined);
    const meta = reuse ?? this.store.addReference({
      bytes,
      mime,
      kind: "web",
      filename: base.slice(0, 80),
      title,
      caption,
      sourceUrl: rawUrl,
    });
    this.referenceCount++;
    if (!this.addedReferenceIds.includes(meta.id)) this.addedReferenceIds.push(meta.id);
    this.seenReferences.add(meta.id);
    const { filename: _f, ...info } = meta;
    return ok(JSON.stringify({ ok: true, reference: info,
      ...(reuse ? {reused:same?"Identical image":"Same Commons photo, possibly a different resolution"} : {}) }), this.store.referenceDataUrl(meta));
  }

  // --- semantic parts -------------------------------------------------------

  annotatePartsTool(args: Record<string, unknown>): ToolResult {
    const objectId = typeof args.objectId === "string" ? args.objectId.trim() : "";
    if (!objectId) return err("annotate_parts needs an objectId.");
    const obj = this.objects[objectId];
    if (!obj) return err(`object "${objectId}" not found in the draft.`);
    let validated;
    try {
      if (args.reuseBase===true) {
        const prior=this.baseWorld.objects[objectId];
        if (args.parts!==undefined || args.replace || obj.parts?.length || !prior?.parts?.length) {
          return err("reuseBase requires an unannotated draft, annotated base and no parts or replace arguments.");
        }
        if (prior.w!==obj.w || prior.d!==obj.d || prior.h!==obj.h || prior.density!==obj.density ||
            prior.voxels.some((c,i)=>!!c!==!!obj.voxels[i])) {
          return err("Occupancy, grid or scale changed. Review the base boxes and annotate the draft explicitly.");
        }
        validated=validatePartInputs(prior.parts,obj.w,obj.d,obj.h);
      } else validated = validatePartInputs(args.parts, obj.w, obj.d, obj.h);
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e));
    }
    const replace = args.replace === true;
    try {
      const merged = this.store.upsertPartsForObject(obj, validated, { replace, runId: this.runId });
      this.objects[objectId] = { ...obj, parts: merged };
      const hosts = new Set(this.instances.filter(i => i.objectId === objectId).map(i => i.id));
      const partIds = new Set(validated.map(part => part.id));
      const hints = hosts.size === 0 ? [] : this.suggestions()
        .filter(c => c.source && hosts.has(c.source.instanceId) && partIds.has(c.source.partId))
        .slice(0,2).map(compactSuggestion);
      return ok(
        JSON.stringify({
          ok: true,
          objectId,
          hash: obj.hash,
          replacedAll: replace,
          ...(hints.length ? { candidates:hints } : {}),
          partCount: merged.length,
          stored:"Semantic metadata saved by voxel hash. No proposal needed for annotations alone.",
        }),
      );
    } catch (e) {
      return err(`annotate_parts failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  listPartsTool(args: Record<string, unknown>): ToolResult {
    if (args.of!==undefined && args.of!=="draft" && args.of!=="base") return err("Use of:'draft' or 'base'.");
    const source=args.of==="base" ? this.baseWorld.objects : this.objects;
    const wantId = typeof args.objectId === "string" && args.objectId.trim() ? args.objectId.trim() : null;
    const serialize = (obj: ObjectVersion) => ({
      objectId: obj.id,
      hash: obj.hash,
      parts: (obj.parts ?? []).map((p) => ({
        id: p.id,
        kind: p.kind,
        label: p.label,
        parentId: p.parentId,
        source: p.source,
        boxes: p.boxes,
        voxelVolume: partVolume(p),
      })),
    });
    if (wantId) {
      const obj = source[wantId];
      if (!Object.hasOwn(source,wantId)) return err(`object "${wantId}" not found in this view.`);
      return ok(JSON.stringify(serialize(obj)));
    }
    const objects: Record<string, unknown> = {};
    for (const id of Object.keys(source).sort()) {
      const obj = source[id];
      if ((obj.parts ?? []).length > 0) objects[id] = serialize(obj);
    }
    return ok(JSON.stringify({ objects }));
  }

  // --- inspect_selection ----------------------------------------------------

  inspectSelectionTool(args: Record<string, unknown>): ToolResult {
    const key =
      typeof args.selection === "string" ? args.selection : typeof args.selectionId === "string" ? args.selectionId : "";
    if (!key.trim()) {
      return err('inspect_selection needs `selection` (a selection id like "sel-1" or a label like "area 1").');
    }
    const group = findSelection(this.selections, key);
    if (!group) {
      return err(
        `selection "${key}" not found (available: ${this.selections.map((g) => `${g.id} "${g.label}"`).join(", ") || "none"}).`,
      );
    }
    const base = group.view === "proposal" ? this.initialWorld : this.baseWorld;
    let picks;
    try {
      picks = picksForSelection(base, group);
    } catch (e) {
      return err(`Could not resolve selection: ${e instanceof Error ? e.message : String(e)}`);
    }
    const lines: string[] = [];
    lines.push(`Selection ${group.id} · "${group.label}" · ${group.kind} · ${group.view === "proposal" ? "After " + group.proposalId : "accepted revision " + group.revision}`);
    lines.push(describeSelectionForContext(group));
    const rawCam = group.raw.kind === "area" || group.raw.kind === "pin" ? group.raw.camera : null;
    const camDesc = rawCam
      ? rawCam.projection === "perspective"
        ? `perspective eye (${rawCam.eyeMetres.join(", ")}) m yaw ${rawCam.yaw}° pitch ${rawCam.pitch}° fov ${rawCam.fov}°`
        : `camera yaw ${rawCam.yaw}° elevation ${rawCam.elevation}°`
      : "";
    if (group.raw.kind === "area") {
      const r = group.raw.rect;
      lines.push(
        `raw: area rect [${r.join(", ")}] px in ${group.raw.camera.width}×${group.raw.camera.height} image, ${camDesc}${group.raw.zRange ? `, zRange ${group.raw.zRange.join("..")} m` : ""}`,
      );
    } else if (group.raw.kind === "pin") {
      lines.push(`raw: pin pixel [${group.raw.pixel.join(", ")}] px in ${group.raw.camera.width}×${group.raw.camera.height} image, ${camDesc}`);
    }
    if (picks.length > 0) {
      const hits = hitsFromPicks(picks);
      lines.push(`Visible voxel picks: ${picks.length}`);
      for (const h of hits) {
        const lb = h.localBounds;
        lines.push(
          `- instance "${h.instanceId}" (object "${h.objectId}"): ${h.voxelCount} voxels, local bounds x ${lb.min[0]}..${lb.max[0]}, y ${lb.min[1]}..${lb.max[1]}, z ${lb.min[2]}..${lb.max[2]}`,
        );
      }
    } else if (group.kind === "instances" || group.kind === "object") {
      lines.push("Whole-instance/object selection: use inspect_object for object voxel data, or inspect_selection with a pin/area for exact local voxel bounds.");
    }
    if (args.layer !== undefined) {
      if (picks.length === 0) {
        return err("ASCII slices are only supported for pin/area selections; use inspect_object for whole objects.");
      }
      if (!Number.isInteger(args.layer)) return err("layer must be an integer.");
      const layer = args.layer as number;
      const instanceIds = [...new Set(picks.map((p) => p.instanceId))];
      let instanceId: string;
      if (typeof args.instanceId === "string" && args.instanceId) instanceId = args.instanceId;
      else if (instanceIds.length === 1) instanceId = instanceIds[0];
      else return err(`selection touches multiple instances (${instanceIds.join(", ")}); pass instanceId.`);
      const inst = base.instances.find((i) => i.id === instanceId);
      const obj = inst ? base.objects[inst.objectId] : undefined;
      if (!inst || !obj) return err(`instance "${instanceId}" not found in the selected view.`);
      if (layer < 0 || layer >= obj.h) return err(`layer must be 0..${obj.h - 1}.`);
      const allInstanceLayers = [...new Set(picks.filter((p) => p.instanceId === instanceId).map((p) => p.local[2]))].sort(
        (a, b) => a - b,
      );
      const layerPicks = picks.filter((p) => p.instanceId === instanceId && p.local[2] === layer);
      if (layerPicks.length === 0) {
        return err(`no selected voxels of instance "${instanceId}" on layer ${layer}; selected layers: ${allInstanceLayers.join(", ")}`);
      }
      let x0 = Math.min(...layerPicks.map((p) => p.local[0]));
      let x1 = Math.max(...layerPicks.map((p) => p.local[0]));
      let y0 = Math.min(...layerPicks.map((p) => p.local[1]));
      let y1 = Math.max(...layerPicks.map((p) => p.local[1]));
      if (args.region !== undefined) {
        if (!Array.isArray(args.region) || args.region.length !== 4 || !args.region.every((n) => Number.isInteger(n))) {
          return err("region must be [x0, y0, x1, y1] integers (inclusive).");
        }
        x0 = Math.max(x0, args.region[0] as number);
        y0 = Math.max(y0, args.region[1] as number);
        x1 = Math.min(x1, args.region[2] as number);
        y1 = Math.min(y1, args.region[3] as number);
        if (x0 > x1 || y0 > y1) return err("region is empty.");
      }
      const rw = x1 - x0 + 1;
      const rh = y1 - y0 + 1;
      if (rw > 120 || rh > 100) {
        return err(`layer window is ${rw}×${rh}; max 120×100 — pass region [x0,y0,x1,y1] or a smaller area selection.`);
      }
      const cellMap = new Map<string, number>();
      const counts = new Map<number, number>();
      for (const p of layerPicks) {
        cellMap.set(`${p.local[0]},${p.local[1]}`, p.color);
        counts.set(p.color, (counts.get(p.color) ?? 0) + 1);
      }
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      const charOf = new Map<number, string>();
      const legend: string[] = [];
      sorted.slice(0, ALPHABET.length).forEach(([color, count], i) => {
        const ch = ALPHABET[i];
        charOf.set(color, ch);
        legend.push(`${ch}=${toHex(color)}(${count})`);
      });
      const rows: string[] = [];
      for (let y = y0; y <= y1; y++) {
        let row = "";
        for (let x = x0; x <= x1; x++) {
          const c = cellMap.get(`${x},${y}`);
          row += c === undefined ? "." : charOf.get(c) ?? "?";
        }
        rows.push(row);
      }
      lines.push(`ASCII layer z=${layer} of instance "${instanceId}" (selected voxels only), region x=${x0}..${x1}, y=${y0}..${y1}`);
      lines.push(`legend: ${legend.join(" ")}`);
      lines.push(rows.join("\n"));
    }
    return ok(lines.join("\n"));
  }

  // --- read_object_script ---------------------------------------------------

  readObjectScriptTool(args: Record<string, unknown>): ToolResult {
    const objectId = typeof args.objectId === "string" ? args.objectId.trim() : "";
    if (!objectId) return err("read_object_script needs an objectId.");
    const obj = this.objects[objectId];
    if (!obj) return err(`object "${objectId}" not found in the draft.`);
    if (args.find!==undefined || args.offset!==undefined || (obj.script.length>6000 && args.full!==true)) {
      try {
        const {text,...page} = textPage(obj.script,args,true);
        return ok(JSON.stringify({objectId,hash:obj.hash,density:obj.density,seed:obj.seed,...page})+"\n--- script excerpt ---\n"+text);
      } catch (e) { return err(e instanceof Error ? e.message : "Invalid script range."); }
    }
    const header =
      `object "${objectId}" · ${obj.w}×${obj.d}×${obj.h} voxels @ ${obj.density} vox/m · seed ${obj.seed} · dsl ${obj.dslVersion} · hash ${obj.hash}\n` +
      `--- script (JavaScript function body; prefer patch_script for objectId:"${objectId}") ---\n`;
    return ok(header + obj.script);
  }

  // --- submit_proposal ------------------------------------------------------

  hasNewEdits(): boolean {
    // A review comment may start with a pending proposal already in the draft.
    return this.diffChanges(this.initialWorld).length > 0;
  }

  diffChanges(from = this.baseWorld): Array<Omit<ProposalChange, "id" | "previews" | "status">> {
    const out: Array<Omit<ProposalChange, "id" | "previews" | "status">> = [];
    const base = from.objects;
    const draft = this.objects;
    const objectIds = [...new Set([...Object.keys(base), ...Object.keys(draft)])].sort();
    const describeObject = (m: ObjectMeta): string =>
      `${m.w}×${m.d}×${m.h} voxels @ ${m.density} vox/m = ${fmtMetres(m.w / m.density)}×${fmtMetres(m.d / m.density)}×${fmtMetres(m.h / m.density)} m`;
    for (const id of objectIds) {
      const b = base[id];
      const d = draft[id];
      if (!b && d) {
        const meta = objectMeta(d);
        out.push({
          kind: "add_object",
          summary: `Add object "${id}" (${describeObject(meta)})`,
          lock: { type: "object", id },
          object: meta,
        });
      } else if (b && !d) {
        out.push({
          kind: "remove_object",
          summary: `Remove object "${id}"`,
          lock: { type: "object", id },
          baseObject: objectMeta(b),
        });
      } else if (b && d && !sameObjectMeta(objectMeta(b), objectMeta(d))) {
        const meta = objectMeta(d);
        out.push({
          kind: "replace_object",
          summary: `Replace object "${id}" with a new version (${describeObject(meta)})`,
          lock: { type: "object", id },
          baseObject: objectMeta(b),
          object: meta,
        });
      }
    }
    const baseInst = new Map(from.instances.map((i) => [i.id, i]));
    const draftInst = new Map(this.instances.map((i) => [i.id, i]));
    const placeText = (inst: Instance): string => {
      const obj = this.objects[inst.objectId] ?? from.objects[inst.objectId];
      if (!obj) return "?";
      const { rw, rd } = rotatedDims(obj, inst.yaw);
      const scale = instanceScale(obj, from);
      const cx = this.toMetres(inst.origin[0] + (rw * scale) / 2);
      const cy = this.toMetres(inst.origin[1] + (rd * scale) / 2);
      const cz = this.toMetres(inst.origin[2]);
      return `(${fmtMetres(cx)}, ${fmtMetres(cy)}, ${fmtMetres(cz)}) m, yaw ${inst.yaw}`;
    };
    const instIds = [...new Set([...baseInst.keys(), ...draftInst.keys()])].sort();
    for (const id of instIds) {
      const b = baseInst.get(id);
      const d = draftInst.get(id);
      if (!b && d) {
        out.push({
          kind: "add_instance",
          summary: `Place instance "${id}" of "${d.objectId}" at ${placeText(d)}`,
          lock: { type: "instance", id },
          instance: cloneInstance(d),
        });
      } else if (b && !d) {
        out.push({
          kind: "remove_instance",
          summary: `Remove instance "${id}"`,
          lock: { type: "instance", id },
          baseInstance: cloneInstance(b),
        });
      } else if (b && d && !sameInstance(b, d)) {
        out.push({
          kind: "move_instance",
          summary: `Move instance "${id}" to ${placeText(d)}`,
          lock: { type: "instance", id },
          baseInstance: cloneInstance(b),
          instance: cloneInstance(d),
        });
      }
    }
    const original = from.groups ?? [];
    if (JSON.stringify(this.groups) !== JSON.stringify(original)) {
      const updated = this.groups.filter(g => JSON.stringify(original.find(b => b.id === g.id)) !== JSON.stringify(g));
      const removed = original.filter(g => !this.groups.some(d => d.id === g.id));
      const names = [...updated.map(g => g.label), ...removed.map(g => "remove " + g.label)];
      out.push({
        kind: "set_groups", lock: { type: "groups", id: "scene" },
        summary: `Scene groups (${names.length}) · ${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""}`,
        baseGroups: original, groups: this.groups,
        ...(this.promotions.length ? { promotions:this.promotions } : {}),
      });
    }
    return out;
  }

  private localDiffBoxes(a: ObjectVersion, b: ObjectVersion, change: Pick<ProposalChange, "voxelDelta">): Array<[number, number, number, number, number, number]> {
    if (a.w !== b.w || a.d !== b.d || a.h !== b.h) {
      return [[0, 0, 0, b.w - 1, b.d - 1, b.h - 1]];
    }
    const delta = { added: 0, removed: 0, recolored: 0 };
    if (a.density === b.density) change.voxelDelta = delta;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -1, y1 = -1, z1 = -1;
    const w = a.w, d = a.d, h = a.h;
    for (let z = 0; z < h; z++) {
      for (let y = 0; y < d; y++) {
        const row = w * (y + d * z);
        for (let x = 0; x < w; x++) {
          if (a.voxels[row + x] !== b.voxels[row + x]) {
            if (!a.voxels[row + x]) delta.added++;
            else if (!b.voxels[row + x]) delta.removed++;
            else delta.recolored++;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
            if (z < z0) z0 = z;
            if (z > z1) z1 = z;
          }
        }
      }
    }
    if (x1 < 0) return [];
    return [[x0, y0, z0, x1, y1, z1]];
  }

  private focusBoundsForChanges(rawChanges: Array<Omit<ProposalChange, "id" | "previews" | "status">>): AABB | undefined {
    const parts: AABB[] = [];
    const add = (b: AABB | undefined): void => {
      if (b) parts.push(b);
    };
    const fullBox = (obj: ObjectVersion): [number, number, number, number, number, number] => [0, 0, 0, obj.w - 1, obj.d - 1, obj.h - 1];
    const localOnly: Array<{ origin: [number, number, number]; yaw: Yaw }> = [{ origin: [0, 0, 0], yaw: 0 }];
    for (const rc of rawChanges) {
      if (rc.kind === "set_groups") {
        for (const [view, other] of [[this.currentWorld(), rc.baseGroups], [this.baseWorld, rc.groups]] as const) {
          for (const row of resolveGroups(view)) {
            if (JSON.stringify(row.group) !== JSON.stringify(other?.find(g => g.id === row.group.id))) add(row.bounds);
          }
        }
      } else if (rc.kind === "replace_object") {
        const baseObj = this.baseWorld.objects[rc.lock.id];
        const draftObj = this.objects[rc.lock.id];
        if (!baseObj || !draftObj) continue;
        const diff = this.localDiffBoxes(baseObj, draftObj, rc);
        const boxes = diff.length > 0 ? diff : [fullBox(draftObj)];
        const instances = this.baseWorld.instances.filter((inst) => inst.objectId === rc.lock.id);
        add(boxesWorldBoundsMetres(draftObj, boxes, instances.length > 0 ? instances : localOnly, this.baseWorld));
      } else if (rc.kind === "add_object") {
        const draftObj = this.objects[rc.lock.id];
        if (!draftObj) continue;
        const placedByProposal = rawChanges.some(
          (x) => x.kind === "add_instance" && x.instance && x.instance.objectId === rc.lock.id,
        );
        if (!placedByProposal) {
          add(boxesWorldBoundsMetres(draftObj, [fullBox(draftObj)], localOnly, this.baseWorld));
        }
      } else if (rc.kind === "add_instance" && rc.instance) {
        const obj = this.objects[rc.instance.objectId];
        if (obj) add(instanceBoundsMetres(obj, rc.instance, this.baseWorld));
      } else if (rc.kind === "move_instance" && rc.instance) {
        const obj = this.objects[rc.instance.objectId];
        if (obj) {
          add(instanceBoundsMetres(obj, rc.instance, this.baseWorld));
          if (rc.baseInstance) add(instanceBoundsMetres(obj, rc.baseInstance, this.baseWorld));
        }
      } else if (rc.kind === "remove_instance" && rc.baseInstance) {
        const obj = this.baseWorld.objects[rc.baseInstance.objectId];
        if (obj) add(instanceBoundsMetres(obj, rc.baseInstance, this.baseWorld));
      } else if (rc.kind === "remove_object") {
        const obj = this.baseWorld.objects[rc.lock.id];
        if (obj) {
          const instances = this.baseWorld.instances.filter((inst) => inst.objectId === rc.lock.id);
          add(boxesWorldBoundsMetres(obj, [fullBox(obj)], instances, this.baseWorld));
        }
      }
    }
    if (parts.length === 0) return undefined;
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const b of parts) {
      for (let i = 0; i < 3; i++) {
        if (b.min[i] < min[i]) min[i] = b.min[i];
        if (b.max[i] > max[i]) max[i] = b.max[i];
      }
    }
    return { min, max };
  }

  submitProposalTool(args: Record<string, unknown>, procedureChecks?:ProposalRecord["procedureChecks"]): ToolResult {
    if (this.submitted) return err("A proposal was already submitted this turn.");
    const summary = typeof args.summary === "string" ? args.summary.trim() : "";
    if (!summary) return err("submit_proposal needs a non-empty `summary` string explaining the proposal to the user.");
    if (summary.length > 4000) return err("summary is too long (max 4000 characters).");

    const rawChanges = this.diffChanges();
    if (rawChanges.length === 0) {
      return err("The draft has no changes to propose. Build or edit something first, or answer the user without a proposal.");
    }
    const pending = pendingLockMap(this.store.listProposals() as unknown as ProposalRecord[]);
    for (const c of rawChanges) {
      const key = lockKey(c.lock);
      const holder = pending.get(key);
      if (holder && holder.proposalId !== this.revisingProposalId) {
        return err(
          `Target ${c.lock.type} "${c.lock.id}" is locked by pending change ${holder.changeId} in proposal ${holder.proposalId}; finish or resolve that proposal first.`,
        );
      }
    }

    const pairs = new Map<string, string>();
    if (this.revisingProposalId && args.replacements === undefined) {
      const prior = this.store.getProposal(this.revisingProposalId) as ProposalRecord | null;
      for (const c of prior?.changes ?? []) {
        if (c.status === "pending" && c.replaces &&
            rawChanges.some(r => r.kind === "remove_instance" && r.lock.id === c.replaces) &&
            rawChanges.some(r => r.kind === "add_instance" && r.lock.id === c.lock.id)) {
          pairs.set(c.lock.id, c.replaces);
        }
      }
    }
    const replacements = args.replacements ?? [];
    if (!Array.isArray(replacements)) return err("replacements must be an array of {from, to} instance IDs.");
    for (const pair of replacements) {
      if (!rawChanges.some(c => c.kind === "remove_instance" && c.lock.id === pair?.from)
        || !rawChanges.some(c => c.kind === "add_instance" && c.lock.id === pair?.to)
        || pairs.has(pair.to) || [...pairs.values()].includes(pair.from)) {
        return err("Each replacement needs a unique removed instance (from) and added instance (to).");
      }
      pairs.set(pair.to, pair.from);
    }
    const proposalId = newId("p");
    const changes: ProposalChange[] = [];

    const previewObject = (obj: ObjectVersion): Buffer =>
      encodePng(renderObject(obj, { camera: { preset: "iso" }, size: [480, 360] }));
    // Instance changes share one pair of full proposal renders. The interactive
    // review always renders live, including after partial acceptance.
    const worldPreviews: ProposalChange["previews"] = {};
    if (rawChanges.some((c) => c.lock.type === "instance")) {
      for (const side of ["before", "after"] as const) {
        const world = side === "before" ? this.baseWorld : this.currentWorld();
        if (!world.instances.length) continue;
        try {
          const image = renderWorld(world, { camera: "iso", size: [480, 360], exactFit: true });
          worldPreviews[side] = this.store.savePreview(proposalId, `world-${side}.png`, encodePng(image));
        } catch {
          // A missing archive image must not prevent live review.
        }
      }
    }

    // Persist blobs for every draft object so previews/acceptance/preview-view
    // can load new object versions from disk.
    for (const obj of Object.values(this.objects)) this.store.saveObjectBlob(obj);

    for (let i = 0; i < rawChanges.length; i++) {
      const rc = rawChanges[i];
      const changeId = `c${i + 1}`;
      const previews: { before?: string; after?: string } = {};
      try {
        if (rc.kind === "add_object" || rc.kind === "replace_object" || rc.kind === "remove_object") {
          if (rc.baseObject) {
            const beforeObj = this.baseWorld.objects[rc.lock.id];
            if (beforeObj) {
              previews.before = this.store.savePreview(proposalId, `${changeId}-before.png`, previewObject(beforeObj));
            }
          }
          if (rc.object) {
            const afterObj = this.objects[rc.lock.id];
            if (afterObj) {
              previews.after = this.store.savePreview(proposalId, `${changeId}-after.png`, previewObject(afterObj));
            }
          }
        } else if (rc.lock.type === "instance") {
          Object.assign(previews, worldPreviews);
        }
      } catch {
        // Previews are best-effort; a failed preview must not block the proposal.
      }
      changes.push({
        id: changeId,
        kind: rc.kind,
        summary: rc.summary,
        lock: rc.lock,
        status: "pending",
        ...(rc.groups ? { baseGroups: rc.baseGroups, groups: rc.groups } : {}),
        ...(rc.promotions ? { promotions:rc.promotions } : {}),
        ...(rc.baseObject ? { baseObject: rc.baseObject } : {}),
        ...(rc.object ? { object: rc.object } : {}),
        ...(rc.baseInstance ? { baseInstance: rc.baseInstance } : {}),
        ...(rc.instance ? { instance: rc.instance } : {}),
        ...(rc.kind === "add_instance" && pairs.has(rc.lock.id) ? { replaces: pairs.get(rc.lock.id) } : {}),
        previews,
      });
    }

    const focusBounds = this.focusBoundsForChanges(changes);
    let reviewAngle:ProposalRecord["reviewAngle"];
    if(focusBounds && changes.some(c=>c.kind!=="set_groups")) {
      try {reviewAngle=reviewCamera(this.baseWorld,this.currentWorld(),focusBounds,this.draftAngles)}
      catch { /* Optional camera hints must never prevent submission. */ }
    }
    const proposal: ProposalRecord = {
      ...(reviewAngle ? {reviewAngle} : {}),
      id: proposalId,
      runId: this.runId,
      createdAt: new Date().toISOString(),
      baseRevision: this.baseRevision,
      summary,
      status: proposalStatus(changes),
      ...(procedureChecks?.length ? {procedureChecks} : {}),
      changes,
      ...(focusBounds ? { focusBounds } : {}),
      ...(this.revisingProposalId ? { supersedes: this.revisingProposalId } : {}),
    };
    this.store.saveProposal(proposal as unknown as Record<string, unknown> & { id: string });
    if (this.revisingProposalId) {
      const oldRaw = this.store.getProposal(this.revisingProposalId) as unknown as ProposalRecord | null;
      if (oldRaw) {
        if (!Array.isArray(oldRaw.changes)) oldRaw.changes = [];
        const at = new Date().toISOString();
        for (const oc of oldRaw.changes) {
          if (oc.status === "pending") {
            oc.status = "rejected";
            oc.decision = { at, note: `superseded by revised proposal ${proposalId}` };
          }
        }
        oldRaw.status = proposalStatus(oldRaw.changes);
        oldRaw.supersededBy = proposalId;
        this.store.saveProposal(oldRaw as unknown as Record<string, unknown> & { id: string });
        // Keep plan steps pointing at the revised proposal so step-by-step review stays in sync.
        for (const plan of this.store.listPlans()) {
          let changed = false;
          for (const step of plan.steps) {
            if (step.proposalId === this.revisingProposalId) {
              if (step.runId) step.previousRuns=[...step.previousRuns ?? [],step.runId];
              step.runId=this.runId;
              step.proposalId = proposalId;
              step.status = "awaiting_review";
              step.summary = summary;
              changed = true;
            }
          }
          if (changed) {
            plan.updatedAt = at;
            this.store.savePlan(plan);
          }
        }
      }
    }
    this.submitted = proposal;
    return ok(
      JSON.stringify({
        ok: true,
        proposalId,
        ...(procedureChecks?.length ? {procedureChecks} : {}),
        changeCount: changes.length,
        changes: changes.slice(0, 12).map((c) => ({ id: c.id, kind: c.kind, summary: c.summary })),
        omittedCount: Math.max(0, changes.length - 12),
        note: "Proposal saved as pending for human review. Finish the turn with a short final message; do not edit further.",
      }),
    );
  }

  suggestions(world = this.currentWorld()): Suggestion[] {
    return suggestGroups(world,{ text:this.userText, selections:this.selections,
      modelRefs:this.modelRefs, initial:this.initialWorld, declined:this.declined });
  }

  organizeSceneTool(args: Record<string, unknown>): ToolResult {
    if (this.submitted) return err("Already submitted.");
    if (this.locked.has("groups:scene")) return err("Scene groups are locked by a pending proposal.");
    try {
      const upsert = args.upsert ?? [], remove = args.remove ?? [], promote = args.promote ?? [];
      if (!Array.isArray(upsert) || !Array.isArray(remove) || !Array.isArray(promote) ||
          !upsert.length && !remove.length && !promote.length || upsert.length+remove.length+promote.length > 24) {
        return err("Use 1 to 24 group upserts, promotions or removals.");
      }
      const promoted: SceneGroup[] = [];
      const provenance: typeof this.promotions = [];
      if (promote.length) {
        const available = new Map(this.suggestions().map(c => [c.candidateId,c]));
        for (const item of promote) {
          if (!isRecord(item) || typeof item.candidateId !== "string" || typeof item.id !== "string" ||
              Object.keys(item).some(k => !["candidateId","id","label","purpose"].includes(k))) {
            return err("Promotion requires candidateId and a new id. Optional fields are label and purpose.");
          }
          const c = available.get(item.candidateId);
          if (!c) return err("Unknown, stale or duplicate candidate. Refresh with query_scene({suggestGroups:true}).");
          available.delete(item.candidateId);
          if (this.groups.some(g => g.id === item.id)) return err("Promotion requires an unused group id.");
          const id = item.id, label = item.label ?? c.label;
          const purpose = item.purpose ?? (c.source ? `Fixed region from ${c.source.instanceId} / ${c.source.partId}` : "");
          if (typeof label !== "string" || typeof purpose !== "string") return err("Label and purpose must be strings.");
          provenance.push({id,candidateId:c.candidateId,evidence:c.evidence,source:c.source});
          promoted.push(c.kind === "region" ? {id,label,purpose,kind:c.kind,bounds:c.bounds}
            : {id,label,purpose,kind:c.kind,instanceIds:c.instanceIds});
        }
      }
      const world = this.currentWorld();
      const groups = updateGroups(world, [...upsert,...promoted], remove);
      const newIds = new Set(promoted.map(g => g.id));
      const staged = groups.filter(g => newIds.has(g.id));
      if (staged.length) {
        nestRegions(staged,groups);
        updateGroups({ ...world, groups },[],[]); // validate the inferred parent links too
      }
      this.promotions = this.promotions.filter(p => !remove.includes(p.id) &&
        !upsert.some(u => isRecord(u) && u.id === p.id)).concat(provenance);
      this.groups = groups;
      return ok(JSON.stringify({ groupCount: groups.length, upserted: upsert.length, removed: remove.length,
        ...(staged.length ? { promoted:staged.map(g => ({ id:g.id, parentId:g.parentId })) } : {}) }));
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e));
    }
  }

  querySceneTool(args: Record<string, unknown>): ToolResult {
    const offset = args.offset ?? 0;
    if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return err("Invalid offset.");
    if (args.suggestGroups !== undefined && typeof args.suggestGroups !== "boolean") return err("suggestGroups must be boolean.");
    if (args.suggestGroups) {
      if (Object.keys(args).some(k => k !== "suggestGroups" && k !== "offset")) return err("Use suggestGroups with offset only.");
      const all = this.suggestions();
      return ok(JSON.stringify({ total:all.length, candidates:all.slice(offset,offset+8).map(describeSuggestion),
        ...(offset+8 < all.length ? { nextOffset:offset+8 } : {}) }));
    }
    if (args.candidateId !== undefined && (args.groupId !== undefined || args.listGroups)) return err("Use one group filter.");
    if (args.listGroups !== undefined && typeof args.listGroups !== "boolean") return err("listGroups must be boolean.");
    if (args.listGroups === true) {
      if (args.groupId !== undefined || args.objectId !== undefined || args.bounds !== undefined) {
        return err("Use listGroups with offset only. Use filters separately for placements.");
      }
      const all = groupSummaries(this.currentWorld());
      return ok(JSON.stringify({ total: all.length, groups: all.slice(offset,offset+20),
        ...(offset + 20 < all.length ? { nextOffset: offset+20 } : {}) }));
    }
    const b = args.bounds;
    if (b !== undefined && (!Array.isArray(b) || b.length !== 6 || !b.every(Number.isFinite) ||
        b.slice(0, 3).some((v, i) => v > b[i + 3]))) return err("Invalid bounds. Use [x0,y0,z0,x1,y1,z1] metres.");
    const world = this.currentWorld();
    const candidate = args.candidateId === undefined ? undefined : this.suggestions().find(c => c.candidateId === args.candidateId);
    if (args.candidateId !== undefined && !candidate) return err("Unknown or stale candidate. Use suggestGroups:true.");
    const candidates = candidate && new Set(candidate.instanceIds);
    const filter = args.groupId === undefined ? undefined : resolveGroups(world).find(r => r.group.id === args.groupId);
    if (args.groupId !== undefined && !filter) return err("Unknown group. Use query_scene with listGroups:true.");
    const rows = [];
    let total = 0;
    for (const inst of this.instances) {
      if (candidates && !candidates.has(inst.id)) continue;
      if (filter && !filter.members.has(inst.id)) continue;
      if (args.objectId !== undefined && args.objectId !== inst.objectId) continue;
      const { min, max } = instanceBoundsMetres(this.objects[inst.objectId], inst, world);
      if (b && min.some((v, i) => v > b[i + 3] || max[i] < b[i])) continue;
      if (total++ < offset || rows.length >= 40) continue;
      const at = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
      const inherited = filter?.group.kind === "collection" && !filter.group.instanceIds.includes(inst.id);
      rows.push({ id: inst.id, objectId: inst.objectId, yaw: inst.yaw, at, min, max, ...(inherited ? { inherited } : {}) });
    }
    const next = offset + rows.length;
    return ok(JSON.stringify({ total, rows, ...(next < total ? { nextOffset: next } : {}) }));
  }

  patchScriptTool(args: Record<string, unknown>): ToolResult {
    const { objectId, find, replace } = args;
    if (typeof objectId !== "string" || !Object.hasOwn(this.objects, objectId)) return err("Unknown draft object.");
    if (typeof find !== "string" || !find || typeof replace !== "string") return err("Provide nonempty find and string replace.");
    const source = this.objects[objectId].script;
    const pos = source.indexOf(find);
    if (pos < 0 || pos !== source.lastIndexOf(find)) return err("Match must occur exactly once. Read the current script and retry.");
    return this.runScriptTool({ objectId, code: source.slice(0, pos) + replace + source.slice(pos + find.length) });
  }

  // --- dispatcher -----------------------------------------------------------

  async execute(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    switch (name) {
      case "organize_scene": return this.organizeSceneTool(args);
      case "validate_scene":
        try {
          return this.validateTool(args);
        } catch (e) {
          return err(e instanceof Error ? e.message : String(e));
        }
      case "measure":
      case "profile":
      case "probe": {
        try {
          if (name === "profile") {
            return ok(JSON.stringify(profile(this.currentWorld(), parseNumberTriple(args.from,"from"),
              parseNumberTriple(args.to,"to"), args.modelIds)));
          }
          if (name === "measure") {
            const target = (v: unknown) => typeof v === "string" ? v : parseNumberTriple(v, "point");
            return ok(JSON.stringify(measure(this.currentWorld(), target(args.a), args.b === undefined ? undefined : target(args.b))));
          }
          if (typeof args.maxDistance !== "number") return err("Provide maxDistance in metres.");
          return ok(JSON.stringify(probe(this.currentWorld(), parseNumberTriple(args.origin, "origin"),
            parseNumberTriple(args.direction, "direction"), args.maxDistance)));
        } catch (e) {
          return err(e instanceof Error ? e.message : String(e));
        }
      }
      case "query_scene": return this.querySceneTool(args);
      case "patch_script": return this.patchScriptTool(args);
      case "run_script":
        return this.runScriptTool(args);
      case "present_alignment":
      case "present_view":
        try {
          if(this.views.length>=4)return err("At most four views per turn.");
          const view=offerView(this.inspected.get(String(args.viewId)),args);
          if(!this.deliveredRenders.has(view.path))return err("Inspect this frame in a separate call before presenting it.");
          if(this.views.some(v=>v.path===view.path))return err("Already offered this view.");
          if(name==="present_alignment")view.alignment=alignmentOffer(args,this.store,this.seenReferences,this.baseWorld,this.alignmentFeedback);
          if(args.photoMatch===true) {
            if(view.camera.projection!=="perspective" || !view.alignment?.uncertainty)
              return err("A photo estimate needs an inspected base perspective and uncertainty. Use render_view with eye and target.");
            const size=this.referenceSize(view.alignment.ref);
            if(size && Math.abs(view.camera.width/view.camera.height/(size[0]/size[1])-1)>.01)
              return err("Different photo aspect. Render again with eye and photoRef, then inspect before offering.");
            view.photoMatch=true;
          }
          this.views.push(view);
          if(this.alignmentFeedback?.corrections && view.alignment?.landmarks) {
            const status=view.alignment.landmarks.map(l=>[l.letter,
              !l.bounds?"scene unresolved":l.drawing?.scene?"user scene retained":"suggestion",
              l.alternative?"alternative separate":undefined].filter(Boolean).join(" "));
            return ok("View offered. "+status.join("; ")+". Explain implications, open issues and next actions.");
          }
          return ok("View offered in chat. The user chooses when to open it.");
        } catch(e) {return err(e instanceof Error?e.message:String(e));}
      case "render_view":
        return this.renderViewTool(args);
      case "inspect_object":
        return this.inspectObjectTool(args);
      case "edit_scene":
        return this.editSceneTool(args);
      case "reference_geometry":
      case "compare_reference":
        try {
          const ref=args.ref;
          if(typeof ref!=="string" || !this.seenReferences.has(ref)) return err("View this reference first.");
          if(name==="reference_geometry") {
            if(args.box) {
              const size=this.referenceSize(ref);
              if(!size)return err("Unknown image dimensions. Trace the outline visually.");
              return ok(JSON.stringify({size,shape:"polygon",points:rotateBox(size,args.box,args.angle)}));
            }
            if(this.pixelCache?.id!==ref) {
              const meta=this.store.getReference(ref);
              if(!meta)return err("Unknown reference.");
              this.pixelCache={id:ref,image:await referencePixels(this.store.readReferenceBytes(meta),meta.mime)};
            }
            const image=this.pixelCache.image;
            const size:[number,number]=[image.width,image.height];
            const result=fitColour(image,args.seeds,args.tolerance);
            return ok(JSON.stringify({size,...result,...(result.fillFraction<.35 || result.touchesEdge ?
              {caution:"Sparse or edge-clipped fill. This box encloses matching colours. Check the actual contour visually."} : {})}));
          }
          if(args.lens!==undefined) {
            const lens=args.lens as Record<string,unknown>;
            const v=this.inspected.get(String(lens?.viewId));
            if(!v || !this.deliveredRenders.has(v.path) || v.camera.projection!=="perspective")
              return err("Inspect a base perspective render with eye and photoRef first.");
            const c=v.camera;
            const size=this.referenceSize(ref);
            if(!size)return err("Cannot check lens without known reference dimensions.");
            if(Math.abs(c.width/c.height/(size[0]/size[1])-1)>.01)return err("Match the photo aspect with render_view photoRef first.");
            return ok(JSON.stringify(fitLens(this.baseWorld,{...c,eye:c.eyeMetres},size,lens.anchors)));
          }
          const world=this.currentWorld();
          const marks=reviewEvidence(this.store.loadAnnotations(),this.alignmentFeedback).marks.filter(m=>m.ref===ref);
          const id=typeof args.mark==="string" ? args.mark : undefined;
          if(id && !marks.some(m=>m.id===id))return err("Unknown mark on this reference.");
          const report=compareMarks(world,marks);
          const page=comparisonPage(report,Number(args.offset??0),id);
          if(args.view!==true)return ok(JSON.stringify(page));
          if(this.renderCount>=this.budgets.maxRenders)return err("Render budget reached.");
          this.renderCount++;
          const frame=comparisonImage(world,report,new Set(),id);
          return ok(JSON.stringify({...page,view:frame?{aligned:frame.aligned,centerM:frame.centerM,yaw:frame.yaw}:"Empty scene"}),frame?.url);
        } catch(e) { return err(e instanceof Error ? e.message : String(e)); }
      case "suggest_marks":
        try {
          if (typeof args.ref!=="string" || !this.seenReferences.has(args.ref)) return err("View this reference first.");
          const suggested=changeMarks(this.store,this.referenceWorld ?? this.baseWorld,args,this.runId);
          if (!this.addedReferenceIds.includes(args.ref)) this.addedReferenceIds.push(args.ref);
          return ok(JSON.stringify({suggested,review:"Saved in Refs for user review. No scene changes."}));
        } catch(e) { return err(e instanceof Error ? e.message : String(e)); }
      case "read_reference":
        return this.readReferenceTool(args);
      case "add_reference":
        return this.addReferenceTool(args);
      case "annotate_parts":
        return this.annotatePartsTool(args);
      case "list_parts":
        return this.listPartsTool(args);
      case "inspect_selection":
        return this.inspectSelectionTool(args);
      case "read_object_script":
        return this.readObjectScriptTool(args);
      case "submit_proposal":
        return this.submitProposalTool(args);
      default:
        return err(`Unknown tool "${name}".`);
    }
  }
}
