// Shared by the browser and core tests. Keep this module free of Node dependencies.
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
export interface NavGrid {
  local?: boolean;
  cellMetres: number;
  /** Minimum corner in metres (aligned to cellMetres). */
  min: [number, number, number];
  dims: [number, number, number];
  /** Packed occupancy bitset, index = ix + nx * (iy + ny * iz). */
  bits: Uint8Array;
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
  let iz = Math.min(nz - 1, Math.floor((maxZ - grid.min[2]) / grid.cellMetres + 1e-8) - 1);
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
  const z0 = Math.floor((bottomZ - grid.min[2]) / cell + 1e-8);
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
    if (grid.local) {
      // Never walk off the edge of a loading collision window.
      for (const [axis, v] of [nx, ny].entries()) {
        const offset = v - grid.min[axis];
        if (offset < body.radiusM || offset + body.radiusM >= grid.dims[axis] * grid.cellMetres) return null;
      }
      if (floor + body.heightM >= grid.min[2] + grid.dims[2] * grid.cellMetres) return null;
    }
    if (bodyCollides(grid, nx, ny, floor, body, stepHeight)) return null;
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
  // Traverse packed layers bottom-up. A buried voxel is not a floor.
  const layer = nx * ny;
  for (let byte = 0; byte < grid.bits.length; byte++) {
    if (!grid.bits[byte]) continue;
    for (let bit = 0; bit < 8; bit++) {
      if (!(grid.bits[byte] & (1 << bit))) continue;
      const index = byte * 8 + bit;
      const above = index + layer;
      if (above < layer * nz && (grid.bits[above >> 3] & (1 << (above & 7)))) continue;
      return grid.min[2] + (Math.floor(index / layer) + 1) * grid.cellMetres;
    }
  }
  return null;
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

  const ground = navGroundHeight(grid);
  if (ground === null) return null;
  const search = (maxFloor: number | null, extraRadius: number): (WalkBodyPosition & { eyeZ: number }) | null => {
    const probe = { radiusM: body.radiusM + extraRadius, heightM: body.heightM };
    const check = (ix: number, iy: number): (WalkBodyPosition & { eyeZ: number }) | null => {
      if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return null;
      const x = grid.min[0] + (ix + 0.5) * cell;
      const y = grid.min[1] + (iy + 0.5) * cell;
      // A column can have many walkable surfaces. Start from the bottom
      // and only consider solid-to-air transitions with enough headroom.
      for (let z = 0; z < grid.dims[2]; z++) {
        const floor = grid.min[2] + (z + 1) * cell;
        if (maxFloor !== null && floor > maxFloor) break;
        if (!navCellSolid(grid, ix, iy, z) || navCellSolid(grid, ix, iy, z + 1)) continue;
        if (grid.local && floor + body.heightM > grid.min[2] + grid.dims[2] * cell) break;
        if (!bodyCollides(grid, x, y, floor, probe, 0)) return { x, y, footZ: floor, eyeZ: floor + body.eyeHeightM };
      }
      return null;
    };
    // Visit each ring's perimeter once, without scanning its interior.
    for (let r = 0; r < Math.max(nx, ny); r++) {
      for (let dx = -r; dx <= r; dx++) {
        const hit = check(cx + dx, cy - r) ?? (r ? check(cx + dx, cy + r) : null);
        if (hit) return hit;
      }
      for (let dy = 1 - r; dy < r; dy++) {
        const hit = check(cx - r, cy + dy) ?? check(cx + r, cy + dy);
        if (hit) return hit;
      }
    }
    return null;
  };
  // Prefer a comfortable spot with clearance and near the ground, then relax.
  const clearance = 0.15;
  return search(ground + 0.35, clearance) ?? search(null, clearance)
    ?? search(ground + 0.35, 0) ?? search(null, 0);
}
