# Ash object DSL — reference (v0.1 · M0)

A script builds **one object**: a stack of horizontal pixel layers, stored as a
voxel grid. Scripts are plain JavaScript run in a fresh isolated realm with no
environment of their own. Read this whole page before writing a script.

## The contract

- The script source is executed as a **function body** and must **`return`** the
  builder created by `stack(...)`.
- It is **synchronous**, at most **64 KiB**, and must finish within **5 seconds**.
- Same source + `SEED` → identical voxels. Always.
- Available globals: `SEED`, `DENSITY`, `stack`, `rng`, `noise2D`, `fbm2D`,
  `mix`, `shade`, `ramp` (below), plus ordinary JavaScript built-ins (`Math`,
  arrays, etc.). `DENSITY` is the object's art-grid density in voxels per metre
  (default 20).
- Not available: `Math.random()` (throws), `Date`, `eval`/`Function`, files,
  network, timers, `process`, `console`, imports. No randomness except the
  seeded helpers.
- Errors (bad colour, bad coordinates, unknown stamp character, timeout, empty
  stack…) are reported with the script line number. Fix and rerun.

```js
// minimal script
const s = stack({ w: 8, d: 8, h: 8 });
s.box([2, 2, 0], [5, 5, 3], "#3d8c3f");
return s;
```

## Coordinates and layers

- One unit = one voxel = one pixel of a layer. All voxel coordinates are
  **integers ≥ 0**.
- `x` is east (right), `y` is south (toward a front camera), `z` is up.
- Layer `z` is a horizontal image: column = `x`, row = `y` (row 0 is the back,
  larger `y` is the front). Layer 0 is the bottom.
- The builder **starts with a canvas** (`{ w, d, h }` hint, default 16×16×16)
  and **grows on demand** up to **256 × 256 × 128** (`w × d × h`).
- When you return it, the stack is **trimmed** to the bounding box of opaque
  voxels. Final `w`, `d`, `h` are the size of that box — empty margins vanish.
- Writing the same voxel twice overwrites it. `s.set(x, y, z, null)` erases it.
- Orient shapes with odd widths/integer centres for symmetry: shapes test
  whether the voxel at integer `(x, y, z)` is inside, so a circle of radius 3
  centred at `[8, 8]` spans `x = 5..11`.

## Colours

A colour is a hex string: `"#rgb"`, `"#rrggbb"`, or `"#rrggbbaa"` (only alpha
`00` = erase or `ff` = opaque; semi-transparency throws). `null`, `undefined`
and `"transparent"` erase. Define a small palette and quantise shading with
`pick()` (below) — long continuous ramps create hundreds of near-identical
colours and look noisy.

## Builder methods

Every mutating method returns `s`, so calls can be chained. `get` returns a
lowercase hex string or `null`.

### Direct access

| Call | Meaning |
| --- | --- |
| `s.set(x, y, z, color)` | Set one voxel. |
| `s.clear(x, y, z)` | Erase one voxel. |
| `s.get(x, y, z)` | Hex colour of the voxel, or `null` if empty/outside. |
| `s.fillLayer(z, color)` | Fill the whole current canvas (its `w × d`) at layer `z`. Set a `stack({w, d})` hint first if you use this. |

### 3D primitives (endpoints inclusive)

| Call | Meaning |
| --- | --- |
| `s.box(a, b, color, { hollow }?)` | Filled box between corners `a = [x0,y0,z0]` and `b = [x1,y1,z1]` (integer). `hollow: true` draws only outer faces. |
| `s.ellipsoid(center, radii, color, { shell }?)` | Solid ellipsoid, `center = [cx,cy,cz]`, `radii = [rx,ry,rz]` (numbers > 0, may be fractional). `shell: true` = surface only. |
| `s.sphere(center, r, color, { shell }?)` | Same with equal radii. |
| `s.cylinder([cx, cy], { z0, z1, r, ry?, color, shell? })` | Vertical cylinder, `z0..z1` inclusive, radius `r` in x and optional `ry` in y. |
| `s.cone([cx, cy], { z0, z1, r0, r1, color, shell? })` | Radius interpolates from `r0` at `z0` to `r1` at `z1` (inclusive). Radii ≥ 0; `r = 0` leaves only an integer-centred point. |
| `s.stamp(x, y, z, rows, key)` | Pixel-art stamp, see below. |

### 2D shapes on a layer

| Call | Meaning |
| --- | --- |
| `s.rect(x0, y0, x1, y1, z, color)` | Filled rectangle (integer corners, inclusive). |
| `s.circle(cx, cy, r, z, color)` | Filled circle, `r > 0`. |
| `s.ellipse(cx, cy, rx, ry, z, color)` | Filled ellipse, `rx, ry > 0`. |
| `s.line(x0, y0, x1, y1, z, color)` | Bresenham line (integers). |
| `s.polygon(points, z, color)` | Even-odd scanline fill; `points = [[x,y], ...]`, ≥ 3 points, tested at voxel coordinates. |

### Pixel-art stamps

`rows` is an array of strings or a template string (common leading indentation
is removed). Characters map to colours through `key`; `.` and space are
transparent. `x, y` is the top-left; characters advance `+x`, rows advance `+y`.

```js
s.stamp(11, 19, 7, `
  .##.##.
  #o#####
  #.###.#
  .##.##.
`, { "#": "#5a3a22", "o": "#e8c766" });
```

### Whole-stack transforms

`s.mirrorX()`, `s.mirrorY()`, `s.mirrorZ()` reflect all current opaque content
across its own bounding box and write the reflection **only into empty cells**
(existing voxels are never overwritten). Draw the half you want, then mirror.

```js
// symmetric wings: draw the left half, then mirror across x
```

### Drawing-loop helpers in the script itself

Primitives are not the limit — you have full JavaScript. Combine `s.set` with
loops, `noise2D` and `rng` for organic or custom shapes:

```js
// jagged cone tier: radius wobbles with angle and height
for (let z = 8; z <= 19; z++) {
  const baseR = 7.4 + (2.2 - 7.4) * ((z - 8) / 11);
  for (let dy = -10; dy <= 10; dy++) {
    for (let dx = -10; dx <= 10; dx++) {
      const d = Math.hypot(dx, dy);
      const theta = Math.atan2(dy, dx);
      const r = baseR * (0.84 + 0.3 * noise2D(theta * 2.1, z * 0.42, SEED));
      if (d > r) continue;
      const t = 0.36 + 0.34 * ((z - 8) / 11) + 0.3 * ((dx + dy) / (2 * baseR));
      s.set(8 + dx, 8 + dy, z, pick(["#153d25", "#1c4d2d", "#256037", "#317541", "#428c4c", "#58a257"], t));
    }
  }
}
```

## Randomness, noise and colour helpers

| Call | Meaning |
| --- | --- |
| `SEED` | This run's seed (a number). |
| `rng(seed = SEED)` | Returns a deterministic random helper: `next()` float [0,1), `float(min, max)`, `int(min, max)` **inclusive**, `chance(p)`, `pick(array)`. Call it once and reuse the object for a sequence. Do **not** name the variable `rng` (it shadows the global). |
| `noise2D(x, y, seed = SEED)` | Smooth 2D value noise in [0, 1]. Same inputs → same value. |
| `fbm2D(x, y, opts?)` | Fractal noise in [0, 1]. `opts`: `{ seed, frequency = 1, octaves = 4, gain = 0.5, lacunarity = 2 }`; `seed` defaults to `SEED`. |
| `mix(a, b, t)` | Interpolate two hex colours, `t` in [0, 1]. Returns hex. |
| `shade(color, amount)` | `amount > 0` lightens toward white, `< 0` darkens toward black. Returns hex. |
| `ramp(colors, t)` | Sample an evenly spaced list of hex colours at `t` in [0, 1]. Returns hex. |

For pixel-art banding, pick from a fixed short palette instead of using `mix`
directly per voxel:

```js
function pick(palette, t) {
  const k = Math.max(0, Math.min(1, t));
  return palette[Math.round(k * (palette.length - 1))];
}
```

## Physical scale and density

Objects carry a `density` in voxels per metre, passed to the script as
`DENSITY` (default 20 = 5 cm voxels). The agent chooses it per object. If a
script should work at several densities (LOD tiers, progressive refinement),
lay geometry out from metres and gate fine details on density:

```js
const V = (metres) => Math.round(metres * DENSITY);
// 4 m × 3 m bedroom at DENSITY 20 -> 80 × 60 voxels
s.box([V(0.2), V(0.2), 0], [V(3.8), V(2.8), V(2.5)], "#d9c6a0");
if (DENSITY >= 80) {
  // small details only when the grid is fine enough (bolts, hinges, labels)
}
```

A script that ignores `DENSITY` simply has one native density. Under
orthographic projection density does not change physical size — it controls
granularity; camera zoom controls on-screen pixels. See `CORE_CONTRACT.md` §7
for the recommended density palette and how refinement/LOD use it.

## Limits and errors

- Stack limit `256 × 256 × 128`; script ≤ 64 KiB; runtime ≤ 5 s; memory bounded.
- Negative coordinates in `box` / `rect` / `line` throw. Derived shape bounds
  (ellipsoid, cone, circle…) clip at 0 and at the stack limits.
- Colours, stamp keys, parameters are validated; errors report
  `line N: message`. Coordinates beyond limits throw.
- An empty stack (`return stack()`) throws at finalize.

## Worked example — a small pine tree

```js
const s = stack({ w: 17, d: 17, h: 40 });
const CX = 8, CY = 8;
const greens = ["#0f2f1d", "#153d25", "#1c4d2d", "#256037", "#317541", "#428c4c", "#58a257"];
const bark = ["#3a2516", "#4b301d", "#5d3d24", "#704b2c", "#825a35"];
const pick = (p, t) => p[Math.round(Math.max(0, Math.min(1, t)) * (p.length - 1))];

// trunk: a noisy 3×3 column with roots
for (let z = 0; z <= 11; z++) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) === 1 && Math.abs(dy) === 1 && noise2D(z * 0.7, dx + dy * 2) < 0.45) continue;
      const lit = 0.45 + 0.22 * dx + 0.18 * dy + 0.14 * (noise2D(z * 0.9, dx * 1.7 + dy * 0.6) - 0.5);
      s.set(CX + dx, CY + dy, z, pick(bark, lit));
    }
  }
}
for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) s.set(CX + dx, CY + dy, 0, "#4b301d");

// four tiers of noise-jagged boughs (cone-shaped, shaded by height and side)
function tier(z0, z1, r0, r1, salt) {
  for (let z = z0; z <= z1; z++) {
    const tz = (z - z0) / Math.max(1, z1 - z0);
    const baseR = r0 + (r1 - r0) * tz;
    const span = Math.ceil(baseR * 1.3) + 1;
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const d = Math.hypot(dx, dy);
        const theta = Math.atan2(dy, dx);
        const rEff = baseR * (0.84 + 0.3 * noise2D(theta * 2.1 + salt, z * 0.42 + salt * 0.37));
        if (d > rEff) continue;
        const side = (dx + dy) / (2 * Math.max(baseR, 1));
        const t = 0.36 + 0.34 * tz + 0.3 * side + 0.12 * (noise2D(dx * 1.3 + salt, dy * 1.3 + z * 0.8) - 0.5);
        s.set(CX + dx, CY + dy, z, pick(greens, t));
      }
    }
  }
}
tier(8, 19, 7.4, 2.2, 1.0);
tier(15, 27, 6.0, 1.8, 2.3);
tier(23, 34, 4.4, 1.3, 3.6);
tier(31, 38, 2.2, 0.4, 4.9);
s.set(CX, CY, 39, "#58a257");
return s;
```

## Patterns that work well

- **Heightmap terrain**: compute a height per `(x, y)` from `fbm2D`, then fill
  each column from `z = 0` up with strata (stone → dirt → top material) using
  `s.set`. Exposed side voxels become cut-away cliffs automatically.
- **Authored colour** stays readable in unlit inspections. Use material
  variation for form and detail. Studio lighting adds shadows, lamps, sky
  and atmospheric haze. Use the scene lighting controls for time of day
  and clouds. Keep these out of voxel geometry.
- **String stamps** for readable details: windows, faces, signs, book spines,
  markings — small, crisp, palette-mapped rows.
- **Symmetry**: draw one side and call `mirrorX()` / `mirrorY()`.
- **Organic silhouettes**: modulate a radius with `noise2D(theta, z)` around a
  centre instead of using plain circles.
- **Overlap in order**: later draws overwrite earlier ones. Build base masses
  first (walls, trunk), then details (frames, highlights, carvings), using
  `s.clear` for openings.
