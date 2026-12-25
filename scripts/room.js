// Room — an open-fronted diorama: plank floor, panelled walls, curtained
// window, bookshelf, fireplace with mantel clock, rug, table and chairs, and
// a potted plant in the corner.
const W = 44;
const D = 34;
const H = 21;
const s = stack({ w: W, d: D, h: H });

function pick(palette, t) {
  const k = Math.max(0, Math.min(1, t));
  return palette[Math.round(k * (palette.length - 1))];
}

const floorPal = ["#3f2a1a", "#54381f", "#684627", "#7c562f", "#916938", "#a67b44"];
const wainscot = ["#35231a", "#4a301c", "#5c3d23", "#6e4a2a", "#805733", "#916540"];
const railPal = ["#6b4a29", "#8a6438", "#a37c4d", "#b89060", "#c9a271"];
const paperPal = ["#31545b", "#3a626a", "#44717a", "#4f7f88"];
const paperMotif = "#7fa5a2";
const curtainPal = ["#752a31", "#8c363c", "#a54549", "#bd5a58", "#d0716a"];
const glassPal = ["#4f8599", "#6ca5b9", "#8dc1d2", "#b9e0eb", "#dcf3f8"];
const skyPal = ["#4f86a3", "#659ab6", "#7fb0c8", "#a2cbdb", "#cbe6ee", "#f2fbfd"];
const framePal = ["#3a2617", "#5a3d20", "#7a5429", "#a37c3f", "#c19a54", "#d9b768"];
const doorWood = ["#3d2514", "#4d3019", "#5e3b1e", "#704725", "#82532c"];
const brickPal = ["#573129", "#6b3e32", "#7f4b3c", "#935847", "#a96852"];
const brickDark = "#4a2a24";
const tableWood = ["#54371c", "#6b4624", "#83582c", "#9a6a37", "#b17c44", "#c69054"];
const chairWood = ["#3d2814", "#4f341b", "#624123", "#77512c", "#8c6035"];
const booksPal = ["#8a3b3b", "#3b5d8a", "#3f7a5a", "#8a6a2e", "#6d4a8a", "#a35a34", "#2f6a70", "#7a4a4a", "#5a6f3b"];
const redPal = ["#6d2a30", "#8a3340", "#a54550", "#c26a6a"];
const tealPal = ["#274a50", "#33646b", "#427d84", "#5c979c"];
const creamPal = ["#bfa878", "#d9c08a", "#e8d5a8"];
const potPal = ["#6f3a26", "#8a4a31", "#a35c3f", "#ba6f4f", "#cd8261"];
const leafPal = ["#173f27", "#1f4d2e", "#286038", "#347544", "#448b52", "#5aa361"];
const rockDark = ["#1c1618", "#261d1f", "#2e2528"];

// --- floor: z=0 base, z=1 planks -------------------------------------------
for (let y = 0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    const band = Math.floor(y / 4);
    const seamRow = y % 4 === 0;
    const joint = (x + band * 7) % 15 === 0;
    const n = noise2D(x * 0.25, band * 3.7, SEED + 1);
    const g = noise2D(x * 0.9, y * 0.9, SEED + 2);
    const t = 0.3 + 0.38 * n + 0.12 * (g - 0.5) + 0.07 * (y % 2);
    let c = pick(floorPal, t);
    if (seamRow || joint) c = floorPal[0];
    else if (band % 2 === 0) c = pick(floorPal, t + 0.08);
    s.set(x, y, 0, pick(floorPal, 0.1 + 0.1 * g));
    s.set(x, y, 1, c);
  }
}

// sun patch falling from the window toward the room (dithered)
for (let y = 4; y <= 14; y++) {
  const shear = Math.floor((y - 4) * 0.42);
  for (let x = 7 + shear; x <= 15 + shear; x++) {
    if (x < 0 || x >= W) continue;
    const edge = x === 7 + shear || x === 15 + shear || y === 4 || y === 14;
    const n = noise2D(x * 0.8, y * 0.8, SEED + 3);
    if (edge ? n > 0.35 : n > 0.18) {
      s.set(x, y, 1, pick(["#a9855a", "#b59063", "#c29c6c", "#cfa978"], 0.3 + 0.5 * n));
    }
  }
}

// --- walls: north y=0..1 and west x=0..1, z=2..20 --------------------------
function wallColor(x, y, z) {
  const along = y <= 1 ? x : y;
  if (z === 2) return wainscot[0];
  if (z >= 3 && z <= 9) {
    if (along % 6 === 0) return wainscot[1];
    if (z === 9) return wainscot[5];
    return pick(wainscot, 0.5 + 0.28 * (noise2D(along * 0.6, z * 1.4, SEED + 4) - 0.5));
  }
  if (z === 10) return pick(wainscot, 0.85);
  if (z === 11) return pick(railPal, 0.68);
  if (z >= 12 && z <= 19) {
    const stripe = along % 4;
    let c = pick(paperPal, 0.35 + (stripe < 2 ? 0.1 : 0) + 0.25 * (noise2D(along * 0.5, z * 1.1, SEED + 5) - 0.5));
    if ((along % 8 === 3 && z % 4 === 0) || (along % 8 === 7 && z % 4 === 2)) c = paperMotif;
    // subtle vertical seam between wall panels
    if (along % 11 === 0) c = pick(paperPal, 0.2);
    return c;
  }
  return pick(railPal, 0.85); // z === 20 crown
}
for (let z = 2; z <= 20; z++) {
  for (let y = 0; y < D; y++) {
    for (let x = 0; x < W; x++) {
      if (y <= 1 || x <= 1) s.set(x, y, z, wallColor(x, y, z));
    }
  }
}

// --- window on the back wall: x 7..15, z 12..18 ----------------------------
for (let z = 12; z <= 18; z++) {
  for (let x = 7; x <= 15; x++) {
    s.clear(x, 0, z);
    s.clear(x, 1, z);
    // recessed glass on the inner layer
    const n = noise2D(x * 0.55, z * 0.55, SEED + 12);
    let t = 0.32 + 0.26 * ((z - 12) / 6) + 0.3 * (n - 0.5);
    const cloud = noise2D(x * 0.45 + 5, z * 0.9 + 2, SEED + 13);
    if (cloud > 0.68 && z >= 12 && z <= 14) t = 0.92;
    s.set(x, 0, z, pick(skyPal, t));
  }
}
// frame and mullions on the outer layer y=1
for (let z = 11; z <= 19; z++) {
  for (let x = 6; x <= 16; x++) {
    const border = x === 6 || x === 16 || z === 11 || z === 19;
    if (border) s.set(x, 1, z, pick(framePal, 0.3 + 0.25 * noise2D(x * 0.8, z * 0.8, SEED + 14)));
  }
}
for (let z = 12; z <= 18; z++) s.set(11, 1, z, pick(framePal, 0.35));
for (let x = 7; x <= 15; x++) s.set(x, 1, 15, pick(framePal, 0.35));
// sill
for (let x = 5; x <= 17; x++) s.set(x, 2, 11, pick(tableWood, 0.8 + 0.15 * (noise2D(x * 0.7, 1.1, SEED + 15) - 0.5)));
// tiny potted flower on the sill
s.set(9, 2, 12, "#a35c3f");
s.set(9, 2, 13, "#3f7a3f");
s.set(9, 2, 14, "#e58a9a");

// curtains and rod
for (let z = 12; z <= 18; z++) {
  for (const [x0, x1] of [[4, 6], [16, 18]]) {
    for (let x = x0; x <= x1; x++) {
      const fold = (x + (z >> 1)) % 3;
      const t = 0.4 + 0.2 * (fold / 2) + 0.18 * (noise2D(x * 0.9, z * 0.7, SEED + 16) - 0.5);
      let c = pick(curtainPal, t);
      if (z === 14) c = pick(framePal, 0.62); // tie-back band
      s.set(x, 2, z, c);
    }
  }
}
for (let x = 2; x <= 20; x++) s.set(x, 2, 19, pick(framePal, 0.28));
s.set(2, 2, 19, pick(framePal, 0.72));
s.set(20, 2, 19, pick(framePal, 0.72));

// --- painting on the west wall: plane x=2, y 13..21, z 12..18 --------------
for (let y = 13; y <= 21; y++) {
  for (let z = 12; z <= 18; z++) {
    const border = y === 13 || y === 21 || z === 12 || z === 18;
    if (border) {
      const t = 0.35 + 0.3 * noise2D(y * 1.1, z * 0.9, SEED + 17) + (y === 13 || z === 18 ? 0.25 : 0);
      s.set(2, y, z, pick(framePal, t));
    } else {
      let c;
      const sunD = Math.hypot(y - 19, z - 16);
      const ridge = 13.4 + 1.5 * Math.sin((y - 14) * 1.15) + 0.6 * Math.sin(y * 2.3);
      if (sunD <= 1.35) c = "#e8c76a";
      else if (z <= ridge) c = pick(["#3b5866", "#4a6a78", "#5b7d8a"], 0.4 + 0.3 * Math.sin(y * 1.7));
      else if (z === 13) c = pick(["#396344", "#4a7a52"], 0.3 + 0.4 * Math.sin(y * 2.2));
      else c = pick(["#4a728c", "#5c86a0", "#739cb4"], (z - 13) / 5 + 0.2 * Math.sin(y * 0.9));
      s.set(2, y, z, c);
    }
  }
}

// --- fireplace on the back wall: x 27..39, y 0..3, z 2..15 ------------------
for (let z = 2; z <= 15; z++) {
  for (let y = 0; y <= 3; y++) {
    for (let x = 27; x <= 39; x++) {
      const mortarRow = z % 3 === 0;
      const mortarCol = (x + ((Math.floor(z / 3) % 2) * 2)) % 4 === 0;
      let c;
      if (mortarRow || mortarCol) c = brickDark;
      else c = pick(brickPal, 0.35 + 0.55 * noise2D(x * 0.7 + z * 0.3, z * 1.3 + y * 0.9, SEED + 20));
      s.set(x, y, z, c);
    }
  }
}
// firebox opening (recessed, dark back)
for (let z = 2; z <= 8; z++) {
  for (let x = 30; x <= 36; x++) {
    s.clear(x, 3, z);
    s.set(x, 2, z, z === 2 ? "#221a1a" : pick(rockDark, 0.25 + 0.4 * noise2D(x * 0.9, z * 1.1, SEED + 22)));
  }
}
// logs
for (let x = 31; x <= 35; x++) {
  s.set(x, 3, 2, pick(["#4a2f1a", "#5d3c22", "#6e482a"], (x * 0.41) % 1));
}
for (let x = 32; x <= 34; x++) s.set(x, 3, 3, pick(["#4a2f1a", "#5d3c22"], ((x + 1) * 0.41) % 1));
// flames (x, z) on the front plane of the firebox, y=3
const flameCols = ["#d95f27", "#f08b2e", "#f7b544", "#ffe27a"];
const flames = [
  [31, 4, 0], [32, 4, 1], [33, 4, 1], [34, 4, 2], [35, 4, 0],
  [32, 5, 1], [33, 5, 2], [34, 5, 1],
  [32, 6, 1], [33, 6, 3], [34, 6, 2],
  [33, 7, 3],
];
for (const [fx, fz, ci] of flames) s.set(fx, 3, fz, flameCols[ci]);
for (const [fx, fz] of [[31, 3], [35, 3], [33, 4]]) s.set(fx, 3, fz, "#ffb347");

// hearth slab on the floor in front
for (let y = 3; y <= 5; y++) {
  for (let x = 28; x <= 38; x++) {
    const n = noise2D(x * 0.7, y * 0.7, SEED + 23);
    let c = pick(["#5d5955", "#6e6a66", "#807c77", "#928e89"], 0.3 + 0.4 * n + (y === 5 ? 0.15 : 0));
    if ((x + y) % 4 === 0) c = "#4f4b48";
    s.set(x, y, 2, c);
  }
}

// mantel shelf
for (let y = 0; y <= 4; y++) {
  for (let x = 26; x <= 40; x++) {
    const n = noise2D(x * 0.4, y * 0.9, SEED + 24);
    s.set(x, y, 16, pick(tableWood, 0.12 + 0.18 * n));
    s.set(x, y, 17, pick(tableWood, 0.55 + 0.35 * n + (y === 4 ? 0.12 : 0)));
  }
}
// mantel clock
for (let z = 18; z <= 20; z++) {
  for (let x = 32; x <= 34; x++) {
    s.set(x, 2, z, pick(chairWood, 0.45 + 0.2 * noise2D(x, z, SEED + 25)));
    s.set(x, 3, z, "#e6d9b8");
  }
}
s.set(33, 3, 19, "#2c2320");
s.set(33, 3, 20, "#2c2320");
s.set(34, 3, 19, "#2c2320");
s.set(31, 3, 20, "#5a3a22");
s.set(35, 3, 20, "#5a3a22");
// candlesticks on the mantel
for (const cx of [28, 38]) {
  s.set(cx, 2, 18, "#c9a24b");
  s.set(cx, 2, 19, "#eee3cb");
  s.set(cx, 2, 20, "#ffcf5a");
}

// --- bookshelf: x 19..25, y 0..3, z 2..15 ----------------------------------
for (let z = 2; z <= 15; z++) {
  for (let x = 19; x <= 25; x++) {
    for (let y = 0; y <= 1; y++) {
      s.set(x, y, z, pick(chairWood, 0.2 + 0.14 * noise2D(x * 0.6, z * 1.2, SEED + 26)));
    }
  }
}
for (let z = 2; z <= 15; z++) {
  for (const x of [19, 25]) {
    for (let y = 2; y <= 3; y++) s.set(x, y, z, pick(chairWood, 0.42 + 0.2 * noise2D(x, z * 0.9, SEED + 27)));
  }
}
for (const z of [2, 6, 10, 14, 15]) {
  for (let x = 20; x <= 24; x++) {
    for (let y = 2; y <= 3; y++) {
      const topFace = z === 6 || z === 10 || z === 14 || z === 15;
      s.set(x, y, z, pick(chairWood, (topFace ? 0.68 : 0.35) + 0.2 * (noise2D(x * 0.8, z * 0.6, SEED + 28) - 0.5)));
    }
  }
}
// books on the three shelves (cavities z 3..5, 7..9, 11..13)
for (let level = 0; level < 3; level++) {
  const rand = rng(SEED + 300 + level);
  const baseZ = 3 + level * 4;
  let x = 20;
  while (x <= 24) {
    const width = rand.pick([1, 1, 1, 2]);
    if (rand.chance(0.12)) {
      x += 1;
      continue;
    }
    const height = rand.chance(0.55) ? 3 : 2;
    const col = rand.pick(booksPal);
    const goldBand = rand.chance(0.35);
    for (let dx = 0; dx < width && x + dx <= 24; dx++) {
      for (let dz = 0; dz < height; dz++) {
        let c = col;
        if (goldBand && dz === height - 1) c = "#d9b85a";
        if (dx === width - 1 && width > 1) c = pick([col, "#ffffff", "#000000"], 0.18);
        s.set(x + dx, 2, baseZ + dz, c);
        s.set(x + dx, 3, baseZ + dz, pick([col, "#ffffff", "#000000"], 0.12));
      }
    }
    x += width;
  }
}
// a small stack of books and a vase on the bookshelf top (z=16..17)
for (let x = 20; x <= 22; x++) for (let y = 1; y <= 2; y++) s.set(x, y, 16, "#7a3f35");
for (let x = 20; x <= 21; x++) for (let y = 1; y <= 2; y++) s.set(x, y, 17, "#3b5d8a");
s.set(24, 2, 16, "#33646b");
s.set(24, 2, 17, "#427d84");
s.set(23, 2, 17, "#5aa361");

// --- rug: x 13..30, y 11..23, z=2 ------------------------------------------
const rugCX = 21.5;
const rugCY = 17;
for (let y = 11; y <= 23; y++) {
  for (let x = 13; x <= 30; x++) {
    const border = x === 13 || x === 30 || y === 11 || y === 23;
    const innerLine = x === 14 || x === 29 || y === 12 || y === 22;
    const d = Math.abs(x - rugCX) + Math.abs(y - rugCY);
    let c;
    if (border) c = (x + y) % 2 === 0 ? redPal[2] : redPal[1];
    else if (innerLine) c = creamPal[2];
    else if (d <= 2.5) c = tealPal[1];
    else if (d <= 3.6) c = creamPal[2];
    else if (d % 4 === 0) c = creamPal[1];
    else if ((x - y + 100) % 6 === 0) c = tealPal[1];
    else c = pick(redPal, 0.45 + 0.35 * noise2D(x * 0.8, y * 0.8, SEED + 30));
    s.set(x, y, 2, c);
  }
}
// tassels on the short ends
for (const tx of [12, 31]) {
  for (let y = 12; y <= 22; y += 2) s.set(tx, y, 2, creamPal[2]);
}

// --- table: x 15..24, y 14..20, top at z=11 --------------------------------
for (let y = 14; y <= 20; y++) {
  for (let x = 15; x <= 24; x++) {
    const n = noise2D(x * 0.4, y * 1.6, SEED + 31);
    const seam = y % 2 === 0 && x > 15 && x < 24;
    let top = pick(tableWood, 0.5 + 0.35 * (n - 0.5) + (y === 20 ? 0.18 : 0) - (y === 14 ? 0.06 : 0));
    if ((y === 16 || y === 18) && x > 15 && x < 24) top = pick(tableWood, 0.25);
    s.set(x, y, 11, top);
    s.set(x, y, 10, pick(tableWood, 0.12 + 0.12 * n));
  }
}
for (const [lx, ly] of [[16, 15], [23, 15], [16, 19], [23, 19]]) {
  for (let z = 2; z <= 9; z++) {
    for (let dx = 0; dx <= 1; dx++) {
      // only the corner-most 1×1 column of each 2×2 foot is drawn; thicken below
      s.set(lx + dx, ly, z, pick(tableWood, 0.3 + 0.15 * z + dx * 0.1));
    }
    s.set(lx, ly + 1, z, pick(tableWood, 0.24 + 0.12 * z));
    s.set(lx + 1, ly + 1, z, pick(tableWood, 0.36 + 0.14 * z));
  }
}
// tabletop still life: mug, books, candle, vase with a flower
s.set(16, 15, 12, "#d9cbb0");
s.set(16, 15, 13, "#d9cbb0");
s.set(16, 15, 14, "#4a2f22");
s.set(17, 15, 13, "#cbbd9f"); // handle
for (let x = 20; x <= 22; x++) for (let y = 17; y <= 18; y++) s.set(x, y, 12, "#8a3b3b");
s.set(21, 17, 12, "#d9b85a");
for (let x = 20; x <= 21; x++) for (let y = 17; y <= 18; y++) s.set(x, y, 13, "#3f6b70");
s.set(18, 16, 12, "#c9a24b");
s.set(18, 16, 13, "#eee3cb");
s.set(18, 16, 14, "#ffcf5a");
s.set(22, 16, 12, "#33646b");
s.set(22, 16, 13, "#427d84");
s.set(22, 16, 14, "#5aa361");
s.set(22, 16, 15, "#e58a9a");

// --- chairs ----------------------------------------------------------------
// right chair, facing the table (-x): back at x=29
function chair(x0, y0, backAtX0) {
  // x0..x0+3 (4 wide), y0..y0+2 (3 deep)
  const seatX0 = backAtX0 ? x0 + 1 : x0;
  const seatX1 = backAtX0 ? x0 + 3 : x0 + 2;
  const backX = backAtX0 ? x0 : x0 + 3;
  // legs
  for (const lx of [seatX0, seatX1]) {
    for (const ly of [y0, y0 + 2]) {
      for (let z = 2; z <= 5; z++) s.set(lx, ly, z, pick(chairWood, 0.32 + 0.1 * z));
    }
  }
  // seat (two layers)
  for (let z = 6; z <= 7; z++) {
    for (let x = seatX0; x <= seatX1; x++) {
      for (let y = y0; y <= y0 + 2; y++) {
        const edge = x === seatX0 || x === seatX1 || y === y0 || y === y0 + 2;
        s.set(x, y, z, pick(chairWood, z === 7 ? (edge ? 0.68 : 0.55) : 0.32));
      }
    }
  }
  // back posts
  for (const ly of [y0, y0 + 2]) {
    for (let z = 6; z <= 13; z++) s.set(backX, ly, z, pick(chairWood, 0.45 + 0.12 * noise2D(backX, z, SEED + 32)));
  }
  // back slats
  for (const z of [9, 10, 12, 13]) {
    for (let y = y0; y <= y0 + 2; y++) {
      s.set(backX, y, z, pick(chairWood, (z === 10 || z === 13 ? 0.62 : 0.42) + 0.15 * noise2D(y, z, SEED + 33)));
    }
  }
}
chair(26, 16, false); // back at x=29, facing west
chair(11, 17, true); // back at x=11, facing east

// --- potted plant in the front-right corner ---------------------------------
for (let z = 2; z <= 3; z++) {
  for (let y = 28; y <= 30; y++) {
    for (let x = 38; x <= 40; x++) {
      s.set(x, y, z, pick(potPal, 0.3 + 0.3 * noise2D(x * 0.8, y * 0.8 + z, SEED + 34)));
    }
  }
}
for (let z = 4; z <= 6; z++) {
  for (let y = 27; y <= 31; y++) {
    for (let x = 37; x <= 41; x++) {
      const rim = z === 6 && (x === 37 || x === 41 || y === 27 || y === 31);
      const t = 0.42 + 0.16 * ((x + y) % 3) / 2 + 0.22 * noise2D(x * 0.7, y * 0.7 + z, SEED + 35);
      s.set(x, y, z, pick(potPal, rim ? t + 0.25 : t));
    }
  }
}
for (let y = 28; y <= 30; y++) for (let x = 38; x <= 40; x++) s.set(x, y, 7, pick(["#2e2218", "#3a2a1e", "#463426"], ((x + y) % 3) / 2));
// stem
for (let z = 8; z <= 12; z++) s.set(39 + (z % 2 === 0 ? 0 : 1), 29, z, "#2f6b3e");
for (let z = 8; z <= 11; z++) s.set(39, 29, z, pick(leafPal, 0.3 + 0.05 * z));

function leafBlob(cx, cy, cz, rx, ry, rz) {
  for (let z = Math.max(0, Math.floor(cz - rz)); z <= Math.ceil(cz + rz); z++) {
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(D - 1, Math.ceil(cy + ry)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(W - 1, Math.ceil(cx + rx)); x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const nz = (z - cz) / rz;
        if (nx * nx + ny * ny + nz * nz > 1) continue;
        const lit = 0.5 + 0.24 * nx + 0.22 * ny + 0.28 * nz + 0.18 * (noise2D(x * 1.5, y * 1.5 + z * 1.9, SEED + 36) - 0.5);
        s.set(x, y, z, pick(leafPal, lit));
      }
    }
  }
}
leafBlob(36.5, 29.0, 10.5, 2.5, 2.3, 2.2);
leafBlob(41.3, 28.8, 10.8, 2.0, 2.2, 2.0);
leafBlob(39.0, 26.0, 11.4, 2.3, 2.0, 2.1);
leafBlob(39.0, 31.4, 10.6, 2.1, 1.9, 2.0);
leafBlob(39.4, 29.0, 13.8, 2.6, 2.4, 2.2);
leafBlob(38.2, 28.2, 12.0, 1.6, 1.5, 1.4);

return s;
