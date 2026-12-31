# Ash

Build voxel worlds with an agent in a local browser studio. Start with a memory, a sketch, a floor plan or a few photos. Ash writes small reproducible object programs, places their results in a private draft and shows changes for review. You decide what to keep and how closely to follow each reference.

## Start here

Use Node.js 24+ and run `npm install` in this checkout. Try the review loop with a scripted bedroom demo first. It needs no credentials and makes no model calls.

```sh
npm run app -- --project projects/demo --mock
```

Open the printed address (normally http://127.0.0.1:4400). For a real build, stop the demo and choose one of these launches.

```sh
# DeepSeek, with DEEPSEEK_API_KEY set in the environment
npm run app -- --project projects/myworld

# Codex, with a signed-in CLI supporting isolated app-server tools
codex login status
npm run app -- --project projects/myworld --backend codex
```

- **Assistant** chooses the provider for the next request. Reloading restores the launch default (`--backend` or `ASH_BACKEND`). Hover to check the model. The selected provider receives request context, images and tool results. Real requests consume provider usage.
- **DeepSeek direct** uses Ash's conversation loop with Chat Completions. It defaults to `deepseek-flash`. Set `DEEPSEEK_MODEL` or `DEEPSEEK_BASE_URL` to override it. Use a vision model for images. `DEEPSEEK_WEB_TOOLS=0` disables search and fetch.
- **DeepSeek via Codex** (`--backend codex-deepseek`) uses the Codex app-server with DeepSeek Flash, high effort and the DeepSeek Responses endpoint. Each request uses a temporary Codex home with no OpenAI login. Ash passes the key to the provider process by environment variable and keeps it out of the coding sandbox. Both DeepSeek routes need the actual `DEEPSEEK_API_KEY` exported before starting Ash. Restart after changing it.
- Codex uses the local CLI login (`codex login`), `gpt-6.3-astra` and high reasoning effort. Override with `ASH_CODEX_BIN` or `ASH_CODEX_MODEL`. Each request starts a fresh thread. Both providers can use saved photos and cached maps. Codex lacks web search, URL import and new map downloads in Ash.
- **Projects** creates and switches worlds. `--projects-root` changes the folder listed, `--port` changes the server port. Use one server per project. Back up the entire project folder, including its revisions, object blobs, references, chats, runs and workspace. `projects/` is ignored by Git. Treat projects and scripts as trusted local content.

## Use Hybrid in Studio

On Linux with Bubblewrap and user namespaces, Bash, Python 3, Git and Node 24+, launch a project with the Extended SDK and direct DeepSeek Flash.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" npm run app -- --hybrid --backend deepseek --project projects/myworld
```

If you already export `DEEPSEEK_API_KEY`, omit the assignment. The normal launch still uses Native. Hybrid runs commands in the [isolated workspace](#compare-the-coding-workspace) and disables web tools. The selected provider can read project chat, revision summaries, confirmed instructions, reference evidence and working files through tools. Keep credentials outside projects.

- Open **Brief** to add, edit, remove or undo an instruction. Choose the whole project, a model or a scene group. The current request takes precedence. Ash’s new suggestions stay inactive until you select **Keep** or **Replace**. Review the original quote, edit first or dismiss it. You can also open a pending suggestion from its chat message. Accepting a model change and keeping a preference are independent decisions.
- Direct Hybrid scene builds and approved building steps can use as many model replies, tool calls, model builds and renders as fit in the request time. The default ceiling is 20 minutes. Set `ASH_RUN_MINUTES` to a positive whole number to change it. Ash stops after three consecutive identical failures. Individual sandbox and model calls retain their own timeouts. A running tool may finish after the deadline.
- The official `deepseek-flash` endpoint defaults to a 1,000,000-token working context. Ash warns the model near 80% and requests a short tool-free continuation near 85%. This preserves the goal, private draft, checkout, review and deadline. Empty or truncated notes fall back to the exchange archive. Ordinary short requests incur no handoff call. Codex manages its own conversation.
- `ASH_CONTEXT_TOKENS` overrides the working estimate (minimum 32000). Other models and custom endpoints default to 256000. Choose a value within the selected provider’s capacity. The estimate cannot protect an oversized initial request or increase the provider’s output limit.
- If construction stops after changes, choose **Resume private draft** on the original chat request or **Resume step** in a plan. Resume starts a new timed run, restores checkpointed geometry and still requires proposal review. The same accepted snapshot and compatible locks are required. A fresh request starts from accepted geometry. Corrections to a pending proposal keep their existing review flow.

### Measure a build

```sh
npm run eval:project -- projects/myworld --history
```

This offline report groups runs by provider, model, interface and working limits. Compare outcomes, errors, checks and resumes alongside time and tokens. Peak prompt size measures context pressure. Cumulative input can be much larger because each call includes earlier context. In `history[].resources`, `reported` counts observations available for that metric. Cached input, uncached input and output totals exclude incomplete runs. `estimatedUSD` uses the recorded [DeepSeek Flash off-peak and peak rates](https://api-docs.deepseek.com/quick_start/pricing/) for fully measured calls on the official endpoint. It is an estimate, and missing usage is never billed as zero in the report. Raw runs retain individual call measurements and the rate date.

## Which tools can the agent use?

The provider and the Scene interface are separate choices. **Native tools** are model requests handled by Ash. **SDK functions** are JavaScript imports a program can call repeatedly on a local snapshot. All three coding modes give the model Bash, Python, Node and a persistent Git checkout.

| Interface | Native tool menu | SDK available in Node | Placement input |
|---|---|---|---|
| Native (`baseline`, normal app) | Standard Ash tools and bounded scripting | None | Inline |
| Workspace (`workspace`, app with `--workspace`) | Selected Ash tools and coding tools | Core SDK | Inline or file |
| SDK-first (`sdk` trial) | Minimal set for coding, images, staging and review | Extended SDK including Core | File only |
| Hybrid (`hybrid`, app with `--hybrid`) | Same menu as Workspace | Extended SDK including Core | Inline or file |

**Hybrid example.** The model requests one `bash` call. Its Node program imports `previewEdits` and `probe` from `/scene/ash.mjs`, tries twelve sign positions and saves the best one as JSON. The model calls `edit_scene` to stage it, checks the draft with `validate_scene` and `render_view`, then calls `submit_proposal`. Only the player accepts the geometry. A Git commit saves the program independently.

[Complete Hybrid catalogue, SDK exports and worked example](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) · [Why we kept both paths](RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions)

## Replay player instructions and reference notes

The [intent study](RETROSPECTIVE.md#what-should-ash-remember-from-a-player-message) is separate from Studio. `node tests/intent-bench.mjs` reads local apartment and Saint-Louis records offline when available. The commands below use synthetic examples only. Use a fresh directory for `run` (56 paid DeepSeek Flash calls, up to four concurrent). `report` regenerates `review.html` and `report.json` offline.

```bash
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/intent-a npm run intent -- run
ASH_TRIAL_ROOT=out/intent-a npm run intent -- report
```

## Compare recovery and prepared handoffs under context pressure

The [market square study](RETROSPECTIVE.md#prepare-a-continuation-when-a-restart-is-unavoidable) uses the Linux coding workspace below. It runs **three paid DeepSeek Flash builds concurrently**, on identical synthetic projects. Use a new directory each time. If you already export `DEEPSEEK_API_KEY`, omit the inline assignment.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/plaza-a npm run sessions -- run
# Offline, after all three runs have finished
ASH_TRIAL_ROOT=out/plaza-a npm run sessions -- review
```

Open `review.html` in the chosen directory. Compare the drafts at matched cameras, inspect the prompt size at each model call and expand the handoff notes. Each condition writes a JSON summary and a project with the original run log. No proposals are accepted. The default root is `out/session-study`. To repeat only the handoff condition, use `sessions -- handoff` with a fresh root and the same key assignment. To include it as a fourth column, pass that directory after `sessions -- review` with the original root selected.

The reference keeps its working transcript. Recovery starts fresh under context pressure. Handoff also lets the agent choose a boundary and pass a note. All three keep the same request, private draft, checkout, references and access to earlier tool exchanges within their own run. These experimental settings apply only to this command. The artificial 32k window uses provider-reported input plus an estimate for new tool exchanges. The limit is approximate. No automatic retries spend credits after failure.

## Compare a solved survey with and without the original journal

The [Quay 17 study](RETROSPECTIVE.md#can-the-model-choose-a-useful-restart) uses direct DeepSeek Flash and the same Linux Hybrid workspace. Use an unused directory for `run`. It makes 12 decisions, writes 12 independent notes and runs 36 paid builds, with up to six requests in flight. Two optional follow-ups reuse the directory. All tasks use synthetic data. Studio settings and player projects stay unchanged.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/quays-a npm run choice -- run
# Optional paid follow-ups, once each
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/quays-a npm run choice -- meter
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/quays-a npm run choice -- archive
# Offline
ASH_TRIAL_ROOT=out/quays-a npm run choice -- review
```

`meter` adds 12 decisions with cost information. `archive` adds 12 builds with just the goal and access to the survey. Open `review.html` in the output directory for matched results, decisions and notes. `metrics.json` includes breakdowns by journal length, site names and correction position. Review the saved runs for errors before interpreting the totals. The default directory is `out/choice-study`.

## Compare survey and edit together or in separate requests

The [survey retrieval comparison](RETROSPECTIVE.md#make-evidence-retrievable-and-identifiable) tests whether Ash can recover an earlier decision when chat is absent from the prompt. The automated comparison runs **Hybrid with direct DeepSeek Flash**. It uses the Linux coding workspace described below and sends only synthetic street tasks and their tool context to the official DeepSeek API. Each invocation of `turns` starts up to three paid agent turns, each of which can make many model calls. `turn-results` is offline.

```sh
# With DS_API_KEY available in your shell, use a fresh directory per repeat.
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/turns-a npm run trials -- turns
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/turns-b npm run trials -- turns --reverse
ASH_TRIAL_ROOT=out/turns-a npm run trials -- turn-results
ASH_TRIAL_ROOT=out/turns-b npm run trials -- turn-results
```

The runner creates identical initial scenes, leaves proposals pending and refuses to reuse a directory. The combined task asks for a survey and an edit together. The split task stops after the survey, then asks Ash to apply the result in a new turn without supplying the answer. Reversing swaps which condition runs first. No user actions or app servers are needed. The default root is `out/turn-study`. After interruption use `turn-results` on that root to inspect completed turns.

Check the final row and geometry issues first. Compare the **sum** of both split turns with the combined task. Peak prompt tokens measure the largest single model input. Cumulative uncached input counts cache misses across all calls. A smaller peak can coexist with more overall work. Check `runs/` for the actual calculations, history lookups and evidence behind the answer.

## Test placement previews and reuse of saved code

The [earlier SDK-first comparison](RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions) suggested two questions. Does local simulation help when the agent keeps its native tools? Do saved files help it measure a different shape? These trials use **DeepSeek direct** and the existing Linux workspace requirements below. Run one turn at a time. Both launchers use one terminal for two local Studios. Only sending a prompt uses provider credits.

### 1. Compare interfaces and build the shared example

Use a shell with `DEEPSEEK_API_KEY` set. Clear any earlier `ASH_TRIAL_ROOT` override to use `out/hybrid-study`.

```sh
unset ASH_TRIAL_ROOT
npm run trials -- study
```

Open [Workspace](http://127.0.0.1:4414) and [Hybrid](http://127.0.0.1:4415). The Scene composer offers the current prompt with the correct attachments. Click once to load, then send. Keep the provider, camera and wording unchanged. Review each proposal and accept all if usable. No manual notes or corrections during the comparison.

| Turn | Where | Scene button |
|---|---|---|
| 1 | Workspace · Street | Load prompt + ref |
| 2 | Hybrid · Street | Load prompt + ref |
| 3 | Hybrid · Street | Follow-up |
| 4 | Workspace · Street | Follow-up |
| 5 | In Hybrid, open Projects → Shapes | Load prompt + ref |

The second street request checks visibility at eye level. Hybrid has the same native tools as Workspace and adds the Extended SDK’s placement previews and checked file export. Optional control for routine placement, adding four requests, is **Tea table** in both Studios. Do it before turn 5. After accepting the Shapes cap, stop the servers with **Ctrl+C**.

### 2. Compare retained and fresh files

```sh
npm run trials -- transfer
```

The launcher adds the urn reference, copies the actual accepted Shapes project without the coding checkout, then opens both projects in Hybrid mode. It preserves the same scene, object scripts, references and conversation. The only intended difference is access to the agent's previous files and Git history. Use the same **2 · Load prompt + ref** button in each.

| Turn | Where |
|---|---|
| 6 | [Fresh files](http://127.0.0.1:4416) · Shapes |
| 7 | [Retained files](http://127.0.0.1:4417) · Shapes |

Stop the servers with **Ctrl+C**. To get scores, commands, usage and the local side-by-side `out/hybrid-study/review.html`, run

```sh
npm run trials -- results
```

If a proposal is unusable, leave it for inspection and skip its dependent follow-up. The Shapes fork needs one fully accepted cap. Other projects can continue independently. Report any retries or interventions. Results include unsuccessful attempts and exclude copied history. Relaunching preserves existing runs. For an independent repeat set `ASH_TRIAL_ROOT` to an unused directory for all commands and reverse the order within each pair.

## Compare the coding workspace

The [bell comparison](RETROSPECTIVE.md#keep-the-model-and-the-conversation-loop-separate) tests the effects of adding a coding workspace and changing the conversation loop. An arm is a separate set of projects with identical starter assets and prompts. Each arm can use DeepSeek directly (`deepseek`), DeepSeek through Codex (`codex-deepseek`) or Codex with its configured OpenAI model (`codex`, the default).

| Arm | How the agent works | Local Studio |
|---|---|---|
| `baseline` | Native · standard Ash tools and bounded scripting | [4411](http://127.0.0.1:4411) |
| `workspace` | Workspace · selected native tools and the [Core SDK](src/agent/sdk/README.md) | [4412](http://127.0.0.1:4412) |
| `sdk` | SDK-first · minimal native tools and the [Extended SDK](src/agent/scene-sdk.md). Placements require a JSON file. | [4413](http://127.0.0.1:4413) |

Use the same fresh trial root and provider in separate terminals. The first launch prepares all nine projects. To prepare them offline first, run `ASH_TRIAL_ROOT=out/sdk-comparison npm run trials -- prepare` once. Existing two-arm roots remain readable.

```sh
ASH_TRIAL_ROOT=out/sdk-comparison npm run trials -- workspace tea deepseek
ASH_TRIAL_ROOT=out/sdk-comparison npm run trials -- sdk tea deepseek
```

1. In both Scene composers choose **1 · Load prompt + ref**. Send when ready. Each real turn consumes provider usage. Keep camera, backend and guidance matched.
2. Review the two drafts. If usable, accept all on each side and send **2 · Follow-up**. Record any intervention. A partial acceptance or custom correction changes the starting conditions.
3. Switch projects to compare **Bell tower** (profile from one image, then stretch) and **Arcade** (window sightlines). Repeat with another unused root. The optional Native trial (`baseline`) uses the same launch syntax.
4. Use the same root for `npm run trials -- report` and `npm run trials -- visual`. The latter writes `dome-comparison.html`. Inspect the actual commands and results in each project's `runs/` to judge reuse. A Git commit saves code independently of review, rejection and undo. Only accepting a proposal changes the scene.

The report scores exact pixel matches where either the draft or the target changed from the previous ideal. One angle is held out. For dome edits, `idealWidthVox` measures average absolute width error against the hidden target in 10 cm voxels. `widthErrorVox` compares the follow-up with the accepted profile stretched to 25 layers, interpolating with aligned endpoints. `capIoUPct` measures local occupied voxel intersection over union on matching grids. It ignores pose and colour. Check those in the renders.

`npm run trials -- profile` measures first-request instructions and schemas offline for each adapter. `withGuide` adds one read of the corresponding workspace guide. These byte counts exclude user context, images and subsequent exchanges. Compare wall time, errors, model calls and provider-reported cached input, uncached input and output in the live report. Total tokens include repeated context.

For another project add `--workspace` to the normal app command to select Workspace with the Core SDK. Use `--hybrid` for the Extended SDK. Both options require Linux, Bubblewrap with user namespaces, Git, Bash, Python 3 and Node 24+. Startup checks the runtime. Commands have no network, run for up to 25 seconds and can persist files only in the project's `coding/` checkout. Work there can pass between Codex and DeepSeek by switching **Assistant** between turns. Each selected provider may see workspace data through tool calls. Keep secrets out of it. Use trusted local projects and monitor disk usage. The sandbox limits individual files and commands, with no total disk or memory quota. Planning-only turns, reference inspection and the single-model editor retain their existing specialized tools. Web tools are disabled for the workspace launch.

## Make one change

1. Describe the result in **Scene**. Try “Build a little reading nook with a low chair and a warm lamp. Leave the window clear.” Attach photos with **＋ Image**. Say where you stood and what matters. “Copy this outline, invent the colours” is useful guidance.
2. Select a proposal row or **All changes**. Inspect **After**, hold **B** for **Before**, or use **Diff**. Mint shows additions, coral removals and gold changes. Rotate or lower **clip top** to see hidden work.
3. Select an **Object**, **Part**, **Pin** or **Area**. Press **F** to frame it. Comment with the item targeted to revise the proposal. Clear the target chip to start a separate request. Type `/` at the start for commands or `@` to find selections, places and photos.
4. **Accept** or **Reject** acts on the displayed scope. **Accept all** and **Reject all** cover the remaining items. A shared model edit affects every placement. **Undo** and **Redo** move through accepted scene revisions.

During perspective review, **Look at** turns in place. Walk follows accepted floors. Use Fly to see inside a proposed room. **Diff** shows After during movement and compares pixels at rest. Select removed objects in Before.

For larger builds, ask “Plan first. Show me the main shapes from two sides before adding detail.” Check the plan title and steps. Review each part beside the composer. **Split step** can divide a pending or failed step before edits. Keep enduring instructions in **Brief**, scoped to the project, a model or a scene group.

## Point out a difference

- **Sketch** beside Area lets you draw up to four strokes, including over empty sky or a proposal’s After frame. Say what the lines mean. Ash receives the original angle, marked image and stroke coordinates. A sketch leaves the scene unchanged.
- Choose **Compare scene** in a reference or send `/compare ref-0005` with your own reference ID. This is inspection only. Open the paired view, correct either side, add missing pairs and send corrections together. Explain what to fix or deliberately keep. Ask for a build separately.
- For a plan, link separated landmarks to pins or coordinates. Two points give a provisional overlay. Use at least one independent point to check it. Check street identity before trusting a fit. For neighbourhoods, import Overpass JSON with full way geometry in **Refs → ＋ OSM extract**. **Audit** drafts a read-only map check. Reopen a fit with **Refs → Overlay**. With web access, a new map request sends its bounding box to Overpass. Avoid private locations. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Attach a photo with a pin to record a place. Mention its stable name such as `spot-0017` when adding another angle. A source pin is approximate. Use **View from here** when a photo has a camera estimate. Adjust the eye and lens in Fly and choose **Pin camera** to confirm. Removing that saved view restores the estimate or source position.

## Move around

**Orbit** rotates on drag, pans on Shift-drag and zooms with the wheel. In **Walk** and **Fly**, drag to look, use WASD or arrows to move and Shift for speed. In Area mode hold Shift to look. Walk follows floors and checks clearance. Fly passes through walls and uses Q/E or C/Space for altitude.

**Map** beside the camera modes opens automatically in Walk and Fly. Zoom with the wheel over a point or +/−, drag to pan, **Fit** the whole world or centre on your camera with ◎. **Cut** hides roofs above eye height. The cyan arrow shows your direction. The map uses accepted geometry during review.

- Click open ground to move. Orbit enters Fly, Fly keeps altitude and Walk checks the floor and headroom.
- Click a photo marker to compare. Numbers group nearby photos. A square marks the source, gold an estimate and green a confirmed eye. Press **Map** to reopen it during comparison.
- Use **Views** to revisit camera positions and save a PNG from the viewport. Try **Light** to change sun, sky, atmosphere and local lighting. Sky fill reaches shaded faces. Sun strength affects direct illumination. In annotated rooms try **Room bounce** at night. Use **Scene → Lights** for batch changes and **Light → Save for scene** to remember the setup.

## Make a direct edit

Outside review select one placement in **Scene** or the viewport. Choose **Move** or **Copy**. Drag inside the box to slide, Shift-drag or use ↕ to lift, or enter centimetre offsets. Drag outside to look around. Pause for **Snap** and contact checks. Green shows contact, amber a gap and red a conflict. One supported foot can be enough to register contact. Inspect an overhang from the side.

Choose the action again to commit. A copy shares its model. **Delete** removes the selected placement. For a different shape, **Models → Edit object** lets you review an isolated candidate and update all placements or save a separate model.

## Read further

| If you want to… | Start here |
| --- | --- |
| Check what the model can call directly or import in code | [Hybrid catalogue](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) |
| Understand the harness decisions and compare experiments | [Harness retrospective](RETROSPECTIVE.md) |
| Explore the first projects and tool usage | [First worlds and tool audit](FIRST_WORLDS.md) |
| Discuss the next experiment | [Roadmap](ROADMAP.md) |
| Adapt a detailed comparison and modelling prompt | [Cathedral case study](CATHEDRAL.md) |
| Develop, test or benchmark Ash | [Core contract](CORE_CONTRACT.md) |
| Write an object program | [DSL reference](DSL_REFERENCE.md) |
