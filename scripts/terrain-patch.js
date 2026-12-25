// Terrain patch — a 64×64 meadow with a pond, a flattened building plateau,
// a footpath, boulders, shrubs, reeds and flowers, cut away to show strata.
const W = 64;
const D = 64;
const s = stack({ w: W, d: D, h: 22 });

const grass = ["#2f652c", "#3a7434", "#46853c", "#539545", "#62a550", "#72b55c"];
const dirt = ["#4a3320", "#5b3f27", "#6d4c30", "#7e5a3b"];
const stone = ["#393d43", "#464b52", "#545a62", "#636a73", "#737b84"];
const sand = ["#b09a62", "#c2ab70", "#d4bd82", "#e0cc92"];
const water = ["#1f5378", "#28648d", "#3378a2", "#4590b7", "#66aac9", "#9dcee0"];
const bushPalette = ["#1c4523", "#285b2e", "#38783a", "#4a9346", "#62ab56"];
const rockPalette = ["#3f4449", "#555b61", "#6b7279", "#868d94"];

function pick(palette, t) {
  const k = Math.max(0, Math.min(1, t));
  return palette[Math.round(k * (palette.length - 1))];
}

const WATER_Z = 5; // top water voxel layer
const PLATEAU_TOP = 8; // top voxel z on the flattened yard (surface height 9)
const POND_X = 52;
const POND_Y = 14;
const POND_RX = 11;
const POND_RY = 8;

const groundTop = new Int16Array(W * D); // number of ground voxels in the column
const isWater = new Uint8Array(W * D);

// --- heightmap -------------------------------------------------------------
for (let y = 0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    const raw = fbm2D(x * 0.085 + 2.3, y * 0.085 + 4.1, { octaves: 4, gain: 0.55 });
    const n = Math.max(0.02, Math.min(0.98, 0.5 + (raw - 0.5) * 2.1));
    const fine = fbm2D(x * 0.3 + 40, y * 0.3 + 40, { octaves: 2 });
    let h = 6 + 12 * n + 1.6 * (fine - 0.5);

    // pond basin
    const pd = Math.hypot((x - POND_X) / POND_RX, (y - POND_Y) / POND_RY);
    const basin = Math.max(0, 1 - pd);
    h -= 12.5 * Math.pow(basin, 0.7);

    // flattened yard: a rounded rectangle, x 4..42, y 13..47
    const qx = Math.max(0, Math.abs(x - 23) - 19);
    const qy = Math.max(0, Math.abs(y - 30) - 17);
    const qd = Math.hypot(qx, qy);
    const mask = Math.max(0, Math.min(1, 1 - qd / 4));
    h = h * (1 - mask) + (PLATEAU_TOP + 1) * mask;

    const top = Math.max(1, Math.round(h));
    const idx = y * W + x;
    if (top <= WATER_Z) {
      groundTop[idx] = top;
      isWater[idx] = 1;
    } else {
      groundTop[idx] = top;
      isWater[idx] = 0;
    }
  }
}

// --- fill columns ----------------------------------------------------------
for (let y = 0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    const idx = y * W + x;
    const top = groundTop[idx];
    if (isWater[idx]) {
      for (let z = 0; z < top; z++) {
        const depth = top - 1 - z;
        let c;
        if (depth === 0) c = pick(sand, 0.35 + 0.3 * noise2D(x * 0.5, y * 0.5, SEED + 1));
        else if (depth <= 2) c = pick(dirt, 0.35 + 0.25 * noise2D(x * 0.6 + z, y * 0.6, SEED + 2));
        else c = pick(stone, 0.25 + 0.3 * noise2D(x * 0.4, z * 0.9 + y * 0.2, SEED + 3));
        s.set(x, y, z, c);
      }
      const shallow = top >= 4;
      for (let z = top; z <= WATER_Z; z++) {
        const depthT = (z - top) / Math.max(1, WATER_Z - top); // 0 bottom -> 1 surface
        let c;
        if (z === WATER_Z) {
          const ripple = noise2D(x * 0.7, y * 0.7, SEED + 11);
          c = pick(water, (shallow ? 0.74 : 0.58) + 0.12 * (ripple - 0.5));
        } else {
          c = pick(water, 0.12 + 0.42 * depthT);
        }
        s.set(x, y, z, c);
      }
    } else {
      for (let z = 0; z < top; z++) {
        const depth = top - 1 - z;
        let c;
        if (depth === 0) {
          if (top <= 7) {
            c = pick(sand, 0.38 + 0.3 * noise2D(x * 0.6, y * 0.6, SEED + 4));
          } else {
            const g =
              0.42 +
              0.3 * (noise2D(x * 0.35, y * 0.35, SEED + 5) - 0.5) +
              0.14 * noise2D(x * 1.7, y * 1.7, SEED + 6);
            c = pick(grass, g);
          }
        } else if (depth <= 2) {
          c = pick(dirt, 0.35 + 0.3 * noise2D(x * 0.5 + z, y * 0.5, SEED + 7));
        } else {
          const band = Math.floor((z + 1.5) / 2 + noise2D(x * 0.2, y * 0.2, SEED + 8));
          c = pick(stone, 0.22 + 0.16 * (band % 3) + 0.24 * noise2D(x * 0.6, z * 1.1 + y * 0.4, SEED + 9));
        }
        s.set(x, y, z, c);
      }
    }
  }
}

// --- helpers ---------------------------------------------------------------
function land(x, y) {
  return x >= 0 && y >= 0 && x < W && y < D && isWater[y * W + x] === 0;
}
function waterAt(x, y) {
  return x >= 0 && y >= 0 && x < W && y < D && isWater[y * W + x] === 1;
}
function topAt(x, y) {
  return groundTop[y * W + x]; // surface height; a voxel placed here sits on the ground
}

function blob(cx, cy, cz, rx, ry, rz, palette) {
  for (let z = Math.max(0, Math.floor(cz - rz)); z <= Math.ceil(cz + rz); z++) {
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.ceil(cx + rx); x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const nz = (z - cz) / rz;
        if (nx * nx + ny * ny + nz * nz > 1) continue;
        const lit =
          0.5 +
          0.24 * nx +
          0.2 * ny +
          0.28 * nz +
          0.14 * (noise2D(x * 1.4, y * 1.4 + z * 1.7, SEED + 21) - 0.5);
        s.set(x, y, z, pick(palette, lit));
      }
    }
  }
}

// footpath from the house door toward the bench
for (let t = 0; t <= 1; t += 0.02) {
  const cx = Math.round(24 + (18 - 24) * t + Math.sin(t * 6) * 0.6);
  const cy = Math.round(35 + (41 - 35) * t);
  for (let oy = 0; oy <= 1; oy++) {
    for (let ox = 0; ox <= 1; ox++) {
      const x = cx + ox;
      const y = cy + oy;
      if (!land(x, y)) continue;
      const g = noise2D(x * 0.9, y * 0.9, SEED + 33);
      s.set(x, y, topAt(x, y) - 1, pick(["#8a6a45", "#755636", "#9a7a52", "#6a4d31"], 0.3 + 0.5 * g));
    }
  }
}

// boulders
for (const [bx, by, rx, ry, rz] of [
  [52, 45, 2.6, 2.1, 2.2],
  [8, 50, 2.2, 2.4, 1.8],
  [57, 9, 2.0, 1.8, 1.6],
  [39, 32, 1.4, 1.2, 1.1],
]) {
  if (!land(bx, by)) continue;
  blob(bx, by, topAt(bx, by) + rz * 0.35, rx, ry, rz, rockPalette);
}

// shrubs
for (const [bx, by, rx, ry, rz] of [
  [38, 52, 3.0, 2.4, 2.2],
  [7, 36, 2.6, 2.8, 2.0],
  [51, 36, 2.8, 2.4, 2.1],
  [28, 10, 2.4, 2.6, 1.9],
  [58, 52, 2.2, 2.0, 1.8],
]) {
  if (!land(bx, by)) continue;
  blob(bx, by, topAt(bx, by) + rz * 0.45, rx, ry, rz, bushPalette);
}

// reeds around the pond edge
for (let a = 0; a < Math.PI * 2; a += 0.16) {
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  let edge = null;
  for (let r = 1; r <= 22; r += 0.35) {
    const x = Math.round(POND_X + cos * r * 1.15);
    const y = Math.round(POND_Y + sin * r * 0.95);
    if (land(x, y)) {
      // check an adjacent water cell
      let nearWater = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (waterAt(x + dx, y + dy)) nearWater = true;
      }
      if (nearWater) edge = [x, y];
      break;
    }
  }
  if (!edge) continue;
  const [ex, ey] = edge;
  const base = topAt(ex, ey);
  const hgt = 1 + Math.round(rng(SEED + 77).next() * 1.4);
  for (let i = 0; i < hgt; i++) {
    s.set(ex, ey, base + i, i === hgt - 1 ? "#8fae5c" : "#5d8f45");
  }
  if (rng(SEED + 91).chance(0.28)) s.set(ex, ey, base + hgt, "#6d4a2e");
}

// lily pads on the water surface
const lilies = rng(SEED + 55);
let pads = 0;
for (let attempt = 0; attempt < 120 && pads < 7; attempt++) {
  const x = lilies.int(44, 60);
  const y = lilies.int(8, 20);
  if (!waterAt(x, y) || groundTop[y * W + x] > 3) continue;
  if (s.get(x, y, WATER_Z + 1) !== null) continue;
  s.set(x, y, WATER_Z + 1, "#3f8a4a");
  if (lilies.chance(0.5)) s.set(x + 1, y, WATER_Z + 1, "#357a41");
  if (lilies.chance(0.35)) s.set(x, y, WATER_Z + 2, "#f2a7c3");
  pads++;
}

// flowers and tall grass on the meadow
const deco = rng(SEED + 101);
const petals = ["#f2e36b", "#ffffff", "#f28aa7", "#e85b5b", "#c58af2", "#f3b562"];
for (let i = 0; i < 70; i++) {
  const x = deco.int(2, W - 3);
  const y = deco.int(2, D - 3);
  if (!land(x, y) || groundTop[y * W + x] < 8) continue;
  const z = topAt(x, y);
  if (s.get(x, y, z) !== null) continue;
  if (deco.chance(0.68)) {
    s.set(x, y, z, deco.pick(petals));
  } else {
    s.set(x, y, z, "#2d5f2b");
  }
}

return s;
