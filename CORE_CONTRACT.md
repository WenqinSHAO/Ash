# Core contract

The shared contract for scene data, rendering, object scripts, tools and
review. Sections marked *provisional* are expected to move during M0; the rest
is the boundary the app and harness are built around.

## 1. Scene model

### Coordinates

- One unit = one voxel = one layer pixel. The world is an integer lattice.
- `+x` is east (right), `+y` is south (front, toward a front camera), `+z` is
  up.
- A layer is a `w × d` image indexed `[y][x]`: row 0 is north/back, the last row
  is south/front; column 0 is west/left. Layer `z` sits at height `z`, with
  `z = 0` at the bottom.
- Camera directions: yaw 0 is the front, camera at `+y` looking north with `+x`
  on its right; yaw grows toward the right/east side; elevation 0 is the
  horizon and 90 is directly above.
- An object's local box is `x ∈ [0,w)`, `y ∈ [0,d)`, `z ∈ [0,h)`. Empty margins
  are trimmed when the object is finalized, so the box is the bounding box of
  opaque voxels.
- Each opaque pixel of layer `z` is a unit cube,
  `[x,x+1] × [y,y+1] × [z,z+1]`; the visible top face of a cube has the pixel's
  colour. A stack therefore renders as an ordinary voxel volume from any
  direction.
- An instance places an object at an integer world origin (the min corner of
  its box) with yaw in {0, 90, 180, 270}. Rotation is about the local origin and
  maps the footprint exactly onto the grid. Tools accept `at` plus an `anchor`
  (`"origin"` or `"ground-center"`) and normalize to origin. No scaling, no
  mirror; mirrored art is a separate object.

### Object, world, palette

- Voxel alpha is 0 (empty) or 255 (opaque). Empty voxels are absent.
  Semi-transparency is out of v0.
- An object version is an immutable trimmed layer stack plus its provenance:
  DSL version, script source, seed, stats and hash. Editing an object creates a
  new version; nothing is edited in place.
- The world is a palette, a set of object versions and a list of instances. It
  is sparse and has no fixed bounds.
- The palette is an ordered list of named colours (hex and optional usage note).
  Voxels carry RGBA directly; the palette is shared design vocabulary, not a
  quantization rule in v0.
- Instances may interleave transparent space freely. Opaque overlaps between
  instances are allowed geometrically but counted and reported as warnings; the
  renderer breaks exact ties deterministically by instance order.
- Default limits: object ≤ 256 × 256 × 128; script run ≤ 5 s and 256 MiB;
  render ≤ 1024 × 1024. The harness enforces per-turn budgets on top.

## 2. Renderer

`render(world, view)` is pure and deterministic. The same canonical function
backs the viewport, library thumbnails, proposal previews and agent renders; an
accelerated viewport path is acceptable only if it is pixel-identical on
fixture scenes.

- Orthographic projection, one ray per output pixel, nearest opaque voxel wins.
- No lighting, shading, blending or anti-aliasing. The authored colour is the
  output pixel. Background is transparent unless a backdrop is requested.
- `of` selects the world, the world within a region, or one isolated object.
- `camera` is a preset — front, back, left, right, top, iso (yaw 45°,
  elevation 35.264°) — or an explicit yaw/elevation around a target. `scale` is
  output pixels per voxel; auto-fit floors to an integer scale by default for
  crisp previews. `exactFit: true` keeps the fractional scale so the
  interactive viewer has identical relative framing at every render
  resolution (fast 400×300 vs full 800×600). Framing auto-fits the requested
  bounds with a small margin unless a target and scale are given.
- `clip: [z0, z1)` hides voxels outside the height range, for scrubbing through
  a stack or inspecting a cut.
- Output is PNG plus metadata (view, bounds, opaque coverage). Renders for the
  model are size-capped (target ≤ 512 px per side).

## 3. Object DSL — v0.1 (implemented in M0)

The shipped surface is documented for script authors in `DSL_REFERENCE.md`.

A script is JavaScript executed in an isolated `node:vm` realm: no filesystem,
network, timers, process, dynamic import or eval; `Math.random` throws and
`Date` is unavailable. Randomness comes from seeded helpers (`rng(seed)`,
`noise2D`, `fbm2D`). The same source, seed and DSL version always produce the
same stack. M0 note: `node:vm` is not a hard security boundary — scripts are
trusted tool calls until M1 moves execution to a worker/isolated runtime.

A script runs as a function body and returns one stack builder. Illustrative
shape (names settle in M0):

```ts
// object script — runs in a sandboxed function body, returns the stack
const s = stack({ w: 17, d: 17, h: 40 });
s.box([7, 7, 0], [9, 9, 10], "#5b3a1e");                  // trunk
s.cone([8, 8], { z0: 9,  z1: 19, r0: 7, r1: 2, color: "#1f5f2a" });
s.cone([8, 8], { z0: 17, z1: 27, r0: 5, r1: 2, color: "#2b7434" });
s.cone([8, 8], { z0: 25, z1: 36, r0: 3, r1: 1, color: "#3d8c3f" });
return s;
```

Surface, by category:

- **direct access** — `get(x,y,z)`, `set(x,y,z,color)`, `fillLayer(z, color)`,
  bounds and occupancy checks.
- **2D shapes**, on one layer or repeated across `z` — rectangle, circle,
  ellipse, line, polygon, flood mask.
- **pixel-art string stamps** — rows of characters mapped to colours; how the
  agent draws small details (windows, faces, leaves, markings) by hand.
- **3D primitives** — box, ellipsoid, cylinder, cone, extrusion of a silhouette,
  loft between layers, sweep along a path.
- **procedural** — value/Perlin noise and fBm, terraces, scatter, repeat.
- **transforms** — translate, mirror, rotate90, copy region.
- **colour** — hex parsing, ramps, shade/mix, ordered dither.

Script errors carry line/column, never mutate the draft object, and are
returned to the agent. One script produces one object and cannot read the
accepted world. Script, seed and DSL version are stored with every object
version, so regeneration is possible and provenance survives replacement.

## 4. Draft, proposals and revisions

- A turn starts against a frozen accepted revision, the base. Every agent write
  goes into a draft overlay over that base; tools read and write the draft.
- `submit_proposal` diffs the draft against the base into typed changes:
  - **object** — add, replace (a new version), remove
  - **instance** — add, move/rotate, remove
  - **palette** — set
- Each change carries a generated preview: an isolated contact sheet for an
  object change, before/after in-world renders for an instance change, swatches
  for palette. Validation (schema, references, limits, non-empty objects,
  unreferenced draft objects, opaque-overlap warnings) runs at submit; an
  invalid draft cannot become a proposal.
- Each pending change locks its target: object changes lock the object, instance
  changes lock the instance, palette changes lock the palette. A new turn may
  not target locked items, nor place new instances of a locked object; existing
  instances keep rendering the accepted version until the change is accepted.
  Disjoint proposals coexist.
- Review is per change or as a batch: Accept or Reject. Accept rechecks the
  current accepted state and the lock; a conflict affects only that change. Each
  accepted change — or an accepted batch — is one revision and one undo step.
  Rejection records the decision and changes nothing. Proposals stay in history
  after resolution; scripts, previews and notes remain inspectable.
- A draft is discarded at the end of its turn, whether the proposal was
  submitted, rejected or accepted. A later turn always starts from the accepted
  world, never from a pending proposal. Revising a pending proposal in place is
  deferred until after the vertical slice.
- Undo/redo affect committed world state only, and keep decision records.

## 5. Agent tools

One tool set shared by every backend. The harness supplies this context with
the user message rather than as a tool: world summary (palette, objects with
dimensions and current versions, instances), the selected object/instance and
viewport camera, attached references, and the DSL reference.

| Tool | Effect | Boundaries |
| --- | --- | --- |
| `run_script({ objectId?, name?, code, seed? })` | Build a new object or a new version of an existing one, in the draft. | Sandboxed; deterministic; returns id, dimensions, voxel/colour stats and line-annotated errors; never touches accepted state. |
| `render_view({ of, camera, clip?, scale? })` | Render the draft (default), the base, or an isolated object. | Returns PNG image(s) plus view metadata; size- and count-capped per turn. |
| `inspect_object({ objectId, layer?, region? })` | Exact slice inspection: dimensions, per-layer occupancy, colours, optional ASCII slice. | Read-only; bounded pages; for debugging what renders hide. |
| `edit_scene({ ops: [...] })` | Typed draft operations: place/move/rotate/remove instance, delete/rename object, set palette. | Validated atomically; no arbitrary code; returns created IDs and warnings. |
| `read_reference({ id? })` | Return stored project reference photos to the model. | Project references only; bounded size/count. |
| `submit_proposal({ summary })` | Freeze the draft diff as a pending proposal with previews; ends editing. | Validates the draft; a turn submits at most one proposal. |
| `web_search`, `web_fetch` | Optional external reference lookup. | Off by default; clipped and recorded when enabled. |
| final message | Chat answer, question, or explanation. | No state change. |

A turn that ends without `submit_proposal` leaves the world untouched.

## 6. Harness

- Thin and backend-agnostic: build context and tool schemas, run the model turn
  against the draft, record everything, return the result. It contains no scene
  logic; validation and authority live in the core.
- Backends: a DeepSeek Chat Completions harness first, then a Codex adapter;
  both must carry images in both directions (user references in, render images
  out). Same tools, same contract.
- One turn at a time. 5-minute inactivity limit and 20-minute turn limit;
  budgets for scripts, tool calls, renders and image bytes. Older render images
  are evicted from model context under budget while staying in the record.
- Recorded per turn: request, supplied context, system prompt, tool schemas,
  every tool call and result (script source, errors, render metadata and
  previews), model text, proposal, decisions, revisions, timing. Not recorded:
  hidden reasoning, raw stream that was discarded, telemetry or training.

## 7. Open — settle before or during M0

*Settled in M0 (25 Dec 2026):* the target niche is sprite-stacked voxel-pixel
worlds; the DSL surface is the one in `DSL_REFERENCE.md`; the orthographic voxel
raycast look is confirmed on six objects and a placed scene.

Still open for M1+:

- **Independent model test**: a model writing a script from `DSL_REFERENCE.md`
  alone and iterating from renders (M0 scripts were hand-written).
- **Backends**: DeepSeek thin harness first; whether Codex comes in v0.
- **Script composition**: whether a script may stamp other library objects
  (e.g. scattering trees on a mountain) or stays a scene-op concern.
- **Palette lint**: surface colour-count warnings and palette tools as a tool.
- **Pending-proposal follow-ups**: revising a staged proposal in place.
- **Naming, project layout and storage** once the app exists.
