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
  density (voxels per metre; default 20, chosen per object by the agent),
  DSL version, script source, seed, stats and hash. Editing an object creates a
  new version; nothing is edited in place. Physical size is `w / density`
  metres etc. See §7.
- The world is a palette, a set of object versions and a list of instances,
  optionally with `metersPerUnit` for metric scenes (e.g. `0.001` = millimetre
  world). Instance scale (world units per local voxel) is 1 in unitless worlds
  and `1 / (density × metersPerUnit)` in metric worlds (density 20 in a
  millimetre world → 50 mm per voxel). It is sparse and has no fixed bounds.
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

- Orthographic and perspective projection use one ray per output pixel by default. The
  nearest opaque voxel wins. Rendering and picking bin projected instance
  bounds into screen tiles in scene order to preserve tie breaking. Tiles
  grow when needed to limit index memory. The app uses a persistent worker
  for interactive rendering and PNG encoding. Camera changes reuse its snapshot.
- Default output preserves authored colour, with a transparent background
  unless a backdrop is requested. Picks always use pixel centres. Thumbnails,
  visible-pixel Diff and default agent renders use the unlit, single-ray path.
- Optional `lighting` belongs to a project default or saved view. Sky fill,
  banded directional sun and warm point lights use world face normals. Sun
  angles follow the orbit camera convention. Shadow rays respect the same
  clip as the eye. A lamp follows an instance ID and optionally a part ID
  or a local voxel. A single legacy `lamp` and an array of up to 1024
  distinct `lamps` are alternative encodings. Each region of a multipart
  source can emit separately. Bulbs exempt their emitting voxels from
  self-shadowing. Automatic lantern regions also allow a one-cell frame
  around the source. Elevated sources can reach up to 15 m. These are
  artistic approximations. Light and haze use metres in metric worlds. Orbit haze starts at
  the front of the projected scene bounds. Perspective uses eye distance.
- Optional `lighting.environment` defines a deterministic directional sky.
  Walk and Fly sample it by world ray direction. Orbit gets a gradient.
  Top and isolated models stay clear. The compositor fills uncovered
  sample weight after geometry rendering, leaving `opaquePixels`, picks and
  Diff independent of sky visibility. Setting `visible:false` preserves
  the time-dependent surface tint and haze colour for transparent PNGs.
  Older lighting records without an environment retain their original
  colours and transparent backgrounds.
- Optional `lighting.bounce` (0–2) adds approximate diffuse fill from
  active lamps in the same `kind:"room"` volume. New studio setups use
  1. Absent fields preserve legacy settings. Room boxes transform with
  their placement. Their union must describe the interior air. The
  implementation skips volumes below 1 m³ by summed box volume, chooses
  the smallest containing room, samples shell wall colours and attenuates
  fill by distance. With shadows enabled, local obstruction reduces fill.
  Optional `ceilings` fills uncovered rays over an indoor perspective eye
  at the top of its room. Clipping and transparent export suppress this
  backdrop. It has no collision, light blocking, pick or geometry coverage.
- Optional `quality` uses subpixel rays. `edges` refines a diagonal pair
  where colours disagree or depth, face or instance changes. `full` uses
  a 2 × 2 grid everywhere. Fractional output alpha represents sample
  coverage only. Voxel opacity stays binary. The legacy `opaquePixels`
  count includes pixels with any coverage. Sampling never changes framing.
- Instances may have different scales (mixed-density scenes, §7). The ray is
  transformed per instance into its local voxel grid; hit distances, occlusion
  and clipping are in world space. `camera.scale` is output pixels per world
  unit (the app converts from pixels per metre); `clip` is in world z (local voxel layers
  for isolated object renders).
- `of` selects the world, the world within a region, or one isolated object.
- `camera` is a preset — front, back, left, right, top, iso (yaw 45°,
  elevation 35.264°) — or an explicit yaw/elevation around a target. `scale` is
  output pixels per world unit, or per voxel for isolated objects. Auto-fit floors to an integer scale by default for
  crisp previews. `exactFit: true` keeps the fractional scale so the
  interactive viewer has identical relative framing at every render
  resolution (fast 400×300 vs full 800×600). Framing auto-fits the requested
  bounds with a small margin unless a target and scale are given.
- `clip: [z0, z1)` hides voxels outside the height range, for scrubbing through
  a stack or inspecting a cut.
- Output is PNG plus metadata (view, bounds, opaque coverage). Renders for the
  model are size-capped (480×360 by default, up to 640 px per side).

### Direct placement edits

`POST /api/placement` requires the current project ID, snapshot ID, one
instance ID and an action (`move`, `copy` or `delete`). Move and copy use
a world-space `deltaMetres` triple rounded to the project grid. A copy has
a fresh ID, the same model and yaw and no inherited collection memberships.
Deletion removes collection references. No action updates the library model.
A running agent, stale snapshot, wrong project or pending review prevents
the edit. Geometry issues introduced by the edit, incomplete checks and
discarding redo history return warnings before any write. The UI resends
the same edit with `confirmWarnings:true` only after a second action.
Each successful edit creates one accepted revision without a proposal.

`POST /api/placement/preview` accepts the same guarded move or copy and
never writes. It returns grid-rounded offsets, contact patches in world
metres and current issues. Intersections use one occupied witness per
pair. Duplicates use the coincident box centre. Losing support under a
different object marks that object's base centre. Contact uses the moving
model's occupied outer faces against the neighbour's exposed voxels and
the ground at Z = 0. The output caps patches at 256 (`truncated`) and
checks at 400,000 candidate face cells plus the usual validation limits.

Optional `snapMetres` is capped at 0.03. A lift considers only bottom
support. A slide (`slide:true`) can also align side faces. The closest
landing takes priority unless already supported. A single grid-representable
correction must pass a complete check without introducing issues or
leaving any on the moving object. The client discards superseded previews,
shows the corrected offset and submits it explicitly to the normal edit
route. Preview responses never confirm warnings.

### Scene lighting and agent control

- `scene_lighting` works on a turn-local preview. `list` groups placements by
  model and pages by 30. `includeUnmatched:true` includes other models.
  Use `objectId` for local bounds and candidate boxes, then inspect parts or
  the script for ambiguous cases. `classify` accepts per-model `rules` with
  named `parts`, inclusive local voxel `boxes` or `exclude:true`. A box rule
  is tied to the model's content hash. Reclassification replaces that
  model's anchor definitions. `adjust` accepts environment settings or
  switches and power for exactly one of `all:true`, `objectId` or
  `instanceIds`. No geometry proposal is needed for display settings.
- With `objectId`, `scene_lighting list` reports `escapeAtHalfMetre` for
  up to eight sources of the first matching placement, including when
  switched off. Each sample checks straight down and 64 directions per
  hemisphere over 0.5 m using the renderer's shadow and emitter rules.
  Fractions include nearby blockers and depend on the defined source.
  They describe geometric clearance, not luminous output. The check
  leaves the staged settings unchanged. Use `adjust` with `bounce` and
  `ceilings` to tune indoor presentation.
- `adjust` accepts a partial `environment`. Decimal `hour` (0–24) sets
  ambient fill, direct strength, angle and haze. Explicit settings in
  the same call take precedence. Lamp switches stay independent. The
  remaining controls are `visible`, `clouds`, `cloudOpacity`, `stars`
  (each intensity 0–1), `cloudScale` (0.25–4), integer `seed` (0–65535)
  and optional `zenith` and `horizon` colours (#RRGGBB). The horizon
  colour also tints distance haze.
- `render_view` defaults to `appearance:"authored"`. Opt into
  `appearance:"environment"` to inspect the staged preview, falling back
  to the supplied studio setup, saved settings or baseline daylight.
  Use `camera:"user"` with a supplied Walk or Fly viewport to check sky
  direction and framing. Both modes share the existing render budget.
- The result is stored on the run. Chat retrieves it on demand for review.
  Only explicit saves write scene defaults or bookmarks. Scene saves
  check the project, snapshot and lighting version. The render endpoint
  accepts a POST body containing `lighting` for large batches. The full
  setup remains in PNG metadata and stays out of that response's HTTP
  metadata header.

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
- **density-aware authoring** — the run exposes `DENSITY` (voxels per metre,
  default 20); scripts that should work at several densities lay geometry out
  from metres and may gate fine details on `DENSITY` (§7).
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
- Object changes have isolated archive previews. Instance changes share a
  single world preview per nonempty side of the proposal. These PNGs are
  best effort. Interactive review renders the current accepted state plus
  the remaining pending changes, including after a partial decision.
- Each pending change locks its target: object changes lock the object, instance
  changes lock the instance, palette changes lock the palette. A new turn may
  not target locked items, nor place new instances of a locked object; existing
  instances keep rendering the accepted version until the change is accepted.
  Disjoint proposals coexist.
- Typed changes stay separate underneath, but review groups related changes for
  presentation (a newly added object together with its placements from the same
  proposal is shown as one card, accepted/rejected atomically as one revision).
  Changes to placements of an existing model are grouped by operation and
  model, with the option to select a single placement for individual review.
- Review is per change or as a batch: Accept or Reject. Accept rechecks the
  current accepted state and the lock; a conflict affects only that change. Each
  accepted change — or an accepted batch — is one revision and one undo step.
  Rejection records the decision and changes nothing. Proposals stay in history
  after resolution; scripts, previews and notes remain inspectable.
- Ordinary turns start from the accepted world. A comment on a pending
  proposal (`POST /api/proposals/:id/comment`) seeds the next draft with
  its pending changes applied to the current accepted revision. Conflicts
  prevent starting from a partial replay. The accepted revision remains
  the diff base. Only the proposal being revised releases its locks for
  this turn. A new complete submission supersedes the earlier proposal
  (`new.supersedes`, `old.supersededBy`) and retires its pending changes.
- Undo/redo affect committed world state only, and keep decision records.

## 5. Agent tools

One tool set shared by every backend. The harness supplies this context with
the user message rather than as a tool: world summary (palette, objects with
dimensions and current versions, instances), the selected object/instance and
viewport camera, attached references, and the DSL reference.

| Tool | Effect | Boundaries |
| --- | --- | --- |
| `run_script({ objectId?, name?, code, seed?, density? })` | Build a new object or a new version of an existing one, in the draft. | Sandboxed; deterministic; density defaults to 20 voxels/m; returns id, physical dimensions, voxel/colour stats and line-annotated errors; never touches accepted state. |
| `validate_scene({ scope?, sinceRevision?, models?, instanceIds?, groupId?, support?, groundZ?, clearance?, offset? })` | Compare the draft with the current accepted revision or an earlier one. | Default `changes`, full `scene` or `targets` with selectors. Up to 20 findings per page. |
| `measure({ a, b? })` | Read a draft placement's bounds and size or measure the shortest distance between two instance boxes or points in metres. | Targets are placement ids or XYZ triples. Axis gaps and overlaps describe bounding boxes. An overlapping box may contain empty space. |
| `probe({ origin, direction, maxDistance })` | Trace a normalized ray to the first opaque draft voxel. Return the placement, local voxel, surface position, distance and face normal. | Metres. A miss returns `{hit:false}`. A ray starting inside a solid reports distance zero with no entry normal. Equal-distance hits follow placement order. |
| `query_scene({ objectId?, bounds?, groupId?, candidateId?, offset?, listGroups?, suggestGroups? })` | Filter draft placements by model, intersecting box in metres or group. Use `listGroups:true` with offset alone for group summaries. Use `suggestGroups:true` with offset alone for temporary candidates. Filter by `candidateId` to inspect members. | Pages of 40 placements, 20 groups or 8 suggestions. Collection members supplied only by descendants have `inherited:true`. |
| `organize_scene({ upsert?, remove?, promote? })` | Stage 1–24 group definitions, removals or promotions. Each promotion takes `{candidateId,id,label?,purpose?}` with an unused group id. Stale candidates fail the whole call. Fixed regions nest under the tightest unambiguous containing region. Use id, label, kind, optional parentId and purpose. Collections take instanceIds. Regions take bounds {min,max} in metres and optional keepClear. | One reviewable `set_groups` change locks the group definitions together. Parents must share a kind. Collections include descendant members. Regions require full box containment. A group selection uses `{kind:"group",groupId}`. |
| `patch_script({ objectId, find, replace })` | Apply one unique literal replacement and rebuild with the current seed and density. | Same locks and run budget as `run_script`. |
| `render_view({ camera?, of, objectId?, view?, yaw?, elevation?, target?, clip?, size? })` | Render the draft world (default), the accepted base world, or one draft object alone. | Use `camera:"user"` alone with draft/base to reproduce the displayed framing. Returns a PNG image inline to the model plus metadata; default 480×360, max 640×640; 12 per turn. World target/clip in metres; object target/clip in local voxels/layers. |
| `inspect_object({ objectId, layer?, region? })` | Exact slice inspection: dimensions, per-layer occupancy, colours, optional ASCII slice. | Read-only; bounded pages; for debugging what renders hide. |
| `annotate_parts({ objectId, parts?, replace?, reuseBase? })` | Store parts immediately by voxel hash. Supply parts or explicitly reuse the accepted labels on a recolour. | Reuse requires an unannotated version with identical occupancy, dimensions and density. Check label meaning separately. |
| `list_parts({ objectId?, of? })` | List semantic parts, boxes and volumes from draft or base. | Read-only. |
| `inspect_selection({ selection, instanceId?, layer?, region? })` | Exact geometry of a selection group by id/label: world bounds, per-instance local voxel bounds/counts, optional ASCII slice limited to selected voxels. | Read-only; bounded. |
| `read_object_script({ objectId, find?, offset?, full? })` | Read a draft script or 3,200 characters around a literal match or offset. | Above 6,000 characters the default is paged. Use nextOffset or request full source explicitly. |
| `propose_object_edit({ summary, suggestedName?, suggestedId? })` | Object-edit tab only: record the candidate's summary and suggest a name/id for saving as a new object; ends the edit proposal for review. | Never available in Scene/plan turns; candidates are sandboxed per model (`object-edits.json` + content-addressed voxel blob) and only become world revisions through the Save actions. |
| `refine_step({ reason, subtasks })` | Split the current approved step into 2–4 parts before edits. | Call alone. Ends the turn without running a child. |
| `save_artifact({ id, summary, rows, models? })` | Save keyed JSON for the current plan before edits. | Immutable ID, measurements and assumptions with units and source IDs. |
| `read_artifact({ id?, keys?, step?, runId?, find?, offset? })` | Browse plan rows, search a previous step report by subtask ID or a linked follow-up by run ID. | Resume using nextOffset. |
| `calculate({ code?, use?, params?, models?, uses?, kind?, saveAs?, summary?, input?, id?, compact? })` | Run a function body or a saved version on the current draft. | Value, batch or check. Artifact input and output require a plan workspace. |
| `procedures({ action?, id?, offset? })` | List or read versions, get API help, promote, watch or unwatch. | References use exact name@version. |
| `apply_batch({ batchId })` | Stage the last successful simulation in this turn. | Single-use, bound to the draft. Requires normal proposal review. |
| `plan_tasks({ goal, subtasks })` | Adaptive plan mode: propose a user-validated step-by-step plan (goal + 1–12 ordered subtasks) for genuinely large/multi-part work; validates and saves a pending plan and executes nothing. | Call alone before building; after a plan is created in a turn, other mutating tools are refused for that turn. Instructions ≤6000 chars; reference ids named in an instruction are attached when that step runs. The user approves/rejects/requests changes and runs steps one at a time via `/api/plans/:id/*`; each step is its own turn producing its own proposal for separate acceptance. |
| `edit_scene({ ops: [...] })` | Typed draft operations: `place` / `move` / `remove` instance, in metres (`anchor: "ground-center"` default or `"origin"`), yaw 0/90/180/270. | Use `dryRun:true` to validate a hypothetical batch against the current draft. Repeated `place` accepts `count` and a three-axis `spacing` vector in metres with automatic ids. Up to 60 expanded operations, validated atomically; returns created/updated/removed IDs. Object delete/rename/set_palette allowed by the contract, not exposed as tools in M1. |
| `read_reference({ id? })` | Return stored project reference photos to the model (or list them). | Project references only; bounded size/count. |
| `add_reference({ url, title?, caption? })` | Download a direct PNG/JPEG/WebP/GIF image URL into project references and show it in chat. | http/https only, private hosts refused, ≤ 5 MB, 6 per turn; returns the image to the model too. |
| `submit_proposal({ summary })` | Freeze the draft diff as a pending proposal with previews and `focusBounds` (changed region); ends editing. When revising a pending proposal, the new proposal supersedes it. | Validates the draft and locks (ignoring the revised proposal's own locks); a turn submits at most one proposal. |
| `web_search`, `web_fetch` | DeepSeek Search / Fetch lookups for references and facts. | Enabled by default in M1 (`DEEPSEEK_WEB_TOOLS=0` disables); clipped (≈12k chars) and recorded. |
| final message | Chat answer, question, or explanation. | No state change. |

A turn that ends without `submit_proposal` leaves the world untouched.

## 6. Harness

### Object-edit sandbox (library editing)

- `runAgentTurn({ objectEdit: { objectId } })` runs a sandboxed turn for one library model: isolated session containing only that model (candidate if present, else accepted version), dedicated context/system prompt (`OBJECT EDIT TAB MODE`), object-only tools (`run_script` and `patch_script` target-id only, `inspect_object`, `list_parts`, `annotate_parts`, `read_object_script`, `render_view` object-only, references/web, `propose_object_edit`), separate persisted message thread (`object-edits.json`), and no main-chat pollution or world changes.
- UI mode separation: selecting a model in the Objects library only opens a sidebar inspector (thumbnail + stats + placements + parts) without touching the viewport or chat context; full isolated editing starts only via **Edit object**, shown with an accent mode banner (`Object edit · id — sandboxed model edit`, Back to Scene), tinted assistant chrome and hidden scene-only tools. **Place in scene** attaches a model reference, switches to Scene/Instances with tab highlighting synchronized, selects existing placements of that model as an instances selection group (reusing normal instance selection; highlighted in the viewport overlay and sidebar list), frames the camera on them, and focuses the Scene composer.
- Candidate versions are stored as content-addressed voxel blobs plus `ObjectEditCandidate` metadata (summary, suggestedName, suggestedId, baseHash, original base object metadata for conflict checks). Server endpoints under `/api/object-edits/:id/` handle `chat`, `save-update` (replace_object revision; all placements of the model update; blocked when the model/its placements have pending locks), `save-new` (add_object revision under the agent-suggested slug/name, unique suffix if needed; original untouched; optional parts annotations keyed by hash carry over), and `discard`. `/api/render?view=object&objectId=…&variant=accepted|candidate` renders the isolated model in the same metre-based camera space as the world viewport.
- Scene chat accepts `modelRefs` (library objectIds); context lists them as **SELECTED MODELS** (definitions, not placements), with placements count, and the prompt explains placement via pins/areas + words and batch instructions like “all chairs like this”. Object edits are instance-first in the Instances sidebar; Objects is the library + inspector.

- Thin and backend-agnostic: build context and tool schemas, run the model turn
  against the draft, record everything, return the result. It contains no scene
  logic; validation and authority live in the core.
- Backends: the DeepSeek Chat Completions thin harness is implemented (streaming
  SSE, tool-call accumulation, images both ways, Search/Fetch web tools); a
  Codex adapter is planned on the same tools and contract.
- One turn at a time. 5-minute inactivity limit and 20-minute turn limit;
  each turn allows 16 scripts, 12 renders, 6 new references and 48 model
  steps. Scene turns and approved steps have 64 regular tool calls. At
  exhaustion, only one additional `submit_proposal` attempt is allowed,
  including within a batch. It requires the usual validation and locks and
  consumes no extra model steps beyond the limit. The agent gets a warning
  with eight or fewer regular calls or three or fewer model steps left.
  Unsubmitted scene edits expire at turn end. A budget stop with unsaved edits
  is recorded as an error. Object editing retains its 48-call limit and
  persistent candidate. The model sees user attachments, the two most recent
  distinct renders and up to three recent distinct tool reference images.
  Older tool images remain on disk. Above 40 placements the initial context
  lists model counts and selected placement details. Use `query_scene`
  to retrieve the rest.
- **Adaptive plan mode / subtasks**: plan mode is not always on. The lead uses
  `plan_tasks(goal, subtasks)` only for genuinely large or multi-part requests;
  single-object edits, questions and small follow-ups are handled directly.
  `plan_tasks` validates and saves a `pending_approval` plan (`plans.json`:
  goal, 1–12 ordered subtasks, original request text/referenceIds/selection
  groups and selected model ids) and executes nothing; the turn ends with a message asking the user
  to validate the plan, and further mutating tools are refused for that turn.
  The user approves (starts step 1), rejects, or comments to request changes
  through the unified chat composer (agent calls `plan_tasks` with a revised
  plan, superseding the old pending plan). The plan panel shows only active
  plans (pending approval / approved); completed, rejected or cancelled plans
  leave the panel and are summarized in the History tab alongside concise
  revision and proposal summaries. Each approved step runs in its own turn (`planStep`): focused context
  with original request, plan progress, current subtask instruction and the
  current accepted world (earlier accepted steps included), step-mode system
  prompt, `plan_tasks` unavailable, normal building/review tools and one
  `submit_proposal`; reference ids named in the instruction are attached to
  that step's context, falling back to the original attachments when none
  are named. `planView` derives effective step statuses from proposal
  statuses (`awaiting_review` while the proposal is pending, then
  accepted/partial/rejected); the next step can run only after earlier steps
  are resolved, a failed step can be retried or skipped, and a plan can be
  cancelled. Chat messages carry `planId`/`planSubtaskId`/`planStepIndex` (or
  `revisesPlanId`); state exposes `plans` with effective statuses; the chat
  panel renders validated plan cards (steps, instructions, statuses, approve/
  reject/run-step/skip/cancel/request-changes, review-proposal shortcut).
- **Step refinement** uses one level of children and at most 24 executable
  steps per plan. The harness assigns IDs and stable labels, preserves
  the parent instruction and criteria, and keeps earlier decisions, later
  tasks and original run links. Children inherit parent reference mentions
  when their own instructions name none. The server installs a validated
  split as one plan write. `POST /api/plans/:id/split-step` follows the same
  sequencing checks as run-step. Include the current subtaskId with the
  index to reject stale controls. Recovery after an output limit offers
  only read_artifact and refine_step, drops large tool transcripts and
  images and never replays partial tool calls.
- **Validation coverage** uses the union of selected placement identities
  from both revisions, including removed members. Test those targets against
  the entire spatial index and keep-clear volumes. With support enabled,
  include objects resting on affected platforms. The agent receives one of
  `checked`, `not_checked` (empty scope) or `incomplete` (budget exceeded).
  Only a completed check carries finding counts.
- **Plan workspace** lives at `workspace/<plan-id>.json` inside the project.
  It stores up to 48 artifacts with up to 48 KB per table and 4 KB per row.
  Writes persist independently of geometry. Each carries its source step,
  run and snapshot. An optional list of model IDs scopes freshness to voxel
  hashes, density, parts and placements. Otherwise any snapshot change
  marks the result stale. Stale rows can be inspected but cannot directly
  feed a calculation. The prompt includes up to five recent summaries and
  three short report hints. Earlier answers and proposal summaries remain
  available in 3,200-character pages. The old history tool stays bounded.
  Reports use the proposal's own run, including revisions made through
  comments. Compare accepted targets to current geometry, and flag later
  changes and unaccepted items. A direct message mentioning a single
  matching next step or round by number can share the workspace without
  advancing the plan. Comments follow the proposal. The prompt includes
  at most three recent follow-ups. The catalog retains older ones.
- **Calculation** is available in ordinary scene turns and approved steps.
  Supply a synchronous JS function body up to 12 KB. Inputs are `params`
  (JSON object up to 4 KB), `placements` (instances for the specified model
  IDs) and `rows` (optional fresh plan artifact). The read-only `scene`
  methods are instances, models, groups, parts, measure, probe, sample and
  contacts. Use `procedures({action:"api"})` for signatures. Positions use
  metres with Z up. Sample uses local voxel indices. Return finite JSON up
  to 5 KB inline. Structured values, large outputs and `compact:true`
  results receive a turn-local ID. Call `scene.result(id)` from scratch
  code to access them. Larger outputs automatically return only the handle
  and size. Oldest entries expire above 512 KB. Dependencies propagate
  through calculations, and stale reads fail. Saved procedures cannot
  depend on ephemeral IDs. During a plan, supply id and summary to save larger
  keyed results on the accepted scene before editing.
- Each run uses a disposable Node child with permissions restricted,
  empty environment, a fresh VM context and JSON messages. Limits are
  1.5 s evaluation, 2.5 s parent timeout, 1,024 requests including at most
  12 contact queries, 4 MB of replies and 64 KB of result data. These are
  guardrails for trusted local projects. Hostile code requires stronger
  isolation and OS resource limits.
- **Saved procedures** live in `workspace/procedures.json`. A successful
  `saveAs` with summary creates a new version with its default inputs.
  Versions are plan-local until promoted or project-wide when created
  outside a plan. At most 128 stored versions, 64 visible at creation.
  Invoke with `use` and optional replacement params. Declare up to eight
  value helpers in `uses` including transitive dependencies. Call with
  `scene.call("height@1",{x,y})`. Helpers only see their explicit parameters
  and scene queries. The prompt carries at most four recent summaries.
- **Batches** return up to 512 expanded edit_scene operations. The native
  atomic path checks locks, simulates collisions and support, and returns
  counts, a sample and a token. Incomplete validation or a failed batch
  leaves no token. Findings are advisory. A new simulation replaces the
  previous token. Applying rechecks the draft and locks before staging.
- **Checks** return issue strings up to 300 characters each, or an empty
  array on success. Explicitly watched versions rerun at proposal submission
  if observed models, placements or groups changed. Results record counts,
  up to three examples or an error. Checks are advisory and never block
  review. The History inspector fetches source on demand and can unwatch
  a check. There is no browser endpoint for running code directly.
- Recorded per turn: request, supplied context, system prompt, tool schemas,
  every tool call and result (script source, errors, render metadata and
  previews), model text, proposal, decisions, revisions and timing. Run
  records include model call duration and image count, serialized request
  bytes and provider usage when available. Hidden reasoning and discarded
  stream data are excluded.

## 7. Scale, density, LOD, refinement and cameras

Core support for physical scale, mixed density and perspective rendering
is implemented. Automatic LOD selection and dedicated refinement operations
remain proposals.

### Physical units and density

- Physical truth is metres. A world optionally sets `metersPerUnit` (e.g.
  `0.001` for a millimetre world) so instance origins are integer millimetres;
  unitless playground worlds keep one world unit = one voxel.
- Every object declares `density` in voxels per metre (default 20 = 5 cm
  voxels). The agent chooses the right density per object and explains it — it
  is not a global user setting. Formula: `voxels = round(metres × density)`;
  physical size = `w / density` metres.
- Starting palette for the agent (guidance, not a hard rule): landscape /
  backdrop 1–4 vox/m; building shells and terrain 5–10; rooms and furniture 20
  (default); hero rooms / detailed furniture 40; tabletop props 80–160. Use ×2
  steps to keep relative voxel sizes clean; keep objects in the same foreground
  within one or two tiers and reserve coarse density for background or
  deliberate distance detail.
- Examples: a 4 m × 3 m room at 20 vox/m → 80 × 60 voxels; 2.5 m height →
  50 layers; a 20 cm wall → 4 voxels; a 0.9 × 2.1 m door → 18 × 42; a 9 × 5 m
  floor at 20 → 180 × 100 × 50 cells; a 15 cm pen at 80 vox/m → 12 × 1 × 1
  voxels.
- Physical size and screen size are separate: under orthographic projection
  screen size = metres × zoom (px/m). Density controls detail granularity, not
  apparent size.

### Progressive refinement

- Resolution grows with need, not upfront. A city starts with coarse
  facade/massing objects (e.g. 10 vox/m); when a building becomes explorable,
  interior detail arrives as higher-density objects inside it (room floors at
  40 vox/m, a lift panel at 160 vox/m as its own small object) or as a new,
  denser version of the same recipe. There is no requirement to model a lift
  button when the first task is the skyline.
- Objects stay immutable versions. Refining creates a new version at a higher
  density (or an additional fine-grained object placed in the same physical
  world); the low-density version may be kept as an LOD tier. When a recipe
  preserves physical extents, existing instances keep their world origin and
  footprint and their derived scale updates automatically; review shows
  before/after renders like any other staged change.
- Object caps stay per object (256 × 256 × 128 today); large buildings are
  composed from parts rather than one giant grid. Attachments (children that
  move with a parent) are planned; until then interiors are ordinary instances
  positioned in world coordinates.
- Scripts that want to support multiple densities read `DENSITY` (the run's
  voxels per metre) and lay geometry out from metres, gating fine details on
  density; a script that ignores it has one native density.

### Levels of detail

- An object family may keep variants generated from the same recipe + seed at a
  density ladder (e.g. 10 / 20 / 40 / 80 vox/m). LOD is chosen per render from
  the projected voxel size: finest variant whose projected voxel is at least
  ~2 output pixels, else the coarsest. Projection is `scale × worldUnitsPerVoxel`
  for an orthographic camera. For a face parallel to the image plane in
  perspective, use `focalPx × voxelSizeMetres / depthMetres`, where
  `focalPx = imageHeightPx / (2 × tan(verticalFov / 2))`. With enough tiers
  this aims for roughly 2–4 px per projected voxel and reduces distracting
  jumps in apparent pixel size ("mixels").
- The selected LOD is deterministic, reported in render metadata, and can be
  forced for a review. The interactive viewer may apply hysteresis so tiers do
  not flip while zooming. LOD selection is not required for M1: one native
  density per object already handles role-based resolution.

### Perspective navigation

- Walkthrough uses a perspective camera: eye position in world units,
  yaw/pitch, vertical field of view; rays start at the eye and pass through
  pixel centres. The per-instance ray transform and DDA are reused unchanged.
  Orthographic stays the default and canonical projection for object previews
  and review renders; perspective serves walkthrough and agent interior views
  ("look from the doorway").
- Physical units make navigation well-defined: eye height (~1.65 m), step
  height, door widths and voxel collision. Walk and Fly controls are available.
  Walk uses a local occupancy grid. Saved views use metre-based camera coordinates.
- Backdrops: under orthographic projection distance does not shrink anything,
  so an outdoors view in a diorama is a coarse set piece placed behind the
  window opening (walls occlude it normally). Under perspective, a real
  distant landscape can be authored at low density at real distances.

### Status

- Implemented in core: object `density`, world `metersPerUnit`, derived
  per-instance scale, mixed-density raycast rendering, `DENSITY` in scripts,
  world-space clip.
- Implemented perspective/walkthrough slice: `PerspectiveCameraSpec`
  (eye/yaw/pitch/fov/near/far + basis/ray helpers), `RenderOptions.perspective`
  pinhole rendering through the same per-instance DDA (nearest hit, near/far
  clipping, mixed densities, clip), metre-grid navigation data
  (`buildNavGrid`, packed occupancy bitset), walk helpers (ground-prioritised
  `findWalkStart`, `navFloorHeight`, `bodyCollides`, `moveWalk` with floor
  following, step height, wall collision and axis sliding), and eye-height
  presets (`WALK_PRESETS`: Adult 1.65 m, Child 1.1 m, Cat 0.28 m, Lie down
  0.22 m). App endpoints: `GET /api/render?projection=perspective&eye=…`
  (metres) and cached `GET /api/nav?center=x,y,z`. Walk loads an 8 × 8 × 12 m
  window at 5 cm resolution and recentres it while moving. Occupancy uses
  overlapping opaque voxels, including sub-cell surfaces. The legacy endpoint
  without a centre still enforces a whole-world cell cap. Fly skips grid
  loading and allows vertical motion. Both support scoped proposal review,
  perspective picking and settled-frame comparisons at a fixed eye and FOV.
  Walk collision always uses the accepted snapshot. The app serves the same movement module
  used by core tests at `/walk.js`.
- `POST /api/views` saves or removes a named 4:3 camera in `views.json`
  using the project ID and current snapshot ID. A saved view stores a
  selection camera in metres, navigation mode, optional eye preset and
  reference overlay, plus the source revision. It has no proposal lock.
  Restoring it keeps the current review scope. Walk poses are rechecked
  against current occupancy, falling back to Fly at the same eye if blocked.
- `GET /api/render` with `capture=1` requires a matching `sceneKey`. Its PNG
  carries an uncompressed `Ash` iTXt chunk with revision and frame metadata.
  Photo alignment is a client overlay, excluded from PNGs, picks and agent input.
- Open work includes a custom eye-height slider, arbitrary
  agent camera placement, LOD resolution, refinement and attachments.

## 8. Selection, semantic parts and gravity

Settled 25 December 2026. Geometric selection (instances/object sets, pin,
view area) with the raw + snapped-ready selection data model is implemented in
the first slice; semantic parts, snapping and script part declarations are
specified here and arrive incrementally.

### Two selection modes

- **Geometric selection** (always available): a pin (surface point), a set of
  instances or objects, or an area (a rectangle in the current orthographic
  view, optionally restricted by a world height range) resolved by raycasting
  into visible voxels. It supplies exact world-space bounds and per-instance
  local voxel bounds without needing any labels.
- **Semantic parts** (grows lazily): named regions or volumes over an object
  version — rooms, wall runs, doors, windows, furniture pieces — with kind,
  optional parent and hierarchy. Part geometry is always an exact voxel
  region or volume box; semantics never replace geometry.

### Selection groups

A message may carry several numbered selection groups (`sel-1`, ...; labels
such as "area 1", "pin 2", "instances 3"; one colour per group). Each group
stores the raw seed (displayed camera, clip and rectangle/pixel/ids) and
the resolved summary against the accepted snapshot or the proposal After
snapshot. The app checks scene keys on picks and submissions to catch stale
frames, including revision numbers reused after undo. A summary includes kind,
bounds in metres, hits per instance (visible voxel count, local voxel bounds),
pin voxel, and a reserved `snappedParts` list for semantic part references.
Selections are context hints, not permissions: edits remain typed changes
validated and reviewed as before. They are snapshotted with the user message
and run record so history and replay keep the exact referents.

### Semantic parts

- Unified part shape: `{ id, kind, label?, parent?, objectId, objectHash,
  geometry: voxelRegion | volumeBox, source: "script" | "agent" | "user" }`.
- Sources, in precedence order:
  1. **script-declared** parts — a part-declaring API in the DSL;
     authoritative, regenerated with the object, portable across densities,
     stable ids usable as task boundaries for subagents;
  2. **agent-derived** annotations for existing/imported objects — coarse
     first (rooms, walls, doors, windows), refined on demand, written on the
     fly when an area selection needs meaning;
  3. **user hints** — named pins/areas.
- Derived annotations are project metadata keyed by object hash, not world
  revisions; they go stale when the object version changes and are cheap to
  add, correct or discard. Script-declared parts travel with the object
  version itself.

### Gravity (semantic snapping)

- When parts exist, selection gestures gently snap to them: hover reveals the
  candidate part; a click selects the most specific part at the current zoom;
  an area drag snaps to a part when the area mostly encloses it (with a modest
  expansion limit) and previews the snap before release.
- Hold Alt/Option (or toggle exact) to bypass snapping; the raw seed is always
  kept. A snapped selection stores both `snappedParts` and the raw seed so the
  user can detach and the agent can inspect sub-regions. Granularity follows
  zoom and is changeable via a breadcrumb / cycle over overlapping candidates
  (surface part vs containing space).
- Volume parts (rooms, corridors) coexist with voxel parts (walls, doors,
  windows); clicking resolves surface parts and containing volumes as separate
  candidates.

### Agent affordances

- Selection groups are included in the turn context (id, label, kind, bounds,
  hits, pin). Tools: `inspect_selection` (exact selected voxels, per-instance
  local bounds, optional ASCII slice restricted to the selection),
  `read_object_script` (to make precise edits to generated objects), and
  `render_view` with a `selection` focus (camera framed on a selection).
  Agents may derive parts on the fly from area selections (`annotate_parts`
  in a later slice) and should state assumptions when an edit must extend
  beyond the hinted selection.
- Decomposing an object into separately editable instances (e.g., extracting
  doors/windows from a shell object) is an ordinary staged proposal.

### Review in the viewport (implemented with slice 2)

- Proposals carry `focusBounds` — the world-space bounds of the changed voxels
  (for object replacements: the bounding box of voxels whose colour differs) or
  placed/moved/removed instances. When a proposal arrives the viewport switches
  to the After view framed on that region.
- A review panel above the viewport shows the proposal, a **Before / After**
  toggle that keeps the same camera (Before = accepted world, After = proposed
  world), per-change Accept/Reject, Accept all / Reject all, and a “Comment in
  chat…” shortcut. The single chat composer sends the comment (routed via a
  target chip), starting a revision turn (§4).
- **Selection labels and walk picking**: default labels use the actual instance/object names (single instance `bed`; multiple `bed +1` with `Instances: bed, bedroom` in the summary; objects likewise) instead of generic `instances N`; overlay tags are drawn per matched instance name. Consecutive instance/object toggles are queued so rapid multi-selection cannot race. In Walk mode pin/area selections use a perspective selection camera (`projection: "perspective"`, eye/yaw/pitch/fov/width/height); `/api/pick` and `/api/select` cast perspective rays (`pickPerspective`) and overlays project selection bounds through the same perspective camera.
- **Instance-scoped semantic parts**: a part selection seed may carry
  `instanceId` (`{ kind: "part", objectId, partId, instanceId? }`); with it the
  selection resolves to the part boxes on that one placement (bounds, overlay,
  context mention `on object/instance`), without it to the part across all
  placements of the object. Snapped pin/area part refs include `instanceId` as
  well, and Part-mode clicks select the part on the clicked instance. The
  Instances sidebar shows each placement with the object's semantic part
  hierarchy (parent/child indentation) and selects instance-scoped parts;
  Objects is the model library and its part chips target all placements.
- **Selecting inside the proposition**: in the After view, Object / Part / Pin /
  Area selection resolves against the proposal's preview world (`/api/pick` and
  `/api/select` accept `proposalId`), so newly added or modified/placed objects
  and semantic parts can be selected and overlaid. Selection groups carry
  `view: "proposal"` + `proposalId`; when sent with a proposal comment they are
  resolved against the preview world and included in the revision turn's
  context (labelled as selected in the proposed After view) and chat message.
- Chat cards remain as concise history/entry points (no embedded before/after
  thumbnails — those are redundant with the viewport Before/After view and take
  chat space; preview images are still generated and stored for records); pending
  cards offer a **Review in viewport** shortcut. The viewport panel is the primary
  review surface, while agent interaction stays in the single chat composer.

### Status

- Implemented in slice 1: geometric selection (instances/object sets, pin,
  view-area), numbered selection groups with the raw + snapped-ready data
  model, snapshot + chat/run persistence, `inspect_selection`,
  `read_object_script`, `render_view` selection focus, viewport overlays.
- Implemented in slice 2: agent-annotated semantic part index keyed by object
  hash (store `semantics.json`, merged into loaded object versions),
  `annotate_parts` / `list_parts`, the context listing parts per object,
  semantic snapping of pin/area selections (part must contain ≥ 60% of the
  visible picks; ties prefer the smaller-volume part — e.g. door over room),
  explicit `part` selection groups, Part selection mode and a parts list in the
  Objects sidebar, `/api/pick` returning the semantic part under the cursor, and
  viewport review with Before/After + comment-to-revise.
- Planned: script-declared parts via a DSL `part()` API, hover/live gravity
  with Alt/Option bypass and breadcrumb/cycle, decomposition proposals,
  world-level room spaces spanning objects, subagent task splitting.

## 9. Open — after M1

*Settled in M0 (25 Dec 2026):* the target niche is sprite-stacked voxel-pixel
worlds; the DSL surface is the one in `DSL_REFERENCE.md`; the orthographic voxel
raycast look is confirmed on six objects and a placed scene.

*Settled 25 Dec 2026 (post-M0):* physical scale + per-object density (default
20 vox/m, chosen by the agent) and mixed-density instance scaling are in the
core; perspective walkthrough is the intended navigation mode (§7).

*Implemented in M1 (25 Dec 2026):* local app (browser UI + app server), project
folder storage (JSON + content-addressed voxel blobs in `objects/`; revisions,
proposals, previews, references, runs, chat), draft/proposal/review/revision
engine with locks and conflicts, the M1 tool set above (including
`add_reference` and web tools), DeepSeek streaming thin harness, scripted
`--mock` client, reference image upload. DeepSeek vision (reference images and
`render_view` images) requires the vision-capable `deepseek-flash` model —
DeepSeek's alias for the latest Flash family (currently V4.1 Flash) and the
M1 default for every model call; text-only models such as `deepseek-v4-pro` ignore image parts and
the app shows a warning when one is configured. The app blocks review/undo/chat
mutations while an agent turn is running. Single open project per server
(`--project`).

Still open after M1:

- **Navigation** improvements include saved viewpoints and custom eye heights (§7).
- **Refinement and LOD**: density-upgrade/refinement operations, parent/child
  attachments, LOD resolver + hysteresis, density-parametric sample scripts.
- **Codex adapter** beside the DeepSeek thin harness.
- **Semantic parts**: DSL `part()` declarations, hover/live gravity with exact
  bypass, granularity drill-down, decomposition into separate objects; manual
  script or pixel editing; palette lint; sprite-sheet/direction export;
  multi-project library.
- **Hardened sandbox** (worker/isolated runtime) before untrusted script use.
- **Real-API acceptance run**: an actual `DEEPSEEK_API_KEY` session with
  `deepseek-flash` on a real prompt + reference images (M1 was verified against
  the mock client and a fake DeepSeek SSE server).
