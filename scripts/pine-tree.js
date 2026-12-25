// Pine tree — layered, jagged boughs drawn with noise and quantised to a small palette.
const CX = 8;
const CY = 8;
const s = stack({ w: 17, d: 17, h: 40 });

// pick a discrete colour from a ramp
function pick(palette, t) {
  const k = Math.max(0, Math.min(1, t));
  return palette[Math.round(k * (palette.length - 1))];
}

// --- trunk ---------------------------------------------------------------
const bark = ["#3a2516", "#4b301d", "#5d3d24", "#704b2c", "#825a35"];
for (let z = 0; z <= 11; z++) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      // irregular trunk: a few corners are trimmed by bark noise
      if (Math.abs(dx) === 1 && Math.abs(dy) === 1 && noise2D(z * 0.7, dx + dy * 2, SEED) < 0.45) continue;
      const lit =
        0.45 + 0.22 * dx + 0.18 * dy + 0.14 * (noise2D(z * 0.9, dx * 1.7 + dy * 0.6, SEED) - 0.5);
      s.set(CX + dx, CY + dy, z, pick(bark, lit));
    }
  }
}
// roots
for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -1], [2, 1]]) {
  s.set(CX + dx, CY + dy, 0, "#4b301d");
  s.set(CX + dx, CY + dy, 1, dx + dy > 0 ? "#5d3d24" : "#3a2516");
}

// --- boughs --------------------------------------------------------------
const greens = ["#0f2f1d", "#153d25", "#1c4d2d", "#256037", "#317541", "#428c4c", "#58a257"];
function tier(cx, cy, z0, z1, r0, r1, salt) {
  for (let z = z0; z <= z1; z++) {
    const tz = (z - z0) / Math.max(1, z1 - z0);
    const baseR = r0 + (r1 - r0) * tz;
    const span = Math.ceil(baseR * 1.3) + 1;
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const d = Math.sqrt(dx * dx + dy * dy);
        const theta = Math.atan2(dy, dx);
        // frond-like silhouette: radius wobbles with angle and height
        const frond = 0.84 + 0.30 * noise2D(theta * 2.1 + salt, z * 0.42 + salt * 0.37, SEED);
        const rEff = baseR * frond;
        if (d > rEff) continue;
        const side = (dx + dy) / (2 * Math.max(baseR, 1));
        const t =
          0.36 +
          0.34 * tz +
          0.30 * side +
          0.12 * (noise2D(dx * 1.3 + salt, dy * 1.3 + z * 0.8, SEED) - 0.5);
        s.set(cx + dx, cy + dy, z, pick(greens, t));
      }
    }
  }
}
tier(CX, CY, 8, 19, 7.4, 2.2, 1.0);
tier(CX, CY, 15, 27, 6.0, 1.8, 2.3);
tier(CX, CY, 23, 34, 4.4, 1.3, 3.6);
tier(CX, CY, 31, 38, 2.2, 0.4, 4.9);
s.set(CX, CY, 39, "#58a257");

return s;
