# What should Ash try next?

**31 December 2026 · Proposed order.** Make it easy to turn an imperfect observation into a recognisable voxel world and to correct what feels wrong. Keep the work editable and the local geometry path practical on a CPU. A player should be able to start with a sketch or a sentence, choose how closely to follow a photo and change their mind.

| Priority | What exists | Next decision |
|---|---|---|
| **Now** | Hybrid is opt-in. Studio supports private drafts, proposal review, scoped instructions and context renewal. | [Close the failure cases](#stabilize-the-current-build) before changing defaults. |
| **Next** | Ash inspects images and players can compare, sketch and review individual changes. | [Bring the deciding view to the proposal](#show-the-player-what-ash-checked), then try one visual choice before a difficult build. |
| **Then** | Studio exposes chat and revision indexes. A request still runs to completion or a stop condition. | [Test evidence reuse](#experiments-that-could-change-the-harness) and [let the player interrupt](#steering-and-parallel-work) safely. |
| **Later** | A builder can program in a persistent checkout and work through approved steps in sequence. | Compare focused surveys before parallel workers. Test shape helpers before external 3D generation. |

This page is the active queue. The [Studio guide](README.md) describes available controls, the [review](docs/REVIEW.md) documents defects and the [retrospective](RETROSPECTIVE.md) explains the experiments. Keep [Hybrid](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions) with direct DeepSeek as the working comparison. Changing the model, the conversation loop and the tools together would make the results hard to interpret.

## Stabilize the current build

1. **Protect the player’s correction.** Resolve the six [review findings](docs/REVIEW.md) in order. Start with an unsubmitted review comment and a drawing that disappears from the builder’s input after planning. Add scripted regression cases before repairs. A player must be able to tell what is pending, saved privately or still unfinished.
2. **Check the new limits on hard work.** Compare the earlier fixed quotas and the timed policy on identical synthetic builds with the same model, interface, camera and accepted base. Include a short placement, a multi-object build and a late correction. Force a small window separately. Count all attempts, deadlines, repeated failures, resumptions, verification views and unsubmitted edits. Compare time, peak prompt, uncached input and output per completed goal. [Read the measurements](CORE_CONTRACT.md#measure-a-build).
3. **Test survey reuse.** Replay a small [audit followed by a survey](RETROSPECTIVE.md#when-the-survey-repeated-an-audit) on identical inputs and again after moving one object. Compare report access alone against indexed measurements and deadline reminders separately. Score correct reuse, stale results caught, repeated probes, verified gaps closed, time and progress saved before timeout.
4. **Isolate local delays.** Time first and repeated shell snapshots, draft checks, preview rendering and navigation on matched room and city copies. Record median and slowest 5% frame times, memory, object count and image resolution. Compare identical render requests before adding a cache. Keys must include snapshot, draft scope, projection, eye, lens, clip, framing, resolution, lighting and sampling. Keep poses reusable even when pixels need refreshing.

**Before changing defaults**, require successful review and recovery on the regression cases, no loss of protected geometry and an explicit account of the time and usage cost. Retain Native for machines without the Linux coding sandbox.

## Show the player what Ash checked

**First attach the relevant view.** Both [street builders](RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions) checked a pedestrian sightline but submitted an isometric review. The [current session](src/agent/session.ts#L603) can present an inspected base view. Extend that path to a changed draft. Let a player open Before and After at the inspected eye and lens, then return to their own camera. Invalidate stale evidence after a correction or partial acceptance.

Compare the default angle with the inspected angle on a street window, an occluded apartment object and a dome shoulder. Include a second angle that exposes a wrong depth. Ask the player to identify the change and a planted error. Record misses, review time and camera adjustments. Acceptance alone cannot measure quality.

### Help the player describe a shape

**Visual guidance experiment.** Use the same casual request in two conditions, ordinary chat and a visual interpretation shown in the existing review surface. Start with “make the dome taller but keep that bell shape.” Show the accepted outline and proposed profile at the same scale. Let the player point to a difference, draw a correction, or pick between stretching the accepted profile and returning to the photograph. Offer a single useful term such as *shoulder* next to the relevant feature. Skip this step when a choice has little visible consequence. Compare time to a satisfactory result, corrections, unintended changes and whether the player still wants revisions after seeing an independent angle.

Treat acceptance as permission to keep building. Preserve explicit “keep this”, “close enough for now” and “revisit here” separately from scene history. Store any unresolved concern against a visible part, camera or stroke, with its source snapshot. Surface it on the next relevant task. Avoid inferring that acceptance endorses every design choice.

[FreeHand](https://microsoft.github.io/FreeHand/) motivates varying the amount of procedural guidance by measured outcome. [Chateau](https://cs.brown.edu/people/jhughes/papers/Igarashi-ASI-2001/main.htm) demonstrates how thumbnail alternatives can express a spatial choice.

A player says “It looks like a castle” or draws a bell-shaped curve. Ash should be able to show a cheap alternative before working on brickwork. Use the existing comparison and proposal surfaces.

1. **Find the uncertainty.** Is the camera too low, is the lens different, or is the shoulder actually square? Reuse the confirmed eye when available. Keep the original pin and explain any proposed change. Fit using separated landmarks and check an unused landmark or second view.
2. **Show one useful drawing.** Overlay a proposed outline and a few handles or ratios on the current view. Offer a section or elevation when depth is ambiguous. Label what is measured in the scene, inferred from a photo or requested by the player. A projected line alone cannot determine depth or real size.
3. **Let the player steer cheaply.** Accept a stroke, an exact dimension, a linked part or a sentence. Preserve corrected pairs, re-evaluate related guesses and show remaining disagreements. Keep explicit differences intentional. Leave unrelated marks alone.
4. **Build the smallest reversible change.** Change the profile, keep the base and joins, show the same camera and a second angle. Check contacts and clearance. Raise local density only when it resolves a visible feature. Keep approval explicit.

For a loose mood reference, skip calibration. For a demanding reconstruction, offer a short editable brief with the desired result, protected parts, uncertainty and visible success check. Different assemblies can be at different stages. A player can always start with a detail. Keep teaching within the task.

## Experiments that could change the harness

Keep one reviewable goal per condition. Match the camera, initial scene and provider. Repeat in reversed order. Score geometry and the evidence available to the player before comparing cost. [Earlier experiments and commands](docs/EXPERIMENTS.md).

**1. Can Ash reuse the right evidence after something changes?** Start with a real survey in every condition. Give Ash the same scene, normal coding tools, current draft, chat and checkout. Compare ordinary chat and checkout access, the current Hybrid chat and revision indexes, and a more detailed record of changed objects including player edits. Keep the answer out of the follow-up prompt. Repeat with no change, an unrelated edit, a moved blocker and an undo. Include two similar sites. Check the selected source, revision, eye and nearest failing row against an independent replay. Count stale uses, unnecessary sweeps and verification of the actual draft separately. A journal earns its place if it prevents wrong reuse or missed corrections at acceptable cost.

**2. Which part of the survey is worth saving?** Compare a combined build, a measurement file saved by the original program, and a focused survey call with a written solution. Start with longer surveys where the [measured difference](RETROSPECTIVE.md#does-solving-the-survey-first-pay-for-itself) was largest. Keep the journal visible in all three. Give a fourth builder just a checklist to isolate the value of the numbers. Charge for the original survey, writing, retrieval, checks and repairs. Repeat on another layout and an unfamiliar silhouette. Only then try a separate specialist agent with its own tools. Compare that agent against the same model doing a focused subtask in sequence.

**3. Can the agent improve the timing of a restart?** Hold the winning evidence format fixed. Within the same goal and budget compare uninterrupted work, renewal only at pressure, and an available handoff tool with no explicit vote. Run both generous and constrained windows. At an eligible milestone, save the state so we can replay both continuing and restarting from the same draft. Count voluntary versus forced choices, mistaken carryover, repeated work, peak input, uncached input, output and elapsed time. If the agent never chooses an early restart, report that directly.

### Two related checks

- **Instructions and photographs.** Keep the [observer](RETROSPECTIVE.md#what-should-ash-remember-from-a-player-message) offline until it handles unseen corrections and similar sites. Test whether a later builder uses the right photo and respects a local exception. Preserve the player’s anchor, inferred camera and confirmed position separately. Check that people notice and can correct suggestions before they become active.
- **Method reuse.** Track finding, reading, adapting and successfully running a program on a different problem. Count independent checks and repeated mistakes. For Native, compare the [calculation guide](tests/calculation-guide-bench.mjs) and [recurrence replay](tests/repetition-bench.mjs) with `npm run eval:history` metrics `calculator.reuse`, `calculator.refinement` and `procedures[].otherRuns`. For Hybrid inspect commands and files, since a Git commit alone cannot show whether a method helped.

## Watching Ash work

Start with [offline replay](CORE_CONTRACT.md#replay-a-run). Check whether a player can locate the first poor fit, identify repeated calculation and distinguish a draft from an accepted result. If useful, stream the same activity and already generated images into an optional live strip. Keep the player’s camera independent. Measure recording bytes and latency before adding new renders or requesting extra model commentary.

## Steering and parallel work

1. **Stop and resume.** Preserve the last valid checkpoint. Show what stopped and what remains pending. Test during a model call, a shell command, a handoff and submission. Measure time to acknowledge, time to stop and work repeated on resume.
2. **Add a message during work.** Show queued and delivered states. Deliver once between batches, preserve the message through renewal and check scope, locks and the snapshot again. If it arrives after submission, attach it to the correct review.
3. **Try parallel read-only surveys.** Start with two independent views on the same snapshot. Compare with serial surveys. Give each worker separate files and propagate Stop. One builder reconciles evidence, stages edits and submits one proposal. Include coordination time, all workers’ usage, conflicting answers and final quality. Expand only if equivalent quality arrives sooner.

## Other ideas and when to revisit them

| Direction | Revisit when… |
| --- | --- |
| Scene groups and navigation | Groups now live in Scene with separate selection and camera controls. Check dense groups and undo. Improve member highlighting and distinguish empty constraints if selection remains hard to read. |
| Learned organization | Both player intent and recurring agent edits indicate reuse. Compare candidate precision on actual edits with the 16/20 controlled exact matches. Keep promotion reviewable. |
| Voxel art and motion | Current lighting includes sky, sun, atmosphere, fixtures and room bounce. Try one strong pixel style on a fixed interior, street and moving camera path. Judge palette, contour, depth, shimmer and frame times. Compare edge-aware motion effects and offline styles later. |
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
