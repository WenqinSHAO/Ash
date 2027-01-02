# Ash

Build voxel worlds with an agent in a local browser studio. Start with a memory, a sketch, a floor plan or a few photos. Ash writes small reproducible object programs, places their results in a private draft and shows changes for review. You decide what to keep and how closely to follow each reference.

[First edit](#make-one-change) · [Working during a build](#while-ash-is-working) · [Plans](#run-a-plan) · [Recovery](#recover-after-a-stop) · [Experiment findings](RETROSPECTIVE.md) · [What’s next](ROADMAP.md)

## Start here

Use Node.js 24+ and run `npm install` in this checkout. Try the review loop with a scripted bedroom demo first. It needs no credentials and makes no model calls.

```sh
npm run app -- --project projects/demo --mock
```

Open the printed address (normally http://127.0.0.1:4400). For a real build, stop the demo. Use one server per project. For a persistent coding workspace, use the [Linux launch instructions](CORE_CONTRACT.md#use-hybrid-in-studio). For the standard setup, choose a provider below.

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
3. Select an **Object**, **Part**, **Pin** or **Area**. Press **F** to frame it. Comment with the item targeted to revise the proposal. A correction needs a replacement proposal. If Ash reports an unfinished correction, the earlier card is still pending. Clear the target chip to start a separate request. Type `/` at the start for commands or `@` to find selections, places and photos.
4. **Accept** or **Reject** acts on the displayed scope. **Accept all** and **Reject all** cover the remaining items. A shared model edit affects every placement. **Undo** and **Redo** move through accepted scene revisions.

During perspective review, **Look at** turns in place. Walk follows accepted floors. Use Fly to see inside a proposed room. **Diff** shows After during movement and compares pixels at rest. Select removed objects in Before.

## Review several edits together

Open **Compare & comment** on a pending proposal. Use the arrows or edit list to move between changes. Your main camera stays where you left it.

1. Choose what to compare against on the left. The accepted scene works on its own. You can also choose a saved **Instruction** or a picture in **Refs**, including a sketch or an agreed three-view drawing. For an idea you have never written down, just type it. Try “The entrance should feel welcoming. Keep the wide steps.”
2. On the right switch between **Before**, **This edit** and **All edits**. Try **Front**, **Side**, **Top**, **My camera** or a view Ash inspected. Dashed outlines show visible differences between two scene views. A hidden change can look identical. **Enlarge** gives one side more room.
3. Write a sentence or draw on the scene on the right, a reference image on the left, or both. Each drawing remembers its own frame. **Check** lets Ash decide whether to change the edit. Choose **Rework** to ask for a correction or **Keep** to protect the whole edit. Keep leaves it pending. Use a comment to describe details to retain within an edit you want reworked.
4. Select another edit and repeat. The list under chat jumps back to your comments. **Ask Ash to revise** sends the batch. Ash starts with the existing proposal. Untouched edits stay protected. A shared model still affects all its copies. If a fix needs a wider change, use a separate request or include the relevant edits in the review.
5. On the new card select an outcome to compare **Previous** and **Revised** from the original angle. Check any **Still open** items before deciding. The previous comparison is available until the first decision or change of accepted scene. **Back to scene** restores the ordinary review controls.

Unsent comments stay in this tab while you move between edits or return to the same pending proposal. Send before refreshing, deciding edits or changing projects. One batch holds up to 24 comments, 12 marked images and four strokes per image. A question can leave the same proposal pending.

## Run a plan

For larger builds, try “Plan first. Show me the main shapes from two sides before adding detail.” Read the steps and review each result beside the composer.

- **Edit step…** changes the instruction and **Done when** check for a pending, blocked or failed step. Include relevant photo IDs. Saving makes no model call. You can edit a later step while another runs in the same plan.
- **Split step** divides an eligible step before edits. If a step has a saved draft, resuming keeps the previous work. Choose **Start fresh** to replace it.
- **Waiting for input** holds later steps. Supply the missing evidence in **Refs** or clarify the instruction, then **Retry**.
- **Reopen step…** repeats a completed check in an active plan and queues subsequent unaccepted work again. Resolve outstanding reviews first. Skipped steps stay skipped. You cannot reopen across accepted or partly accepted changes or a saved step draft.

## While Ash is working

In Scene chat, open **Activity** for the detailed calls and errors. The live card shows elapsed time and the latest preview when available. Click the image to enlarge it without moving your camera. A workspace image can be an experiment. **Before latest edits** means the draft has changed since that image.

With direct DeepSeek, **Ash ·** introduces an occasional comment about what Ash is checking, a difference it sees or an assumption it is making. For example, “I can see the curve in your front sketch. I’m assuming the sides curve the same way.” The latest comment stays visible until Ash replaces it or the run ends. You can find earlier comments in **Activity** while the build runs. A preview keeps its own caption, including in the enlarged view.

- **Guide** sends text to the current build with direct DeepSeek. Try “Keep the curved front, but make the back flat.” **Queued** waits for a safe point. **Sending** means Ash is waiting for the model. **Delivered** means it replied with the guidance in context. Check the result before accepting. If delivery is unconfirmed or the build already ended, send a follow-up yourself.
- **Stop** interrupts a scene request, including an approved plan step. Wait for **Stopping…** to finish. A tool already running may finish. Saved proposals survive. See [recovery](#recover-after-a-stop) for private drafts. Codex supports Stop. For new instructions with Codex, follow up after stopping or completing the request.

You can keep exploring the scene. New uploads, selections and settings are separate from text guidance. The current build may already have read the earlier settings. Count on new information being available for the next request.

- Open **Instructions** beside **Projects** to add, edit, remove or undo an instruction. Choose the whole project, a model or a scene group. The current request takes precedence. Ash’s new suggestions stay inactive until you select **Keep** or **Replace**. Review the original quote, edit first or dismiss it. You can also open a pending suggestion from its chat message. Accepting a model change and keeping a preference are independent decisions.
- In **Refs**, use **Link to scene** on a photo. Choose an existing selection or **Pick in scene**, then **Save link**. A label and note are optional with a target. To link part of the picture, draw a mark first. For the camera position, enter Walk or Fly in the accepted scene and choose **Pin camera here** on the photo. These saves need no agent.
- You can also upload a reference, save a view or save scene lighting. If another edit changed the record, refresh and check it before retrying.
- **Scene → Scene groups** lists collections and regions when present. Select a group without moving. **Frame** in Orbit or **Look at** in Walk and Fly moves the camera deliberately.
- Expand a **History** row to inspect a revision, proposal or plan. Reading a record leaves the scene alone. Changing geometry, undoing, switching projects, deciding proposals and asking Ash for another response must wait.

## Point out a difference

- **Sketch** beside Area lets you draw up to four strokes, including over empty sky or a proposal’s After frame. Say what the lines mean. Ash receives the original angle, marked image and stroke coordinates. A sketch leaves the scene unchanged. Plan steps keep that same drawing and its original camera, even if you move the view before running them.
- Choose **Compare scene** in a reference or send `/compare ref-0005` with your own reference ID. This is inspection only. Open the paired view, correct either side, add missing pairs and send corrections together. Explain what to fix or deliberately keep. Ask for a build separately.
- For a floor plan or map, link separated landmarks to pins or coordinates. Two points give a provisional overlay. Use at least one independent point to check it. Check street identity before trusting a fit.
- Attach a photo with a pin to record a place. Mention its stable name such as `spot-0017` when adding another angle. A source pin is approximate. Use **View from here** when a photo has a camera estimate. Adjust the eye and lens in Fly and choose **Pin camera** to confirm. Removing that saved view restores the estimate or source position.

### Find a map or use a saved one

Hover over **Assistant** to check source access. With **web + OSM**, direct DeepSeek can search public pages, import direct image links and request a small map during a regular request or a build step. Planning and audits use saved evidence. Set `DEEPSEEK_WEB_TOOLS=0` before launch to disable online research. A new map request sends its bounding box to Overpass. Avoid private locations.

Even with **saved sources only**, you can import Overpass JSON with full way geometry in **Refs → ＋ OSM extract**. **Audit** drafts a read-only map check. Reopen a fit with **Refs → Overlay**. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

## Move around

**Orbit** rotates on drag, pans on Shift-drag and zooms with the wheel. Drag past level to look up, or choose **Bottom** to look straight up. Floors still hide objects behind them. **Grid** overlays a metre grid at ground level (Z = 0). In a level side view the grid becomes one line. Walk and Fly offer a **Horizon** guide instead. Neither appears in exported PNGs.

In **Walk** and **Fly**, drag to look, use WASD or arrows to move and Shift for speed. In Area mode hold Shift to look. Walk follows floors and checks clearance. Fly passes through walls and uses Q/E or C/Space for altitude.

**Map** beside the camera modes opens automatically in Walk and Fly. Zoom with the wheel over a point or +/−, drag to pan, **Fit** the whole world or centre on your camera with ◎. **Cut** hides roofs above eye height. The cyan arrow shows your direction. The map uses accepted geometry during review.

- Click open ground to move. Orbit enters Fly, Fly keeps altitude and Walk checks the floor and headroom.
- Click a photo marker to compare. Numbers group nearby photos. A square marks the source, gold an estimate and green a confirmed eye. Press **Map** to reopen it during comparison.
- Use **Views** to revisit camera positions and save a PNG from the viewport. Try **Light** to change sun, sky, atmosphere and local lighting. Sky fill reaches shaded faces. Sun strength affects direct illumination. In annotated rooms try **Room bounce** at night. Use **Scene → Lights** for batch changes and **Light → Save for scene** to remember the setup.

### Try an illustrated view

Open **Light → Illustrated** in a scene or model. Look at a tree beside a building. The outline picks up the shaded colour of the leaves, while corners and thin rails keep a firmer line. Move the clock to see the lit edge change. In Walk or Fly, try **Outdoors**, then move the clock past sunset. Distant roofs lose contrast in the colour of the available light. Set **Distance haze** to zero for clear air. Illustrated still simplifies fine detail. **Show sky** only controls the backdrop.

Illustrated uses broad sky colours with soft transitions, especially visible at dawn and dusk. Lit uses a continuous gradient. In Walk or Fly, look east after sunset to see the moon rise. It follows the scene clock without casting extra shadows. Switch between **Illustrated** and **Lit** to compare at the same time of day, or choose **Unlit** to inspect the original colours.

**Save for scene** remembers the look across launches. A saved **View** can keep its own look. **↓ PNG** renders the settled view at a 1,024 px long edge. For a cutout, enable **Transparent PNG background** under **Light → Detail**. Illustrated uses crisp single samples, so smoothing and 2× sampling are available in the other modes. During movement the preview uses fewer pixels. Proposal **Before** and **After** support Illustrated. **Diff** and side-by-side edit comparisons use authored colours.

## Make a direct edit

Outside review select one placement in **Scene** or the viewport. Choose **Move** or **Copy**. Drag inside the box to slide, Shift-drag or use ↕ to lift, or enter centimetre offsets. Drag outside to look around. Pause for **Snap** and contact checks. Green shows contact, amber a gap and red a conflict. One supported foot can be enough to register contact. Inspect an overhang from the side.

Choose the action again to commit. A copy shares its model. **Delete** removes the selected placement. For a different shape, **Models → Edit object** lets you review an isolated candidate and update all placements or save a separate model.

## Choose a provider and protect your project

**Assistant** chooses the provider for the next request. Hover to check the model. The selected provider receives request context, photos and tool results. Real requests consume provider usage. Keep credentials outside projects. See [provider settings](CORE_CONTRACT.md#provider-settings) to change the defaults.

**Projects** creates and switches worlds. `--projects-root` changes the folder listed, `--port` changes the server port. Back up the entire project folder, including its revisions, object blobs, references, chats, runs and workspace. `projects/` is ignored by Git. Treat projects and scripts as trusted local content.

## Recover after a stop

Check the proposal card first. A submitted proposal stays available even if the final chat reply times out.

| What you see | What to do |
| --- | --- |
| A new or revised proposal | Check **After** and review the changes before accepting. |
| An unfinished correction | The earlier proposal is still pending. Comment on it again to retry. Unsubmitted corrections have no separate checkpoint. |
| A saved private draft | Choose **Resume private draft** on the original request or **Resume step** in a plan. The accepted scene must still match and locks must be compatible. |
| A reply without a proposal or checkpoint | A question or inspection can end here. For a stopped build, start a fresh request from the accepted scene. |

Resuming starts a new timed run with the saved geometry. You still review the proposal before it changes the accepted scene.

## Watch a previous build

Run `npm run replay -- projects/myworld` to make an offline replay of the latest saved run. Open the HTML file printed by the command. **Play** follows the available images. Use the slider to inspect every action, including measurements, edits and checks between images. Open **Model calls** to see how long individual replies took.

The report contains private text, code and images. A run can have few pictures even after many calculations. [Recording options](CORE_CONTRACT.md#replay-a-run) explain how to keep more of what Ash sees.

## Read further

| If you want to… | Start here |
| --- | --- |
| Check what the model can call directly or import in code | [Engineering guide](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) |
| Understand the harness decisions and compare experiments | [Harness retrospective](RETROSPECTIVE.md) |
| Explore the first projects and tool usage | [First worlds and tool audit](FIRST_WORLDS.md) |
| Reproduce a comparison or view the saved reports | [Experiment guide](docs/EXPERIMENTS.md) |
| Check regression coverage and remaining limits | [Harness review](docs/REVIEW.md) |
| Discuss the next experiment | [Roadmap](ROADMAP.md) |
| Adapt a detailed comparison and modelling prompt | [Cathedral case study](CATHEDRAL.md) |
| Develop, test or benchmark Ash | [Core contract](CORE_CONTRACT.md) |
| Write an object program | [DSL reference](DSL_REFERENCE.md) |
