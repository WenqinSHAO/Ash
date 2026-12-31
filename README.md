# Ash

Build voxel worlds with an agent in a local browser studio. Start with a memory, a sketch, a floor plan or a few photos. Ash writes small reproducible object programs, places their results in a private draft and shows changes for review. You decide what to keep and how closely to follow each reference.

[First edit](#make-one-change) · [Hybrid setup](#use-hybrid-in-studio) · [Code review](docs/REVIEW.md) · [Experiment findings](RETROSPECTIVE.md) · [What’s next](ROADMAP.md)

## Start here

Use Node.js 24+ and run `npm install` in this checkout. Try the review loop with a scripted bedroom demo first. It needs no credentials and makes no model calls.

```sh
npm run app -- --project projects/demo --mock
```

Open the printed address (normally http://127.0.0.1:4400). For a real build, stop the demo. Use one server per project. Choose [Hybrid](#use-hybrid-in-studio) for a Linux coding workspace or one of these Native launches.

```sh
# DeepSeek, with DEEPSEEK_API_KEY set in the environment
npm run app -- --project projects/myworld

# Codex, with a signed-in CLI supporting isolated app-server tools
codex login status
npm run app -- --project projects/myworld --backend codex
```

## Make one change

1. Describe the result in **Scene**. Try “Build a little reading nook with a low chair and a warm lamp. Leave the window clear.” Attach photos with **＋ Image**. Say where you stood and what matters. “Copy this outline, invent the colours” is useful guidance.
2. Select a proposal row or **All changes**. Inspect **After**, hold **B** for **Before**, or use **Diff**. Mint shows additions, coral removals and gold changes. Rotate or lower **clip top** to see hidden work.
3. Select an **Object**, **Part**, **Pin** or **Area**. Press **F** to frame it. Comment with the item targeted to revise the proposal. Clear the target chip to start a separate request. Type `/` at the start for commands or `@` to find selections, places and photos.
4. **Accept** or **Reject** acts on the displayed scope. **Accept all** and **Reject all** cover the remaining items. A shared model edit affects every placement. **Undo** and **Redo** move through accepted scene revisions.

During perspective review, **Look at** turns in place. Walk follows accepted floors. Use Fly to see inside a proposed room. **Diff** shows After during movement and compares pixels at rest. Select removed objects in Before.

For larger builds, ask “Plan first. Show me the main shapes from two sides before adding detail.” Check the plan title and steps. Review each part beside the composer. **Split step** can divide a pending or failed step before edits. Keep enduring instructions in **Brief**, scoped to the project, a model or a scene group.

## Point out a difference

- **Sketch** beside Area lets you draw up to four strokes, including over empty sky or a proposal’s After frame. Say what the lines mean. Ash receives the original angle, marked image and stroke coordinates. A sketch leaves the scene unchanged. For a planned build, include the key shape in words too. [Later steps can lose the drawing](docs/REVIEW.md#2-the-planner-can-see-a-drawing-that-the-builder-cannot).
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

## Choose a provider and protect your project

- **Assistant** chooses the provider for the next request. Reloading restores the launch default (`--backend` or `ASH_BACKEND`). Hover to check the model. The selected provider receives request context, images and tool results. Real requests consume provider usage.
- **DeepSeek direct** uses Ash's conversation loop with Chat Completions. It defaults to `deepseek-flash`. Set `DEEPSEEK_MODEL` or `DEEPSEEK_BASE_URL` to override it. Use a vision model for images. `DEEPSEEK_WEB_TOOLS=0` disables search and fetch.
- **DeepSeek via Codex** (`--backend codex-deepseek`) uses the Codex app-server with DeepSeek Flash, high effort and the DeepSeek Responses endpoint. Each request uses a temporary Codex home with no OpenAI login. Ash passes the key to the provider process by environment variable and keeps it out of the coding sandbox. Both DeepSeek routes need the actual `DEEPSEEK_API_KEY` exported before starting Ash. Restart after changing it.
- Codex uses the local CLI login (`codex login`), `gpt-6.3-astra` and high reasoning effort. Override with `ASH_CODEX_BIN` or `ASH_CODEX_MODEL`. Each request starts a fresh thread. Both providers can use saved photos and cached maps. Codex lacks web search, URL import and new map downloads in Ash.
- **Projects** creates and switches worlds. `--projects-root` changes the folder listed, `--port` changes the server port. Back up the entire project folder, including its revisions, object blobs, references, chats, runs and workspace. `projects/` is ignored by Git. Treat projects and scripts as trusted local content.

## Use Hybrid in Studio

On Linux with Bubblewrap and user namespaces, Bash, Python 3, Git and Node 24+, launch a project with the Extended SDK and direct DeepSeek Flash.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" npm run app -- --hybrid --backend deepseek --project projects/myworld
```

If you already export `DEEPSEEK_API_KEY`, omit the assignment. The normal launch still uses Native. Hybrid runs commands in an isolated workspace and disables web tools. The selected provider can read project chat, revision summaries, confirmed instructions, reference evidence and working files through tools. Keep credentials outside projects.

Use `--workspace` instead of `--hybrid` for the Core SDK alone. Both launches check the runtime at startup. Commands have no network, run for up to 25 seconds and can persist files only in the project’s `coding/` checkout. Files there survive rejection, undo and provider changes. Use trusted projects and monitor disk usage. The sandbox limits individual files and commands, with no total disk or memory quota. Planning-only requests, reference inspection and the single-model editor retain specialized tools.

- Open **Brief** to add, edit, remove or undo an instruction. Choose the whole project, a model or a scene group. The current request takes precedence. Ash’s new suggestions stay inactive until you select **Keep** or **Replace**. Review the original quote, edit first or dismiss it. You can also open a pending suggestion from its chat message. Accepting a model change and keeping a preference are independent decisions.
- Direct Hybrid scene builds and approved building steps can use as many model replies, tool calls, model builds and renders as fit in the request time. The default ceiling is 20 minutes. Set `ASH_RUN_MINUTES` to a positive whole number to change it. Ash stops after three consecutive identical failures. Individual sandbox and model calls retain their own timeouts. A running tool may finish after the deadline.
- Ash uses a 1,000,000-token working estimate for `deepseek-flash` on the official endpoint. Ash warns the model near 80% and requests a short tool-free continuation near 85%. This preserves the goal, private draft, checkout, review and deadline. Empty or truncated notes fall back to the exchange archive. Ordinary short requests incur no handoff call. Codex manages its own conversation.
- `ASH_CONTEXT_TOKENS` overrides the working estimate (minimum 32000). Other models and custom endpoints default to 256000. Choose a value within the selected provider’s capacity. The estimate cannot protect an oversized initial request or increase the provider’s output limit.
- If a checkpoint is available after a stopped build, choose **Resume private draft** on the original chat request or **Resume step** in a plan. Resume starts a new timed run, restores checkpointed geometry and still requires proposal review. The same accepted snapshot and compatible locks are required. A fresh request starts from accepted geometry. Corrections to a pending proposal keep their existing review flow.

### Check the outcome

A **proposal** is ready for review. A **private draft** can still need work. A **chat reply** can be just an explanation. When asking for a correction, look for a revised proposal and check **After** before accepting. A [known issue](docs/REVIEW.md#1-a-correction-can-disappear-after-a-successful-reply) can leave the earlier proposal unchanged even when the reply says the work is done.

### Measure a build

```sh
npm run eval:project -- projects/myworld --history
```

This offline report groups runs by provider, model, interface and working limits. Compare outcomes, errors, checks and resumes alongside time and tokens. A run with no proposal can be a valid inspection or planning step. A submitted proposal can coexist with a [failed final report](docs/REVIEW.md#5-an-optional-report-can-make-a-submitted-build-look-failed). Check the saved outcome alongside the error count.

Peak prompt size measures context pressure. Cumulative input can be much larger because each call includes earlier context. In `history[].resources`, `reported` counts observations available for that metric. Cached input, uncached input and output totals exclude incomplete runs. `estimatedUSD` uses the recorded [DeepSeek Flash off-peak and peak rates](https://api-docs.deepseek.com/quick_start/pricing/) for fully measured calls on the official endpoint. It is an estimate, and missing usage is never billed as zero in the report. Raw runs retain individual call measurements and the rate date.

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

## Read further

| If you want to… | Start here |
| --- | --- |
| Check what the model can call directly or import in code | [Hybrid catalogue](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) |
| Understand the harness decisions and compare experiments | [Harness retrospective](RETROSPECTIVE.md) |
| Explore the first projects and tool usage | [First worlds and tool audit](FIRST_WORLDS.md) |
| Reproduce a comparison or view the saved reports | [Experiment guide](docs/EXPERIMENTS.md) |
| Check the current branch for known failure cases | [Implementation review](docs/REVIEW.md) |
| Discuss the next experiment | [Roadmap](ROADMAP.md) |
| Adapt a detailed comparison and modelling prompt | [Cathedral case study](CATHEDRAL.md) |
| Develop, test or benchmark Ash | [Core contract](CORE_CONTRACT.md) |
| Write an object program | [DSL reference](DSL_REFERENCE.md) |
