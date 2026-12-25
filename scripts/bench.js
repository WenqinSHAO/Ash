// Park bench — seat slats, a slatted backrest with iron bolts and armrests.
const s = stack({ w: 13, d: 6, h: 7 });

const wood = ["#3d2413", "#54361c", "#6d4724", "#85592d", "#9c6c39", "#b98349"];
function wpick(t) {
  const k = Math.max(0, Math.min(1, t));
  return wood[Math.round(k * (wood.length - 1))];
}

// horizontal slat along x: two layers (z, z+1), top layer lighter, south edge highlighted
function slat(x0, x1, y0, y1, z, tone) {
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const grain = noise2D(x * 0.6, y * 1.8 + z * 0.7, SEED);
      const edge = y === y1 ? 0.12 : 0;
      const endDark = x === x0 ? -0.15 : x === x1 ? 0.08 : 0;
      s.set(x, y, z, wpick(tone - 0.22 + (grain - 0.5) * 0.2));
      s.set(x, y, z + 1, wpick(tone + edge + endDark + (grain - 0.5) * 0.25));
    }
  }
}

// vertical post / leg
function post(x0, x1, y0, y1, z0, z1) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const side = (x === x1 ? 0.14 : 0) + (y === y1 ? 0.12 : 0) - (x === x0 ? 0.1 : 0);
        s.set(x, y, z, wpick(0.42 + side + (noise2D(x * 1.1, z * 0.9, SEED) - 0.5) * 0.14));
      }
    }
  }
}

// backrest posts (y 0..1) run to the top of the back; front legs are short
post(1, 2, 0, 1, 0, 6);
post(10, 11, 0, 1, 0, 6);
post(1, 2, 4, 5, 0, 1);
post(10, 11, 4, 5, 0, 1);

// seat slats (seated surface at z=3), gap between them at y=3
slat(0, 12, 1, 2, 2, 0.55);
slat(0, 12, 4, 5, 2, 0.6);

// backrest boards across x at y=0..1, facing the sitter (+y)
function board(x0, x1, z0, z1) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      for (let y = 0; y <= 1; y++) {
        const t =
          (z === z1 ? 0.14 : 0) +
          (y === 1 ? 0.12 : 0) +
          (x === x0 ? -0.12 : 0) +
          (noise2D(x * 0.7, z * 1.4, SEED) - 0.5) * 0.16;
        s.set(x, y, z, wpick(0.46 + t));
      }
    }
  }
}
board(3, 9, 4, 5);
board(3, 9, 6, 6);

// armrests: top rail at z=4 on both ends with a front support down to the seat
for (const ax of [0, 12]) {
  for (let y = 1; y <= 5; y++) {
    const t = 0.5 + (y === 5 ? 0.15 : 0) + 0.12 * noise2D(ax, y * 1.3, SEED);
    s.set(ax, y, 4, wpick(t));
  }
  for (let z = 2; z <= 3; z++) {
    for (let y = 4; y <= 5; y++) s.set(ax, y, z, wpick(z === 2 ? 0.35 : 0.42));
  }
}

// iron bolts on the backrest boards
for (const x of [4, 8]) {
  for (const z of [4, 6]) s.set(x, 1, z, "#2c3136");
}
return s;
