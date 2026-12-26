// Scene data: immutable object versions, placed instances, and the integer
// world grid. Coordinates: +x east (right), +y south (front), +z up.

import type { SemanticPart } from "./semantic.ts";

export type Yaw = 0 | 90 | 180 | 270;
export const YAW_VALUES: readonly Yaw[] = [0, 90, 180, 270];

export interface ObjectStats {
  voxels: number;
  colors: number;
}

/** Default art-grid density in voxels per metre (5 cm voxels): interiors/furniture. */
export const DEFAULT_DENSITY = 20;

export interface ObjectVersion {
  id: string;
  name: string;
  /** Local voxel dimensions. Physical size is w/h/d ÷ density metres. */
  w: number;
  d: number;
  h: number;
  voxels: Uint32Array;
  /** Art-grid density in voxels per metre (default 20). Chosen per object. */
  density: number;
  /** Provenance: the script, seed and DSL version that built this object. */
  script: string;
  seed: number;
  dslVersion: string;
  stats: ObjectStats;
  hash: string;
  /** Semantic parts (agent annotations, later script-declared). Derived, not part of the content hash. */
  parts?: SemanticPart[];
}

export interface PaletteEntry {
  name: string;
  hex: string;
  note?: string;
}

export interface Instance {
  id: string;
  objectId: string;
  /** Min corner of the rotated footprint in world coordinates. */
  origin: [number, number, number];
  yaw: Yaw;
}

export interface World {
  groups?: import("./groups.ts").SceneGroup[];
  palette: PaletteEntry[];
  objects: Record<string, ObjectVersion>;
  instances: Instance[];
  /**
   * Physical metres per world coordinate unit for metric scenes (e.g. 0.001
   * for a millimetre world). Unset means a unitless playground world: one
   * world unit is one local voxel for every object.
   */
  metersPerUnit?: number;
}

export interface AABB {
  min: [number, number, number];
  max: [number, number, number];
}

export function computeStats(voxels: Uint32Array): ObjectStats {
  const colors = new Set<number>();
  let count = 0;
  for (let i = 0; i < voxels.length; i++) {
    const c = voxels[i];
    if (c !== 0) {
      count++;
      colors.add(c);
    }
  }
  return { voxels: count, colors: colors.size };
}

export function hashVoxels(w: number, d: number, h: number, voxels: Uint32Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const mix = (v: number): void => {
    h1 = Math.imul(h1 ^ v, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (v + 0x9e3779b9), 0x85ebca6b) >>> 0;
  };
  mix(w);
  mix(d);
  mix(h);
  mix(voxels.length);
  for (let i = 0; i < voxels.length; i++) mix(voxels[i]);
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

export function makeObjectVersion(input: {
  id?: string;
  name: string;
  w: number;
  d: number;
  h: number;
  voxels: Uint32Array;
  density?: number;
  script: string;
  seed: number;
  dslVersion: string;
}): ObjectVersion {
  const hash = hashVoxels(input.w, input.d, input.h, input.voxels);
  const stats = computeStats(input.voxels);
  if (stats.voxels === 0) throw new Error("object has no opaque voxels");
  const density = input.density ?? DEFAULT_DENSITY;
  if (!Number.isFinite(density) || density <= 0) {
    throw new Error(`object density must be > 0 voxels per metre (got ${String(input.density)})`);
  }
  return {
    id: input.id ?? input.name,
    name: input.name,
    w: input.w,
    d: input.d,
    h: input.h,
    voxels: input.voxels,
    density,
    script: input.script,
    seed: input.seed,
    dslVersion: input.dslVersion,
    stats,
    hash,
  };
}

// --- placement maths --------------------------------------------------------

export interface RotatedDims {
  rw: number;
  rd: number;
  h: number;
}

export function rotatedDims(object: Pick<ObjectVersion, "w" | "d" | "h">, yaw: Yaw): RotatedDims {
  if (yaw === 90 || yaw === 270) return { rw: object.d, rd: object.w, h: object.h };
  return { rw: object.w, rd: object.d, h: object.h };
}

/** Continuous forward transform of a local point (unrotated) into the rotated footprint. */
export function localToWorldOffset(x: number, y: number, w: number, d: number, yaw: Yaw): [number, number] {
  switch (yaw) {
    case 90:
      return [d - y, x];
    case 180:
      return [w - x, d - y];
    case 270:
      return [y, w - x];
    default:
      return [x, y];
  }
}

/** Inverse rotation of a direction vector from world space into local space. */
export function worldToLocalVector(dx: number, dy: number, yaw: Yaw): [number, number] {
  switch (yaw) {
    case 90:
      return [dy, -dx];
    case 180:
      return [-dx, -dy];
    case 270:
      return [-dy, dx];
    default:
      return [dx, dy];
  }
}

/** Inverse transform of a point given relative to the instance origin, into local space. */
export function worldToLocalPoint(
  rx: number,
  ry: number,
  w: number,
  d: number,
  yaw: Yaw,
): [number, number] {
  switch (yaw) {
    case 90:
      return [ry, d - rx];
    case 180:
      return [w - rx, d - ry];
    case 270:
      return [w - ry, rx];
    default:
      return [rx, ry];
  }
}

/**
 * World coordinate units per local voxel of an object in a world.
 * Unitless worlds (no metersPerUnit) use 1; metric worlds derive it from the
 * object's density: e.g. density 20 vox/m in a millimetre world (0.001) -> 50.
 */
export function instanceScale(
  object: Pick<ObjectVersion, "density">,
  world: Pick<World, "metersPerUnit">,
): number {
  if (!Number.isFinite(object.density) || object.density <= 0) {
    throw new Error(`object density must be > 0 voxels per metre (got ${String(object.density)})`);
  }
  if (world.metersPerUnit === undefined) return 1;
  if (!Number.isFinite(world.metersPerUnit) || world.metersPerUnit <= 0) {
    throw new Error(`world metersPerUnit must be > 0 (got ${String(world.metersPerUnit)})`);
  }
  return 1 / (object.density * world.metersPerUnit);
}

export function instanceAABB(object: ObjectVersion, instance: Instance, scale = 1): AABB {
  const { rw, rd, h } = rotatedDims(object, instance.yaw);
  const [ox, oy, oz] = instance.origin;
  return {
    min: [ox, oy, oz],
    max: [ox + rw * scale, oy + rd * scale, oz + h * scale],
  };
}

export function unionAABB(boxes: AABB[]): AABB | null {
  if (boxes.length === 0) return null;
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

// --- world helpers ----------------------------------------------------------

export interface WorldOptions {
  /** Physical metres per world coordinate unit (e.g. 0.001 for millimetres). */
  metersPerUnit?: number;
}

export function createWorld(opts: WorldOptions = {}): World {
  if (
    opts.metersPerUnit !== undefined &&
    (!Number.isFinite(opts.metersPerUnit) || opts.metersPerUnit <= 0)
  ) {
    throw new Error(`metersPerUnit must be > 0 (got ${String(opts.metersPerUnit)})`);
  }
  const world: World = { palette: [], objects: {}, instances: [] };
  if (opts.metersPerUnit !== undefined) world.metersPerUnit = opts.metersPerUnit;
  return world;
}

export function addObject(world: World, object: ObjectVersion): void {
  if (Object.prototype.hasOwnProperty.call(world.objects, object.id)) {
    throw new Error(`object "${object.id}" already exists in the world`);
  }
  world.objects[object.id] = object;
}

export interface PlaceSpec {
  id?: string;
  objectId: string;
  at: [number, number, number];
  yaw?: Yaw;
  anchor?: "origin" | "ground-center";
}

export function placeInstance(world: World, spec: PlaceSpec): Instance {
  const object = world.objects[spec.objectId];
  if (!object) throw new Error(`unknown object "${spec.objectId}"`);
  const yaw = spec.yaw ?? 0;
  if (!YAW_VALUES.includes(yaw)) throw new Error(`yaw must be one of 0, 90, 180, 270 (got ${String(spec.yaw)})`);
  const at = spec.at;
  if (
    !Array.isArray(at) ||
    at.length !== 3 ||
    !at.every((n) => Number.isInteger(n))
  ) {
    throw new Error(`at must be [x, y, z] integers (got ${JSON.stringify(spec.at)})`);
  }
  const anchor = spec.anchor ?? "origin";
  if (anchor !== "origin" && anchor !== "ground-center") {
    throw new Error(`anchor must be "origin" or "ground-center" (got ${String(anchor)})`);
  }
  const { rw, rd } = rotatedDims(object, yaw);
  const scale = instanceScale(object, world);
  const origin: [number, number, number] =
    anchor === "ground-center"
      ? [
          at[0] - Math.floor((rw * scale) / 2),
          at[1] - Math.floor((rd * scale) / 2),
          at[2],
        ]
      : [at[0], at[1], at[2]];

  let id = spec.id;
  if (id === undefined) {
    let n = world.instances.length + 1;
    while (world.instances.some((i) => i.id === `${spec.objectId}#${n}`)) n++;
    id = `${spec.objectId}#${n}`;
  } else if (world.instances.some((i) => i.id === id)) {
    throw new Error(`instance id "${id}" already exists`);
  }
  const instance: Instance = { id, objectId: spec.objectId, origin, yaw };
  world.instances.push(instance);
  return instance;
}

/** Height of the top opaque voxel surface in local (x, y), or null if the column is empty. */
export function topSurfaceZ(object: ObjectVersion, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x >= object.w || y >= object.d) return null;
  for (let z = object.h - 1; z >= 0; z--) {
    if (object.voxels[x + object.w * (y + object.d * z)] !== 0) return z + 1;
  }
  return null;
}
