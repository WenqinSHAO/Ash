# Ash

Agentic sprite-stack voxel-pixel world builder. **Status: M0 — headless spike.**

An LLM agent will build sprite-stacked voxel worlds (objects, rooms, terrain,
cities) by writing deterministic scripts against a scene DSL, inspecting
orthographic renders of what it built, iterating, and submitting staged
proposals for a human to accept. See `BUILD.md` (intentions and boundaries),
`CORE_CONTRACT.md` (the shared contract), `DSL_REFERENCE.md` (the object-script
language) and `RESEARCH.md` (landscape and positioning).

M0 proves the substrate before any UI or model harness exists: the stack model,
the orthographic voxel renderer, the sandboxed object DSL, six hand-written
scripts, and a small scene of placed instances.

## Run it

Requires Node 24+ (runs TypeScript natively; no runtime dependencies).

```bash
npm install          # only for typescript + @types/node (typechecking)
npm test             # 17 unit tests
npm run typecheck
npm run m0           # build & render the six samples, contact sheet, and scene
```

Useful flags for iterating on one script:

```bash
npm run m0 -- --only pine-tree --size 640x480 --views iso,front,right,top
npm run m0 -- --no-scene
npm run m0 -- --help
```

### Interactive viewer (quick orbit / zoom / pan)

```bash
npm run viewer              # http://127.0.0.1:4321
npm run viewer -- --port 5000
```

Open the printed address in a browser. The page renders on demand with the
canonical CPU renderer (the same pixels as review renders, just interactive):

- **drag** — orbit (yaw / elevation)
- **shift-drag** or **right-drag** — pan
- **wheel** — zoom toward the cursor
- **Iso / Front / Right / Top / Back / Left** buttons — snap the camera and
  auto-fit; **Reset view** / double-click / `R` returns to the iso fit
- **clip top** slider — slice the stack from the top down (layers `[0, v)`)
- **target** menu — any sample object, or the placed yard scene

While you drag the page requests a fast **400×300** frame; when the gesture
stops it re-renders at **800×600**. Both are shown in the same fixed 800×600
CSS box (the fast frame is pixel-upscaled 2×), and camera framing is
resolution-independent: auto-fit uses the exact (fractional) scale via the
renderer's `exactFit` option and the client keeps zoom at a reference width, so
objects stay exactly the same size and position across fast/full frames and
while orbiting — no jump on drag start or release. Responses are coalesced
(one render in flight, the latest camera wins), so the page stays responsive
on the mountain and scene. The "rendering…" overlay only appears on first load.

The server binds `127.0.0.1` only and exposes `GET /api/targets` and
`GET /api/render?id=…&w=…&h=…&yaw=…&elevation=…[&center=x,y,z&scale=…&clip=z0,z1]`.

### Render one object with your own camera (still PNG)

```bash
npm run render -- house --view iso --size 800x600
npm run render -- house --yaw 30 --elevation 25 --target 14,11,14 --scale 12
npm run render -- scripts/room.js --view top --clip 0,12 --backdrop "#23252b" --out out/room-cut.png
npm run render -- --help
```

`--view` is one of `iso`, `front`, `back`, `left`, `right`, `top`; `--yaw` /
`--elevation` override it; `--target x,y,z` and `--scale` control framing
(`scale` = output pixels per voxel; omit it to auto-fit); `--clip z0,z1` hides
voxels outside a layer range; `--seed` overrides the sample's M0 seed. Without
`--out`, renders land in `out/renders/<name>-<view>.png`.

Open any output with your image viewer, e.g. `xdg-open out/scene-iso.png`.
Transparent PNGs may show as white or black depending on the viewer; pass
`--backdrop "#23252b"` when you want a solid background.

Outputs from `npm run m0` go to `out/` (gitignored):

| File | What |
| --- | --- |
| `out/m0-contact-sheet.png` | All six objects, iso + front views, in sheet order printed by the CLI |
| `out/objects/<name>-<view>.png` | Individual renders (iso / front, plus any `--views`) |
| `out/scene-iso.png`, `out/scene-alt.png` | The placed scene: terrain yard + cottage + pine + bench, two camera angles |
| `out/report.json` | Dimensions, voxel/colour counts, hashes, timings, placements |

Current run (~1.7 s total): six scripts build in ~0.3 s together; the 1024×720
scene renders in ~0.2 s per angle; every object's output is byte-stable for a
given script + seed.

## What M0 contains

```
scripts/            sample object scripts (plain JS run inside the sandbox)
  pine-tree.js      noise-jagged cone tiers, bark, roots
  bench.js          slats, backrest boards, armrests, bolts (house-consistent scale)
  house.js          plinth, timber-framed walls, recessed windows, door, gable roof, chimney
  room.js           open-fronted interior: floor, panelled walls, window, curtains,
                    bookshelf, fireplace + mantel clock, rug, table, chairs, plant
  terrain-patch.js  heightmap, pond + reeds + lilies, flattened yard, path, boulders, shrubs, flowers
  mountain.js       ridged-noise massif, shoulder, banded rock, grass foothills, snow cap
src/core/
  color.ts          packed RGBA, hex parsing, mix/shade/ramp
  noise.ts          seeded RNG, 2D value noise, fBm
  stack.ts          StackBuilder — the DSL's object building blocks
  model.ts          immutable object versions, instances, rotations, world helpers
  camera.ts         orthographic camera basis and presets
  render.ts         raycast voxel renderer (pure, deterministic)
  png.ts            dependency-free PNG encoder + contact-sheet composer
src/dsl/
  sandbox.ts        node:vm runner (deterministic, time-limited) → ObjectVersion
src/viewer/
  server.ts         local viewer HTTP server (targets + on-demand renders)
  index.html        viewer page: orbit / pan / zoom / clip / target switcher
src/samples.ts      sample list, seeds, and the placed yard scene
src/cli/
  m0.ts             M0 pipeline: build samples, render sheets, place scene
  render.ts         single-object still renderer (`npm run render`)
  viewer.ts         interactive viewer launcher (`npm run viewer`)
tests/core.test.ts  core unit tests
tests/viewer.test.ts viewer server + render endpoint tests
DSL_REFERENCE.md    the object-script reference written for an LLM
```

### Settled in the spike

- **Coordinates** — `+x` east/right, `+y` south/front, `+z` up; layers are
  horizontal, `y` rows run back → front; instances use integer origins and
  90° yaw steps; all voxel coords non-negative. An opaque layer pixel is a unit
  cube, so a stack renders as an orthographic voxel volume.
- **Renderer** — one ray per output pixel, nearest opaque voxel, no lighting /
  blending / AA, transparent background. Cameras: `front`, `back`, `left`,
  `right`, `top`, `iso` (yaw 45°, elevation 35.264°) or explicit yaw/elevation;
  auto-fit picks an integer scale for crisp previews; `clip: [z0, z1)` hides
  layers outside a height range.
- **DSL** — see `DSL_REFERENCE.md`. Shapes take inclusive endpoints; shapes
  sample voxel centres (use integer centres/odd widths for symmetry); stacks
  auto-grow and trim to the opaque bounding box; `mirrorX/Y/Z` fill empty
  mirrored cells only; `stamp` handles string-art details; full JS loops with
  `noise2D` / `fbm2D` carry organic shapes. Six scripts needed no API additions
  beyond the documented surface.
- **Physical scale (added post-M0)** — every object carries a `density`
  (voxels per metre, default 20, chosen by the agent per object); a world may
  set `metersPerUnit` (e.g. `0.001` for millimetres) and instance scale is
  derived from density, so mixed-density objects render together with correct
  occlusion. Scripts see `DENSITY`. Perspective walkthrough, LOD tiers and
  progressive refinement are specified in `CORE_CONTRACT.md` §7.
- **Sandbox** — fresh `node:vm` realm per run; no `Math.random`, `Date`, eval,
  files, network, timers, `process` or `console`; 5 s timeout, 64 KiB source,
  256×256×128 stack limit, line-annotated errors. **Caveat:** `node:vm` is not
  a hard security boundary against hostile code (host functions are reachable
  via reflection). Scripts are trusted for M0; M1 should move execution to a
  worker / isolated runtime before handling untrusted input.

### Notes from writing the scripts

- **Colour count discipline matters.** Palettes are quantised in most scripts,
  yet the room still uses 99 distinct colours (many near-identical shading
  steps and materials). A palette/lint check should become a tool in M1, and
  the DSL guide should keep pushing short fixed ramps.
- `rng` is a global helper; declaring `const rng = rng(SEED)` shadows it and
  hits the temporal dead zone. The reference warns; renaming the helper is
  worth considering in v0.2.
- Rectangular details on x/y planes (paintings, signs) need manual loops or a
  future `stampPlane`; `stamp` only paints z-layers.
- Auto-fit framing uses each instance's box corners; the visible content can
  still sit inside a generous margin for thin dioramas, which is acceptable
  for review sheets.

## Not in M0 (next: M1 vertical slice)

- Draft overlay → `submit_proposal` → per-change accept/reject → revisions/undo
  and locks (`CORE_CONTRACT.md` §4).
- Agent tools `run_script` / `render_view` / `inspect_object` / `edit_scene` /
  `submit_proposal` and the thin DeepSeek/Codex harness (`CORE_CONTRACT.md`
  §5–6). M0's `runScript` and renderer are the kernels of those tools.
- Local app: viewport, chat with reference photos, library, review cards.
- Project storage and run records, `inspect_object` (ASCII slices), export
  sheets (8/16/32 directions), palette linting.

## Using a new script

Drop a `.js` file in `scripts/`, add it to `SAMPLES` in `src/cli/m0.ts` (or run
it directly with `runScript` + `renderObject`), and follow `DSL_REFERENCE.md`.
Scripts must be plain JavaScript (no TypeScript syntax) because they are
executed inside the sandboxed realm.
