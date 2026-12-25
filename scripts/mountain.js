// Mountain — a rock massif shaped by ridged noise, with a lower shoulder,
// grassy foothills, banded rock walls and a ragged snow cap.
const W = 80;
const D = 80;
const s = stack({ w: W, d: D, h: 64 });

const grass = ["#2c5b2a", "#376d32", "#44803a", "#539445", "#65a653"];
const rockTop = ["#565c67", "#666d7a", "#78808e", "#8b93a1"];
const rockWall = ["#262a30", "#31363e", "#3d434c", "#4a515b", "#58606b"];
const snowTop = ["#dfe7ee", "#eef3f7", "#ffffff"];
const snowWall = ["#8fa2b6", "#a4b5c6", "#b9c8d6", "#cedae4"];

function pick(palette, t) {
  const k = Math.max(0, Math.min(1, t));
  return palette[Math.round(k * (palette.length - 1))];
}

const heights = new Int16Array(W * D);
const CX = 42;
const CY = 47;

// --- heightmap -------------------------------------------------------------
for (let y = 0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    const n = fbm2D(x * 0.062 + 3.1, y * 0.062 + 7.7, { octaves: 5, gain: 0.54, lacunarity: 2.05 });
    const ridged = 1 - Math.abs(2 * n - 1);
    const detail = fbm2D(x * 0.12 + 21.3, y * 0.12 + 13.9, { octaves: 3, gain: 0.5 });

    // main massif
    const d = Math.hypot((x - CX) / 37, (y - CY) / 35);
    const cone = Math.pow(Math.max(0, 1 - d), 1.12);
    const ridge = Math.pow(ridged, 1.5);
    let h = 3 + 60 * cone * (0.58 + 0.42 * ridge) * (0.86 + 0.28 * (detail - 0.5));

    // a lower shoulder to the north-west
    const d2 = Math.hypot((x - 17) / 24, (y - 27) / 22);
    const cone2 = Math.pow(Math.max(0, 1 - d2), 1.2);
    const ridge2 = Math.pow(
      1 - Math.abs(2 * fbm2D(x * 0.075 + 50.1, y * 0.075 + 60.7, { octaves: 4, gain: 0.5 }) - 1),
      1.4,
    );
    h += 30 * cone2 * (0.45 + 0.55 * ridge2) * (0.85 + 0.2 * (detail - 0.5));

    // keep the slab edges low so the diorama reads as a cut block
    const edge = Math.min(x, y, W - 1 - x, D - 1 - y);
    h = Math.min(h, 3 + edge * 1.3 + 6);
    heights[y * W + x] = Math.max(2, Math.min(58, Math.round(h)));
  }
}

// --- colour and fill -------------------------------------------------------
for (let y = 0; y < D; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const h = heights[i];
    const hl = heights[y * W + Math.max(0, x - 1)];
    const hr = heights[y * W + Math.min(W - 1, x + 1)];
    const hu = heights[Math.max(0, y - 1) * W + x];
    const hd = heights[Math.min(D - 1, y + 1) * W + x];
    const slope = Math.max(Math.abs(h - hl), Math.abs(h - hr), Math.abs(h - hu), Math.abs(h - hd));
    const snowLine = 32 + 6 * (noise2D(x * 0.14, y * 0.14, SEED + 3) - 0.5) + (slope > 6 ? 2 : 0);

    for (let z = 0; z < h; z++) {
      const isTop = z === h - 1;
      const jitter = noise2D(x * 0.4, y * 0.4 + z * 0.8, SEED + 9);
      let c;
      if (z >= snowLine) {
        const t = 0.35 + 0.45 * jitter + (isTop ? 0.2 : 0);
        c = pick(isTop ? snowTop : snowWall, t);
        // sparse rock streaks through steep snow
        if (!isTop && slope >= 3 && jitter > 0.7) c = pick(rockWall, 0.5 + 0.3 * jitter);
      } else if (isTop) {
        if (h <= 15 || (z < 20 && slope <= 2)) {
          const t = 0.5 + 0.14 * (jitter - 0.5) + 0.0005 * (x + y);
          c = pick(grass, t);
        } else {
          c = pick(rockTop, 0.4 + 0.45 * jitter);
        }
      } else {
        // exposed wall voxel: banded strata, darker lower down
        const band = Math.floor(z / 3 + 2.1 * noise2D(x * 0.17, y * 0.17, SEED + 5));
        const t = 0.16 + 0.11 * (band % 3) + 0.46 * jitter + (z > 22 ? 0.14 : 0);
        c = pick(rockWall, t);
        // softer top band right under an upper surface
        if (slope <= 1 && z >= h - 4 && h > 22) c = pick(rockTop, 0.35 + 0.35 * jitter);
      }
      s.set(x, y, z, c);
    }
  }
}

return s;
