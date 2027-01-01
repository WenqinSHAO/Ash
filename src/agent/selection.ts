// Selection groups: geometric hints (pin / area / instances / objects) resolved
// against the accepted world. Raw seeds are kept alongside resolved summaries
// so semantic snapping (snappedParts) can layer on later without losing the
// exact geometry the user pointed at.

import { STUDIO_FAR_M, ILLUSTRATED_FAR_M } from "../core/camera.ts";
import { groupSummaries } from "../core/groups.ts";
import { instanceBoundsMetres } from "../core/spatial.ts";
import { instanceScale, type AABB, type World } from "../core/model.ts";
import { pickPerspective, pickRegion, type PickCamera, type PerspectivePickCamera, type VoxelPick } from "../core/render.ts";
import {
  boxesWorldBoundsMetres,
  describePartRef,
  partRefFor,
  snapPartFromPicks,
  type SnappedPartRef,
} from "../core/semantic.ts";

export { instanceBoundsMetres };

export const SELECTION_COLORS = [
  "#e6c07a",
  "#7fb7c9",
  "#b9a6e8",
  "#8fce9a",
  "#ef9a9a",
  "#e6a56b",
  "#8fd3d0",
  "#d7a6d0",
];

export interface PickCameraMetres {
  clipMetres?: [number, number];
  projection?: "orthographic";
  yaw: number;
  elevation: number;
  centerMetres: [number, number, number];
  /** Pixels per metre at the rendered image size (width × height). */
  scalePxPerM: number;
  width: number;
  height: number;
}

export interface PerspectivePickCameraMetres {
  /** Omitted for the original 300 m viewing range. */
  farMetres?: number;
  projection: "perspective";
  eyeMetres: [number, number, number];
  yaw: number;
  pitch: number;
  fov: number;
  width: number;
  height: number;
}

export type SelectionCameraMetres = PickCameraMetres | PerspectivePickCameraMetres;

export type SelectionSeed =
  | { kind: "group"; groupId: string; label?: string }
  | { kind: "instances"; instanceIds: string[]; label?: string }
  | { kind: "object"; objectIds: string[]; label?: string }
  | { kind: "part"; objectId: string; partId: string; instanceId?: string; label?: string }
  | { kind: "pin"; camera: SelectionCameraMetres; pixel: [number, number]; label?: string }
  | {
      kind: "area";
      camera: SelectionCameraMetres;
      rect: [number, number, number, number];
      zRange?: [number, number];
      label?: string;
    };

export interface SelectionHit {
  instanceId: string;
  objectId: string;
  voxelCount: number;
  localBounds: { min: [number, number, number]; max: [number, number, number] };
}

export type { SnappedPartRef } from "../core/semantic.ts";

export type SelectionKind = SelectionSeed["kind"];

export interface SelectionGroup {
  id: string;
  index: number;
  label: string;
  kind: SelectionKind;
  color: string;
  /** Raw seed exactly as the selection was made (metres, camera pixels). */
  raw: SelectionSeed;
  summary: string;
  boundsMetres?: AABB;
  placements?: { id: string; bounds: AABB }[];
  hits?: SelectionHit[];
  pin?: {
    instanceId: string;
    objectId: string;
    localVoxel: [number, number, number];
    worldMetres: [number, number, number];
  };
  /** Reserved for semantic gravity; empty until semantic parts exist. */
  snappedParts?: SnappedPartRef[];
  /** Which world the selection was resolved against (set for proposal-review selections). */
  view?: "accepted" | "proposal";
  proposalId?: string;
  revision: number;
  createdAt: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function num(v: unknown, label: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${label} must be a finite number`);
  return v;
}

function triple(v: unknown, label: string): [number, number, number] {
  if (!Array.isArray(v) || v.length !== 3) throw new Error(`${label} must be [x, y, z] metres`);
  return [num(v[0], `${label}[0]`), num(v[1], `${label}[1]`), num(v[2], `${label}[2]`)];
}

function stringList(v: unknown, label: string): string[] {
  if (!Array.isArray(v) || v.length === 0 || !v.every((s) => typeof s === "string" && s.length > 0)) {
    throw new Error(`${label} must be a non-empty array of ids`);
  }
  return [...new Set(v as string[])];
}

export function validateCameraMetres(v: unknown): PickCameraMetres {
  if (!isRecord(v)) throw new Error("camera must be an object with the rendered view parameters");
  const yaw = num(v.yaw, "camera.yaw");
  const elevation = num(v.elevation, "camera.elevation");
  if (elevation < -90 || elevation > 90) throw new Error("camera.elevation must be between -90 and 90");
  const centerMetres = triple(v.centerMetres, "camera.centerMetres");
  const scalePxPerM = num(v.scalePxPerM, "camera.scalePxPerM");
  if (scalePxPerM <= 0) throw new Error("camera.scalePxPerM must be > 0");
  const width = num(v.width, "camera.width");
  const height = num(v.height, "camera.height");
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192) {
    throw new Error("camera.width/height must be positive integers within 8192");
  }
  let clipMetres: [number, number] | undefined;
  if (v.clipMetres !== undefined) {
    const z = v.clipMetres;
    if (!Array.isArray(z) || z.length !== 2 || !z.every(Number.isFinite) || z[0] >= z[1]) {
      throw new Error("camera.clipMetres must be an increasing pair of heights");
    }
    clipMetres = [z[0], z[1]];
  }
  return { yaw, elevation, centerMetres, scalePxPerM, width, height, ...(clipMetres ? { clipMetres } : {}) };
}

export function validateSelectionCameraMetres(v: unknown): SelectionCameraMetres {
  if (!isRecord(v)) throw new Error("camera must be an object with the rendered view parameters");
  if (v.projection === "perspective") {
    const eyeMetres = triple(v.eyeMetres, "camera.eyeMetres");
    const yaw = num(v.yaw, "camera.yaw");
    const pitch = num(v.pitch, "camera.pitch");
    if (pitch < -90 || pitch > 90) throw new Error("camera.pitch must be between -90 and 90");
    const fov = num(v.fov, "camera.fov");
    if (fov < 10 || fov > 150) throw new Error("camera.fov must be between 10 and 150");
    const width = num(v.width, "camera.width");
    const height = num(v.height, "camera.height");
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192) {
      throw new Error("camera.width/height must be positive integers within 8192");
    }
    const farMetres = v.farMetres === undefined ? STUDIO_FAR_M : num(v.farMetres,"camera.farMetres");
    if (farMetres<=.03 || farMetres>ILLUSTRATED_FAR_M) throw Error("Camera range must be above 0.03 and at most 1600 metres");
    return { projection: "perspective", eyeMetres, yaw, pitch, fov, width, height,
      ...(farMetres===STUDIO_FAR_M ? {} : {farMetres}) };
  }
  return validateCameraMetres(v);
}

/** Cast the selection camera's rays (ortho or perspective) over a pixel rect. */
export function pickWithSelectionCamera(
  world: World,
  cameraRaw: unknown,
  pixelRect?: [number, number, number, number],
  options: Parameters<typeof pickRegion>[3] = {},
): VoxelPick[] {
  const camera = validateSelectionCameraMetres(cameraRaw);
  const mpu = world.metersPerUnit ?? 1;
  if (camera.projection === "perspective") {
    const pcam: PerspectivePickCamera = {
      eye: [camera.eyeMetres[0] / mpu, camera.eyeMetres[1] / mpu, camera.eyeMetres[2] / mpu],
      yaw: camera.yaw,
      pitch: camera.pitch,
      fov: camera.fov,
      near: 0.03 / mpu,
      far: (camera.farMetres ?? STUDIO_FAR_M) / mpu,
      width: camera.width,
      height: camera.height,
    };
    return pickPerspective(world, pcam, pixelRect, options);
  }
  if (camera.clipMetres) {
    const lo = Math.max(camera.clipMetres[0] / mpu, options.zRange?.[0] ?? -Infinity);
    const hi = Math.min(camera.clipMetres[1] / mpu, options.zRange?.[1] ?? Infinity);
    if (lo >= hi) return [];
    options = { ...options, zRange: [lo, hi] };
  }
  return pickRegion(world, cameraMetresToWorld(camera, mpu), pixelRect, options);
}

export function cameraMetresToWorld(camera: PickCameraMetres, mpu: number): PickCamera {
  return {
    yaw: camera.yaw,
    elevation: camera.elevation,
    target: [camera.centerMetres[0] / mpu, camera.centerMetres[1] / mpu, camera.centerMetres[2] / mpu],
    scale: camera.scalePxPerM * mpu,
    width: camera.width,
    height: camera.height,
  };
}

function unionAABBs(boxes: AABB[]): AABB | undefined {
  if (boxes.length === 0) return undefined;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      if (b.min[i] < min[i]) min[i] = b.min[i];
      if (b.max[i] > max[i]) max[i] = b.max[i];
    }
  }
  return { min, max };
}

export function hitsFromPicks(picks: VoxelPick[]): SelectionHit[] {
  const map = new Map<string, { objectId: string; count: number; min: [number, number, number]; max: [number, number, number] }>();
  for (const pick of picks) {
    let entry = map.get(pick.instanceId);
    if (!entry) {
      entry = {
        objectId: pick.objectId,
        count: 0,
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      map.set(pick.instanceId, entry);
    }
    entry.count += 1;
    for (let i = 0; i < 3; i++) {
      if (pick.local[i] < entry.min[i]) entry.min[i] = pick.local[i];
      if (pick.local[i] > entry.max[i]) entry.max[i] = pick.local[i];
    }
  }
  return [...map.entries()]
    .map(([instanceId, e]) => ({
      instanceId,
      objectId: e.objectId,
      voxelCount: e.count,
      localBounds: { min: e.min, max: e.max },
    }))
    .sort((a, b) => a.instanceId.localeCompare(b.instanceId));
}

export function picksBoundsMetres(picks: VoxelPick[], world: World): AABB | undefined {
  if (picks.length === 0) return undefined;
  const mpu = world.metersPerUnit ?? 1;
  const halfByInstance = new Map<string, number>();
  for (const inst of world.instances) {
    const obj = world.objects[inst.objectId];
    if (obj) halfByInstance.set(inst.id, (instanceScale(obj, world) * mpu) / 2);
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const pick of picks) {
    const half = halfByInstance.get(pick.instanceId) ?? mpu / 2;
    for (let i = 0; i < 3; i++) {
      const c = pick.world[i] * mpu;
      if (c - half < min[i]) min[i] = c - half;
      if (c + half > max[i]) max[i] = c + half;
    }
  }
  return { min, max };
}

function fmt(n: number, digits = 3): string {
  return String(Number(n.toFixed(digits)));
}

function boundsText(b: AABB): string {
  return `x ${fmt(b.min[0])}..${fmt(b.max[0])} m, y ${fmt(b.min[1])}..${fmt(b.max[1])} m, z ${fmt(b.min[2])}..${fmt(b.max[2])} m`;
}

function spanText(b: AABB): string {
  return `${fmt(b.max[0] - b.min[0], 2)}×${fmt(b.max[1] - b.min[1], 2)}×${fmt(b.max[2] - b.min[2], 2)} m`;
}

function withSnap(group: SelectionGroup, world: World, picks: VoxelPick[]): SelectionGroup {
  const snap = snapPartFromPicks(world, picks);
  if (!snap) return group;
  return {
    ...group,
    snappedParts: [snap],
    summary: `${group.summary} · semantic: ${describePartRef(snap)}`,
  };
}

/**
 * Resolve a raw selection seed against a world snapshot. Throws with a
 * user-facing message when the selection is empty or invalid.
 */
export function resolveSelection(world: World, seedInput: unknown, index: number, revision: number): SelectionGroup {
  if (!Number.isInteger(index) || index < 1) throw new Error("selection index must be a positive integer");
  if (!isRecord(seedInput)) throw new Error("selection must be an object with a kind");
  const kind = seedInput.kind;
  const labelInput = typeof seedInput.label === "string" && seedInput.label.trim() ? seedInput.label.trim().slice(0, 80) : undefined;
  const color = SELECTION_COLORS[(index - 1) % SELECTION_COLORS.length];
  const base = {
    id: `sel-${index}`,
    index,
    color,
    snappedParts: [] as SnappedPartRef[],
    revision,
    createdAt: new Date().toISOString(),
  };

  if (kind === "group") {
    const row = groupSummaries(world).find(r => r.id === seedInput.groupId);
    if (!row) throw new Error("Scene group missing from this view.");
    return {
      ...base, kind, label: labelInput ?? row.label,
      raw: { kind, groupId: row.id, ...(labelInput ? { label: labelInput } : {}) },
      summary: `${row.kind} · ${row.id} · ${row.count} placements${row.keepClear ? " · keep clear" : ""}`,
      boundsMetres: row.bounds,
    };
  }

  if (kind === "instances") {
    const instanceIds = stringList(seedInput.instanceIds, "instances selection");
    const placements = [];
    for (const id of instanceIds) {
      const inst = world.instances.find((i) => i.id === id);
      if (!inst) throw new Error(`selected instance "${id}" does not exist in the accepted world`);
      const obj = world.objects[inst.objectId];
      if (obj) placements.push({ id, bounds: instanceBoundsMetres(obj, inst, world) });
    }
    const boundsMetres = unionAABBs(placements.map(p => p.bounds));
    const raw: SelectionSeed = { kind: "instances", instanceIds, ...(labelInput ? { label: labelInput } : {}) };
    const defaultLabel = instanceIds.length === 1 ? instanceIds[0] : `${instanceIds[0]} +${instanceIds.length - 1}`;
    return {
      ...base,
      kind: "instances", placements,
      label: labelInput ?? defaultLabel.slice(0, 80),
      raw,
      summary: `Instances: ${instanceIds.join(", ")}`,
      ...(boundsMetres ? { boundsMetres } : {}),
    };
  }

  if (kind === "object") {
    const objectIds = stringList(seedInput.objectIds, "object selection");
    for (const id of objectIds) {
      if (!world.objects[id]) throw new Error(`selected object "${id}" does not exist in the accepted world`);
    }
    const raw: SelectionSeed = { kind: "object", objectIds, ...(labelInput ? { label: labelInput } : {}) };
    const placements = world.instances.filter(i => objectIds.includes(i.objectId)).map(i => ({
      id: i.id, bounds: instanceBoundsMetres(world.objects[i.objectId], i, world),
    }));
    const defaultLabel = objectIds.length === 1 ? objectIds[0] : `${objectIds[0]} +${objectIds.length - 1}`;
    return {
      ...base,
      kind: "object", placements,
      label: labelInput ?? defaultLabel.slice(0, 80),
      raw,
      summary: `Objects: ${objectIds.join(", ")}`,
    };
  }

  if (kind === "part") {
    const objectId = typeof seedInput.objectId === "string" ? seedInput.objectId.trim() : "";
    const partId = typeof seedInput.partId === "string" ? seedInput.partId.trim() : "";
    if (!objectId || !partId) throw new Error("part selection needs objectId and partId");
    const obj = world.objects[objectId];
    if (!obj) throw new Error(`object "${objectId}" does not exist in the accepted world`);
    const part = (obj.parts ?? []).find((p) => p.id === partId);
    if (!part) {
      const available = (obj.parts ?? []).map((p) => p.id).join(", ") || "none";
      throw new Error(`semantic part "${partId}" not found on object "${objectId}" (available: ${available})`);
    }
    const instanceId = typeof seedInput.instanceId === "string" && seedInput.instanceId.trim() ? seedInput.instanceId.trim() : undefined;
    if (instanceId && !world.instances.some((i) => i.id === instanceId)) {
      throw new Error(`instance "${instanceId}" does not exist in the world`);
    }
    const instances = world.instances.filter((i) => i.objectId === objectId && (!instanceId || i.id === instanceId));
    if (instanceId && instances.length === 0) {
      throw new Error(`instance "${instanceId}" is not a placement of object "${objectId}"`);
    }
    const boundsMetres = boxesWorldBoundsMetres(obj, part.boxes, instances, world);
    if (!boundsMetres) {
      throw new Error(`object "${objectId}" is not placed in the world, so part "${partId}" cannot be selected spatially`);
    }
    const ref = partRefFor(obj, part, instanceId);
    const raw: SelectionSeed = {
      kind: "part",
      objectId,
      partId,
      ...(instanceId ? { instanceId } : {}),
      ...(labelInput ? { label: labelInput } : {}),
    };
    const where = instanceId ? `${objectId} (instance ${instanceId})` : objectId;
    return {
      ...base,
      kind: "part",
      label: labelInput ?? (part.label || `${part.id}${instanceId ? ` @ ${instanceId}` : ""}`),
      raw,
      summary: `Part · ${part.kind}${part.label ? ` "${part.label}"` : ""} (${part.id}) on ${where} · ${spanText(boundsMetres)} (${boundsText(boundsMetres)})`,
      boundsMetres,
      snappedParts: [ref],
    };
  }

  if (kind === "pin") {
    const camera = validateSelectionCameraMetres(seedInput.camera);
    if (!Array.isArray(seedInput.pixel) || seedInput.pixel.length !== 2) throw new Error("pin.pixel must be [x, y] in image pixels");
    const px = Math.round(num(seedInput.pixel[0], "pin.pixel[0]"));
    const py = Math.round(num(seedInput.pixel[1], "pin.pixel[1]"));
    if (px < 0 || py < 0 || px >= camera.width || py >= camera.height) {
      throw new Error("pin pixel is outside the rendered image");
    }
    const mpu = world.metersPerUnit ?? 1;
    const picks = pickWithSelectionCamera(world, camera, [px, py, px, py], { step: 1 });
    if (picks.length === 0) throw new Error("No opaque voxel under that point — click on visible geometry.");
    const pick = picks[0];
    const boundsMetres = picksBoundsMetres(picks, world);
    const worldMetres: [number, number, number] = [
      pick.world[0] * mpu,
      pick.world[1] * mpu,
      pick.world[2] * mpu,
    ];
    const pin = {
      instanceId: pick.instanceId,
      objectId: pick.objectId,
      localVoxel: pick.local,
      worldMetres,
    };
    const raw: SelectionSeed = {
      kind: "pin",
      camera,
      pixel: [px, py],
      ...(labelInput ? { label: labelInput } : {}),
    };
    const group: SelectionGroup = {
      ...base,
      kind: "pin",
      label: labelInput ?? `pin ${index}`,
      raw,
      summary: `Pin · ${pick.objectId} (${pick.instanceId}) · local voxel [${pick.local.join(", ")}] at (${fmt(worldMetres[0])}, ${fmt(worldMetres[1])}, ${fmt(worldMetres[2])}) m`,
      ...(boundsMetres ? { boundsMetres } : {}),
      hits: [{ instanceId: pick.instanceId, objectId: pick.objectId, voxelCount: 1, localBounds: { min: [...pick.local] as [number, number, number], max: [...pick.local] as [number, number, number] } }],
      pin,
    };
    return withSnap(group, world, picks);
  }

  if (kind === "area") {
    const camera = validateSelectionCameraMetres(seedInput.camera);
    if (!Array.isArray(seedInput.rect) || seedInput.rect.length !== 4) {
      throw new Error("area.rect must be [x0, y0, x1, y1] in image pixels");
    }
    const rx0 = Math.round(num(seedInput.rect[0], "area.rect[0]"));
    const ry0 = Math.round(num(seedInput.rect[1], "area.rect[1]"));
    const rx1 = Math.round(num(seedInput.rect[2], "area.rect[2]"));
    const ry1 = Math.round(num(seedInput.rect[3], "area.rect[3]"));
    const x0 = Math.max(0, Math.min(rx0, rx1));
    const y0 = Math.max(0, Math.min(ry0, ry1));
    const x1 = Math.min(camera.width - 1, Math.max(rx0, rx1));
    const y1 = Math.min(camera.height - 1, Math.max(ry0, ry1));
    if (x1 - x0 < 2 || y1 - y0 < 2) throw new Error("Area selection is too small — drag a larger rectangle.");
    let zRange: [number, number] | undefined;
    if (seedInput.zRange !== undefined) {
      if (!Array.isArray(seedInput.zRange) || seedInput.zRange.length !== 2) {
        throw new Error("area.zRange must be [z0, z1] metres");
      }
      const z0 = num(seedInput.zRange[0], "area.zRange[0]");
      const z1 = num(seedInput.zRange[1], "area.zRange[1]");
      if (z0 >= z1) throw new Error("area.zRange is empty");
      zRange = [z0, z1];
    }
    const mpu = world.metersPerUnit ?? 1;
    const picks = pickWithSelectionCamera(world, camera, [x0, y0, x1, y1], {
      ...(zRange ? { zRange: [zRange[0] / mpu, zRange[1] / mpu] as [number, number] } : {}),
      maxSamples: 25000,
    });
    if (picks.length === 0) {
      throw new Error("No opaque voxels inside the selected area — drag over visible geometry.");
    }
    const hits = hitsFromPicks(picks);
    const boundsMetres = picksBoundsMetres(picks, world)!;
    const raw: SelectionSeed = {
      kind: "area",
      camera,
      rect: [x0, y0, x1, y1],
      ...(zRange ? { zRange } : {}),
      ...(labelInput ? { label: labelInput } : {}),
    };
    const group: SelectionGroup = {
      ...base,
      kind: "area",
      label: labelInput ?? `area ${index}`,
      raw,
      summary: `Area · ${spanText(boundsMetres)} · ${picks.length} visible voxel${picks.length === 1 ? "" : "s"} in ${hits.length} instance${hits.length === 1 ? "" : "s"} (${boundsText(boundsMetres)})`,
      boundsMetres,
      hits,
    };
    return withSnap(group, world, picks);
  }

  throw new Error('selection kind must be "group", "instances", "object", "part", "pin" or "area"');
}

/** Recompute the exact visible voxels a pin/area selection refers to against a world. */
export function picksForSelection(world: World, group: SelectionGroup): VoxelPick[] {
  const raw = group.raw;
  if (raw.kind !== "pin" && raw.kind !== "area") return [];
  const mpu = world.metersPerUnit ?? 1;
  if (raw.kind === "pin") {
    return pickWithSelectionCamera(world, raw.camera, [raw.pixel[0], raw.pixel[1], raw.pixel[0], raw.pixel[1]], { step: 1 });
  }
  const zRange = raw.zRange ? ([raw.zRange[0] / mpu, raw.zRange[1] / mpu] as [number, number]) : undefined;
  return pickWithSelectionCamera(world, raw.camera, raw.rect, { ...(zRange ? { zRange } : {}), maxSamples: 25000 });
}

export function findSelection(groups: SelectionGroup[], key: string): SelectionGroup | undefined {
  const k = key.trim().toLowerCase();
  if (!k) return undefined;
  return groups.find(
    (g) =>
      g.id.toLowerCase() === k ||
      g.label.toLowerCase() === k ||
      String(g.index) === k ||
      `#${g.index}` === k ||
      g.id.toLowerCase() === `sel-${k}`,
  );
}

export function describeSelectionForContext(group: SelectionGroup): string {
  const parts: string[] = [`- ${group.id} · label "${group.label}" · ${group.kind}`];
  if (group.view === "proposal") {
    parts.push(`selected in the proposed After view${group.proposalId ? ` of proposal ${group.proposalId}` : ""} (geometry as it would be after accepting that proposal)`);
  }
  if (group.raw.kind === "group") parts.push(`${group.summary} · query_scene groupId="${group.raw.groupId}"`);
  if (group.boundsMetres) parts.push(`bounds: ${boundsText(group.boundsMetres)}`);
  if (group.kind === "instances" && group.raw.kind === "instances") {
    parts.push(`instances: ${group.raw.instanceIds.map((id) => `"${id}"`).join(", ")}`);
  } else if (group.kind === "object" && group.raw.kind === "object") {
    parts.push(`objects: ${group.raw.objectIds.map((id) => `"${id}"`).join(", ")}`);
  } else if (group.kind === "pin" && group.pin) {
    parts.push(
      `point: (${fmt(group.pin.worldMetres[0])}, ${fmt(group.pin.worldMetres[1])}, ${fmt(group.pin.worldMetres[2])}) m on instance "${group.pin.instanceId}" (object "${group.pin.objectId}"), local voxel [${group.pin.localVoxel.join(", ")}]`,
    );
  }
  if (group.snappedParts && group.snappedParts.length > 0) {
    parts.push(`semantic: ${group.snappedParts.map(describePartRef).join(", ")}`);
  }
  if (group.hits && group.hits.length > 0 && group.kind !== "pin" && group.kind !== "part") {
    const total = group.hits.reduce((n, h) => n + h.voxelCount, 0);
    parts.push(`visible voxels: ${total}`);
    for (const h of group.hits) {
      const lb = h.localBounds;
      parts.push(
        `  · instance "${h.instanceId}" (object "${h.objectId}"): ${h.voxelCount} voxels, local bounds [${lb.min[0]}..${lb.max[0]}, ${lb.min[1]}..${lb.max[1]}, ${lb.min[2]}..${lb.max[2]}]`,
      );
    }
  }
  return parts.join(" · ");
}

/** Bounds to frame the camera on when focusing a selection. */
export function selectionFocusBoundsMetres(world: World, group: SelectionGroup): AABB {
  if (group.boundsMetres) return group.boundsMetres;
  if (group.kind === "object" && group.raw.kind === "object") {
    const boxes: AABB[] = [];
    for (const inst of world.instances) {
      if (!group.raw.objectIds.includes(inst.objectId)) continue;
      const obj = world.objects[inst.objectId];
      if (obj) boxes.push(instanceBoundsMetres(obj, inst, world));
    }
    const u = unionAABBs(boxes);
    if (u) return u;
    for (const id of group.raw.objectIds) {
      const obj = world.objects[id];
      if (obj) {
        return {
          min: [0, 0, 0],
          max: [obj.w / obj.density, obj.d / obj.density, obj.h / obj.density],
        };
      }
    }
  }
  return { min: [-1, -1, -1], max: [1, 1, 1] };
}
