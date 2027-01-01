# What should Ash try next?

**2 January 2027 · Proposed order for discussion.** Ash should help someone who can recognise a shape but cannot yet describe it. Let them see an interpretation early, correct it while it is cheap and keep a world worth exploring. The next test is whether a player can change the direction of a build before Ash spends ten minutes on the wrong thing.

| Order | Player experience | First test |
|---|---|---|
| 1 | [See and steer a build](#watching-ash-work) | Test [Stop and guidance](#steering-and-parallel-work) during real builds. Carry the useful view into review. |
| Alongside 1 | [Waste less work](#stabilize-the-current-build) | Separate provider cache misses, repeated computation and time waiting. Check summary quality and image retention on real builds. |
| 2 | [Learn by shaping](#help-the-player-describe-a-shape) | Turn ordinary language into one editable visual choice. Use linked drawings when several views matter. |
| Live art test | [Refine Illustrated](#what-can-voxels-do-for-the-picture) | Check motion, distance and line weight during real [Studio use](README.md#try-an-illustrated-view). |
| After these tests | [Reuse across tasks](#experiments-that-could-change-the-harness) and [try other ways to build](#deferred-comparison-of-modelling-approaches) | Test stale evidence, a separate survey worker, shape helpers and mesh import individually. |

This page is the active queue. The [Studio guide](README.md) describes available controls, the [review](docs/REVIEW.md) records the fixes and the [retrospective](RETROSPECTIVE.md) explains the experiments. Keep [Hybrid](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) with direct DeepSeek as the working comparison. The normal launch still uses Native.

## Watching Ash work

**Available in [Scene chat](README.md#while-ash-is-working).** Direct DeepSeek can attach an optional public comment to a tool call. A preview keeps its own comment while work moves on. The app supplies factual labels between updates. Follow the [sketch check](docs/EXPERIMENTS.md#live-sketch-commentary) with ordinary builds. Does Ash surface a consequential assumption early enough for the player to steer? Test [inspected cameras during review](#show-the-player-what-ash-checked). A local PNG can illustrate progress. Recreating an interactive view also needs the camera, lens, framing and draft identity.

Compare tools alone, event labels and occasional builder captions on the same recorded milestones. Ask when a player noticed a planted wrong turn and what they would change. In live trials count misleading updates, distractions, calls, added output, time until a useful view and work spent after a correction. Keep [offline replay](CORE_CONTRACT.md#replay-a-run) as a diagnostic.

## Steering and parallel work

1. **Stop and resume.** [Implemented for scene runs](CORE_CONTRACT.md#live-scene-controls). Measure acknowledgement time, cancellation latency and repeated work on resume. Include a correction to a pending card.
2. **Add a message during work.** Direct requests now support text guidance. Test whether corrections change the next proposal and how often delivery arrives too late. Consider an explicit way to attach a pin or view after testing text. Investigate safe delivery on Codex separately.
3. **Later, try parallel read-only surveys.** Start with two independent views on the same snapshot. Compare with serial surveys. Give each worker separate files and propagate Stop. One builder reconciles evidence, stages edits and submits one proposal. Include coordination time, all workers’ usage, conflicting answers and final quality. Expand only if equivalent quality arrives sooner.

## Stabilize the current build

The [recent run audit](RETROSPECTIVE.md#where-did-the-model-time-and-cache-misses-go) found that 14 proposal runs spent 93% of elapsed time in model requests. The final replies consumed 31% of uncached input and only 0.5% of elapsed time. Keep the six [regressions](docs/REVIEW.md) passing.

- **Cost.** Direct Hybrid now uses the saved proposal summary and [trims images in batches](RETROSPECTIVE.md#how-often-should-ash-drop-images). Compare real builds with the previous branch. Check whether players can find limitations and the next decision, and whether Ash misses fine details or confuses views. Examine image rewrites and menu changes separately. Track total cached, uncached and output tokens, cost and elapsed time per satisfactory result, including failures.
- **Programming environment.** The [current SDK and tools](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) already cover local geometry, draft simulations and rendering. Log missing imports, repeated helpers and avoidable retries. Fitted previews and a reusable camera renderer are available. Measure retries and time to the first successful verification on newly built scenes. Test a new library or helper only against a recurring failure. Keep programs offline and proposal submission under Ash’s control.
- **Reuse.** Distinguish a cached prompt prefix, a reusable method and an earlier answer. Try showing a compact list of relevant files, what they compute and which inputs they used. Rerun a method when its inputs change. Test the [Louvre survey case](RETROSPECTIVE.md#where-did-the-model-time-and-cache-misses-go) against identical access without hints.

### Longer checks before changing defaults

1. **Check the new limits on hard work.** Compare the earlier fixed quotas and the timed policy on identical synthetic builds with the same model, interface, camera and accepted base. Include a short placement, a multi-object build and a late correction. Force a small window separately. Count all attempts, deadlines, repeated failures, resumptions, verification views and unsubmitted edits. Compare time, peak prompt, uncached input and output per completed goal. [Read the measurements](CORE_CONTRACT.md#measure-a-build).
2. **Test survey reuse.** Replay a small [audit followed by a survey](RETROSPECTIVE.md#when-the-survey-repeated-an-audit) on identical inputs and again after moving one object. Compare report access alone against indexed measurements and deadline reminders separately. Score correct reuse, stale results caught, repeated probes, verified gaps closed, time and progress saved before timeout.
3. **Isolate local delays.** Time first and repeated shell snapshots, draft checks, preview rendering and navigation on matched room and city copies. Record median and slowest 5% frame times, memory, object count and image resolution. Compare identical render requests before adding a cache. Keys must include snapshot, draft scope, projection, eye, lens, clip, framing, resolution, lighting and sampling. Keep poses reusable even when pixels need refreshing.

**Before changing defaults**, require successful review and recovery on the regression cases, no loss of protected geometry and an explicit account of the time and usage cost. Retain Native for machines without the Linux coding sandbox.

## Show the player what Ash checked

**Why we built visual review.** Both [street builders](RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions) checked a pedestrian sightline but submitted an isometric review. In Saint-Louis step 7, Ash finished with six perspective checks and a 3,864-character summary covering nine changes. The proposal kept one generic angle. The [offline study](docs/EXPERIMENTS.md#visual-review-study) reconstructs the original cameras and isolates individual changes. In a 640 × 480 front view only 579 pixels changed for the pediment. Offer a detail view alongside the original to let the player judge both shape and visibility at a distance.

Start with a decision the player can make from a picture. Preserve the context required to act on that decision.

| Moment | What helps the player | What Ash needs next |
|---|---|---|
| Survey | A short finding on a view, a reference detail if relevant and a specific uncertainty. Open the full report on demand. | Accepted snapshot, inspected camera, visible subject, source region and a pointer to the measurement or report. Keep observation, assumption and player preference separate. |
| Proposal | Compare Before, This edit and All edits at a fixed camera. Show the remaining discrepancy. An inspected view can cover several edits. | Proposal and change group, exact draft version, reviewed state, camera, selected instances and source. A view is evidence, never authority to accept the other visible edits. |
| Correction | Type a sentence, point or draw on either side. Keep the chosen subject visible. For example, “Fuller here. Keep the window.” | Original wording and frame per mark. Resolve scene hits to placements or parts when possible. A photo stroke stays in image space until a correspondence is established. A silhouette in empty space is still useful. |
| Recheck | Return to the same angle and one that reveals depth. Show what improved and what remains uncertain. | Prior check, requested change, protected features and fresh geometry. Recompute affected measurements. Ask about ambiguous scope before changing a shared model or its neighbours. |

**Available in [Compare & comment](README.md#review-several-edits-together).** A player can review a pending edit against the accepted scene, an instruction, or an image including an agreed drawing. The study encouraged more local feedback. Preserve the player’s ability to describe a feeling or draw a line without providing formal evidence. One batch asks Ash to decide which changes belong together. The [revision checks](CORE_CONTRACT.md#visual-revision) protect unmentioned work and expose which comment angles Ash used on the final draft.

**Next study.** Count changed and preserved targets, unanswered concerns, regressions after rework, requests for wider scope, time and model usage. Inspect the scripts and checks Ash actually reused. Compare a free-form review with the batch on the same initial draft. Record whether the player could tell what was still wrong before accepting. A final render alone cannot demonstrate that Ash noticed a mismatch. Try the same interaction for a pre-build survey or an agreed set of elevations. Automatic extraction of drawings from past work and storing an agreed design across proposals remain open.

Compare the default angle with the inspected angle on a street window, an occluded apartment object and a dome shoulder. Include a second angle that exposes a wrong depth. Ask the player to identify the change and a planted error. Record misses, review time and camera adjustments. Acceptance alone cannot measure quality.

## Help the player describe a shape

**Teach through the next edit.** A recreational builder should be able to say “this looks like a castle.” Ash can point to the heavy towers and square roofline and ask which feels wrong. Put a term such as *pediment* on the highlighted gable, with ordinary language beside it. Keep the player’s words visible. A suggested interpretation stays editable and becomes a lasting preference only by explicit choice.

| What the player wants | What Ash can offer |
|---|---|
| A mood or an invention | Two quick silhouette or colour studies when useful. Allow free invention and skip calibration. |
| A small correction | Highlight the part, offer one concrete edit and show what stays fixed. Let a stroke or a sentence override it. |
| A close reconstruction | Offer an editable brief and linked orthographic views. Mark dimensions as measured, requested, estimated or unknown. |

**First experiment.** Give both groups “make the dome taller but keep that bell shape.” Compare ordinary chat with a drawing over the existing review surface. Show two possibilities at one scale, stretching the whole silhouette or raising the crown while preserving the shoulder. Label the shoulder on the drawing. A player can pick, sketch, type, or proceed directly. Ash translates the choice into a short instruction with the intended change, protected joins and a check from another angle. Compare time to a satisfactory result, wrong-direction edits, follow-up corrections and whether the term helps the next request.

**When to draw three views.** Start with a front elevation for a silhouette. Add a side elevation to expose depth and a plan from above to locate footprints. Align the axes and share a scale. One tower width drives both front and top views. Let a rough 3D draft generate the drawings or let an edited profile drive the draft. Keep a photo in perspective alongside an estimate of its camera. A missing side is an assumption even when projected precisely. Before refining, test the massing from a held-out angle. A player can skip drawings, return later or protect one finished detail while revising the rest.

Treat acceptance as permission to keep building. Preserve explicit “keep this”, “close enough for now” and “revisit here” separately from scene history. Store any unresolved concern against a visible part, camera or stroke, with its source snapshot. Surface it on the next relevant task. Avoid inferring that acceptance endorses every design choice.

[FreeHand](https://microsoft.github.io/FreeHand/) motivates varying the amount of procedural guidance by measured outcome. [Chateau](https://cs.brown.edu/people/jhughes/papers/Igarashi-ASI-2001/main.htm) demonstrates how thumbnail alternatives can express a spatial choice.

**Keep a correction local.** Use separated landmarks and check an unused landmark to distinguish camera mismatch from shape error. Preserve the player’s pin and corrected pairs. Revisit related guesses and show remaining disagreements. Keep the base and joins fixed, check contact and clearance and increase local density only if it resolves a visible feature.

## What can voxels do for the picture?

**Separate construction, storage and appearance.** The original sprite stack was a way to draw horizontal slices with code. Today the [builder](src/core/stack.ts) creates a dense grid of coloured cells. The [renderer](src/core/render.ts) casts rays through those cells for both perspective and orthographic views. A voxel can cover many screen pixels or disappear inside one. The grid gives us occupancy for cuts, contact, selection and local edits. It also lets a colour mark stay attached to a surface as the camera moves. Dense empty space costs memory, diagonals step and fine features can shimmer.

**Art direction to test.** Aim for a small illustrated world with broad light and shadow shapes, a few deliberate marks and quiet distant detail. At the Louvre, try reading a long façade as a warm band with a rhythm of dark recesses. Keep the pyramid edge clear against it. At a window, preserve the sill and its cast shadow. Let individual masonry marks fade with distance. Indoors, try warm pools against cool shadow instead of outlining every block.

**What the offline studies found**

1. [Pixel illustration](docs/EXPERIMENTS.md#first-rendering-results). Air and contours help city scenes. Heavy marks on every cell can be distracting.
2. [Light and form](docs/EXPERIMENTS.md#light-and-form). Applying pigment before illumination preserves the pool of light on a wall. Short adjoining planes suggest soft turns on a curve.
3. [Line and volume](docs/EXPERIMENTS.md#line-and-volume). Varying stroke weight restored contrast on thin rails with less motion sensitivity than uniformly heavy outlines on the terrace. D2 was the timing baseline. The player preferred D3 Print for its more cohesive surfaces.
4. [Distance and motion](docs/EXPERIMENTS.md#distance-colour-and-motion). The 300 m walk limit cuts through Saint-Louis. Longer rays with layered colour preserve its skyline. Grouping distant details reduced large brightness jumps on four tracks at additional CPU cost.
5. [Contour colour](docs/EXPERIMENTS.md#contour-colour). The preferred combination is D3 Print with D Layers at distance. The follow-up varies stroke colour and opacity independently. It softened tree crowns while keeping most of the contrast on narrow rails.

**In Studio.** [Light → Illustrated](README.md#try-an-illustrated-view) combines D3 Print, D Layers and D Both. It keeps both contour adaptations during movement and reduces the preview resolution. [Measured costs and gallery checks](docs/EXPERIMENTS.md#illustrated-in-studio) give a baseline.

**Next decision.** Check how thin rails, tree crowns and distant roofs read across movement, rest and PNG export. Test fewer distant samples if movement feels slow. Check for skyline jumps and disappearing foreground wires before changing the current full ray range.

**What would change the architecture?** If the screen treatment works just as well, keep it portable. A mesh can also carry surface marks. The important comparison is how easily an author can place, revise and keep a mark over several views. If shapes are expensive to author, compare [profiles and mesh conversion](#deferred-comparison-of-modelling-approaches) at equal voxel density. If rendering is slow, profile a cached surface mesh derived from the same cells before considering an engine change. These decisions are independent.

## Experiments that could change the harness

Keep one reviewable goal per condition. Match the camera, initial scene and provider. Repeat in reversed order. Score geometry and the evidence available to the player before comparing cost. [Earlier experiments and commands](docs/EXPERIMENTS.md).

**1. Can Ash reuse the right evidence after something changes?** Start with a real survey in every condition. Give Ash the same scene, normal coding tools, current draft, chat and checkout. Compare ordinary chat and checkout access, the current Hybrid chat and revision indexes, and a more detailed record of changed objects including player edits. Keep the answer out of the follow-up prompt. Repeat with no change, an unrelated edit, a moved blocker and an undo. Include two similar sites. Check the selected source, revision, eye and nearest failing row against an independent replay. Count stale uses, unnecessary sweeps and verification of the actual draft separately. A journal earns its place if it prevents wrong reuse or missed corrections at acceptable cost.

**2. Which part of the survey is worth saving?** Compare a combined build, a measurement file saved by the original program, and a focused survey call with a written solution. Start with longer surveys where the [measured difference](RETROSPECTIVE.md#does-solving-the-survey-first-pay-for-itself) was largest. Keep the journal visible in all three. Give a fourth builder just a checklist to isolate the value of the numbers. Charge for the original survey, writing, retrieval, checks and repairs. Repeat on another layout and an unfamiliar silhouette. Only then try a separate specialist agent with its own tools. Compare that agent against the same model doing a focused subtask in sequence.

**3. Can the agent improve the timing of a restart?** Hold the winning evidence format fixed. Within the same goal and budget compare uninterrupted work, renewal only at pressure, and an available handoff tool with no explicit vote. Run both generous and constrained windows. At an eligible milestone, save the state so we can replay both continuing and restarting from the same draft. Count voluntary versus forced choices, mistaken carryover, repeated work, peak input, uncached input, output and elapsed time. If the agent never chooses an early restart, report that directly.

### Two related checks

- **Instructions and photographs.** Keep the [observer](RETROSPECTIVE.md#what-should-ash-remember-from-a-player-message) offline until it handles unseen corrections and similar sites. Test whether a later builder uses the right photo and respects a local exception. Preserve the player’s anchor, inferred camera and confirmed position separately. Check that people notice and can correct suggestions before they become active.
- **Method reuse.** Track finding, reading, adapting and successfully running a program on a different problem. Count independent checks and repeated mistakes. For Native, compare the [calculation guide](tests/calculation-guide-bench.mjs) and [recurrence replay](tests/repetition-bench.mjs) with `npm run eval:history` metrics `calculator.reuse`, `calculator.refinement` and `procedures[].otherRuns`. For Hybrid inspect commands and files, since a Git commit alone cannot show whether a method helped.

## Other ideas and when to revisit them

| Direction | Revisit when… |
| --- | --- |
| Scene groups and navigation | Groups now live in Scene with separate selection and camera controls. Check dense groups and undo. Improve member highlighting and distinguish empty constraints if selection remains hard to read. |
| Learned organization | Both player intent and recurring agent edits indicate reuse. Compare candidate precision on actual edits with the 16/20 controlled exact matches. Keep promotion reviewable. |
| Local detail | Models already have individual densities. First compare a higher-density separate part with increasing the whole model’s density. Check joins, collision, editability and memory before considering variable resolution inside a model. |
| Materials, states and exports | Lighting and PNG capture exist. Separate translucency, collision and switchable object state. Start with glass and water. Test repeatable camera paths and object turntables before GIF or video export and agent-directed walks. Atmospheric particles can wait. |
| Neighbourhood scaffolding | Compare one ordinary block with and without imported footprints and heights. Check data rights, coverage, alignment, attribution and player override. Leads include [Overture](https://docs.overturemaps.org/guides/buildings/), [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas) and [Open Buildings](https://sites.research.google/gr/open-buildings/). Viewer imagery alone gives no import rights. |

## Deferred comparison of modelling approaches

Start with editable shape helpers and the current model. A different representation might make a second edit cheaper. A different visual model might identify the right shape. Test these separately. No third-party model or paid connector is required for the first comparison.

<details>
<summary>CPU geometry, mesh conversion, candidate models and a possible hosted comparison</summary>

### Which shape description makes the second edit easier?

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

### A controlled comparison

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

</details>
