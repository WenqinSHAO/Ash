# Ash engineering guide

Keep player instructions in the [Studio guide](README.md), open questions in the [roadmap](ROADMAP.md) and dated results in the [retrospective](RETROSPECTIVE.md). This page records invariants that cross module boundaries. When changing a limit or tool, update its implementation, model-facing description and tests together. Avoid maintaining a second tool schema here.

## What owns the world

- [World and object versions](src/core/model.ts) use +X east, +Y south and +Z up. Instances have integer world origins at the minimum corner of the rotated footprint and quarter-turn yaw. A metric world uses `metersPerUnit` (0.001 for millimetres). In legacy unitless worlds each voxel spans one world unit. Scene tools commonly take metres. Convert once at the boundary.
- A model’s local grid has its own density in voxels per metre. Divide local dimensions by density to obtain metric size. A change to a shared model can affect many placements. Keep instance identity separate from object version and semantic labels.
- [Object scripts](src/dsl/sandbox.ts) return one stack. Source, seed, DSL version and density describe how to rebuild it. The [DSL reference](DSL_REFERENCE.md) also goes to the agent. Treat edits to it as prompt changes. Use trusted inputs only. Node’s VM does not provide a hardened security boundary.
- [Parts](src/core/semantic.ts) describe an object locally. [Collections](src/core/groups.ts) follow members. Regions are fixed volumes with containment rules. A keep-clear volume can be useful while empty. Test actual intrusion even when the offending object is only partly inside. Treat discovered groups as suggestions until reviewed.
- [Spatial queries](src/core/spatial.ts), [contacts](src/core/contacts.ts) and [validation](src/core/validation.ts) have different meanings. Bounds narrow the search. A hit along a ray establishes occupancy on that line. A single contact establishes touch. Neither proves stable support or visual intent. Verify candidate batches against neighbours and protected spaces.

## What changes on a turn

1. [Project storage](src/store/project.ts) owns accepted snapshots and separate review, reference, brief, plan, run and workspace records. Scene undo can revisit a revision number on a divergent history. Bind derived data to snapshot identity and relevant dependencies.
2. [Harness](src/agent/harness.ts) builds a scoped request from the current world, user intent and available evidence. [Tool schemas](src/agent/tools.ts) vary by mode and provider. Inspection, object editing, planning and a normal Scene request have different authority. Preserve the final submission path when limiting work.
3. [TurnSession](src/agent/session.ts) isolates changes. [Review](src/agent/review.ts) handles locks and decisions. A comment can revise a pending proposal. Keep unrelated pending work and distinguish a superseded record from an independent rejection. Apply decisions at the selected scope and recheck dependencies for partial acceptance.
4. [Plans](src/agent/plan.ts) organize separate turns. Split before editing. A checkpoint is private. [Recovery](src/agent/recovery.ts) verifies active plan, step, run, snapshot and locks before restoring it. Ordinary prose promising a later submission cannot restore a draft.
5. [DeepSeek](src/agent/deepseek.ts) can batch calls. [Codex](src/agent/codex.ts) uses an ephemeral app-server thread with Ash tools. Compare completed work and model wait separately from dispatch count. Preserve explicit provider choice and report failures.

### Which memory to use

With `--workspace`, ordinary Scene builds and approved execution steps use the [coding workspace](src/agent/coding-workspace.ts) for general computation. Codex retains its ephemeral isolated thread with native host tools disabled. The mounted [SDK](src/agent/sdk/README.md) exposes the engine and a read-only draft. Keep shell, Git, file reads and compilation inside Bubblewrap. Never evaluate workspace code or follow checkout symlinks on the host. File-based edits pass back through the same session locks, checkpoints, review and submission as normal edits. Existing watched checks still run. The Git head describes working files independently of the accepted snapshot. Recheck assumptions even if the revision number matches.

| Lifetime | Mechanism | Recheck |
| --- | --- | --- |
| One calculation or turn | `calculate` runs a bounded program. Use `scene.result` for previous results. | Query allowance, result size, world being inspected |
| Later plan steps | [Workspace](src/agent/workspace.ts) stores keyed measurements, provenance and report pages. Save accepted measurements before editing. | Snapshot, dependencies and staleness. Read the relevant rows beyond the summary. |
| A repeated computation | [Versioned procedures](src/agent/procedures.ts) can return values, checks or candidate batches. Save in plan scope first. | Inputs, saved version and scope. Inspect a simulation before staging it. Normal review still applies. |
| Ongoing intent | User brief, reference guidance, corrections and accepted scene semantics | Explicit exceptions, source identity and scope |

For a plan handoff, the index favours previous attempts and named artifacts. Only the beginning of a fresh summary goes into the prompt. Search with `read_artifact({find})`, then use `{id,find}` to page matching keys or values. A direct read returns the full summary and source run. Manual saves made with draft changes or during proposal revision stay provisional even after review.

- By default a row depends on the accepted snapshot. Use `models` for one complete shared set of model dependencies or `rowModels` for independent measurements. For example, `rowModels: {top:["table"],gap:["chair","table"]}` lets the height of the table survive a chair move. Omitted rows still depend on the whole snapshot. Leave checks of surrounding space unscoped unless every possible dependency is known.
- For mixed surveys, `stale` covers the whole artifact, `freshCount` covers all rows, and `freshKeys`, `staleKeys` and `rowModels` refer to the current page. `geometryChanges` gives examples of changed model geometry or placements between accepted snapshots when the original version is available. It cannot certify annotations, reference interpretations or draft edits.
- Use `calculate({input:"survey",inputKeys:["top"],code:"return rows.top;"})` to load only those rows. Requesting any stale row blocks the calculation. Computed results inherit the full dependencies of the selected inputs and queries. Verify stale measurements against the accepted scene and save a new ID. Legacy artifacts retain their original scope.

In `calculate`, check `scene.probe(...).hit` before using the first surface. Use `scene.profile(...).runs` for all solids and gaps on an axis, `scene.slice(...).rows` for a local occupancy mask, `scene.sample` for colour and `scene.contacts` for touching geometry. Combine them in scratch code. Check `scene.remaining()` before each row of a grid and return a cursor before the budget runs out.

`procedures({action:"api"})` lists available signatures. Add `topic:"profile"` for one [worked example](src/agent/calculation-guide.ts). Geographic inspections allow scratch calculations and method help only. A calculated value, saved observation and proposed edit have separate lifetimes.

### Carry a method to another turn

Before writing a survey loop, check `procedures({action:"list",topic:"probe"})` or another query name. It returns matching saved helpers and up to four distinct scratch examples. Use `procedures({action:"read",id})` for the code. A `repeat:` ID is read-only and local to this turn. No historical program runs automatically.

- If another step will need a technique, add a short `summary` to a standalone scratch calculation. Explain its purpose and fixed assumptions. The next plan turn can see the latest eligible note, up to 160 characters. Use an artifact for observations that require freshness checks.
- [Recurrence detection](src/agent/repetition.ts) looks back up to six turns and 48 eligible programs in the same scope. An intentional handoff takes precedence over a single method count. Similar code can also prompt a comparison while working. A lexical match cannot establish that two tasks share a solution.
- For recurring work, extract a helper with explicit `params`, `saveAs` and units in its summary. Test a different input with `calculate({use:"name@1",params})` on current geometry. Promote beyond the plan only after checking what assumptions still hold.

### Refine a saved procedure

`procedures({action:"refine",id:"span@1",find:"params.x",replace:"Math.abs(params.x)",cases:[{x:-2}]})` replaces one unique literal. Use `read` with `find` to locate source, `dependencies` to page long model lists, or supply `code` instead of a patch for a rewrite. A revision inherits the kind, default inputs, preset models and pinned helpers. Supply `uses` to change helper versions and `summary` to explain the new contract.

The [comparison](src/agent/procedure-tests.ts) runs both versions on the same draft. Case 0 uses defaults. Up to three extra complete parameter objects fit in 2 KB total. Omit `cases` to inherit them, or supply a replacement set. Equal JSON outputs save an immutable child in the current scope. A difference or baseline error returns a preview. Review the first difference per case before `procedures({action:"save_revision",id:revisionId})`. Only the latest preview in the same turn and draft can be saved. Candidate errors block saving. Existing callers and watches keep their versions. Batch comparisons only simulate.

`procedures({action:"test",id:"span@2"})` reruns the comparison against the parent on the current draft. Without a visible parent it runs the cases alone. Test overrides are temporary. An intentional difference from the parent will still appear on a retest. Check the actual geometry separately.

## What the camera proves

- [Viewport](src/app/viewport.ts), [renderer](src/core/render.ts) and [selection](src/agent/selection.ts) must agree on camera, projection, clipping, resolution, snapshot and displayed review side. Discard out-of-order frames. Hold the camera fixed for a comparison. Diff describes visible pixels. Check the operation list for hidden changes.
- [Walk](src/core/walk.ts) uses accepted collision data even while previewing a draft. Fly can pass through geometry. Keep [minimap](src/app/minimap.js) navigation consistent with the accepted world. [Lighting](src/core/lighting.ts), [room fill](src/core/rooms.ts) and [sky](src/core/sky.ts) are display effects. Keep them out of geometry and picking.
- A [photo observation](src/agent/photos.ts), a fitted eye with lens and a user-confirmed viewpoint are distinct. A near match from one angle can hide an error in depth. Check a second angle. [Paired corrections](src/agent/pair-corrections.ts) preserve user evidence while Ash revisits related inferences.
- [Map geometry](src/agent/geography.ts) is local east/south in metres. Its rigid fit allows rotation and translation. Keep check points out of fitting. An image plan can also need scale. A map overlay lies at Z = 0 and draws through objects. Building comparisons can include roof overhangs. Bounds overlap, sampled occupied footprint overlap and visual agreement are different measurements.
- Static JPEG/WebP colour fitting optionally uses Pillow via `python3 -I`. PNG colour sampling and explicit outlines have different input requirements. See [pixel decoding](src/agent/reference-pixels.ts). Test fitted geometry even after decoding succeeds.

## Reproduce a result

Run from the checkout after `npm install`. The ordinary suite uses local fixtures and temporary servers. Live provider scripts are opt-in and consume usage.

| Command | Scope |
| --- | --- |
| `npm run typecheck` and `npm test` | Types and automated tests |
| `npm run eval:spatial -- --details` | Offline fixtures for spatial tools, validation, grouping and suggestions |
| `npm run eval:project -- projects/appartment --history` | Project-specific measurements including historical changes |
| `npm run eval:history` | Read-only aggregate of immediate project directories under `projects/`. Pass `-- projects/saint-louis` for one project. Includes project names and saved procedure IDs. |
| `node tests/studio-browser.mjs` | Disposable browser smoke test. Set `CHROME` to a Chrome executable. |
| `node tests/camera-bench.mjs projects/saint-louis` | Camera route with a local project |
| `node tests/thin-bench.mjs` | Sampling and thin geometry |
| `node tests/plan-bench.mjs`, `node tests/procedure-bench.mjs`, `node tests/profile-bench.mjs` | Historical terrain, lamp and section checks. Local project revisions may be required. |
| `node tests/handoff-bench.mjs` | Read-only historical save replay and page retrieval. Uses local run records and isolated in-memory workspaces. |
| `node tests/revalidation-bench.mjs` | Compare shared and independent measurements against Saint-Louis revision metadata. |
| `node tests/photo-bench.mjs`, `node tests/reference-pixels-bench.mjs` | Viewpoint and image checks with local fixtures |
| `node tests/geography-bench.mjs /path/to/versailles-osm.json` | Local Overpass geometry and Saint-Louis snapshots |
| `npm run m0`, `npm run viewer`, `npm run render -- house --view iso --size 800x600` | Sample objects, standalone viewer and still renderer |

## Earlier design notes

Use `git show 2657f12:NAME.md` for the last pre-consolidation version. The original intent and research are in `BUILD` and `RESEARCH`. Reference design and map experiments are in `REFERENCE_ANNOTATIONS`, `ALIGNMENT` and `GEOGRAPHY`. The earlier options and benchmarks are in `MODELLING`, `SCENE_GROUPS`, `STUDIO-PRIORITIES` and `ROADMAP`. The old `README` and `CORE_CONTRACT` also describe earlier interfaces. Consult current code for behaviour.
