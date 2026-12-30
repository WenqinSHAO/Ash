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

## Compare the coding workspace

The experimental Scene workspace gives the selected assistant a persistent Git checkout, Bash, Node, Python and read-only access to the current draft, reference images and Ash engine. Codex owns the app-server thread. Ash supplies the sandboxed terminal as a dynamic tool and still owns review. A commit saves the agent’s work. Only accepting a proposal changes the scene. Undo and rejection leave the checkout alone.

Run these in **two terminals**. Both default to Codex with the same model and effort. To choose another route append `codex-deepseek` or `deepseek` after the case name in both commands. The launchers prepare six small projects under `out/coding-trials` on first use and preserve existing trials.

```sh
npm run trials -- baseline dome
npm run trials -- workspace dome
```

1. Open [Baseline](http://127.0.0.1:4411) and [Workspace](http://127.0.0.1:4412). Choose **1 · Load prompt + ref** in each Scene composer. It only fills the input. Send when ready. Each real turn consumes provider usage.
2. Compare the resulting proposals before accepting. If both are usable, accept all on each side and send **2 · Follow-up**. Record a failure if one needs intervention. A partial acceptance or custom correction changes the starting conditions.
3. Use **Projects** to repeat with **Tea table** (support, spacing and rotation) and **Arcade** (window sightlines). **Bell tower** tests a profile inferred from one image, then stretched. Keep provider, camera and user guidance matched. The files `prompts.txt` sit beside the project metadata.
4. Run `npm run trials -- report` to see the submitted drafts, review outcomes, tool sequences, errors, model and total time, reported tokens and Git heads. Compare second-turn reuse by reading the actual commands and results in each project's `runs/`. A commit alone tells you little about reuse.

The two view scores are percentages of exact target pixels among pixels changed by either the draft or the target. Each round uses the previous ideal scene as its starting image. One angle is held out. The report also checks identity retention, geometry issues and visible blue window centres. Token totals include repeated context. The usage table shows cache hits, uncached input and output where reported.

Run `npm run trials -- visual` to write a local `dome-comparison.html` in the trials directory. Compare round two with the accepted cap stretched to 25 layers or with the ideal target. `widthErrorVox` measures mean absolute front width error against the stretched base, in 10 cm voxels. It interpolates linearly between the original layers with the ends aligned. Check the actual geometry separately for shape in depth, holes, colour and placement.

`npm run trials -- profile` measures initial Ash developer instructions and tool schemas offline, excluding user context, images and subsequent exchanges. To repeat from scratch, set `ASH_TRIAL_ROOT` to the same unused directory for both launches and the report.

For another project add `--workspace` to the normal app command. This experiment requires Linux, Bubblewrap with user namespaces, Git, Bash, Python 3 and Node 24+. Startup checks the runtime. Commands have no network, run for up to 25 seconds and can persist files only in the project's `coding/` checkout. Work there can pass between Codex and DeepSeek by switching **Assistant** between turns. Each selected provider may see workspace data through tool calls. Keep secrets out of it. Use trusted local projects and monitor disk usage. The sandbox limits individual files and commands, with no total disk or memory quota. Planning-only turns, reference inspection and the single-model editor retain their existing specialized tools. Web tools are disabled for the workspace launch.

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
| Understand what worked across the first projects | [Retrospective and tool audit](RETROSPECTIVE.md) |
| Discuss the next experiment | [Roadmap](ROADMAP.md) |
| Adapt a detailed comparison and modelling prompt | [Cathedral case study](CATHEDRAL.md) |
| Develop, test or benchmark Ash | [Core contract](CORE_CONTRACT.md) |
| Write an object program | [DSL reference](DSL_REFERENCE.md) |
