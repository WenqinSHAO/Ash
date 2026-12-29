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
- DeepSeek defaults to `deepseek-flash`. Set `DEEPSEEK_MODEL` or `DEEPSEEK_BASE_URL` to override it. Use a vision model for images. `DEEPSEEK_WEB_TOOLS=0` disables search and fetch.
- Codex uses the local CLI login (`codex login`), `gpt-6.3-astra` and high reasoning effort. Override with `ASH_CODEX_BIN` or `ASH_CODEX_MODEL`. Each request starts a fresh thread. Both providers can use saved photos and cached maps. Codex lacks web search, URL import and new map downloads in Ash.
- **Projects** creates and switches worlds. `--projects-root` changes the folder listed, `--port` changes the server port. Use one server per project. Back up the entire project folder, including its revisions, object blobs, references, chats, runs and workspace. `projects/` is ignored by Git. Treat projects and scripts as trusted local content.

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
