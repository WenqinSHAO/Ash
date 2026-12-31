# What should Ash try next?

**Updated · 31 December 2026.** Help a player turn an imperfect observation into a recognisable, editable voxel world. First improve how Ash carries evidence through a build. Keep local geometry work CPU-only. Consider hosted 3D generation later if it improves the final editable result. Keep pixel art, artistic departures and play central. The [retrospective](RETROSPECTIVE.md) explains the evidence. This page holds proposals. The [Studio guide](README.md) describes shipped behaviour.

## 1. Make the harness reliable across turns

**[Hybrid](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) is the main design direction.** Keep the Workspace native tools and the Extended SDK. Use direct tools to stage and review changes, and programs in the persistent checkout for repeated local measurements and simulation. Keep the provider and tool interface independent. Use direct DeepSeek Flash for automated comparisons and reserve changes to the studio launch default for a separate decision.

Follow the [three experiments in order](RETROSPECTIVE.md#next-experiments-in-order). Each comparison should preserve one reviewable goal, charge for preparation and check the draft independently.

1. **Retrieve the right evidence after an edit.** Compare ordinary chat and workspace access against the [Hybrid history indexes](README.md#use-hybrid-in-studio) and test whether a more detailed change record earns its cost. Test unchanged, unrelated, obstructed and undone scenes. Log exact source, revision, eye and what changed. The [historical replay](FIRST_WORLDS.md#plan-evidence-replay) shows where a local recheck could suffice.
2. **Measure the value of a focused survey.** Compare direct construction, saved program results, a checklist and a separate solution pass. Test transfer to another shape and a partly occluded reference. Add a specialist only if there is a specific remaining error to fix.
3. **Test voluntary renewal during construction.** Keep evidence and budgets matched. Compare an uninterrupted build, a [prepared restart under pressure](RETROSPECTIVE.md#prepare-a-continuation-when-a-restart-is-unavoidable) and a continuously available handoff tool. Count repeated work and errors after each boundary.

**Related studio work**

- **Give the player the view that justified the edit.** In the [street study](RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions), both agents solved the street problem and rendered from the requested eye. Both proposals stored an isometric review angle. Let Ash attach an inspected perspective to the matching proposal. Offer before and after at the same eye and lens, keep the player's framing recoverable, and refresh or invalidate the view after further edits. Test whether a player can verify the decision directly from the proposal.
- **Reuse only when justified.** Count repeated renders with identical snapshot, draft scope, projection, eye, lens, clip, framing, resolution, lighting and sampling before building a cache. Measure saved work, memory and stale hits. Keep camera poses reusable even when pixels need refreshing.
- **Check how Ash learns across turns.** Compare [the baseline](tests/calculation-guide-bench.mjs) and [recurrence replay](tests/repetition-bench.mjs) with similar builds by project and backend. In `npm run eval:history`, check `calculator.reuse` for early lookups and `calculator.refinement` for patches, rewrites, tests and changed results. Use `procedures[].otherRuns` to distinguish later use from testing. Did a revised helper improve a decision or reduce repeated work on another task? Track repeat errors and total model calls.
- **Revisit review angles separately.** Top views won five of six historical dome edits at r89 even though a side view reveals the bell profile. Test complementary silhouette and clearance views against the current colour comparison. Include apartment occlusion and figure poses. Preserve the player's framing.
- **Let the player steer a running request.** First add Stop and preserve the last good checkpoint. Then support a follow-up message without stopping. Show queued versus delivered status, inject it once between tool batches and retain it across a context renewal. Recheck scope, locks and the snapshot before resuming. Measure time to acknowledge, time to stop and work repeated after resuming.
- **Test parallel subtasks for speed.** Start with independent read-only surveys from the same snapshot. Compare serial and parallel work on two views or assemblies. Give each worker separate scratch files, return measured evidence and let one builder resolve conflicts, stage edits and submit one proposal. Measure wall time including coordination, total tokens and cost across workers, disagreement and final geometry. Propagate interruption to workers. Expand concurrency only if equivalent quality arrives sooner.
- **Keep intent separate from scene history.** Follow the [observer replay](RETROSPECTIVE.md#what-should-ash-remember-from-a-player-message) with unseen reference corrections. Preserve player anchors and test whether a later build uses the right photo. Check whether players notice and correct pending Brief suggestions before confirming them. Use scene and revision queries for geometry and changes.
- **Keep context selective.** Measure repeats and missed evidence before adding automatic compaction. Track follow-up accuracy, exceptions, unrelated context and peak request size. Let a player see and revise assumptions without exposing internal reasoning.

## 2. Start with one visible decision

**Visual guidance experiment.** Use the same casual request in two conditions, ordinary chat and a visual interpretation shown in the existing review surface. Start with “make the dome taller but keep that bell shape.” Show the accepted outline and proposed profile at the same scale. Let the player point to a difference, draw a correction, or pick between stretching the accepted profile and returning to the photograph. Offer a single useful term such as *shoulder* next to the relevant feature. Skip this step when a choice has little visible consequence. Compare time to a satisfactory result, corrections, unintended changes and whether the player still wants revisions after seeing an independent angle.

Treat acceptance as permission to keep building. Preserve explicit “keep this”, “close enough for now” and “revisit here” separately from scene history. Store any unresolved concern against a visible part, camera or stroke, with its source snapshot. Surface it on the next relevant task. Avoid inferring that acceptance endorses every design choice.

Keep the provider thread alive through a bounded piece of work, including tool calls and repairs. Ash owns the request, review boundary, current scene, locks and the next handoff. The coding agent owns scratch work and reusable files. Measure whether a fresh thread can recover the user's intention after partial acceptance or rejection. [FreeHand](https://microsoft.github.io/FreeHand/) motivates varying the amount of procedural guidance by measured outcome. [Chateau](https://cs.brown.edu/people/jhughes/papers/Igarashi-ASI-2001/main.htm) demonstrates how thumbnail alternatives can express a spatial choice.

A player says “It looks like a castle” or draws a bell-shaped curve. Ash should be able to show a cheap alternative before working on brickwork. Use the existing comparison and proposal surfaces.

1. **Find the uncertainty.** Is the camera too low, is the lens different, or is the shoulder actually square? Reuse the confirmed eye when available. Keep the original pin and explain any proposed change. Fit using separated landmarks and check an unused landmark or second view.
2. **Show one useful drawing.** Overlay a proposed outline and a few handles or ratios on the current view. Offer a section or elevation when depth is ambiguous. Label what is measured in the scene, inferred from a photo or requested by the player. A projected line alone cannot determine depth or real size.
3. **Let the player steer cheaply.** Accept a stroke, an exact dimension, a linked part or a sentence. Preserve corrected pairs, re-evaluate related guesses and show remaining disagreements. Keep explicit differences intentional. Leave unrelated marks alone.
4. **Build the smallest reversible change.** Change the profile, keep the base and joins, show the same camera and a second angle. Check contacts and clearance. Raise local density only when it resolves a visible feature. Keep approval explicit.

For a loose mood reference, skip calibration. For a demanding reconstruction, offer a short editable brief with the desired result, protected parts, uncertainty and visible success check. Different assemblies can be at different stages. A player can always start with a detail. Keep teaching within the task.

## 3. Compare ways to describe the shape before committing to a backend

**Keep Ash scripts and try a small vocabulary of familiar geometric operations.** The player cares about the curve of a dome. The agent should be able to supply a profile and a few dimensions. A CPU routine can sample the requested shape at the object’s existing density, then reuse the current parts, preview, diff and validation paths. Keep the editable parameters with the source so later corrections can change one quantity.

Start with a helper in an ordinary script. For the dome try a radius-by-height profile with round and faceted sections. For the façade try an extruded outline with openings. For furniture try repeated parts and explicit joints. Only move a helper into the shared DSL when the same operation proves useful across tasks. Preserve arbitrary scripts and individual voxel control. Avoid inventing a second scene format up front.

| Route | Best fit | Cost or risk to measure |
| --- | --- | --- |
| Current JS stack and scratch code | Unusual shapes, precise local edits, intentional pixel patterns | Long loops, quantisation mistakes, repeated conversions and prompt cost |
| Named profile or extrusion → direct CPU sampling | Curved roofs, windows, mouldings, furniture | Quality of the outline and joints at coarse density. Can the next turn edit it locally? |
| Familiar modelling code → mesh → CPU voxelisation | Existing assets, unusual free-form props, comparison against the same profile | Unit and axis conversion, tessellation, small openings, thin walls, ambiguous interiors and lost part identity |
| Specialist predictor → proposed dimensions, silhouettes or named parts | A recurring class where the general model misses structure | Extra weight downloads, inference latency, conversion, provenance and correction cost |

[glTF/GLB](https://github.com/KhronosGroup/glTF) is useful for carrying geometry between applications. Asking a language model to emit a binary file or long vertex arrays adds work. A fair challenger generates familiar construction code or structured operations, preserves the source and exports the mesh deterministically. Keep named nodes where present. A mesh alone rarely explains which dimension should drive a repeat or what a window was meant to cut out.

If testing mesh import, begin with a trusted fixture. Keep a known transform, material mapping and stable part IDs. Compare conservative surface coverage with solid fill only on closed shapes. Check hollow rooms, doors, thin rails, intersecting pieces and colour boundaries. Voxelise once from the source per density. Compare against direct sampling at the same density. Treat external generated Python and HTML as untrusted. Do not execute them in the Studio process.

### Candidate review for a Linux machine without a GPU

These are published descriptions checked on 29 December, with no downloads or local model trials. The local geometry path remains CPU-only. Current DeepSeek and Codex calls use external inference.

| Candidate | What the primary source establishes | Decision |
| --- | --- | --- |
| [Sandflow Dust 2B](https://huggingface.co/Sandflow/dust-research-v1-2b) | Emits Sand3D Python with named parts and dimensions. Guidance favours isolated objects or drawings. The card lists a 24 GB GPU for 2B and CC BY-NC 4.0. [Community GGUF and vision projector](https://huggingface.co/prithivMLmods/dust-research-v1-2b-GGUF) exist. | Best conceptual match for an isolated prop. Test only after verifying CPU vision support and acceptable latency. A dimension in generated code can be a guess. No evidence here of reliable urban reconstruction. |
| [Maris3D Blender](https://huggingface.co/slm4apps/Maris3D-Blender) | The author reports 28.5 tokens/s and 876 MB for the model on a four-core laptop, with a specific adapter. The checked Blender scene took a median 16 s in that evaluation. | Most plausible small CPU experiment for text-to-prop commands. Measure the full Blender pipeline and follow-up edits. This addresses a different question from inferring depth in photographs. |
| [CCORE GLB-3D-Coder](https://huggingface.co/ccore/Qwen3.5-4B-GLB-3D-Coder) | Generates Three.js HTML/JS with GLB export. | Test the representation with an existing backend first. Separate the benefit of familiar APIs from the benefit of fine-tuning. |
| [TRELLIS.2](https://github.com/microsoft/TRELLIS.2/blob/main/README.md) and [WorldGen](https://github.com/ZiYang-xie/WorldGen/blob/main/src/worldgen/worldgen.py) | The former documents a 24 GB NVIDIA GPU minimum for the official path. The latter’s low-memory path checks CUDA device memory. | Defer both for this machine. A lower GPU requirement still assumes a GPU. |

The [repeated house and window functions](FIRST_WORLDS.md#a-second-library-was-hiding-in-the-object-scripts) suggest a separate shortcut for city blocks. Test one parameterised window copied from a trusted local fixture with its dependencies made explicit. Pin the version when building each object. Compare exact voxel output, source bytes and how easily one window can be different. Keep this experiment distinct from reusing read-only scene queries.

## 4. Run a small comparison that can change the decision

Use frozen project copies or synthetic fixtures. Separate **seeing** from **building** and **revising**.

| Test | Hold fixed | Evaluate |
| --- | --- | --- |
| Visual interpretation | Same input references, empty selection, camera, snapshot and brief. Hide previous answers. No geometry edits. | Blind review of landmarks, count by face, major outline, camera uncertainty, invented details and choice of first correction |
| Representation | Supply the same known profile, dimensions, openings and part names. Use one backend and equal density. Compare current code, helper code and one mesh fixture. | Valid build, CPU time, peak RAM, source bytes, retained openings, component identity, contacts, silhouettes in two views |
| Second edit | Same instruction to change one parameter while protecting neighbours. Compare an early sketch with text alone on matched copies. | Time to first useful proposal, wrong-direction changes, revisions to player agreement, unwanted changes, renders, failed calls, model wait and uncached input where available |

Start with **a cathedral shoulder or dome**, **an apartment chair**, **a posed figure viewed from below** and **an invented prop with no photo**. Hold back one view or landmark for evaluation. For a tight match report silhouette overlap and landmark error normalized to frame size alongside human judgement. For creative work ask whether the desired gesture or style survived. Repeat paired trials before generalizing. Count dropped and timed-out runs.

**Decision rule.** Prefer the simpler path when the difference is small. Promote the helper if it makes the second edit faster in at least two different task families without losing recognisability, named parts or openings. If a known profile builds correctly but Ash picks the wrong one, prioritize reference interpretation. If an external asset wins for one class, allow optional import. Only benchmark a new model when a recurring error survives these controls.

### Later option · a small hosted geometry trial

A local GPU is unnecessary for a hosted comparison. [Hi3D API pricing](https://docs.hi3d.ai/en/api/getting-started/pricing) lists geometry-only generation separately from optional textures. Check the API trial and rates again before buying. The [web plans](https://www.hi3d.ai/pricing) quote different rates and shared credit eligibility is unconfirmed.

Use three non-private, approved image sets with known geometry. Try Flash and Quality once each, without textures. Freeze the same inputs for Ash and hold back a second angle for scoring. Import the results offline at the same voxel density. Include lost openings, wrong depth, CPU conversion time, model cost and effort to make one local correction. Use the result to decide whether a connector is worthwhile.

For any later automation, agree a spend limit and upload scope first. The [API FAQ](https://docs.hi3d.ai/en/api/getting-started/faq) describes asynchronous tasks billed at submission. Save the task ID and resume polling after a timeout so retries cannot silently purchase duplicate jobs.

## Keep for later

| Direction | Revisit when… |
| --- | --- |
| Scene groups and navigation | The hierarchy obstructs Refs or chat. Move it into Scene, separate empty constraints, highlight members and let selection preserve the camera. Offer Frame in Orbit and Look at in Walk/Fly. Measure on dense groups and after undo. |
| Learned organization | Both player intent and recurring agent edits indicate reuse. Compare candidate precision on actual edits with the 16/20 controlled exact matches. Keep promotion reviewable. |
| Voxel art and motion | After the shape experiment, compare one fixed interior, street and moving camera path. Judge edge stability, palette, contour, volume and light alongside frame-time percentiles. Keep offline polish distinct from responsive navigation. |
| Materials, states and exports | Separate translucency, collision and switchable state. Start with glass and water. Test repeatable camera paths and object turntables before longer animation or agent-directed walks. Atmospheric particles can wait. |
| Neighbourhood scaffolding | Compare one ordinary block with and without imported footprints and heights. Check data rights, coverage, alignment, attribution and player override. Leads include [Overture](https://docs.overturemaps.org/guides/buildings/), [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas) and [Open Buildings](https://sites.research.google/gr/open-buildings/). Viewer imagery alone gives no import rights. |

Keep this as the only active queue. Move measured conclusions to the retrospective when a decision changes. Update the guide when behaviour ships.
