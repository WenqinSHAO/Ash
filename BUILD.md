# Ash · intentions and philosophy

Ash is a local workspace for building sprite-stacked 3D environments with an AI
collaborator. You describe an object, a room, a city or a mountain; the agent
writes small programs against a deterministic scene DSL, looks at orthographic
renders of what it made, refines them, and proposes the result. You review by
looking and accept what belongs in the world.

The product is not a chat box that emits pixels, and not a pixel editor with an
assistant bolted on. It is a scene the agent can program into while the builder
keeps ownership of every committed change.

## Why sprite stacking

A sprite-stack object is a stack of horizontal 2D cross-sections: `h` layers,
each a `w × d` RGBA image. Rendered orthographically — slices at height `z`,
nearest-neighbour, rotatable camera — it is a voxel volume authored slice by
slice. The representation is integer, sparse, cheap to serialize and diff, and
above all directly constructible by code: loops, primitives, noise, symmetry and
palette ramps do the drawing that would be tedious by hand. And because any
angle renders cheaply, the agent can see its own work and iterate.

## Principles

1. **Own your world.** The agent proposes; the builder decides. Every change
   lands in a draft first, is shown as renders in place, and becomes part of the
   world only after acceptance. Automatic acceptance does not exist.
2. **Code is the agent's hands; renders are its eyes.** The agent does not emit
   pixel maps by hand. It writes deterministic scripts against a documented DSL,
   renders views of the result, looks at them, and revises. The same canonical
   renderer serves the agent and the builder.
3. **Review by looking.** A proposal is a named scene change — a new object, a
   regenerated object, a moved instance, a palette edit — carrying before/after
   renders. Judgement happens in the viewport; reading code or pixels is
   optional, never required.
4. **Sprite stacking is the substrate.** Flat authored colours, orthographic
   projection, no hidden lighting, no anti-aliasing. What looks good is decided
   in the layers, not by the renderer.
5. **Small, explicit operations.** Scene changes are typed operations validated
   by the core. Scripts run in a sandbox against a draft; there is no
   whole-world overwrite, no filesystem or network access, no direct write to
   committed state.
6. **One core, two clients.** The UI and the agent harness use the same model,
   operations and renderer. The core is the authority; the harness only runs a
   turn, records it and relays results.
7. **Local-first and portable.** Projects, revisions, scripts, layer data and
   reference photos live locally in the project folder.
8. **Context is not permission.** Selection, camera and attached photos help the
   agent understand intent, but every change is validated and reviewed on its
   own.
9. **Everything is inspectable and replayable.** Prompts, tool calls, scripts,
   renders, decisions and revisions are recorded so a turn can be replayed and
   the DSL, prompts and harness improved offline.

## Core loop

1. The builder writes a request, optionally with reference photos and a
   selection from the viewport.
2. The agent explores a draft of the world: `run_script` builds objects,
   `edit_scene` places them, `render_view` returns images, `inspect_object`
   gives exact slice data. It iterates until the renders look right.
3. `submit_proposal` freezes the draft diff into pending changes with review
   previews.
4. The builder accepts or rejects each change, or the batch. Accepted changes
   become revisions; rejected ones are recorded without effect.

## Surfaces

- **Viewport** — orbit / pan / zoom, select objects and instances, clip through
  layers, toggle between the accepted world and a pending proposal, view
  isolated previews.
- **Chat** — one request, one send. Attached reference photos, the agent's
  activity (scripts, renders, errors) and proposal cards live here.
- **Library** — objects in the project with latest version, dimensions and
  instance count; thumbnails rendered by the core.
- **Review & history** — pending changes with visual previews, accept/reject,
  revisions, undo/redo, decision notes.
- **References** — project photos and their captions, available to every turn.

## Scope for v0

In: single local user; one open project; static scenes; objects built by agent
scripts and placed on a shared integer grid; terrain and large single objects as
ordinary stacks; chat with reference photos; agent render feedback; staged
proposals with per-change review; revisions and undo; save/load and PNG export;
full run records.

Out for now: manual pixel painting (the agent and scripts edit the world);
arbitrary meshes, textures or lighting; semi-transparent voxels; physics,
animation or simulation; Minecraft-style manual block placing; multi-user or
cloud; direct game-engine or sprite-sheet export (an eight-angle sprite sheet is
an obvious later output); automatic acceptance; background model calls or
telemetry.

## Validation before the app

M0 is a headless spike: the core model, renderer and DSL, exercised by a handful
of real scripts (a tree, a bench, a house, a room, a terrain patch, a mountain)
and by a model using the DSL reference to build one and iterate from renders.
If the scripts are not pleasant to write and the renders are not worth looking
at, the DSL and renderer change before any UI exists.

M1 is the vertical slice: local app, chat, harness, and the full
draft → proposal → review → revision loop for one object and a couple of placed
instances.


## M0 outcome · 25 December 2026

M0 is done. The headless spike built the deterministic voxel stack model, the
orthographic raycast renderer with PNG and contact-sheet output, the sandboxed
object DSL, six scripts written against the DSL reference (pine tree, bench,
house, room, terrain patch, mountain) and one placed scene (terrain yard,
cottage, pine, bench; the room and mountain are shown on their own).

- Build time: six scripts ~0.3 s together; 1024×720 scene render ~0.2 s/angle.
- The renderer delivers the intended look: authored-colour voxel forms with
  cut-away strata, crisp integer-scale pixels, transparent backgrounds.
- The DSL was expressive enough for all six objects without additions beyond
  the initial surface. Organic shapes came from loops + noise; details from
  string stamps and `clear`; symmetry from `mirrorX/Y/Z` (empty cells only).
- Frictions worth acting on in M1: palette/colour-count lint (the room reaches
  99 colours), the `rng` shadowing footgun, no stamp helper for x/y planes,
  and `node:vm` is not a hard security boundary (move to a worker/isolated
  runtime before untrusted use).

A local quick viewer (`npm run viewer`) sits on top of the same canonical
renderer for interactive orbit / pan / zoom / layer-clip inspection of the
samples and the placed scene. It is a development tool, not the M1 app.

Scale direction settled 25 December 2026: metres are the physical truth;
objects carry a density in voxels per metre chosen by the agent (default 20),
and density can increase over time — coarse facades first, interiors and props
added later as higher-density objects or refined versions. Perspective
navigation is the eventual walkthrough mode; orthographic remains the canonical
review projection. See `CORE_CONTRACT.md` §7.

M1 status (25 Dec 2026): implemented as the vertical slice in `README.md` — the
local app (viewport, chat with layout-plot/reference uploads, review cards,
library/history/references), the DeepSeek thin harness with web search and
reference sharing, the draft → proposal → review → revision loop with locks and
undo/redo, and JSON+blob project storage. Perspective walkthrough, LOD and
progressive refinement (§7) remain the next core layer.

Selection and semantic slice (25 Dec 2026): geometric selection (instances,
objects, pins, view areas), agent-annotated semantic parts keyed by object hash
with snapping and Part-mode selection, viewport review (Before/After with
preserved camera, focus framing on the changed region) and comment-to-revise
superseding pending proposals are implemented; DSL-declared parts and full
gravity/decomposition remain (§8).

Plan mode / subtasking (25 Dec 2026): adaptive and user-validated. `plan_tasks`
does not execute: it saves a pending plan (goal + ordered subtasks + original
request context) for the user to approve, reject, or request changes in the
plan panel; once approved, each subtask runs as its own focused turn from the
current accepted world and submits its own proposal, which the user accepts or
rejects before the next step can run (retry/skip/cancel supported). Plan
instructions can be up to 6000 chars and named reference ids are attached to
the step's context. Small edits/questions bypass planning entirely. Effective
step statuses are derived from proposal statuses; plan cards live above chat
only while a plan is active (completed plans disappear into concise History) and
step runs link back to the plan via message/run metadata. Interaction is unified
through the chat composer: a target chip routes the same input to normal chat,
proposal-review comments, or plan change requests; selections in the proposal
After view can be attached to review comments. Scene selection is
instance-first: each placement in the Instances sidebar exposes the object's
semantic part hierarchy and selects parts scoped to that instance; the Objects
tab remains the model library (its parts target all placements).

Object library and sandboxed object editing (25 Dec 2026): Objects tab is the
model library with an Object Inspector (isolated object render endpoint in
metre camera space, stats, placements list, part tree) and explicit Place in
scene / Edit object actions. Place in scene attaches model-reference chips to
the Scene composer; placement and batch edits are expressed with scene pins/
areas + words (the prompt resolves "all chairs like this" from world instances).
Edit object opens a per-model `Object · id` tab sandboxed from the world: own
persisted thread, object-only tools, persistent candidate version, and
`propose_object_edit` (summary + agent-proposed new name/id). Candidate review
reuses viewport Before/After (isolated model) and offers Update model & all
placements, Save as new object "<proposed name>", or Discard. Save endpoints
commit one revision each (locks checked for model/placement conflicts); the
viewport now discards render responses only when the viewport context
(mode/proposal/object variant/revision) changed, so orbit drags stay
responsive while continuous camera requests are in flight.

Object library UX polish (25 Dec 2026): library selection shows a
non-intrusive sidebar Inspector card (object thumbnail render, stats,
placements, part tree) without changing the viewport or chat context; only
Edit object enters the full isolated Object-edit view, marked by an accent
mode banner, tinted assistant composer and hidden scene-only selection/clip
controls. Place in scene switches explicitly to Scene/Instances with sidebar
tab highlighting fixed, reuses the instance selection group to select/frame all
placements of the attached model, and attaches the model reference chip to the
Scene composer. No separate placement banner: the model chip + instance
selection chips/overlay are the single source of truth.

Perspective walkthrough slice (25 Dec 2026): perspective camera (eye/yaw/pitch/
FOV, same yaw convention as ortho) rendered through the existing per-instance
voxel DDA with near/far clipping; metre occupancy nav grid (`/api/nav`) with
floor following, body collision, step-up, wall sliding and ground-prioritised
start search; app Orbit/Walk toggle with WASD/arrows, Shift run, drag look,
Adult/Child/Cat/Lie-down eye-height presets, Collision/Ghost toggle, Q/E
vertical in ghost and reset position. Core tests cover perspective basis/rays,
nearest hit, near clipping, nav grid occupancy/floor, low-body clearance under
a table, wall sliding, step-up and start selection; app tests cover the
perspective render and nav endpoints; headless Chrome verifies walk entry,
movement, mouse look, presets, ghost toggle and returning to orbit. Saved
viewpoints, agent perspective render_view and perspective picking remain
planned; the walkthrough requires a metric world and is capped by nav-grid
cell count.

Walkthrough responsiveness fixes (25 Dec 2026): perspective raycasting now
projects item AABBs to conservative screen boxes once per frame and uses
inverse-direction slab tests; walk frames render at 200×150 while moving and
settle to 480×360 (apartment fast frames ~30 ms, full ~160 ms). Walk collision
switched from a sparse 8-point ring to exact circle-vs-occupied-cell overlap
with a step-height threshold, body radii were slimmed (Adult 0.16 m, Child
0.14 m, Cat 0.10 m, Lie 0.18 m), and start search now prefers a ground-level
spot with 0.15 m clearance so it no longer drops you into a one-cell furniture
pocket.

Project switcher (25 Dec 2026): app server now supports a projects root
(default parent of --project; override with --projects-root), lists project
folders containing project.json via GET /api/projects, and switches the live
project through POST /api/projects/open and /api/projects/new (slugified unique
folder, empty world, refused while an agent run is active). The header
Projects button opens a dialog showing existing projects (with revision info)
and a create-new-project form; switching reloads the page so client state is
clean for the new project.
