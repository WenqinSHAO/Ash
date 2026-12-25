// Cottage — stone plinth, timber-framed plaster walls, terracotta gable roof,
// chimney, glazed windows (recessed), panelled door and a front landing.
const s = stack({ w: 28, d: 24, h: 30 });

function pick(palette, t) {
  const k = Math.max(0, Math.min(1, t));
  return palette[Math.round(k * (palette.length - 1))];
}

const plaster = ["#bfa87e", "#cbb58c", "#d7c29b", "#e2d0ab", "#ecdcba"];
const timber = ["#35200f", "#452a14", "#56361a", "#674222", "#7a502b"];
const stonePal = ["#474b4f", "#585c60", "#6a6e72", "#7d8185", "#919599"];
const roofPal = ["#3d1815", "#55221d", "#6d2c25", "#87392e", "#a24738", "#bd5845"];
const glassPal = ["#4f8599", "#6ca5b9", "#8dc1d2", "#b9e0eb", "#dcf3f8"];
const doorPal = ["#3e2412", "#4d2e17", "#5d391d", "#6d4424", "#7d512d"];
const floorPal = ["#4a3220", "#5e4129", "#725033", "#83603d", "#946f49"];
const brickPal = ["#5c372d", "#6e4336", "#805141", "#93604c"];
const slatePal = ["#2f3237", "#3f4248", "#50545a"];

// --- foundation slab and interior floor: x 1..26, y 2..21, z 0..2 --------
for (let z = 0; z <= 2; z++) {
  for (let y = 2; y <= 21; y++) {
    for (let x = 1; x <= 26; x++) {
      const n = noise2D(x * 0.6 + z * 7, y * 0.6, SEED + 1);
      const mortar = (z === 1 && (x + (y % 2) * 2) % 5 === 0) || (z === 0 && y % 3 === 0);
      let c;
      if (mortar) c = stonePal[0];
      else if (z === 2) c = pick(stonePal, 0.6 + 0.3 * (n - 0.5));
      else c = pick(stonePal, 0.25 + 0.35 * n + z * 0.08);
      s.set(x, y, z, c);
    }
  }
}
// wooden floor in the interior, flush with the top of the plinth (z=2)
for (let y = 5; y <= 18; y++) {
  for (let x = 4; x <= 23; x++) {
    const seam = y % 3 === 0;
    const n = noise2D(x * 0.5 + Math.floor(y / 3) * 3.1, y * 1.3, SEED + 2);
    s.set(x, y, 2, seam ? floorPal[0] : pick(floorPal, 0.35 + 0.5 * n));
  }
}

// --- walls: ring x 2..25, y 3..20, thickness 2, z 3..13 ------------------
const Z0 = 3;
const Z1 = 13;
function inWall(x, y) {
  if (x < 2 || x > 25 || y < 3 || y > 20) return false;
  return !(x >= 4 && x <= 23 && y >= 5 && y <= 18);
}
for (let z = Z0; z <= Z1; z++) {
  for (let y = 3; y <= 20; y++) {
    for (let x = 2; x <= 25; x++) {
      if (!inWall(x, y)) continue;
      const n = noise2D(x * 0.7 + z * 0.3, y * 0.7 + z * 0.5, SEED + 3);
      const t = 0.45 + 0.3 * (n - 0.5) + (z >= 10 ? 0.08 : 0);
      s.set(x, y, z, pick(plaster, t));
    }
  }
}

// timber beams: sill (z=3), top plate (z=13), corner posts, studs
function tm(x, y, z, lift) {
  const t = 0.38 + (lift || 0) + 0.22 * (noise2D(x * 0.9 + z * 0.4, y * 0.9, SEED + 4) - 0.5);
  s.set(x, y, z, pick(timber, t));
}
for (let y = 3; y <= 20; y++) {
  for (let x = 2; x <= 25; x++) {
    if (!inWall(x, y)) continue;
    tm(x, y, Z0, -0.05);
    tm(x, y, Z1, 0.05);
  }
}
for (let z = Z0 + 1; z < Z1; z++) {
  // corner posts
  for (const [x0, x1] of [[2, 3], [24, 25]]) {
    for (const [y0, y1] of [[3, 4], [19, 20]]) {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tm(x, y, z, 0.02);
    }
  }
  // east and west studs (one voxel wide)
  for (let x = 2; x <= 3; x++) tm(x, 12, z, 0.04);
  for (let x = 24; x <= 25; x++) tm(x, 12, z, 0.04);
}

// --- south facade openings ------------------------------------------------
function glassAt(x, y, z, accent) {
  const n = noise2D(x * 0.9 + z * 1.3, y * 0.9, SEED + 5);
  const t = 0.3 + 0.4 * n + (accent ? 0.3 : 0);
  s.set(x, y, z, pick(glassPal, t));
}

// window: opening on the south wall (x range, z range), inner+outer layer y=19,20
function southWindow(x0, x1, z0, z1, mullionX, mullionZ) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const glint = (x - x0 + (z - z0) * 2) % 5 === 1;
      glassAt(x, 19, z, glint);
      glassAt(x, 20, z, glint);
    }
  }
  // frame on the outer face
  for (let z = z0 - 1; z <= z1 + 1; z++) {
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      const onBorder = x === x0 - 1 || x === x1 + 1 || z === z0 - 1 || z === z1 + 1;
      if (onBorder) tm(x, 20, z, 0.1);
    }
  }
  // mullions
  for (let z = z0; z <= z1; z++) tm(mullionX, 20, z, 0.1);
  for (let x = x0; x <= x1; x++) tm(x, 20, mullionZ, 0.1);
  // sill
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    s.set(x, 21, z0 - 1, pick(floorPal, 0.85));
  }
}
southWindow(5, 7, 6, 9, 6, 8);
southWindow(18, 20, 6, 9, 19, 8);
// window boxes with flowers on the sills
for (let x = 5; x <= 7; x++) {
  s.set(x, 21, 4, pick(floorPal, 0.35));
  s.set(x, 21, 5, x === 6 ? "#5d9c4a" : pick(["#d65a5a", "#f2c85b", "#e88a3c"], (x * 0.37) % 1));
}

// door: opening x 11..14, z 3..8; recessed leaf at y=19
for (let z = 3; z <= 8; z++) {
  for (let x = 11; x <= 14; x++) {
    s.clear(x, 19, z);
    s.clear(x, 20, z);
  }
}
for (let z = 3; z <= 8; z++) {
  for (let x = 11; x <= 14; x++) {
    let t = 0.5 + (z >= 7 ? 0.12 : 0) + (noise2D(x * 1.1, z * 0.8, SEED + 6) - 0.5) * 0.15;
    // two leaves with a centre seam and raised panels
    let c = pick(doorPal, t);
    if (x === 12 || x === 13) {
      // leaf interior: panel borders dark, field lighter
      if (z === 4 || z === 5 || z === 7 || z === 6) {
        if (x === 12) c = pick(doorPal, z === 5 || z === 6 ? 0.35 : 0.78);
        else c = pick(doorPal, z === 5 || z === 6 ? 0.45 : 0.84);
      }
    }
    s.set(x, 19, z, c);
  }
}
s.set(13, 19, 5, "#e8c766"); // brass knob
// door frame: jambs and lintel on the outer face
for (let z = 3; z <= 8; z++) {
  tm(10, 20, z, 0.12);
  tm(15, 20, z, 0.12);
}
for (let x = 10; x <= 15; x++) tm(x, 20, 9, 0.12);

// --- east wall window -----------------------------------------------------
for (let z = 6; z <= 9; z++) {
  for (let y = 8; y <= 11; y++) {
    const glint = (y - 8 + (z - 6) * 2) % 5 === 1;
    glassAt(24, y, z, glint);
    glassAt(25, y, z, glint);
  }
}
for (let z = 5; z <= 10; z++) {
  for (let y = 7; y <= 12; y++) {
    const onBorder = y === 7 || y === 12 || z === 5 || z === 10;
    if (onBorder) tm(25, y, z, 0.1);
  }
}
for (let z = 6; z <= 9; z++) tm(25, 9, z, 0.1);
for (let y = 8; y <= 11; y++) tm(25, y, 8, 0.1);
for (let y = 7; y <= 12; y++) s.set(26, y, 5, pick(floorPal, 0.85));

// --- north and west windows (mostly for completeness) ---------------------
for (let z = 6; z <= 9; z++) {
  for (let x = 16; x <= 19; x++) {
    glassAt(x, 3, z, false);
    glassAt(x, 4, z, false);
  }
  for (let y = 8; y <= 11; y++) {
    glassAt(2, y, z, false);
    glassAt(3, y, z, false);
  }
}
for (let x = 15; x <= 20; x++) {
  tm(x, 3, 5, 0.1);
  tm(x, 3, 10, 0.1);
}
for (let y = 7; y <= 12; y++) {
  tm(2, y, 5, 0.1);
  tm(2, y, 10, 0.1);
}
for (let z = 6; z <= 9; z++) {
  tm(17, 3, z, 0.1);
  tm(2, 9, z, 0.1);
}

// --- front landing ---------------------------------------------------------
for (let z = 0; z <= 2; z++) {
  for (let y = 21; y <= 22; y++) {
    for (let x = 10; x <= 15; x++) {
      const n = noise2D(x * 0.6 + z * 5, y * 0.6, SEED + 7);
      const top = z === 2;
      s.set(x, y, z, top ? pick(stonePal, 0.6 + 0.3 * (n - 0.5)) : pick(stonePal, 0.28 + 0.35 * n));
    }
  }
}

// --- roof: two stair-stepped slopes, plaster gable ends, ridge cap ---------
function roofTile(x, y, t) {
  const bandIdx = Math.floor(t / 3);
  const seam = (x + (bandIdx % 2) * 2) % 4 === 0;
  const n = noise2D(x * 0.5 + t * 0.7, y * 0.8, SEED + 9);
  let rt = 0.58 + 0.3 * (n - 0.5) + (t % 3 === 0 ? -0.26 : 0.06) + (t === 10 ? 0.16 : 0);
  if (seam && t % 3 !== 0) rt -= 0.2;
  if (t === 0) rt = 0.06; // shaded eave
  return pick(roofPal, rt);
}
for (let z = 14; z <= 24; z++) {
  const t = z - 14;
  const y0 = 1 + t;
  const y1 = 22 - t;

  // plaster gable ends (inside the roof triangle)
  const ys = Math.max(3, y0 + 1);
  const ye = Math.min(20, y1 - 1);
  for (let y = ys; y <= ye; y++) {
    for (const x of [2,3,24,25]) {
      if (z === 15) {
        tm(x, y, z, 0.12); // tie beam
      } else {
        const n = noise2D(x * 0.9 + z * 0.5, y * 0.8, SEED + 8);
        s.set(x, y, z, pick(plaster, 0.45 + 0.25 * (n - 0.5)));
      }
    }
  }

  // roof surfaces: one voxel row per slope at this height
  for (let x = 0; x <= 27; x++) {
    s.set(x, y0, z, roofTile(x, y0, t));
    s.set(x, y1, z, roofTile(x, y1, t));
  }
}
// gable oculus on the east end, with a timber frame
for (let z = 17; z <= 18; z++) {
  for (let y = 11; y <= 12; y++) {
    glassAt(24, y, z, true);
    glassAt(25, y, z, true);
  }
}
for (let z = 16; z <= 19; z++) {
  for (let y = 10; y <= 13; y++) {
    if (y === 10 || y === 13 || z === 16 || z === 19) tm(25, y, z, 0.14);
  }
}
// ridge cap
for (let x = 0; x <= 27; x++) {
  for (let y = 11; y <= 12; y++) {
    s.set(x, y, 25, pick(roofPal, (x % 3 === 0 ? 0.12 : 0.3) + 0.15 * noise2D(x * 0.9, 2.2, SEED + 10)));
  }
}

// --- chimney ---------------------------------------------------------------
for (let z = 17; z <= 27; z++) {
  for (let y = 7; y <= 9; y++) {
    for (let x = 19; x <= 21; x++) {
      const n = noise2D(x * 1.3 + z * 0.7, y * 1.3, SEED + 11);
      const mortarRow = z % 2 === 0;
      const mortarCol = (x + ((z >> 1) % 2) * 2) % 3 === 0 && z % 2 === 1;
      const c = mortarRow || mortarCol ? brickPal[0] : pick(brickPal, 0.35 + 0.6 * n);
      s.set(x, y, z, c);
    }
  }
}
for (let z = 28; z <= 28; z++) {
  for (let y = 6; y <= 10; y++) {
    for (let x = 18; x <= 22; x++) {
      const inside = x >= 19 && x <= 21 && y >= 7 && y <= 9;
      if (inside) s.set(x, y, z, "#17151a");
      else s.set(x, y, z, pick(slatePal, 0.3 + 0.4 * noise2D(x * 0.8, y * 0.8 + z, SEED + 12)));
    }
  }
}

return s;
