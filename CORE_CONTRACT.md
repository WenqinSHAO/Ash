# Ash engineering guide

Keep player instructions in the [Studio guide](README.md), open questions in the [roadmap](ROADMAP.md) and dated results in the [retrospective](RETROSPECTIVE.md). This page records invariants that cross module boundaries. When changing a limit or tool, update its implementation, model-facing description and tests together. Avoid maintaining a second tool schema here.

[Launch settings](#use-hybrid-in-studio) · [Request lifecycle](#what-changes-on-a-turn) · [Hybrid tool catalogue](#hybrid-native-tool-catalogue) · [Core SDK](#core-sdk-exports) · [Memory](#which-memory-to-use) · [Verification](#reproduce-a-result) · [Regression cases](docs/REVIEW.md)

## What owns the world

- [World and object versions](src/core/model.ts) use +X east, +Y south and +Z up. Instances have integer world origins at the minimum corner of the rotated footprint and quarter-turn yaw. A metric world uses `metersPerUnit` (0.001 for millimetres). In legacy unitless worlds each voxel spans one world unit. Scene tools commonly take metres. Convert once at the boundary.
- A model’s local grid has its own density in voxels per metre. Divide local dimensions by density to obtain metric size. A change to a shared model can affect many placements. Keep instance identity separate from object version and semantic labels.
- [Object scripts](src/dsl/sandbox.ts) return one stack. Source, seed, DSL version and density describe how to rebuild it. The [DSL reference](DSL_REFERENCE.md) also goes to the agent. Treat edits to it as prompt changes. Use trusted inputs only. Node’s VM does not provide a hardened security boundary.
- [Parts](src/core/semantic.ts) describe an object locally. [Collections](src/core/groups.ts) follow members. Regions are fixed volumes with containment rules. A keep-clear volume can be useful while empty. Test actual intrusion even when the offending object is only partly inside. Treat discovered groups as suggestions until reviewed.
- [Spatial queries](src/core/spatial.ts), [contacts](src/core/contacts.ts) and [validation](src/core/validation.ts) have different meanings. Bounds narrow the search. A hit along a ray establishes occupancy on that line. A single contact establishes touch. Neither proves stable support or visual intent. Verify candidate batches against neighbours and protected spaces.

## What changes on a turn

A player asks for a result and can review a plan or proposal. A **turn** is one invocation of the agent loop, recorded as a run. One goal may take several runs. A read-only answer can finish without a proposal. A single run can use many model calls and several working contexts.

| Event | Stays available | Changes |
|---|---|---|
| Another tool call | Current draft, working conversation and files | A command gets a fresh shell. The next command sees any staged scene changes. |
| Context renewal during a direct Hybrid build | Same run, original goal, draft, files, temporary exchanges and deadline | The conversation restarts with a continuation note or recovery notice. |
| Resume a private draft | Compatible checkpoint, original request, accepted snapshot and project files | A new run starts with a new deadline. The old temporary exchange archive has expired. |
| Comment on a pending proposal | Accepted base plus the pending changes in the initial draft | A question requires no card. Changed work gets one submission reminder if budget permits. An unfinished correction leaves the old proposal pending. |
| Accept, reject or undo | The coding checkout, chat and standing instructions have independent histories | Acceptance changes the scene. Rejection changes review status. Undo selects an earlier accepted revision. Recheck saved assumptions. |
| Start another approved step | The plan, current accepted scene, linked references, artifacts and project files | A focused run starts with the plan’s saved drawing and its original camera, even after a split or change of view. |

### Module responsibilities

1. [Project storage](src/store/project.ts) owns accepted snapshots and separate review, reference, brief, plan, run and workspace records. Scene undo can revisit a revision number on a divergent history. Bind derived data to snapshot identity and relevant dependencies.
2. [Harness](src/agent/harness.ts) builds a scoped request from the current world, user intent and available evidence. [Tool schemas](src/agent/tools.ts) vary by mode and provider. Inspection, object editing, planning and a normal Scene request have different authority. Preserve the final submission path when limiting work.
3. [TurnSession](src/agent/session.ts) isolates changes. [Review](src/agent/review.ts) handles locks and decisions. A comment can revise a pending proposal. Keep unrelated pending work and distinguish a superseded record from an independent rejection. Apply decisions at the selected scope and recheck dependencies for partial acceptance.
4. [Plans](src/agent/plan.ts) organize separate turns. Split before editing. A checkpoint is private. [Recovery](src/agent/recovery.ts) verifies active plan, step, run, snapshot and locks before restoring it. Ordinary prose promising a later submission cannot restore a draft.
5. [DeepSeek](src/agent/deepseek.ts) can batch calls. [Codex](src/agent/codex.ts) uses an ephemeral app-server thread with Ash tools. Compare completed work and model wait separately from dispatch count. Preserve explicit provider choice and report failures.

### Concurrent changes in Studio

The server keeps one active agent per project server. Scene edits, proposal decisions, revision changes, project switches and model calls are exclusive. Reference uploads, annotation changes, instructions, saved views and lighting use direct routes. A reference correction preview still needs the agent slot. [Mutation checks](src/app/server.ts) run after reading the request body. Marks and lighting check the accepted snapshot and record version. Instructions check their own version. Studio sends the previous pin ID (or null) when pinning a photo. A conflict requires a refresh.

Step edits check the project, step identity, previous run, instruction and completion check. The running step is locked. Pending, failed and blocked steps are editable. A separate reopen action can queue a completed check and later unaccepted steps again, once all reviews are resolved. It cannot cross accepted or partially accepted work, discard a private draft or start an agent. Completion reloads the plan before writing results. Studio sends the plan update stamp with approval and execution requests.

A save does not inject a message into the working context. The prompt may already be built. Chat, revision and instruction indexes stay fixed after the first shell access. A native image import refreshes the reference index on the next shell command. Later calls may see newer metadata.

### Live scene controls

[LiveBuild](src/agent/live-build.ts) belongs to one active Scene run. Controls check the project and run ID after reading the body. The object editor, annotation correction preview and controlled trials retain their separate flows. The regular activity poll carries metadata. Preview bytes are served by run ID and tool index only while that preview is current. The browser enlarges a copy with its own caption without moving the viewport.

Direct live requests offer an optional `progress` string on selected inspection, construction and verification tools. Use one public line of up to 220 characters about a visible check, mismatch or ambiguity. Ash keeps the original model exchange, strips this field before dispatch and retry accounting, and ignores invalid captions. Only a dispatched call can introduce a caption. A single explicit `UPDATE: …` is a fallback on the first tool. Other intermediate text stays out of the caption. Before the first hint the card uses application event labels. Then only a new hint replaces it, even across guidance, context renewal and silent previews within the same run. Each preview carries only its own caption.

Run records store distinct updates with the model call and, for structured updates, the one-based tool index. `history[].progress` counts enabled runs, runs with structured updates and the number of such updates, plus the first public update’s call number where available. See the [synthetic sketch check](docs/EXPERIMENTS.md#live-sketch-commentary).

- **Guide** is text-only for direct requests. Retry the same message ID and text to avoid duplicates. Each run accepts up to 20 messages of 1,200 characters each. Ash skips unexecuted actions and discards a reply generated before newly queued guidance. The next ordinary call receives the new text as player input. A successful response confirms delivery. Renewal and explicit draft resume carry delivered guidance forward. This does not edit the approved plan, change locks or grant extra time. A late submission race leaves the text with the player.
- **Stop** signals the current provider and any active workspace Bash command. The run stays exclusive until cleanup. Other in-flight operations can finish. Files already written in the checkout remain there. Review and checkpoint rules still apply. Stopped runs use the existing unsuccessful-run recovery path with `interrupted:true`. [History metrics](src/eval/project.ts) distinguish player stops from errors and count public updates, guidance and confirmed delivery. A saved proposal remains successful even if the player cuts short the optional report.

## Use Hybrid in Studio

On Linux with Bubblewrap and user namespaces, Bash, Python 3, Git and Node 24+, launch a project with the Extended SDK and direct DeepSeek Flash.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" npm run app -- --hybrid --backend deepseek --project projects/myworld
```

If you already export `DEEPSEEK_API_KEY`, omit the assignment. The normal launch still uses Native. Bash always runs offline. Studio offers separate research tools through direct DeepSeek in Native, Workspace and Hybrid. Set `DEEPSEEK_WEB_TOOLS=0` before launch for saved sources only. Codex backends, controlled trials, planning-only calls and read-only inspections have no research downloads. The selected provider can read project chat, revision summaries, confirmed instructions, reference evidence and working files through tools. Keep credentials outside projects.

Use `--workspace` instead of `--hybrid` for the Core SDK alone. Both launches check the runtime at startup. Commands have no network and can persist files only in the project’s `coding/` checkout. Each process gets 20 CPU seconds and a command has 25 seconds elapsed. A longer request cannot extend either. Bash enables `pipefail` so a killed fit piped into `tail` surfaces as a failure. A producer can also fail with SIGPIPE if `head` exits early. Files there survive rejection, undo and provider changes. Use trusted projects and monitor disk usage. The sandbox limits individual files and commands, with no total disk or memory quota. Planning-only requests, reference inspection and the single-model editor retain specialized tools.

- Direct Hybrid scene builds and approved building steps can use as many model replies, tool calls, model builds and renders as fit in the request time. The default ceiling is 20 minutes. Set `ASH_RUN_MINUTES` to a positive whole number to change it. Ash stops after three consecutive identical failures. Individual sandbox and model calls retain their own timeouts. A running tool may finish after the deadline.
- Ash uses a 1,000,000-token working estimate for `deepseek-flash` on the official endpoint. Ash warns the model near 80% and requests a short tool-free continuation near 85%. This preserves the goal, private draft, checkout, review and deadline. Empty or truncated notes fall back to the exchange archive. Ordinary short requests incur no handoff call. Codex manages its own conversation.
- `ASH_CONTEXT_TOKENS` overrides the working estimate (minimum 32000). Other models and custom endpoints default to 256000. Choose a value within the selected provider’s capacity. The estimate cannot protect an oversized initial request or increase the provider’s output limit.

The model sees the remaining seconds at the start and on crossing 50%, 75% and 90% of the time allowance, between calls. A long call can skip a threshold. A continuation request takes priority. The reminders encourage saving measured results and using an eligible split before edits. They cannot guarantee a handoff or grant extra time.

### Provider settings

- **Assistant** chooses the provider for the next request. Reloading restores the launch default (`--backend` or `ASH_BACKEND`). Hover to check the model. The selected provider receives request context, images and tool results. Real requests consume provider usage.
- **DeepSeek direct** uses Ash's conversation loop with Chat Completions. It defaults to `deepseek-flash`. Set `DEEPSEEK_MODEL` or `DEEPSEEK_BASE_URL` to override it. Use a vision model for images. `DEEPSEEK_WEB_TOOLS=0` disables search, page fetch, URL image imports and new OSM downloads.
- **DeepSeek via Codex** (`--backend codex-deepseek`) uses the Codex app-server with DeepSeek Flash, high effort and the DeepSeek Responses endpoint. Each request uses a temporary Codex home with no OpenAI login. Ash passes the key to the provider process by environment variable and keeps it out of the coding sandbox. Both DeepSeek routes need the actual `DEEPSEEK_API_KEY` exported before starting Ash. Restart after changing it.
- Codex uses the local CLI login (`codex login`), `gpt-6.3-astra` and high reasoning effort. Override with `ASH_CODEX_BIN` or `ASH_CODEX_MODEL`. Each request starts a fresh thread. Both providers can use saved photos and cached maps. Codex lacks web search, URL import and new map downloads in Ash.

### Measure a build

```sh
npm run eval:project -- projects/myworld --history
```

This offline report groups runs by provider, model, interface, working limits, image policy and reply policy. Compare outcomes, errors, checks and resumes alongside time and tokens. A run with no proposal can be a valid inspection or planning step. In regular direct Hybrid builds and execution steps, a successful submission ends the build and its summary is the chat reply. A failed submission can still be corrected. Other workflows may request a closing reply. If it fails, the saved proposal stays successful. Check `reportWarnings` and `skippedAfterSubmission` separately from failed runs and dispatched tools. Older runs retain their recorded status.

Peak prompt size measures context pressure. Cumulative input can be much larger because each call includes earlier context. In `history[].resources`, `reported` counts observations available for that metric. Cached input, uncached input and output totals exclude incomplete runs. `estimatedUSD` uses the recorded [DeepSeek Flash off-peak and peak rates](https://api-docs.deepseek.com/quick_start/pricing/) for fully measured calls on the official endpoint. It is an estimate, and missing usage is never billed as zero in the report. Raw runs retain individual call measurements and the rate date.

### Replay a run

```sh
npm run replay -- projects/myworld
# Use one or more run IDs from the project's runs/ directory, without .json
npm run replay -- projects/myworld run-FIRST run-SECOND --workspace-previews
```

[Replay](src/eval/replay.ts) reads recorded tools, durations and saved PNGs. It never reruns logged commands or calls a provider. The HTML in `out/replays/` embeds private requests, tool input and result excerpts, images and outcomes. Keep it local. Playback shows available frames in action order. The visual strip is indexed by action. The separate model chart measures time spent in client calls including network waits. Newly recorded direct replies link to their tool batch. Old records and managed loops can lack that association. A single reply can request several actions.

- By default a run keeps its scene renders. Add `ASH_RECORD_PREVIEWS=1` when launching Studio to archive up to 32 MiB of successful workspace PNG previews per run. This captures the actual preview without archiving another copy of reference uploads. The replay displays thumbnails.
- For older recordings, `--workspace-previews` tries the original filename in the current checkout through the read-only Linux import sandbox. A current file is labeled as such. It may have been overwritten. Missing files and the 48 MiB embedded image limit leave actions visible without their frame.
- An action may compute numbers, run a test or inspect a photo without rendering any geometry. Distinguish the last displayed image from the result of the selected action. In particular, a screenshot alone cannot establish that an edit was submitted or accepted.

## Hybrid tools and SDK functions

A **native tool** is a named action the model asks Ash to run. The harness returns its result to the conversation. An **SDK function** is an ordinary JavaScript import the agent calls inside its own Node program. The program can loop over thousands of candidates in one `bash` call and print only the useful results. It has no direct connection to the live tool dispatcher. Python can read the scene files, write JSON or run Node to use the same SDK.

| Interface | Native tools for a Scene build | JavaScript library in the coding workspace | How to stage placements |
|---|---|---|---|
| **Native** (`baseline`) | Scene tools, object DSL and bounded `calculate` scripts | No shell or mounted SDK | `edit_scene` with inline operations |
| **Workspace** (`workspace`) | The Hybrid catalogue below | Core SDK | Inline operations or JSON file |
| **SDK-first** (`sdk`) | Minimal menu listed below | Extended SDK, including Core | JSON file only |
| **Hybrid** (`hybrid`) | The catalogue below | Extended SDK, including Core | Inline operations or JSON file |

The three coding modes include isolated Bash, Python, Node and a persistent Git checkout. **Workspace and Hybrid have the same direct tools. SDK-first and Hybrid have the same programmatic functions.** SDK-first also changes the guidance and placement schema. The CLI and saved runs retain the original identifiers. These interfaces are independent of whether Ash or Codex runs the model conversation. Codex host tools are a separate concept.

**Why Hybrid keeps both paths.** Use the SDK for loops, temporary worlds and tests whose intermediate results can stay local. Keep a direct tool when the model needs a Studio image, player selection, authoritative draft check or a change that Ash must record. Overlap is useful when the question changes. For example, `validateScene(world, candidate, ...)` asks whether a hypothetical move adds a problem. The native `validate_scene` checks the actual draft in the session. In the [street comparison](RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions), one command tested 12 rows × 4 panes × 336 rays before staging the chosen row.

### Hybrid native tool catalogue

This is the union of tools eligible for ordinary Scene builds and approved execution steps. The [harness](src/agent/harness.ts) narrows the [coding tool catalogue](src/agent/coding-workspace.ts) for the current request. The model sees only the tools currently offered.

| Native tools | Why the model calls Ash directly |
|---|---|
| `bash`, `view_image`, `build_object` | Run an isolated command, return a PNG to the model or stage a model from a DSL file. |
| `query_scene`, `inspect_object`, `inspect_selection`, `list_parts` | Resolve identities and inspect the scene, an existing model, a player selection or named parts. Object inspection works on the first newly staged model. Selection inspection requires a selection. |
| `edit_scene`, `organize_scene`, `annotate_parts` | Stage placement changes, propose regions or collections and record selectable parts against a model version. |
| `validate_scene`, `render_view`, `present_view`, `submit_proposal` | Check the session draft against its base, inspect a Studio render, offer an inspected **base** view in chat or send a draft for player review. |
| `scene_lighting` | Inspect fixtures and control the Studio lighting preview. |
| `read_reference`, `reference_geometry`, `compare_reference` | Retrieve reference images and use Ash’s image measurements and comparisons. Direct DeepSeek sees the latter two after a reference is available to the model. |
| `web_search`, `web_fetch`, `add_reference`, `load_map` | Search and retrieve public pages through DeepSeek. Ash imports direct image URLs into Refs and downloads small public OSM extracts for geographic requests. New images are available in the next shell command. |
| `query_map`, `align_map`, `compare_map` | Query, register and check geographic evidence when the request or saved map enables it. |
| `read_history`, `remember_instruction` | Retrieve earlier chat or suggest an explicit continuing instruction for player review in Instructions. Only exact quotes are eligible. No instruction capture during approved steps. |
| `plan_tasks`, `refine_step`, `finish_step`, `read_artifact`, `save_artifact` | Propose a plan when permitted, split an eligible step or exchange evidence in a plan. For a read-only step, report verified completion or a blocker with `finish_step`. |

**SDK-first subset.** The eligible tools are `bash`, `view_image`, `build_object`, `read_reference`, `render_view`, `edit_scene`, `submit_proposal`, `plan_tasks`, `refine_step` and `read_artifact`.

Planning-only turns, reference inspection, step splitting and the object editor have specialized menus. Direct DeepSeek can acquire new evidence during ordinary Studio requests and build steps when web tools are enabled. Bash stays offline. Planning and map audits use saved sources. If a Studio step returns prose alone without edits, Ash asks once for a structured outcome. Unconfirmed steps remain blocked. When a player reopens a check, earlier runs remain in history. Their artifacts become stale even if the scene snapshot is unchanged. Studio renews under pressure with a tool-free note. The voluntary `handoff` tool belongs only to a [context study](RETROSPECTIVE.md#prepare-a-continuation-when-a-restart-is-unavoidable).

File tools accept paths relative to `/work` or absolute paths inside it. The read-only import sandbox resolves symlinks. Parent traversal and targets outside the checkout fail. For generated previews, `view_image` accepts non-interlaced 8-bit RGB or RGBA PNG, plus static JPEG, WebP and indexed PNG with a compatible system Pillow installation. Inputs can be up to 8 MiB, 8 million pixels and 8192 per side. The preview fits 1024 per side and 2 MiB, falling back to 700 per side for poorly compressible images. Measure the unchanged file. The result gives `original` and `shown` dimensions. Other inputs include reference files under `/scene/refs` and the current run’s `render_view` paths (`shellPath` or `saved`). Native renders fit within 640 per side and return the actual dimensions. Each requested side must be at least 64 with an aspect ratio between 1:10 and 10:1.

### Core SDK exports

Import from [`/ash/sdk/index.mjs`](src/agent/sdk/index.mjs) in any coding mode. The module loads the current draft from the read-only `/scene` mount. Model scripts and voxel arrays load on demand. Treat the snapshot as immutable. The following exports operate locally, even when they share names or implementation with Native tools.

| Exports | What the program can do |
|---|---|
| `world`, `measure`, `probe`, `profile`, `voxelSlice`, `instanceBoundsMetres` | Inspect the snapshot, measure bounds and gaps, cast rays, trace a section or read a local voxel plane. In Hybrid, call these in code. There is no direct `measure` or `probe` tool. |
| `placementContacts`, `validateScene` | Check contact, support and intersections on a local candidate before staging. |
| `runScript`, `renderWorld`, `renderObject`, `rendererForSnapshot`, `encodePng`, `readPlanPixels` | Test DSL source, render local frames and work with PNG data. A local render has no Studio view ID. |
| `createWorld`, `addObject`, `placeInstance`, `makeObjectVersion`, `computeStats`, `hashVoxels` | Build and inspect private test worlds. Changing one cannot update the session draft. |
| `rotatedDims`, `localToWorldOffset`, `worldToLocalVector`, `worldToLocalPoint`, `instanceScale`, `instanceAABB`, `unionAABB`, `topSurfaceZ`, `YAW_VALUES`, `DEFAULT_DENSITY` | Convert coordinate frames, compute bounds and inspect model conventions. |

### Extended SDK exports

Import from [`/scene/ash.mjs`](src/agent/scene-sdk.mjs) in **Hybrid** or **SDK-first**. It re-exports the entire Core SDK and adds two functions.

| Exports | What the program can do |
|---|---|
| `previewEdits` | Apply up to 60 placement operations to a local candidate using Ash’s anchor, rotation and lock rules. The result shares model data with the input. |
| `writeEdits` | Check the serialized operations with the same placement rules against the mounted draft and write a JSON file in `/work`. Collision and support validation remain separate. |

### From a local experiment to a proposal

For example, the model can call `bash` to run this Node module on the tea fixture. It reads a cup’s position, simulates a move and writes the candidate only if the check completes with no new issues.

```js
import {world, measure, previewEdits, validateScene, writeEdits} from "/scene/ash.mjs";
const id = "cup-1";
const {min, max} = measure(world, id);
const at = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
at[1] += 0.05;
const ops = [{op:"move", instanceId:id, at}];
const candidate = previewEdits(world, ops);
const check = validateScene(world, candidate, {support:true});
if (!check.complete || check.counts.introduced) throw Error("Check candidate");
writeEdits("cup.json", ops);
console.log("Ready to stage cup.json");
```

The program stops here. The model then calls **native tools** through the harness.

1. `edit_scene({file:"cup.json"})` stages the batch. Hybrid can alternatively pass `ops` directly. The next shell command sees the updated snapshot.
2. In Hybrid, `validate_scene({support:true})` checks the draft against the accepted base. `render_view({of:"draft",view:"top"})` returns the Studio image. A model file follows the same review path via `build_object`.
3. `submit_proposal` requests review. The player decides which geometry changes to accept. Git commits preserve the agent’s working files independently of review, rejection and undo.

The distinction also applies to names. `measure` as a Native tool takes tool arguments. In a Hybrid program `measure(world,id)` takes an explicit world, so the same function can inspect several candidate worlds before the model stages anything.

## Which memory to use

### Where to look in Hybrid

The [Studio launch](#use-hybrid-in-studio) builds read-only indexes at first shell access. Chat, revision and instruction indexes stay fixed for that run. Native image imports refresh the reference index on the next shell command. The indexes omit raw run logs and prior voxel arrays. A program can query the following evidence without loading all of it into the prompt.

| Question | Source | Limitation |
|---|---|---|
| What is in my draft? | `/scene/scene.json`, `/scene/objects/` or SDK `world` | Read again after staging. A local candidate exists only in the program. |
| What did the player ask to keep? | `/scene/brief.json` | Confirmed rules only. Check scope and the current request for exceptions. |
| Which photo or viewpoint supports this? | `/scene/references.json` and `/scene/refs/` | Distinguish a source pin, an estimate and a player-confirmed camera. |
| What was said and what revision followed? | `/scene/chat.jsonl` and `/scene/revisions.jsonl` | These are indexed messages and revision summaries. A later revision can be redo history. Check the snapshot ID and current geometry. |
| What did I just try? | `/scene/history/` for the current direct Hybrid build | Temporary tool exchanges survive renewal. They expire with the run. |
| Can I reuse the method? | `/work` including uncommitted files | Git records program history. Review and scene undo operate independently. |

For approved Hybrid steps, Studio points to a possible report immediately before planning in `/scene/chat.jsonl`. It includes the report ID and compares its accepted base with the current snapshot when known. A report might be unrelated or describe a draft. Check inputs, camera, scale and coverage before reusing a result. The pointer never copies the report into the prompt or promotes it to a player instruction. On a failed step retry, inspect untracked files in `/work` and the plan artifact catalogue. A report lookup by step ID can only read earlier steps.

### Renewal and recovery

The [window manager](src/agent/session-window.ts) uses the last reported prompt size plus an estimate of new content. It normally warns once near 80% and requests a tool-free note near 85%. A large result can jump the warning. Above 93.75%, Ash replaces the complete new batch with a pointer to its archived exchange, including on the first reply after renewal. A large fixed seed alone should not trigger consecutive renewals. A continuation asks for decisions, unresolved checks, evidence pointers and the next action. Up to 3,200 characters go inline. A longer note stays in the archive. Run records retain the boundary reason, draft flag and call index.

The [image window](src/agent/image-window.ts) pins player attachments. For regular direct Hybrid builds and steps, Ash keeps the first copy of identical images while there is room. More than eight distinct additional tool images or 8 MiB of encoded URLs triggers a trim to the two latest distinct saved renders and three other distinct tool images at most. The byte threshold triggers trimming and does not cap the retained set. Other modes apply the same count trim every request. IDs, tool text and paths survive. The [experiment](RETROSPECTIVE.md#how-often-should-ash-drop-images) explains the tradeoff.

In `history[].images`, `sentPerCall` counts images including repeats. Compare `previewFailures` and `renderFailures` with the corresponding tool counts. `rewrittenCalls` counts requests that dropped an image from a previously sent tool result. `uncachedAfterRewrite` measures misses on those requests. Use `uncachedWithoutRewrite` as a comparison in new direct Hybrid runs. `menuChanges` counts changes to the ordered tool names. These are diagnostics. Provider reuse can change for other reasons too. Old records lack these indicators.

The [resource policy](src/agent/resources.ts) applies to regular direct Hybrid builds and execution steps in Studio. The default 20-minute deadline and a stop after three identical consecutive tool failures replace fixed counts of replies, tools, object builds and renders there. Explicit test budgets, study runners, specialized workflows, Native and Codex retain their own limits.

Standalone direct Hybrid builds checkpoint successful geometry edits. Plan steps have their own recovery path. Restore only with the original project, request, attempt ID, accepted snapshot and compatible locks. Load and validate private object data before applying typed draft changes. A completed proposal supersedes its checkpoint. The [project report](#measure-a-build) separates peak context from cumulative token use, complete price estimates and missing readings.

### Standing instructions and saved work

A suggested rule in `brief.json` **in the project store** is pending until player confirmation. The sandbox copy exposes only active entries. A replacement must still match the original target, scope and text. A direct player edit can change the scope. Undo applies to active instructions independently of proposals and scene revisions. Existing saved rules remain active.

In Workspace, SDK-first and Hybrid, ordinary Scene builds and approved execution steps use the [coding workspace](src/agent/coding-workspace.ts) for general computation. Codex retains its ephemeral isolated thread with native host tools disabled. Every coding mode mounts the [Core SDK](src/agent/sdk/README.md) and a read-only draft. Hybrid and SDK-first also mount the [Extended SDK](src/agent/scene-sdk.md). Keep shell, Git, file reads and compilation inside Bubblewrap. Never evaluate workspace code or follow checkout symlinks on the host. File-based edits pass back through the same session locks, checkpoints, review and submission as normal edits. Existing watched checks still run. The Git head describes working files independently of the accepted snapshot. Recheck assumptions even if the revision number matches.

| Lifetime | Mechanism | Recheck |
| --- | --- | --- |
| Between commands and requests | The coding checkout at `/work` holds scripts, tests and Git history. Shell state and `/tmp` reset between commands. | Read the current draft before reusing a result. |
| One calculation or turn in Native | `calculate` runs a bounded program. Use `scene.result` for previous results. | Query allowance, result size, world being inspected |
| Later plan steps | The [plan artifact store](src/agent/workspace.ts) stores keyed measurements, provenance and report pages. Save accepted measurements before editing. | Snapshot, dependencies and staleness. Read the relevant rows beyond the summary. |
| A repeated computation in Native | [Versioned procedures](src/agent/procedures.ts) can return values, checks or candidate batches. Save in plan scope first. | Inputs, saved version and scope. Inspect a simulation before staging it. Normal review still applies. |
| Ongoing intent | User brief, reference guidance, corrections and accepted scene semantics | Explicit exceptions, source identity and scope |

The plan artifact store is separate from the coding checkout. In Hybrid use the SDK and save reusable programs in `/work`.

For a plan handoff, the index favours previous attempts and named artifacts. Only the beginning of a fresh summary goes into the prompt. Search with `read_artifact({find})`, then use `{id,find}` to page matching keys or values. A direct read returns the full summary and source run. Manual saves made with draft changes or during proposal revision stay provisional even after review.

- By default a row depends on the accepted snapshot. Use `models` for one complete shared set of model dependencies or `rowModels` for independent measurements. For example, `rowModels: {top:["table"],gap:["chair","table"]}` lets the height of the table survive a chair move. Omitted rows still depend on the whole snapshot. Leave checks of surrounding space unscoped unless every possible dependency is known.
- For mixed surveys, `stale` covers the whole artifact, `freshCount` covers all rows, and `freshKeys`, `staleKeys` and `rowModels` refer to the current page. `geometryChanges` gives examples of changed model geometry or placements between accepted snapshots when the original version is available. It cannot certify annotations, reference interpretations or draft edits.
- In Native, use `calculate({input:"survey",inputKeys:["top"],code:"return rows.top;"})` to load only those rows. Requesting any stale row blocks the calculation. Computed results inherit the full dependencies of the selected inputs and queries. Verify stale measurements against the accepted scene and save a new ID. Legacy artifacts retain their original scope.

### Native calculations and procedures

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

## Visual revision

[Compare & comment](README.md#review-several-edits-together) uses the existing proposal comment route and one run. A normal chat comment still has its original scope rules. A [batch](src/agent/revision.ts) supplies one note per pending [review group](src/agent/review-items.ts). Studio checks the project, snapshot, remaining change count, item IDs and any active instruction version. The server resolves the targets, instruction text and reference IDs. Input pictures are player sketches. Each carries its strokes and the scene camera or image identity. Midpoint picks are hints only. A drawing never expands edit authority.

The initial draft contains the prior pending operations on the current accepted base. The coding checkout and linked step evidence remain accessible. Ask Ash to reuse them. The submission guard compares the final draft **to the initial draft** using stable typed lock keys. Only Check and Rework targets may differ. A shared model change that would affect a protected pending placement also blocks submission. The scope is a whole operation or linked group. It cannot guarantee that a detail described in prose survived inside a regenerated model. Workspace files and semantic metadata have their own persistence rules. For a valid revision, compute the complete proposal against the accepted base and map outcomes onto its new review IDs. Only the player can accept it.

- An ordinary submission can attach short `findings` by stable target, optional saved reference and `reviewViewId` from an authored draft render. A stale or undelivered camera is ineligible. Only a few recent angles and explicitly linked angles travel with the proposal.
- During batch revision, `render_view({of:"draft", camera:"c1"})` recalls that comment angle. A submission needs one short outcome per comment and a separate delivered authored view of the final draft when it has placements and geometry changes. The card reports actual target changes independently of Ash’s explanation. A per-item camera check means that exact comment camera was requested on the final draft and delivered to the model. It does not measure comprehension or certify visibility.
- **Previous** reconstructs only the operations pending when the new proposal was made, including after a partial decision on the old one. The comparison expires when the base or the new proposal’s pending set changes. A failed correction leaves the earlier card pending.

## What the camera proves

- [Viewport](src/app/viewport.ts), [renderer](src/core/render.ts) and [selection](src/agent/selection.ts) must agree on camera, projection, clipping, resolution, snapshot and displayed review side. Discard out-of-order frames. Hold the camera fixed for a comparison. Diff describes visible pixels. Check the operation list for hidden changes.
- [Walk](src/core/walk.ts) uses accepted collision data even while previewing a draft. Fly can pass through geometry. Keep [minimap](src/app/minimap.js) navigation consistent with the accepted world. [Lighting](src/core/lighting.ts), [room fill](src/core/rooms.ts) and [sky](src/core/sky.ts) are display effects. Keep them out of geometry and picking.
- [Illustrated](src/core/print.ts) is a Studio presentation choice stored as `lighting.illustrated`. Only the viewport worker applies the print treatment. Core renders, agent measurements and comparison buffers retain their usual colours. Illustrated uses one centre sample per pixel, with cell identity, face, depth and incident light from that sample. Transparent export clears background pixels after grading. The extended perspective range travels in `camera.farMetres` for selections, review frames and agent renders at a supplied camera. Omission keeps the original 300 m range.
- Illustrated uses the [sky study](tests/sky-study.mjs) B palette with transitions spanning about 2.5° near the horizon. Three-minute palette samples blend as the clock moves. The backdrop and distant haze share this gradient. Only the backdrop adds clouds, stars, sun and moon. Lit keeps a continuous gradient.
- [Distance haze](src/core/sky.ts) attenuates surface light by `exp(-haze × pathMetres / 160)` and adds the complementary fraction of light scattered by the air. The colour uses sky fill, sun strength, horizon and zenith. The blend approximates linear light with gamma 2. Lamps contribute through the surface sample. There is no volumetric lamp scattering. Lit applies haze per ray. Illustrated perspective [extends the optical path](src/core/aerial.ts) for distant planes and applies haze once after drawing the strokes. At zero haze, grouping distant detail still works.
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
