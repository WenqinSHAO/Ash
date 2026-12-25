// Walkthrough navigation support: a compact occupancy grid sampled from the
// accepted world (metres), plus pure collision / floor / movement helpers used
// by tests and mirrored by the browser walk mode.

import {
  instanceAABB,
  instanceScale,
  unionAABB,
  worldToLocalPoint,
  type ObjectVersion,
  type World,
  type Yaw,
} from "./model.ts";

export interface WalkPreset {
  id: "adult" | "child" | "cat" | "lie";
  label: string;
  eyeHeightM: number;
  radiusM: number;
  heightM: number;
}

export const WALK_PRESETS: readonly WalkPreset[] = [
  { id: "adult", label: "Adult", eyeHeightM: 1.65, radiusM: 0.16, heightM: 1.75 },
  { id: "child", label: "Child", eyeHeightM: 1.1, radiusM: 0.14, heightM: 1.2 },
  { id: "cat", label: "Cat", eyeHeightM: 0.28, radiusM: 0.1, heightM: 0.38 },
  { id: "lie", label: "Lie down", eyeHeightM: 0.22, radiusM: 0.18, heightM: 0.32 },
];

export const WALK_STEP_HEIGHT_M = 0.25;
export const WALK_SPEED_MPS = 2.2;
export const WALK_FLY_SPEED_MPS = 1.8;
export const DEFAULT_NAV_CELL_M = 0.05;
export const DEFAULT_NAV_PADDING_M = 0.5;
const MAX_NAV_CELLS = 8_000_000;

export interface NavGrid {
  cellMetres: number;
  /** Minimum corner in metres (aligned to cellMetres). */
  min: [number, number, number];
  dims: [number, number, number];
  /** Packed occupancy bitset, index = ix + nx * (iy + ny * iz). */
  bits: Uint8Array;
}

interface NavItem {
  object: ObjectVersion;
  origin: [number, number, number];
  yaw: Yaw;
  scaleWorld: number;
  aabb: { min: [number, number, number]; max: [number, number, number] };
}

function navIndex(grid: Pick<NavGrid, "dims">, ix: number, iy: number, iz: number): number {
  return ix + grid.dims[0] * (iy + grid.dims[1] * iz);
}

export function navCellSolid(grid: NavGrid, ix: number, iy: number, iz: number): boolean {
  const [nx, ny, nz] = grid.dims;
  if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return false;
  const idx = navIndex(grid, ix, iy, iz);
  return ((grid.bits[idx >> 3] >> (idx & 7)) & 1) === 1;
}

export function navSolidAt(grid: NavGrid, x: number, y: number, z: number): boolean {
  const ix = Math.floor((x - grid.min[0]) / grid.cellMetres);
  const iy = Math.floor((y - grid.min[1]) / grid.cellMetres);
  const iz = Math.floor((z - grid.min[2]) / grid.cellMetres);
  return navCellSolid(grid, ix, iy, iz);
}

/** Highest solid surface top <= maxZ under (x, y), in metres; null if none. */
export function navFloorHeight(grid: NavGrid, x: number, y: number, maxZ: number): number | null {
  const ix = Math.floor((x - grid.min[0]) / grid.cellMetres);
  const iy = Math.floor((y - grid.min[1]) / grid.cellMetres);
  const [nx, ny, nz] = grid.dims;
  if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return null;
  let iz = Math.min(nz - 1, Math.floor((maxZ - grid.min[2]) / grid.cellMetres - 1e-9));
  for (; iz >= 0; iz--) {
    if (navCellSolid(grid, ix, iy, iz)) return grid.min[2] + (iz + 1) * grid.cellMetres;
  }
  return null;
}

/**
 * Exact circle-vs-occupied-cell collision for a vertical body cylinder.
 * Cells at or below footZ + stepHeight are ignored so small thresholds and
 * steppable blocks do not block the body (moveWalk raises the foot onto them).
 */
export function bodyCollides(
  grid: NavGrid,
  x: number,
  y: number,
  footZ: number,
  body: { radiusM: number; heightM: number },
  stepHeightM: number = WALK_STEP_HEIGHT_M,
): boolean {
  const cell = grid.cellMetres;
  const [nx, ny, nz] = grid.dims;
  const r = Math.max(0.02, body.radiusM);
  const r2 = r * r;
  const x0 = Math.floor((x - r - grid.min[0]) / cell);
  const x1 = Math.floor((x + r - grid.min[0]) / cell);
  const y0 = Math.floor((y - r - grid.min[1]) / cell);
  const y1 = Math.floor((y + r - grid.min[1]) / cell);
  const bottomZ = footZ + stepHeightM;
  const topZ = footZ + Math.max(0.05, body.heightM);
  if (topZ <= bottomZ) return false;
  const z0 = Math.floor((bottomZ - grid.min[2]) / cell);
  const z1 = Math.floor((topZ - 1e-6 - grid.min[2]) / cell);
  for (let iz = Math.max(0, z0); iz <= Math.min(nz - 1, z1); iz++) {
    for (let iy = Math.max(0, y0); iy <= Math.min(ny - 1, y1); iy++) {
      const cy0 = grid.min[1] + iy * cell;
      const cy1 = cy0 + cell;
      const dy = y < cy0 ? cy0 - y : y > cy1 ? y - cy1 : 0;
      if (dy * dy > r2) continue;
      for (let ix = Math.max(0, x0); ix <= Math.min(nx - 1, x1); ix++) {
        const cx0 = grid.min[0] + ix * cell;
        const cx1 = cx0 + cell;
        const dx = x < cx0 ? cx0 - x : x > cx1 ? x - cx1 : 0;
        if (dx * dx + dy * dy > r2) continue;
        if (navCellSolid(grid, ix, iy, iz)) return true;
      }
    }
  }
  return false;
}

export interface WalkBodyPosition {
  x: number;
  y: number;
  footZ: number;
}

/**
 * Try a horizontal walk step with floor following, wall collision and
 * axis sliding. Returns the resolved position and whether movement was blocked.
 */
export function moveWalk(
  grid: NavGrid,
  pos: WalkBodyPosition,
  dx: number,
  dy: number,
  body: { radiusM: number; heightM: number; stepHeightM?: number },
): WalkBodyPosition & { blocked: boolean; moved: boolean } {
  const stepHeight = body.stepHeightM ?? WALK_STEP_HEIGHT_M;
  const tryMove = (nx: number, ny: number): WalkBodyPosition | null => {
    const floor = navFloorHeight(grid, nx, ny, pos.footZ + stepHeight);
    if (floor === null) return null;
    if (floor > pos.footZ + stepHeight + 1e-6) return null;
    if (floor < pos.footZ - 0.75) return null;
    if (bodyCollides(grid, nx, ny, floor, body)) return null;
    return { x: nx, y: ny, footZ: floor };
  };
  const full = tryMove(pos.x + dx, pos.y + dy);
  if (full) return { ...full, blocked: false, moved: Math.hypot(dx, dy) > 1e-9 };
  if (dx !== 0 && dy !== 0) {
    const xOnly = tryMove(pos.x + dx, pos.y);
    if (xOnly) return { ...xOnly, blocked: true, moved: true };
    const yOnly = tryMove(pos.x, pos.y + dy);
    if (yOnly) return { ...yOnly, blocked: true, moved: true };
  }
  return { x: pos.x, y: pos.y, footZ: pos.footZ, blocked: true, moved: false };
}

/** Lowest solid surface top in the grid (usually the ground floor), metres. */
export function navGroundHeight(grid: NavGrid): number | null {
  const [nx, ny, nz] = grid.dims;
  let lowest: number | null = null;
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        if (!navCellSolid(grid, ix, iy, iz)) continue;
        const top = grid.min[2] + (iz + 1) * grid.cellMetres;
        if (lowest === null || top < lowest) lowest = top;
        break;
      }
    }
  }
  return lowest;
}

/**
 * Find a collision-free floor start near the preferred (x, y) position.
 * Prefers a surface near the scene's ground level (instead of standing on a
 * table or bed) and falls back to any collision-free floor if needed.
 */
export function findWalkStart(
  grid: NavGrid,
  prefer: { x: number; y: number },
  body: { radiusM: number; heightM: number; eyeHeightM: number },
): (WalkBodyPosition & { eyeZ: number }) | null {
  const [nx, ny] = grid.dims;
  const cell = grid.cellMetres;
  const cx = Math.min(nx - 1, Math.max(0, Math.floor((prefer.x - grid.min[0]) / cell)));
  const cy = Math.min(ny - 1, Math.max(0, Math.floor((prefer.y - grid.min[1]) / cell)));
  const maxZ = grid.min[2] + grid.dims[2] * cell;
  const ground = navGroundHeight(grid);
  const search = (maxFloor: number | null, extraRadius: number): (WalkBodyPosition & { eyeZ: number }) | null => {
    const seen = new Set<number>();
    const probe = { radiusM: body.radiusM + extraRadius, heightM: body.heightM };
    const check = (ix: number, iy: number): (WalkBodyPosition & { eyeZ: number }) | null => {
      if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return null;
      const key = ix + nx * iy;
      if (seen.has(key)) return null;
      seen.add(key);
      const x = grid.min[0] + (ix + 0.5) * cell;
      const y = grid.min[1] + (iy + 0.5) * cell;
      const floor = navFloorHeight(grid, x, y, maxZ);
      if (floor === null) return null;
      if (maxFloor !== null && floor > maxFloor) return null;
      if (bodyCollides(grid, x, y, floor, probe)) return null;
      return { x, y, footZ: floor, eyeZ: floor + body.eyeHeightM };
    };
    const maxR = Math.max(nx, ny);
    for (let r = 0; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const found = check(cx + dx, cy + dy);
          if (found) return found;
        }
      }
    }
    return null;
  };
  // Prefer a comfortable spot with clearance and near the ground, then relax.
  const clearance = 0.15;
  if (ground !== null) {
    const nearGroundClear = search(ground + 0.35, clearance);
    if (nearGroundClear) return nearGroundClear;
  }
  const clear = search(null, clearance);
  if (clear) return clear;
  if (ground !== null) {
    const nearGround = search(ground + 0.35, 0);
    if (nearGround) return nearGround;
  }
  return search(null, 0);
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
  opts: { cellMetres?: number; paddingMetres?: number } = {},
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
  let idx = 0;
  for (let iz = 0; iz < dims[2]; iz++) {
    const z = minAligned[2] + (iz + 0.5) * cell;
    for (let iy = 0; iy < dims[1]; iy++) {
      const y = minAligned[1] + (iy + 0.5) * cell;
      for (let ix = 0; ix < dims[0]; ix++, idx++) {
        const x = minAligned[0] + (ix + 0.5) * cell;
        if (solidAtItems(items, mpu, x, y, z)) bits[idx >> 3] |= 1 << (idx & 7);
      }
    }
  }
  return { cellMetres: cell, min: minAligned, dims, bits };
}
