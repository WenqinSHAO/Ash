# Ash

Agentic sprite-stack voxel-pixel world builder. **Status: M1 — vertical slice.**

An LLM agent builds sprite-stacked voxel worlds (objects, rooms, terrain,
cities) by writing deterministic scripts against a scene DSL, inspecting
orthographic renders of what it built, iterating, and submitting staged
proposals for a human to accept. See `BUILD.md` (intentions and boundaries),
`CORE_CONTRACT.md` (the shared contract), `DSL_REFERENCE.md` (the object-script
language), `RESEARCH.md` (landscape and positioning) and [the roadmap](ROADMAP.md).

M0 proved the substrate (stack model, orthographic voxel renderer, sandboxed
DSL, six sample scripts, viewer). **M1 makes the whole loop real**: a local
browser app, a choice of DeepSeek or Codex working in a private draft,
interactive proposal cards with per-item Before, After and Diff views, revisions
with undo/redo, reference photos, a 2D layout-plot upload, and web search /
reference sharing.

In Scene chat, type `/` at the start to find available commands or `@` to
search current selections, references and photo locations. Pick with the
arrow keys and Enter, or click. Escape dismisses the suggestions. A mention
inserts the name without attaching another image.

**Map** sits beside Orbit, Fly and Walk. It opens automatically in Fly and
Walk. Scroll over a point or use + and − to zoom. Drag to pan, use Fit to see
the whole scene, or ◎ to centre on your camera. Expand gives more room and
Cut hides roofs above the current eye height. The cyan arrow shows your heading.

Click open ground to move. Fly keeps its altitude. Walk checks the accepted
floor and headroom at the selected point. From Orbit a map click enters Fly.
The map shows accepted geometry even during proposal review.

Photo markers open the reference alongside the scene. A number groups nearby
photos. A square marks an approximate source, a gold arrow an estimated
camera, and green a camera you pinned. After adjusting a comparison in Fly,
choose **Pin camera** to save that photo’s viewpoint. Delete its entry in
Views to revert to Ash’s estimate or the original source. During comparison
the map tucks away until you press Map again.

**Sketch a correction** in the viewport next to Area. Draw up to four strokes
over the scene or a proposal’s After view, then describe what they mean in chat.
For example, “Follow this curve on both sides. Keep the base almost vertical.”
The thumbnail keeps the original angle if you move. Undo removes the last stroke.
Ash receives the marked frame and the 2D coordinates. The drawing stays with
the message and leaves the reference library and geometry unchanged.

When a photo is described as taken from a selected pin, its place gets
a name such as `spot-0017` in References. Mention the name in later chats or
say “Taken from spot-0017” when adding another photo. Each photo can have its
own adjusted camera. Expand the photo context to see the horizontal distance
between the camera and the original pin.

Reference geometry can rotate boxes on PNG, JPEG, GIF and WebP images. Flat
colour fitting uses the built-in RGB(A) PNG reader. Static JPEG and WebP
colour fitting optionally uses a local Python 3 with Pillow available to
`python3 -I`. No images leave the machine for decoding. Reimporting a web
image reuses identical bytes or another size of the same Commons photo.
Ash can ask for a different resolution explicitly.

## M1 quick start

Requires Node 24+ (runs TypeScript natively; no runtime dependencies).

```bash
npm install                     # typescript + @types/node (typechecking only)

# real agent (DeepSeek thin harness; every model call defaults to latest Flash `deepseek-flash`; web tools on)
export DEEPSEEK_API_KEY="..."
npm run app -- --project projects/myworld

# Codex app-server (logged-in Codex CLI, GPT-6.3 Astra, high reasoning effort)
codex login status
npm run app -- --project projects/myworld --backend codex

# keyless scripted demo (same UI + review loop; scripted bedroom + bed, no model calls)
npm run app -- --project projects/demo --mock
```

Open the printed address (default **http://127.0.0.1:4400**). Then:

1. Describe what you want to build or change — a single prop, furniture, a room, a building, a landscape, a whole scene. Click **＋ Image** to attach any reference images you have (sketch, photo, concept art, floor plan, dimensioned drawing; PNG/JPEG/WebP/GIF, ≤ 8 MB).
2. Press Enter. Watch the agent's activity: it reads your references, writes object scripts, renders drafts, inspects slices, places instances, and submits a **proposal** — the viewport switches to **Proposal preview** automatically.
3. Select a row in the proposal card to inspect just that change, or choose **All changes**. The arrows above the viewport cycle through pending items. **Before** shows the accepted scene. **After** adds the selected edits. Hold **B** to peek at Before. **Diff** dims unchanged pixels and highlights new, gone and changed pixels in mint, coral and gold. Differences depend on the viewing angle and cutaway. Adjust **clip top** to see behind walls.
4. Use the viewport **selection tools** to point precisely: **Object** (click instances), **Part** (click an agent-labelled semantic part such as a door, room or window on that placement), **Pin** (click a surface point), **Area** (drag a rectangle over visible geometry; in Area mode shift-drag / right-drag pans). Pin/area selections automatically snap to a semantic part when the picked voxels belong to one (the chip/summary shows it, e.g. `semantic: door "Bathroom door"`). Numbered coloured chips appear above the composer with matching overlays (`#1 instances`, `#2 area`, `#3 pin`); reference them in your message. The **Scene** tab shows the semantic part hierarchy under each placement (click a part to select it on that specific instance); **Models** is the model library and its parts target all placements. **Clear selection** resets them. Attach more images or ask the agent to search the web and show references (`add_reference` cards appear in chat and under References).

### Compare Codex and DeepSeek

Use the **Assistant** selector to choose the backend for the next request, including plan steps, comments, object edits and reference feedback. Each tab starts with the server default on reload. Set it with `--backend codex` or `ASH_BACKEND=codex`. DeepSeek remains the default otherwise. New replies show the provider. Hover for the model and effort. The run record also stores them. The mock demo hides the selector.

Codex uses the local CLI's login (`codex login`) and account usage limits. The CLI must support [app-server](https://developers.openai.com/codex/app-server/) with isolated dynamic tools, tested with 0.180.0. Use `ASH_CODEX_BIN` for an executable outside PATH and `ASH_CODEX_MODEL` to override `gpt-6.3-astra`. Effort is high. A failed initialization, unsupported isolation or model mismatch stops the request. Ash never silently switches providers.

Each Codex request starts an ephemeral thread in a temporary directory. The selected model receives Ash's request context, images and tool results. Ash exposes its own tools only, runs the same scene checks and keeps proposal approval in Studio. Codex retains the exchanges during that request. Later steps start fresh with Ash's project and plan context. Native calls come back one at a time, so Ash allows one exchange per tool call plus room for closure and a report. The regular scene and object tool budgets still apply. Search, URL imports and new OSM downloads are unavailable to Codex. Both backends can inspect saved references and cached maps.

To compare vision, send the same read-only `/compare` request with the same camera and accepted revision to each provider. Compare visible discrepancies, evidence and uncertainty. Raw model step counts differ because the two providers handle tool calls differently. See [the Saint-Louis launch and comparison prompts](CATHEDRAL.md).

`npm test` uses a fake app-server. To check a real login and vision path, run `node tests/codex-live.mjs` explicitly. This uses account quota for a synthetic reference and a rendered voxel object in a temporary project.

### Annotating and reusing a reference

Open **Refs**, click a picture in chat or choose **Mark** on an upload. Use **Note** for an entire picture, or draw a point, line, arrow, box or polygon. Drag the shape to move it, drag a handle to adjust it or choose **Redraw** to replace its geometry. Scroll to zoom, drag empty space to pan and choose **Fit** to reset.

- **Saved guidance** is enough on its own. You can also give the mark a label or link it to the scene. The **Shape, coordinates & intent** section has optional controls for how strictly Ash should follow it. A sketch can specify the exact shape of one part and leave another open to invention.
- Choose **Pick in scene**. The picture stays visible beside the accepted scene. Click the viewport, pick a pin, select a part in the **Scene** tree, choose a **Model** or use **Scene groups**. Choose **Use** on the selection to return with the link. Escape returns without linking. Existing selections are also available directly in the editor. Area links store up to 32 placements. A pin keeps the world point and its host placement. Changed or missing targets are flagged.
- To correct an existing mark in words, type a request under **Ask Ash for a correction** and press Enter. Try “Follow the centre of the road, from the crossing down to the bottom edge.” This calls the configured model using the current image, unsaved mark, optional scene target and feedback. Edit the preview, **Undo suggestion** or **Save correction**. The same mark ID survives. You can also edit and save directly without a model call.
- Use **Related mark** to connect views of the same detail, even before the scene exists. Either end can open the other. Deleting a mark clears its links. Marks are saved in project-local `annotations.json`, independent of scene undo and redo.
- **Ask Ash to annotate** drafts a chat request. Send it, then open the returned image to confirm, correct or dismiss suggestions. Suggestions are saved immediately as hypotheses, independently of building proposals. A correction becomes a user mark.
- Find a past observation in **Refs** by label, note or linked ID. **Use in chat** attaches its existing image and inserts a citation. For text alone, choose **Cite only** or type a mark ID such as `mark-7`. Click a citation beneath a message to reopen that mark. Exact repeat uploads from Studio reuse the existing uncaptioned upload.

Ash receives a bounded selection of relevant evidence and can use `read_reference` with `find`, `mark`, or `id` and `marksOnly` to retrieve more. Scratch calculations can call `scene.mark("mark-7")`. Image points use 0–1000 along each axis from the top left. Scene coordinates use metres. [Design and evaluation notes](REFERENCE_ANNOTATIONS.md).

### Comparing a reference with the scene

Choose **Compare scene** in an image, then select a mark. Studio shows the accepted scene from above, flags conflicting records and suggests possible matches. Select a match to review its link before saving. Record **Track a gap** or **Keep an intentional difference** to guide future work. **Ask Ash to compare** drafts a read-only Scene message such as `/compare ref-0042 mark-9 Check the east frontage`. The local comparison works without a model.

For a top-down plan, link points to scene pins or XYZ coordinates and enable **Use for top-down plan alignment** under **Shape, coordinates & intent**. Two separated points give a provisional overlay. With at least three spread across the plan, Ash predicts each point from the others and reports the worst error. Check that they identify the same landmarks before relying on distances. The overlay assumes uniform scale and no perspective.

Rotate a **Box** to make an editable polygon. On a flat-colour map choose **Fit colour** and sample one or more areas inside the feature. Check the corners before saving. Street labels, connected background colours and shadows can distort the fit.

### Reviewing and navigating large scenes

- Click an instance or mark a **Pin** or **Area**, then press **F** or **Focus** to frame the selection. Picks use the camera and clip plane of the displayed image. A revision change clears stale marks.
- The composer shows the decision scope. **Accept** creates one revision and **Reject** dismisses the item. Review advances to the next item. **Accept all** and **Reject all** apply to all remaining items in that proposal. **Undo** and **Redo** navigate accepted world revisions.
- A comment includes the selected operations. Ash starts with the entire pending draft so it can retain unrelated edits. Clear the target chip to start a separate request. Switching review items clears marks from the previous draft view.
- Expand the operations in a card for IDs and available isolated model previews. New models and their first placements share a decision. A change to a shared model affects every placement. Independent placement edits can be reviewed separately. Linked swaps and required collection updates stay together.
- Expand the plan above chat for instructions and progress. Approval, step execution, skip and revision actions live beside the message box.
- Run `node tests/studio-browser.mjs` for the optional headless browser check. Set `CHROME` to a Chrome or Chromium executable if needed. The test uses a disposable project and scripted agent.
- The agent can reuse your view with `render_view({camera:"user"})`. Large worlds start with placement counts and selected details. The agent can call `query_scene` for positions in a region, use `patch_script` for a small literal edit, or repeat a placement with `count` and `spacing` in metres.

### Project brief and planning

Open **Brief** beside Projects to add, edit or remove standing instructions.
Choose the project, a saved model or a scene group. Use **Undo brief change**
to restore the previous list. Scene undo and proposal decisions are independent.
A brief holds 24 short rules of up to 360 characters each.

You can also tell Ash in scene chat, for example “Always use warm light in
this project.” The agent decides whether a request is a standing rule. Ash
checks the quote against your message and the scope against the accepted
scene. Open the source in Brief to check what it saved. A one-off exception
takes priority for the current request. Object tabs and plan steps can use
rules but cannot save them.

For a complex build, ask to work **step by step** or **plan first**. Ash
recognizes these English cues and some large scene builds with at least
three references. The first turn offers only planning, reference, history
and brief tools. It asks for a separate verification step when requested.
Check the steps before approving. Other requests can still trigger a plan
at the agent's discretion. “Do not plan” keeps a new scene request direct.

If DeepSeek truncates a regular scene reply before edits, Ash can switch
once to planning within the same turn budget. It never retries partially
built drafts as plans. Immediately after a failure, “take it in steps”
can carry forward the previous request, photos and current revision marks.

### Working through large steps

On an approved plan, **Split step** beside the composer asks Ash to
divide the next pending or failed step into two to four smaller parts.
For example, step 3 can become 3a and 3b while step 4 keeps its number.
Expand the plan to see the reason and instructions. Run and review each
part separately. Splitting leaves the scene untouched.

Ash can also split a step before editing. If DeepSeek truncates a reply
during inspection, Ash can switch once to a short planning request within
the remaining budget. A split can go one level deep. A failed split leaves
the original step available. If a proposal was already submitted, review
it first.

**Recovering an interrupted plan step.** After a successful scene editing tool,
Ash checkpoints the private changes in `workspace/drafts` against the exact
accepted snapshot. **Resume step** starts a fresh model request with those
changes and the saved workspace notes. It does not replay earlier calls or
accept edits. **Start fresh** retries from accepted geometry. If the scene has
changed, a target is locked by another proposal, or the failure predates
checkpointing, only a regular retry is offered. A retry highlights any saved
measurements from earlier attempts at this step. After submission, use normal
proposal review. Unsubmitted edits in ordinary Scene requests and proposal
comments still expire with the turn.

Codex run records include structured diagnostics when available. They distinguish
local idle and total timeouts, protocol or transport failures and explicit provider
errors. Usage windows appear only when supplied by Codex. The five-minute idle
clock runs while waiting for Codex, outside local tool execution. An idle timeout
alone cannot identify the upstream cause.

Plan steps can save small tables, measurements and audit findings in a
workspace for that plan. To steer the handoff, try “Save a table of road
widths by street ID for the paving step” or “Read the survey before placing
the buildings.” Ash can search earlier reports even in plans created before
this feature. It can calculate from accepted placement bounds without
creating temporary models. Saved results are advisory. The project brief
remains the place for lasting design instructions.

At the regular tool limit, an unedited plan step has one final call to
save notes or split an eligible step. After scene edits, that call is for
proposal submission. Saving notes still requires a final report within the
turn’s time and model limits. On **Retry step**, Ash can recover a final
JSON save blocked by the old tool limit from the same step's previous run.
Recovered notes stay unverified. Ash can read them and check the evidence
before saving fresh measurements. Recovery never replays code or edits.

If step 5 is next, a message like “For step 5, use these photos to check
the side elevation” shares that step's workspace when the match is
unambiguous. It remains a separate request and leaves the step available
to run. Later steps can look up the follow-up and its reference IDs.
Report retrieval follows revised proposals and flags targets that changed
since review. When you approve or run a step from the accepted scene, Ash
can also render your current camera view.

For a final audit, try “Check the façade, choir and dome against their
neighbours since revision 28, including protected street clearance.”
This works even in an empty draft. A check limited to new edits reports
that nothing was checked when there are no edits. A reported intersection
can be an intentional join. Inspect its location before asking for a fix.

### Programming scene calculations

Ash can write a short JavaScript procedure that calls the same measurement,
voxel ray and contact functions used by the app. A single calculation can
inspect hundreds of instances and return just the exceptions. Try asking

> Check the base of every street lamp against the terrain directly below
> its centre. Ignore the lamp itself. List missing hits separately. Show
> the five biggest gaps in centimetres and save the check for reuse.

> Propose moving only the floating lamps down to the measured surface.
> Preserve X, Y and yaw. Report any new collisions.

> Check where the two roofs meet. Show me where daylight can get
> through, how wide the largest openings are, and which ones I can
> see from the street. Leave the geometry alone for now.

For a first visible surface use `probe`. For everything along one horizontal
or vertical line use `profile`. Its endpoints differ on one axis. Results run
from low to high in world metres. Each interval includes its lower face and
excludes its upper face. Empty `ids` means air, multiple instance IDs mean
overlap. A single cut can pass between chair legs or through a doorway.
Check neighbouring cuts before drawing conclusions about support or intent.

In **calculate**, `scene.profile(from,to,modelIds?)` gives the same runs.
For a section of a single model, `scene.slice(modelId,"z",4)` reads its fifth
local layer. The two remaining axes follow x, y, z order. In this example
`rows[y][x]` is `#` for solid or `.` for empty. Placement and rotation have
no effect on a local slice. Ask for `procedures({action:"api"})` for examples.

Scratch calculations expire with the turn. Named versions are saved in
the current plan, or in the project for an ordinary scene request. Ask Ash
to promote a useful plan procedure to the project. Open **History → Saved
procedures** to see its source, inputs and scope. Within one turn, Ash
can retain intermediate data such as a survey polygon and reuse it across
calculations without copying coordinates into every program. Ask Ash to watch a check
to run it on relevant proposal submissions. You can stop automatic checks
in History. The results on each proposal describe the draft at submission.
Partial acceptance and manual edits can change the situation.

A procedure can return a list of placement edits. Ash simulates it first,
then stages it in a separate call. You still review the proposal. Saving
code and watching checks are separate from accepting geometry and undo.
Only open trusted projects. The calculator runs in a restricted child
process and is intended for local use with trusted scripts.

### Viewpoints, photo alignment and PNGs

- Choose **Views** in the left sidebar. Give the camera a name and click
  **Save current view**. Reopening it brings the camera back to that position
  on the current scene. You keep the active review item. The revision number
  is a label, so opening a camera never rolls back edits.
- To match a photo, select it in **Views**, adjust opacity and move the camera.
  In Walk and Fly, set **Frame** to match the photo. Choose a lens preset
  (24, 35, 50 or 85 mm), type a focal length or adjust the vertical field
  of view. These controls describe the same camera. The lens uses the
  diagonal of a 36 × 24 mm frame for 35 mm equivalence. Changing the frame
  keeps the lens. With a fixed eye, a longer lens narrows the view. Moving
  the eye also changes how near and far features line up. Orbit uses a
  parallel projection. The photo fits inside the frame without stretching. The saved view remembers the reference and
  opacity. The × on the photo clears the overlay. Use **＋ Image** to attach
  the photo to a message if the agent should see it too.
- Click **↓ PNG** after movement settles to download a render with a
  1024 px long edge (1024 × 768 by default, 576 × 1024 at 9:16).
  The file retains transparency and records the revision, scene key and
  camera in an Ash PNG text chunk. The image excludes the photo, selection
  outlines and interface. Diff produces the comparison colours.
- Review individual items in Orbit, Walk or Fly. In perspective **Look at**
  turns toward the change without moving the eye. Use Before, After, Diff
  or hold **B** for a quick comparison. Diff shows After while moving,
  compares visible pixels at rest and picks from the proposed geometry.
  Use Before to select something that was removed.
- Walk follows accepted floors and walls throughout review. Fly lets you
  pass through geometry. If the saved or current position no longer has
  a clear floor after editing, Ash preserves the camera and switches to Fly.
  When the first proposal has no accepted floor, use Fly to inspect it.

### Move, copy or delete a placement

Select **one** placement with **Object** in the viewport or click its row in
**Scene**. Outside proposal review, the bottom of the viewport offers
**Move**, **Copy** and **Delete**. These edits work locally without an agent
turn. Each committed edit creates a revision you can Undo and Redo.

- Choose **Move** or **Copy**. Drag inside the turquoise preview box to
  slide it at its current height. Drag the **↕** handle or Shift-drag the box
  to lift or lower it. Enter exact X, Y and Z offsets in centimetres for
  precise placement. X increases east, Y south and Z up. The original
  stays visible until you apply the edit.
- Pause for 150 ms to see the contact check. Green patches show touching
  voxel faces. Amber marks the feet or base of a floating object. A red ×
  marks a collision, duplicate or keep-clear violation. The placement bar
  identifies the problem. A single supported foot counts as contact, so
  check the green patches before trusting an overhang.
- **Snap** gently lands the preview on a nearby surface or brings it flush
  against a neighbour while sliding. It makes one adjustment per pause,
  up to 3 cm and less when zoomed in. Uncheck **Snap** to get the raw drag
  position back. Typing an offset always bypasses snapping.
- Drag outside the box to orbit or look around. The gesture follows where
  you started the drag, even when crossing the box. In Orbit, Shift-drag
  outside to pan. Alt-drag rotates even over a large box. **Focus** or
  **F** frames the preview. Switch views to check alignment before applying.
- Click **Move** or **Copy** again to commit. A copy shares the source model
  and orientation and has its own identity. Collection memberships and
  individual lamp switches stay with the original.
- **Delete** removes only the selected placement from the scene and its
  collections. Confirm the displayed name. The library model stays available.
- **Esc** or **Cancel** discards the preview. New geometry warnings, incomplete
  checks and edits that replace redo history require another click to apply.
  Moving a platform leaves objects on it in their original positions.

### Light and atmosphere

- In **Walk** or **Fly**, look towards the horizon and open **☀ Light**.
  Try **Daylight**, **Outdoors**, **Dusk** or **Night**. Drag **Time of day**
  to move the sun and change the colour of the sky and distant haze.
  The clock leaves lamps alone. **Unlit** shows the original colours.
  **Lit** recalls your setup.
- **Show sky** controls the background. Adjust **Cloud cover** in Walk
  or Fly. The sky stays in the same direction as you move. Orbit gets a
  gradient. Top and isolated models keep a transparent background.
- Open **Fine lighting controls** to change the shadows. **Sky fill**
  brightens even a shaded face. **Sun strength** controls direct light
  from the chosen direction. Moving the clock resets fill, sun and haze.
  Daylight starts without haze for interiors.
- In rooms, choose **Night** and turn on the fixtures. New lighting setups
  add warm fill from nearby lamps inside each annotated room. Under **Fine
  lighting controls**, **Room bounce** adjusts the strength and **Preview
  ceilings indoors** covers missing sky-facing ceilings in Walk and Fly.
  These controls appear with room annotations. Older saved lighting keeps
  its original appearance until you choose a preset or enable the effects.
- For a lamp, select a bulb with **Part** on a placed model, then click
  **Use …** in Light. In the apartment kitchen, try the pendant's
  `pendant:bulb` part and lower Sky fill to about 53%. Toggle the lamp
  without moving the camera. With **Cast shadows** enabled, the shade
  blocks light above the bulb. A pin emits from one voxel. Selecting an
  entire placement makes the whole model glow, so reserve that for small
  fixtures. The dropdown lets you adjust or remove individual sources.
- Selecting an object scrolls **Scene** to its accepted placement and opens
  its parts. If another tab is open, Scene follows the pick when you return.
  The camera stays put. The stats strip keeps one line during navigation.
  Hover to read the complete text at narrow widths.
- **Scene → Lights** filters to known and likely fixtures. Choose a model
  and click **All on** or **All off** to affect just the filtered placements.
  Each row has its own switch. In Saint-Louis try **Dusk**, select
  `street-lamp` and turn on all 128 placements. An inferred source uses
  bright regions within a named fixture. Check it visually.
- **Ask Ash** drafts an editable request to review the fixtures by model.
  Send it to ask the agent to identify missing bulbs, refine emission
  regions or exclude false positives. You can also ask in scene chat,
  “Show me dusk with thin streaks of cloud. Turn on the street lamps
  at power 1.2 and check the result from here.” Ash can tune cloud scale
  and opacity, stars, horizon and overhead colours, and inspect its preview.
  Click **Preview lighting** on the reply to try the result, or **Undo
  lighting preview** to return to the previous settings. If a lamp seems
  trapped, ask Ash to check how much light escapes the fixture, inspect
  the bulb annotation and preview a corrected emitter before remodelling.
- **Light → Save for scene** stores the light setup, model rules and
  switches in this project's `lighting.json`. **Restore scene** returns to
  the saved default, which is loaded on project open. Existing projects
  start unlit. Saving a scene default leaves camera bookmarks independent.
- **Views → Save current view** remembers the lighting, lamp and edge
  smoothing with the camera. These are display settings. They leave the
  scene, picks and proposal Diff unchanged. Before and After share a
  light setup. A missing or clipped source stops contributing.
- PNG captures include the visible sky. Check **Transparent PNG background**
  under Light to omit the backdrop while retaining surface lighting and haze.
  The saved view stays unchanged.
- **Smooth edges when still** adds samples after movement stops. It can
  reveal thin details where a centre-ray pick still misses. **Sample entire
  PNG at 2×** traces four rays per output pixel on export, keeping the
  selected frame proportions. Both options cost extra render time. PNG metadata
  records the active lighting and sampling settings.

### Walking and flying

**Orbit** is the default for building, reviewing and inspecting. **Walk** and **Fly** explore the accepted scene and proposal previews. Pin a floor in Orbit to start there, or use **Reset position** to search near the centre. If the centre is empty, Walk looks for a nearby occupied footprint.

- **WASD** or **arrow keys** move, **Shift** speeds up, and dragging looks around. Object, Part and Pin remain available on click. In Area mode, drag a rectangle to select or hold Shift while dragging to look.
- **Walk** follows the floor, slides along walls and steps up to 0.25 m. A rolling 8 × 8 × 12 m collision grid at 5 cm resolution follows the camera. Thin surfaces occupy every cell they intersect, so very tight gaps can be smaller than they look.
- **Fly** passes through walls and starts without building a collision grid. Use **Q/E** or **C/Space** for vertical movement. Return to Walk near a floor with sufficient clearance.
- The Adult, Child, Cat and Lie down presets change eye height and body size. Walk checks headroom before switching. Cutaway models remain open in perspective.

### Projects menu

The header **Projects ▾** button lists every Ash project folder in the projects folder (default: the parent of `--project`, so `projects/` when running `npm run app -- --project projects/appartment`), marks the current one, and lets you click another to switch. Enter a name under **Create a new project** to create a folder (slugified id, empty world) and open it. Switching reloads the page with clean per-project state; it is refused while an agent turn is running. Use `--projects-root <folder>` to point the menu at a different projects folder.

DeepSeek environment: `DEEPSEEK_API_KEY` (required), `DEEPSEEK_MODEL` (default **`deepseek-flash`**, DeepSeek's alias for the latest Flash family (currently V4.1 Flash) — the vision-capable model; the agent must see your reference images and its own renders. Text-only models such as `deepseek-v4-pro` silently ignore images, so the app warns if one is configured), `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`; a trailing `/v1` is accepted), `DEEPSEEK_WEB_TOOLS=0` to disable search/fetch. Web tools use DeepSeek Search (`/v1/tools/search`) and Fetch (`/v1/tools/fetch`).

Project data lives in the `--project` folder (created if missing): `project.json`, `revisions/`, `objects/` (content-addressed voxel blobs), `proposals/`, `previews/`, `renders/`, `references/`, `runs/`, `chat.json`, and `brief.json` after the first instruction. Camera bookmarks live in `views.json` after the first save. `projects/` is gitignored.

### M1 in the box

- **Local app** (`src/app/`) — the studio combines a scene and model browser, interactive viewport, plan progress, chat and a single composer for new requests and review comments. Select a proposal item to frame its edits and inspect or check them in isolation. Object editing has a separate sandboxed tab.
- **Agent tools** (`src/agent/`) — `scene_lighting` (preview sky, time and fixtures), `run_script` (density chosen per object; replaces or creates objects), `render_view` (draft/base/object PNGs returned to the model; `selection` frames the camera on a selection), `inspect_object` (stats + ASCII layer slices), `inspect_selection` (exact voxel bounds of a selection + optional ASCII slice restricted to selected voxels), `read_object_script` (read a generated object's script before precise edits), `annotate_parts` / `list_parts` (semantic parts: rooms, walls, doors, windows… as exact local voxel boxes, stored by object hash), `propose_object_edit` (Object-edit tab only: candidate summary + suggested name/id for saving as a new object), `plan_tasks` (adaptive: propose a user-validated step-by-step plan for genuinely large/multi-part work; saves pending plan without executing), `edit_scene` (atomic place/move/remove in metres), `read_reference`, `add_reference` (shows a web image to the user), `web_search`, `web_fetch`, `submit_proposal`.
- **Thin DeepSeek harness** — streaming Chat Completions, images both ways (uploaded refs in, renders out), one turn at a time, 20-minute turn / 5-minute idle limits, budgets (16 scripts, 12 renders, 6 new references, 64 scene tool calls plus one reserved submission attempt, 48 object-edit tool calls, 48 model steps), full run records. **Adaptive plan mode / subtasks**: plan mode is not always on — small edits, questions and reference lookups go straight to direct tool use; for genuinely large or multi-part requests the lead calls `plan_tasks` to propose a plan (goal + 1–12 ordered subtasks, instructions up to 6000 chars, reference ids named in an instruction auto-attached when that step runs) and stops so the **user validates the plan** beside the composer and can approve (starts step 1), reject, or request changes (revised plan supersedes the old one). Each approved step runs as its own focused turn from the current accepted world and produces its own proposal; the user accepts/rejects each step's proposal before the next step can run (retry/skip/cancel available). Completed/rejected/cancelled plans leave the plan panel (summarized in History); step messages stay in chat with plan-step badges. No manual chunking by the user, and nothing is accepted all at once. `--mock` swaps in a scripted client for keyless demos/tests.
- **Review engine** — draft overlay per turn, typed diff vs the frozen base, target locks, retryable out-of-order accepts, per-change/batch accept/reject, conflicts, one revision per accepted change/batch, undo/redo, previews generated automatically.
- **Object library & sandboxed editing**: clicking a model in Models opens a sidebar **Inspector card** (thumbnail preview, stats, placements list with jump-to-placement, semantic part tree) without disturbing the viewport/chat; **Place in scene** adds a `Model · id` chip to the Scene composer, switches to Scene with tab highlighting synced, selects the model's existing placements as an instance selection group (reusing normal instance selection — highlighted/overlaid in the viewport and selected in the sidebar) and frames the camera on them, and lets you mark pins/areas and say where/how (the agent resolves placement and batch instructions like “all chairs like this”) and **Edit object** enters the full isolated Object-edit view (per-model `Object · id` chat tab, sandboxed candidate; `propose_object_edit` returns a summary and an agent-proposed name/id). Candidate review uses the viewport Before/After on the isolated model with save choices: update the model & all its placements (new object version), save as a new object using the agent’s proposed name/id (original and placements untouched), or discard.
- **Tests** — core renderer/DSL, voxel picking, selection resolution (pin/area/instances/object), viewer, M1 mock demo flow, locks/conflicts/review, selection tools and context, web/reference tools, app server + UI-relevant routes, fake DeepSeek SSE endpoint + full harness turn, headless-Chrome UI flows (manual check scripts).

M1 does **not** include: LOD tiers, progressive refinement operations/parent-child attachments, multi-project library, manual pixel painting, palette lint, export sheets, or a hardened sandbox (`node:vm` is still not a security boundary for untrusted scripts).

## M0 tools (still available)

```bash
npm install          # only for typescript + @types/node (typechecking)
npm test             # unit and integration tests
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
  camera.ts         orthographic and perspective cameras
  spatial.ts        metric bounds, point and box distances and voxel probes
  navigate.ts       voxel occupancy and local navigation grids
  walk.ts           shared browser and core collision and movement helpers
  render.ts         raycast voxel renderer (pure, deterministic)
  png.ts            dependency-free PNG encoder + contact-sheet composer
src/dsl/
  sandbox.ts        node:vm runner (deterministic, time-limited) → ObjectVersion
src/viewer/
  server.ts         local viewer HTTP server (targets + on-demand renders)
  index.html        viewer page: orbit / pan / zoom / clip / target switcher
src/store/
  project.ts        project folder storage: revisions, object blobs, proposals, chat, refs, runs
src/agent/
  session.ts        turn draft + tool runtime (run_script, render_view, inspect, edit_scene, selections, refs, submit)
  selection.ts      selection groups: pin/area/instances/object/part resolution, snap, context formatting
  semantic.ts       semantic parts: validation, volumes, world bounds, snapping heuristic
  changes.ts        typed proposal changes, locks, apply/preview helpers
  review.ts         accept/reject single changes, accept-all/reject-all
  deepseek.ts       DeepSeek streaming client + Search/Fetch APIs
  codex.ts          Codex app-server adapter for native Ash tools and images
  harness.ts        thin context/tool loop, system prompt, run records, budgets
  tools.ts          tool schemas + web search/fetch tool wrappers
  mock.ts           scripted apartment-demo client (`--mock`)
src/app/
  server.ts         M1 local app server (state, chat, upload, review, render, static files)
  viewport.ts       persistent render and PNG worker
  index.html        M1 app UI
src/samples.ts      sample list, seeds, and the placed yard scene
src/cli/
  m0.ts             M0 pipeline: build samples, render sheets, place scene
  render.ts         single-object still renderer (`npm run render`)
  viewer.ts         interactive viewer launcher (`npm run viewer`)
  app.ts            M1 local app launcher (`npm run app`)
tests/core.test.ts  core unit tests
tests/perspective.test.ts perspective camera/render, nav grid, walk collision/floor helpers
tests/viewer.test.ts viewer server + render endpoint tests
tests/agent.test.ts M1 agent tools, review/locks, semantic parts, adaptive plan workflow, web/reference tools, mock demo
tests/app.test.ts   M1 app server routes and flows
tests/deepseek.test.ts fake DeepSeek SSE endpoint + thin-harness turn
tests/selection.test.ts voxel picking, selection resolution/snap, semantic parts
DSL_REFERENCE.md    the object-script reference written for an LLM
```

### Settled in the spike

- **Coordinates** — `+x` east/right, `+y` south/front, `+z` up; layers are
  horizontal, `y` rows run back → front; instances use integer origins and
  90° yaw steps; all voxel coords non-negative. An opaque layer pixel is a unit
  cube, so a stack renders as an orthographic voxel volume.
- **Renderer** — one centre ray per pixel by default, nearest opaque voxel,
  transparent background. The studio offers optional lighting and extra samples. Cameras: `front`, `back`, `left`,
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
  via reflection). Scripts are trusted for local single-user use; move execution
  to a worker / isolated runtime before handling untrusted input.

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

## Next after M1

- Remaining semantic-part work: DSL `part()` declarations (script-declared parts), hover/live gravity with exact bypass, granularity drill-down, decomposition into separate objects (`CORE_CONTRACT.md` §8).
- Saved viewpoints and custom eye heights (`CORE_CONTRACT.md` §7).
- LOD resolver/hysteresis; progressive-refinement operations and parent/child attachments; density-parametric sample scripts.
- Manual script/pixel edits, palette lint, sprite-sheet/direction exports, hardened script sandbox.
- An end-to-end run with a real `DEEPSEEK_API_KEY` and a vision model (`deepseek-flash`, the default) on a real prompt + reference images (M1 was verified with the scripted mock client and a fake DeepSeek SSE endpoint).

## Using a new script

Drop a `.js` file in `scripts/`, add it to `SAMPLES` in `src/cli/m0.ts` (or run
it directly with `runScript` + `renderObject`), and follow `DSL_REFERENCE.md`.
Scripts must be plain JavaScript (no TypeScript syntax) because they are
executed inside the sandboxed realm.

## Spatial evaluation

Run `npm run eval:spatial` for JSON summaries or add `-- --details` for each
question, expected answer and result. The offline runner uses synthetic worlds
and a temporary project. It needs no model credentials or existing scenes.

Each of six layouts varies the same geometric motif in scale, rotation, offset,
separation and surrounding instance count. Three questions ask for the shortest
Euclidean gap between placement bounding boxes. Three ask for the highest opaque
surface below a point, including a hole and a miss. Answers are calculated
from the fixture dimensions independently of the tools. Each question starts
with a fresh draft and no cached results.

The baseline strategy uses `query_scene` and `inspect_object` with scripted
geometry calculations. The direct strategy uses `measure` and `probe` on
the same questions. Compare correctness first, then tool calls and UTF-8
bytes of tool results. The counts exclude tool schemas, model prompts, tokens
and inference costs. These fixtures measure tool behaviour on a controlled
workload. Human acceptance and agent reasoning require separate trials.

Run `node tests/profile-bench.mjs` to compare gap detection with a 20 mm
probe sweep and two rays starting inside a known opening. It runs a synthetic
case and reads the fixed project snapshots when available. See
[the modelling roadmap](MODELLING.md) for the recorded results.

### Checking a draft

In proposal review, **Check changes** compares all remaining pending changes
with the accepted scene. It checks occupied overlaps, duplicate placements
and keep-clear regions on demand. **Focus** opens After for current findings
or Before for resolved ones. Recheck after a partial decision. Checks are
advisory and require no agent call.

Use `edit_scene({ops, dryRun:true})` to simulate a batch with the same locks,
rounding, rotation and ids as a real edit. It returns checks against the current
draft without saving the simulation. Use `validate_scene({})` to compare the
draft against the accepted revision. `scope:"scene"` also includes untouched
placements. Results include introduced, existing and resolved counts, plus
20 findings at a time. Identity is by check and placement ids.

- Intersections require occupied voxels with positive overlap on all axes.
  Findings include a point inside the overlap. Identical placements of the
  same model are reported separately as duplicates.
- `support:true` checks for any bottom contact above `groundZ` (default 0).
  The check follows changes to supporting geometry. It does not infer a
  load-bearing area or simulate stability.
- `clearance` checks the horizontal gap between placement boxes overlapping
  vertically, in metres. Hollow models can trigger this conservative check.
- Findings are advisory. A wall embedded in terrain may be intentional.
  An exhausted work budget returns `complete:false` with a reason.

The spatial evaluation also compares occupied intersections and bounding
boxes against exhaustive voxel pairs, and reports candidate pair counts for
a single edit in a thousand-placement line. Pair counts exclude index building.

### Organizing a scene

Ask the agent to group selected placements, name an area or reserve an empty
volume. Review the proposed group changes before accepting them. Expand
**Scene groups** to focus a group or attach it to the next request.

- A **collection** follows placement ids through moves. Its members include
  those of its child collections, counted once. Removing a member from the
  scene also proposes updating its collection. Accept the membership change
  before the deletion, or accept both together.
- A **region** uses a fixed box in metres. Membership requires the entire
  placement box to fit. A child region must fit inside its parent. A region
  can stay empty. With `keepClear:true`, even a partial intrusion by occupied
  voxels produces an advisory finding. Empty space in a model is allowed.

These definitions live in world revisions and support undo and redo.
The retrieval benchmark supplies eight member ids
among 400 placements of one model, then moves four outside the original
area. It compares all placements, an area filter and a collection lookup
by precision, recall, result bytes and calls. Setup bytes count the group
definitions and tool reply separately. This tests retrieval given a known
group, leaving the cost of discovering membership unmeasured.

### Discovering groups during a turn

Try “Which placements are in the living room?” or “Group the row of lights
I selected so I can move it later.” Ash can inspect a temporary suggestion
without saving it. When the agent proposes a group, choose **Inspect** in
review to see the evidence, focus the bounds and check the membership count.
Only acceptance saves the group.

- A rectangular semantic part can suggest a fixed region when it fully
  contains at least two placements. Naming or selecting the part can surface
  an empty region too. The box is transformed by the host placement's yaw,
  position and scale. The region stays in world space after promotion.
  Multi-box parts and parts spanning the entire host are excluded.
- Explicit multi-placement selections, four or more equally spaced copies
  along one world axis, or placements translated by the same vector can
  suggest a collection. Automatic library selections are excluded. Equal
  motion can be coincidental, so inspect the members before accepting.
- A turn starts with up to three suggestions related to the current request.
  The agent can discover others on demand. A placement batch or annotation
  can return up to two relevant suggestions during construction. These use
  deterministic rules and require no separate model call.
- Rejecting a single promotion via its group change suppresses that candidate
  among the last 32 proposals. A new explicit name or selection can bring it
  back. Rejecting the entire proposal or several group edits together gives
  no individual feedback. This rule does not train a model.

The suggestions benchmark in `npm run eval:spatial` ranks candidates across
20 controlled tasks with four rotations and scales. The score compares
the first candidate's exact membership, precision and recall with known
targets. It includes ambiguous requests. The prompt score separately counts
abstentions and bytes of compact suggestions. These fixtures test the
ranking rules and cannot establish how often people want those groups.

### What the agent sees

The scene overview ranks up to 20 groups per request. A selected group,
intersecting protected regions, ancestors and children take priority. Small
groups expand to placement details for up to eight members. Larger groups
remain available through `query_scene`. With more than 20 models, the
overview retains a catalog of IDs and expands focused models. Selections,
explicit IDs, group labels, active steps and review targets supply focus.
Group rules use membership or containment. Nearby suggestions alone do
not activate a rule. The object tab receives project and model rules.

Targeted scene requests start fresh. Without a target or attachments Ash
includes up to two past messages with their proposal outcomes. Object tabs
use their own thread. The agent can page through older messages with
`read_history` and look up older images with `read_reference`. The initial
catalog lists attached and mentioned references and the latest four.
This uses existing project records with no rolling summary or separate
model call to classify user intent.

The context benchmark moves the selection through 32 work areas in a world
with 96 models. It compares the previous static overview with the focused
one. It counts UTF-8 bytes and checks whether each overview includes the
chosen hierarchy, protected bounds, member positions and semantic part ids.
It excludes unchanged prompt sections, tool schemas and follow-up calls.

### Measuring viewport rendering

Run `node tests/camera-bench.mjs projects/<name> [revision] [x,y,z,yaw,pitch]`.
The optional camera uses metres and degrees. The default flies above the
scene. The benchmark compares two consecutive revisions without writing
to the project. It times a short camera pan at moving and settled sizes,
then a comparison at the same angles. Each pass warms up twice and reports
the median and p95 of 20 worker renders with PNG encoding and the eye probe.
This excludes scene loading, HTTP, browser decoding, UI work and frame cache
hits. Check the visible-frame counts before interpreting the timings.

### Measuring an existing project

Run `npm run eval:project -- projects/<name>` on a local project. The command
reads the current revision, including part annotations. It never saves an edit,
initializes missing project folders or contacts a model.

- In memory, move the last placement 0.1 m along X and compare changed-only
  checks with a full scene scan. Each timing is the median of five checks
  after a warm-up, including index construction. Compare introduced and
  resolved counts. Existing counts differ by scope. Incomplete scans or a
  mismatch produce a nonzero exit code. Empty scenes skip the simulation.
- Compare scene overview bytes with and without focusing a temporary
  collection of the last four placements. The sample is synthetic and
  independent of the edit. The reduction depends on the model library,
  annotations and selection. Smaller scenes can use more bytes with focus.
- `untargetedOverview` compares the previous expanded model listing with
  the new catalog on the same revision. Bytes exclude tools and images.
- Add `--history` to aggregate saved scene runs by backend, model and
  context version. The report includes tool use, errors, proposal outcomes,
  per-call latency, request bytes and provider token counts when available.
  The report tracks planning attempts and saved plans, context section
  bytes and first prompt tokens. Peak prompt and total uncached input per
  run require the corresponding usage field on every call in that run.
  Each metric shows its own sample count. Missing measurements stay null.
  Superseded proposals are counted separately from rejections. Object edit
  runs are excluded. The report omits prompts, answers and tool arguments.

The project report counts geometric candidates in the current snapshot.
With `--history`, it separates decisions on group changes from batch
decisions. It also checks the last 32 revisions for accepted proposals that
moved at least two placements, excluding revisions of proposals. For each
eligible request it ranks candidates against the proposal's original base,
using only the request and available earlier annotations. It compares the
first candidate with the ids ultimately moved. The replay excludes later
annotations and annotations of unknown age. Old annotations replaced under
the same hash may be unavailable. A useful region may contain many untouched
placements, so edit coverage is only a proxy for relevance.

New scene runs record the context version, overview size, scene counts and
tool budget. The history report counts reserved attempts, submissions blocked
by the tool limit and recovered proposals separately. A recovered proposal
links back to its original run without rewriting the transcript.
Use comparable tasks and scene sizes when comparing runs. Historical totals
alone cannot attribute changes in cost or acceptance to the context policy.

### Views offered by Ash

Try “Show me the entrance from above and from eye level. Explain the clearance.” Ash can inspect the accepted world privately and offer up to four views in its reply. Click a title to enter the view, navigate normally, hide its mint focus outlines or reframe. **Return to my view** restores your previous camera and look. A presentation leaves the saved Views list alone. Reopen on the same scene snapshot. During proposal review choose **Before** to see an accepted view. [Alignment rationale and stages](ALIGNMENT.md).

### Checking a correspondence in Studio

When sharing a photo in Scene chat, tell Ash where you were. For several
photos name each one, for example “ref-0005 from pin 1, ref-0006 from pin 3”
or “ref-0008 was taken sitting on office-chair-black#1 during daytime.”
Expand the short note in **Refs** to see your description and any historical
anchor. Pin numbers refer to the selections sent with that message. They
are location hints. A picked floor voxel is rarely the camera height.

Ash recognises common English descriptions and reuses them on relevant
requests. Recognition is selective. Ambiguous phrases may be missed.
To replace an observation, give a new description with the reference ID
in Scene chat, including any pins again. This retires the previous estimated
angle. Existing chat and marks stay intact. Earlier projects use the
coordinates recorded with the original selections when available.

In **Refs**, choose **Compare** to keep an image beside the live scene. Click a reference point or drag a rough box. Scroll to zoom, Shift-drag to pan and switch to **Stack** for a wide image. Select the corresponding part, pin, group or objects in Studio as usual. In the composer, try “R1 is the junction on road #1. Check what that changes for the surrounding buildings.” The chips show what will travel with your message. Removing the alignment chip excludes that evidence. These picks leave saved annotations untouched.

**Ask Ash to match** drafts a read-only comparison. Ash can offer an inspected camera, explanation and question as an **Align** button in chat. Plans registered using control points can use **Plan overlay** when Ash shares the initial matched top view. Moving off that camera hides the overlay. Other comparisons are independent views and do not imply shared scale.

If Ash has inspected and offered an approximate photo camera, **View from here**
in Refs reopens that framing in Compare. After edits, **Try old angle** uses
the original camera on the current scene without old landmark claims.
Return to your previous view when finished. No bookmark or scene edit is
created by opening an angle.

For programmatic comparisons, `render_view` accepts `eye` with `focalMm` or
vertical `fov`. Use `photoRef` instead of `size` to take the frame proportions
from a seen JPEG, PNG or GIF. For other formats set the dimensions manually.
With two separated photo landmarks and corresponding scene points,
`compare_reference` can estimate a lens for an inspected perspective via
`lens:{viewId,anchors}`. Prefer at least one additional `check:true` landmark.
The same calculation is available as `scene.fitLens`. A fit assumes a centred
rectilinear image. Off-centre cropping, distortion and incorrect scene
geometry can all affect the result.

**Open visual comparison** opens the inspected scene beside the reference. Click a letter to highlight the same proposed landmark on both sides. **Ash** identifies a model proposal, **Linked** a saved correspondence and **Candidate** an inferred possibility to check. **Focus pair** brings both into view. **Reframe** returns to the offered perspective. Longer replies expand under **Read full comparison**.

Click a mark in the reply or search results, or choose **Marks** in the reference panel. **Edit mark** lets you drag vertices, adjust the label, note or fidelity and link a current scene selection. Save explicitly or cancel. Outside edit mode, drawing still creates temporary feedback. The original annotation editor remains available from a reference thumbnail outside alignment.

### Correct or add pairs together

Open a visual comparison and choose **Correct pairs**, or use **+ New pair** directly from **Refs → Compare**. The panel above chat holds one draft per letter. Switch letters freely. The orange underline identifies letters with feedback. New pairs take the next free letter, up to 12 in one view.

- Type the intended concept or explain the problem. **Wrong match**, **Missing in scene** and **Unsure** are useful even without a replacement.
- Choose a drawing tool in the panel. On the reference, drag a line or box, click a point, or click corners and finish an outline. On the scene, click a pin, drag an area, or click visible surfaces for line endpoints and outline corners. Use **Object**, **Part** or a numbered Studio selection to refer to existing geometry or a group. For an unbuilt feature, the scene pick can indicate the intended site.
- Reset either side independently, reset the whole correction or remove a new pair. Add shared instructions in chat if useful. **Send N to Ash** submits all drafts together for read-only inference. A batch never changes saved marks or builds geometry. To change one saved annotation explicitly, use **Edit mark** outside the batch.

Unsent drafts are local to the open Studio page and scene snapshot. Send before reloading or changing projects or revisions. Reference drawings use normalized XY. Scene drawings use visible geometry and do not infer free-space depth.

In a revised comparison, your drawings remain orange and the letters stay attached to the original features. **Show Ash’s target** adds a proposed alternative alongside your scene drawing. **Unresolved** means the review lacks a usable scene match. Ash can explain what went wrong, suggest a narrower region and recommend a next action without editing the build.

To revisit a submitted batch, open its revised comparison and choose **Reassess corrections**. This prepares a message you can edit before sending. The review reuses the submitted corrections while the scene snapshot and reference mark version are unchanged. A fresh comparison from the reference library starts independently.

### Real-world neighbourhoods

For a geographically faithful build, ask Ash to check street blocks and building footprints before placing details. With web tools enabled, it can fetch one bounded public OpenStreetMap extract through `load_map`. Give the place and a bounding box in **west, south, east, north** order if known. Only the numeric area and a fixed feature query go to Overpass. Avoid private locations. Set `DEEPSEEK_WEB_TOOLS=0` to keep map access local.

> Load the OSM map for the cathedral area in Versailles with bbox [2.119, 48.794, 2.131, 48.802]. Keep the scene unchanged. Identify the block containing the cathedral and inspect its four bordering streets.

In **Refs**, use **＋ OSM extract** to import Overpass JSON with full way geometry (`out geom;`, up to 8 MiB). **View** opens a zoomable plan. Click a feature and choose **Add to chat** to attach its map ID, feature ID and local coordinates. Pair this with a scene pin or selection. The map uses metres east and south from its own origin.

**Audit** drafts a `/map-audit` request for a cached map. It allows queries, scratch calculations, fit previews and comparisons against the accepted scene. Downloads, saving an alignment and scene changes are disabled for this request. Ask Ash to fit two separated street junctions and verify a third one independently. **Show map fit** frames the area from above in Orbit. Use **Refs → Overlay** to reopen a preview at your current camera, including in proposal review and Walk/Fly. Older fits are labelled for rechecking. **Test better fit** and **Plan scene fixes** prepare separate messages for you to review. Mint lines are buildings and orange lines are streets. **Hide map** removes the overlay. Map lines are excluded from PNG captures.

When satisfied, ask Ash in an ordinary Scene turn to save the verified alignment for the project. Retain the source map ID and anchor coordinates. Recheck old fits after moving streets or landmarks. See [Geographic audits](GEOGRAPHY.md) for limitations, measurement details and the Saint-Louis benchmark.

For a worked example, see [the Saint-Louis reconstruction brief](CATHEDRAL.md). Use one approved plan at a time. When a proposal comment leads to a follow-up plan, decide the original proposal before starting the follow-up. Finish or close that plan before resuming the parent with the plan picker. Studio chooses an initial review angle using small before and after renders. Accepting a proposal keeps your current camera.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL).
