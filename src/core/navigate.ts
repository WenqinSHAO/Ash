// Walkthrough navigation support: a compact occupancy grid sampled from the
// accepted world (metres), plus pure collision / floor / movement helpers used
// by tests and the browser walk mode.

import {
  localToWorldOffset,
  instanceAABB,
  instanceScale,
  unionAABB,
  worldToLocalPoint,
  type ObjectVersion,
  type World,
  type Yaw,
} from "./model.ts";

import type { NavGrid } from "./walk.ts";
export * from "./walk.ts";

export const DEFAULT_NAV_CELL_M = 0.05;
export const DEFAULT_NAV_PADDING_M = 0.5;
const MAX_NAV_CELLS = 8_000_000;

interface NavItem {
  object: ObjectVersion;
  origin: [number, number, number];
  yaw: Yaw;
  scaleWorld: number;
  aabb: { min: [number, number, number]; max: [number, number, number] };
}

function solidAtItems(items: NavItem[], mpu: number, xM: number, yM: number, zM: number): boolean {
  const wx = xM / mpu;
  const wy = yM / mpu;
  const wz = zM / mpu;
  for (const item of items) {
    const a = item.aabb;
    if (wx < a.min[0] || wx >= a.max[0] || wy < a.min[1] || wy >= a.max[1] || wz < a.min[2] || wz >= a.max[2]) continue;
    const obj = item.object;
    const s = item.scaleWorld;
    const rx = (wx - item.origin[0]) / s;
    const ry = (wy - item.origin[1]) / s;
    const rz = (wz - item.origin[2]) / s;
    const [lx, ly] = worldToLocalPoint(rx, ry, obj.w, obj.d, item.yaw);
    const cx = Math.floor(lx);
    const cy = Math.floor(ly);
    const cz = Math.floor(rz);
    if (cx < 0 || cy < 0 || cz < 0 || cx >= obj.w || cy >= obj.d || cz >= obj.h) continue;
    if (obj.voxels[cx + obj.w * (cy + obj.d * cz)] !== 0) return true;
  }
  return false;
}

/** True if the accepted world has opaque geometry at this point (metres). */
export function worldSolidAtMetres(world: World, xM: number, yM: number, zM: number): boolean {
  const mpu = world.metersPerUnit;
  if (mpu === undefined || !Number.isFinite(mpu) || mpu <= 0) {
    throw new Error("walkthrough requires a metric world (metersPerUnit)");
  }
  const items: NavItem[] = [];
  for (const inst of world.instances) {
    const object = world.objects[inst.objectId];
    if (!object) continue;
    const scaleWorld = instanceScale(object, world);
    items.push({
      object,
      origin: inst.origin,
      yaw: inst.yaw,
      scaleWorld,
      aabb: instanceAABB(object, inst, scaleWorld),
    });
  }
  return solidAtItems(items, mpu, xM, yM, zM);
}

/** Sample a navigation occupancy grid for the accepted world (metres). */
export function buildNavGrid(
  world: World,
  opts: { cellMetres?: number; paddingMetres?: number; center?: [number, number, number] } = {},
): NavGrid {
  const mpu = world.metersPerUnit;
  if (mpu === undefined || !Number.isFinite(mpu) || mpu <= 0) {
    throw new Error("walkthrough requires a metric world (metersPerUnit)");
  }
  if (world.instances.length === 0) throw new Error("world has no placed instances to walk in");
  const items: NavItem[] = [];
  for (const inst of world.instances) {
    const object = world.objects[inst.objectId];
    if (!object) continue;
    const scaleWorld = instanceScale(object, world);
    items.push({
      object,
      origin: inst.origin,
      yaw: inst.yaw,
      scaleWorld,
      aabb: instanceAABB(object, inst, scaleWorld),
    });
  }
  const boundsU = unionAABB(items.map((it) => it.aabb));
  if (!boundsU) throw new Error("world has no placed instances to walk in");
  const cell = opts.cellMetres ?? DEFAULT_NAV_CELL_M;
  if (!Number.isFinite(cell) || cell < 0.01 || cell > 0.5) throw new Error("nav cell size must be between 0.01 and 0.5 m");
  const pad = opts.paddingMetres ?? DEFAULT_NAV_PADDING_M;
  const minM: [number, number, number] = [
    boundsU.min[0] * mpu,
    boundsU.min[1] * mpu,
    boundsU.min[2] * mpu,
  ];
  const maxM: [number, number, number] = [
    boundsU.max[0] * mpu,
    boundsU.max[1] * mpu,
    boundsU.max[2] * mpu,
  ];
  const minAligned: [number, number, number] = [
    Math.floor((minM[0] - pad) / cell) * cell,
    Math.floor((minM[1] - pad) / cell) * cell,
    Math.floor((minM[2] - pad) / cell) * cell,
  ];
  const maxAligned: [number, number, number] = [
    Math.ceil((maxM[0] + pad) / cell) * cell,
    Math.ceil((maxM[1] + pad) / cell) * cell,
    Math.ceil((maxM[2] + pad) / cell) * cell,
  ];
  if (opts.center) {
    // Limit both horizontal area and height, even for tall, sparse worlds.
    const half = Math.min(4, 90 * cell);
    const vertical = Math.min(6, 120 * cell);
    for (let i = 0; i < 3; i++) {
      const radius = i === 2 ? vertical : half;
      const mid = Math.round(opts.center[i] / cell);
      const cells = Math.ceil(radius / cell);
      minAligned[i] = (mid - cells) * cell;
      maxAligned[i] = (mid + cells) * cell;
    }
  }
  const dims: [number, number, number] = [
    Math.max(1, Math.round((maxAligned[0] - minAligned[0]) / cell)),
    Math.max(1, Math.round((maxAligned[1] - minAligned[1]) / cell)),
    Math.max(1, Math.round((maxAligned[2] - minAligned[2]) / cell)),
  ];
  const total = dims[0] * dims[1] * dims[2];
  if (total > MAX_NAV_CELLS) {
    throw new Error(
      `scene is too large for walkthrough navigation at ${cell} m grid (${dims.join("×")} cells); try a coarser grid`,
    );
  }
  const bits = new Uint8Array((total + 7) >> 3);
  // Rasterize occupied voxels into all overlapping cells. Sampling only
  // cell centres loses thin floors, partitions and high-density objects.
  const [nx, ny, nz] = dims;
  for (const item of items) {
    if (item.aabb.min.some((v, i) => v * mpu >= maxAligned[i] || item.aabb.max[i] * mpu <= minAligned[i])) continue;
    const o = item.object;
    const scale = item.scaleWorld * mpu;
    const origin = item.origin.map((v, i) => (v * mpu - minAligned[i]) / cell);
    const stride = scale / cell;
    // Clip iteration to the window in unrotated voxel coordinates.
    const toLocal = (corner: number[]) => worldToLocalPoint(
      (corner[0] - item.origin[0] * mpu) / scale,
      (corner[1] - item.origin[1] * mpu) / scale, o.w, o.d, item.yaw);
    const a = toLocal(minAligned), b = toLocal(maxAligned);
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0])));
    const x1 = Math.min(o.w, Math.ceil(Math.max(a[0], b[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1])));
    const y1 = Math.min(o.d, Math.ceil(Math.max(a[1], b[1])));
    const z0 = Math.max(0, Math.floor(-origin[2] / stride));
    const z1 = Math.min(o.h, Math.ceil((nz - origin[2]) / stride));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const [rx, ry] = localToWorldOffset(x + 0.5, y + 0.5, o.w, o.d, item.yaw);
      const left = Math.max(0, Math.floor(origin[0] + (rx - 0.5) * stride + 1e-8));
      const right = Math.min(nx, Math.ceil(origin[0] + (rx + 0.5) * stride - 1e-8));
      const top = Math.max(0, Math.floor(origin[1] + (ry - 0.5) * stride + 1e-8));
      const bottom = Math.min(ny, Math.ceil(origin[1] + (ry + 0.5) * stride - 1e-8));
      for (let z = z0; z < z1; z++) {
        if (!o.voxels[x + o.w * (y + o.d * z)]) continue;
        const low = Math.max(0, Math.floor(origin[2] + z * stride + 1e-8));
        const high = Math.min(nz, Math.ceil(origin[2] + (z + 1) * stride - 1e-8));
        for (let iz = low; iz < high; iz++) for (let iy = top; iy < bottom; iy++) {
          const row = nx * (iy + ny * iz);
          for (let ix = left; ix < right; ix++) {
            const idx = row + ix;
            bits[idx >> 3] |= 1 << (idx & 7);
          }
        }
      }
    }
  }
  return { cellMetres: cell, min: minAligned, dims, bits, ...(opts.center ? { local: true } : {}) };
}
