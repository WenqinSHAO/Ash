// Semantic parts: named regions/volumes over an object version. Geometry is
// always exact (local voxel boxes); semantics never replace voxels.

import { instanceScale, localToWorldOffset, type AABB, type Instance, type ObjectVersion, type World } from "./model.ts";
import type { VoxelPick } from "./render.ts";

export type PartBox = [number, number, number, number, number, number];

export interface SemanticPart {
  id: string;
  kind: string;
  label?: string;
  parentId?: string;
  /** Inclusive local voxel boxes [x0,y0,z0,x1,y1,z1]. */
  boxes: PartBox[];
  source: "agent" | "script" | "user";
  createdAt?: string;
  runId?: string;
}

export interface SnappedPartRef {
  objectId: string;
  objectHash: string;
  partId: string;
  label?: string;
  kind?: string;
  /** Set when the part was resolved on one specific placement (instance). */
  instanceId?: string;
}

const PART_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const PART_KIND_RE = /^[a-z][a-z0-9_-]{0,31}$/;

export interface ValidatedPartInput {
  id: string;
  kind: string;
  label?: string;
  parentId?: string;
  boxes: PartBox[];
}

/** Validate agent-supplied part input against an object's voxel dimensions. */
export function validatePartInputs(input: unknown, w: number, d: number, h: number): ValidatedPartInput[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error("parts must be a non-empty array of { id, kind, boxes }");
  }
  if (input.length > 80) throw new Error("at most 80 parts per annotate_parts call");
  const out: ValidatedPartInput[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < input.length; i++) {
    const raw = input[i];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(`parts[${i}] must be an object`);
    const rec = raw as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    if (!PART_ID_RE.test(id)) {
      throw new Error(`parts[${i}].id must be a short slug (letters, digits, . _ : -; max 80 chars)`);
    }
    if (seen.has(id)) throw new Error(`duplicate part id "${id}"`);
    seen.add(id);
    const kind = typeof rec.kind === "string" ? rec.kind.trim() : "";
    if (!PART_KIND_RE.test(kind)) {
      throw new Error(`parts[${i}].kind must be a lowercase slug such as "door", "window", "wall", "room" (got ${JSON.stringify(rec.kind)})`);
    }
    let label: string | undefined;
    if (rec.label !== undefined && rec.label !== null) {
      if (typeof rec.label !== "string") throw new Error(`parts[${i}].label must be a string`);
      label = rec.label.trim().slice(0, 80) || undefined;
    }
    let parentId: string | undefined;
    if (rec.parentId !== undefined && rec.parentId !== null) {
      if (typeof rec.parentId !== "string" || !PART_ID_RE.test(rec.parentId.trim())) {
        throw new Error(`parts[${i}].parentId must be an existing part id`);
      }
      parentId = rec.parentId.trim();
      if (parentId === id) throw new Error(`parts[${i}].parentId cannot reference itself`);
    }
    if (!Array.isArray(rec.boxes) || rec.boxes.length === 0 || rec.boxes.length > 50) {
      throw new Error(`parts[${i}].boxes must be a non-empty array of 1..50 boxes [x0,y0,z0,x1,y1,z1] (inclusive local voxels)`);
    }
    const boxes: PartBox[] = [];
    for (let b = 0; b < rec.boxes.length; b++) {
      const box = rec.boxes[b];
      if (!Array.isArray(box) || box.length !== 6 || !box.every((n) => Number.isInteger(n))) {
        throw new Error(`parts[${i}].boxes[${b}] must be six integers [x0,y0,z0,x1,y1,z1]`);
      }
      const [x0, y0, z0, x1, y1, z1] = box as PartBox;
      if (x0 > x1 || y0 > y1 || z0 > z1) throw new Error(`parts[${i}].boxes[${b}] has min > max`);
      if (x0 < 0 || y0 < 0 || z0 < 0 || x1 >= w || y1 >= d || z1 >= h) {
        throw new Error(
          `parts[${i}].boxes[${b}] is outside the object's local voxel bounds x 0..${w - 1}, y 0..${d - 1}, z 0..${h - 1}`,
        );
      }
      boxes.push([x0, y0, z0, x1, y1, z1]);
    }
    out.push({ id, kind, ...(label ? { label } : {}), ...(parentId ? { parentId } : {}), boxes });
  }
  return out;
}

export function partVolume(part: Pick<SemanticPart, "boxes">): number {
  let sum = 0;
  for (const [x0, y0, z0, x1, y1, z1] of part.boxes) {
    sum += (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1);
  }
  return sum;
}

export function partContainsVoxel(part: Pick<SemanticPart, "boxes">, local: [number, number, number]): boolean {
  for (const [x0, y0, z0, x1, y1, z1] of part.boxes) {
    if (local[0] >= x0 && local[0] <= x1 && local[1] >= y0 && local[1] <= y1 && local[2] >= z0 && local[2] <= z1) {
      return true;
    }
  }
  return false;
}

export function partRefFor(object: Pick<ObjectVersion, "id" | "hash">, part: SemanticPart, instanceId?: string): SnappedPartRef {
  return {
    objectId: object.id,
    objectHash: object.hash,
    partId: part.id,
    ...(part.label ? { label: part.label } : {}),
    kind: part.kind,
    ...(instanceId ? { instanceId } : {}),
  };
}

export function describePartRef(ref: SnappedPartRef): string {
  const kind = ref.kind ?? "part";
  const where = ref.instanceId ? `${ref.objectId}/${ref.instanceId}` : ref.objectId;
  return `${kind}${ref.label ? ` "${ref.label}"` : ""} (${ref.partId}) on ${where}`;
}

/** World-space bounds (metres) of local voxel boxes across the given instances. */
export function boxesWorldBoundsMetres(
  object: Pick<ObjectVersion, "w" | "d" | "h" | "density">,
  boxes: PartBox[],
  instances: Array<Pick<Instance, "origin" | "yaw">>,
  world: Pick<World, "metersPerUnit">,
): AABB | undefined {
  if (boxes.length === 0 || instances.length === 0) return undefined;
  const mpu = world.metersPerUnit ?? 1;
  const scale = instanceScale({ density: object.density }, world);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const inst of instances) {
    for (const [x0, y0, z0, x1, y1, z1] of boxes) {
      for (const lx of [x0, x1 + 1]) {
        for (const ly of [y0, y1 + 1]) {
          const [rx, ry] = localToWorldOffset(lx, ly, object.w, object.d, inst.yaw);
          for (const lz of [z0, z1 + 1]) {
            const wx = (inst.origin[0] + rx * scale) * mpu;
            const wy = (inst.origin[1] + ry * scale) * mpu;
            const wz = (inst.origin[2] + lz * scale) * mpu;
            if (wx < min[0]) min[0] = wx;
            if (wx > max[0]) max[0] = wx;
            if (wy < min[1]) min[1] = wy;
            if (wy > max[1]) max[1] = wy;
            if (wz < min[2]) min[2] = wz;
            if (wz > max[2]) max[2] = wz;
          }
        }
      }
    }
  }
  if (!Number.isFinite(min[0])) return undefined;
  return { min, max };
}

/**
 * Choose the most specific semantic part supported by a set of visible voxel
 * picks: a part must contain at least 60% of the picks; ties prefer smaller
 * part volume (door over room), then part id.
 */
export function snapPartFromPicks(world: World, picks: VoxelPick[]): SnappedPartRef | null {
  if (picks.length === 0) return null;
  interface Candidate {
    ref: SnappedPartRef;
    hits: number;
    volume: number;
  }
  const map = new Map<string, Candidate>();
  for (const pick of picks) {
    const obj = world.objects[pick.objectId];
    if (!obj || !obj.parts || obj.parts.length === 0) continue;
    for (const part of obj.parts) {
      if (!partContainsVoxel(part, pick.local)) continue;
      const key = `${pick.instanceId}|${pick.objectId}|${obj.hash}|${part.id}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          ref: partRefFor({ id: pick.objectId, hash: obj.hash }, part, pick.instanceId),
          hits: 0,
          volume: partVolume(part),
        };
        map.set(key, entry);
      }
      entry.hits += 1;
    }
  }
  const total = picks.length;
  const candidates = [...map.values()].filter((c) => c.hits / total >= 0.6);
  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) => b.hits / total - a.hits / total || a.volume - b.volume || a.ref.partId.localeCompare(b.ref.partId),
  );
  return candidates[0].ref;
}
