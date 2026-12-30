# Ash’s first worlds · 25–29 December 2026

**The hardest step was often deciding which shape to change.** DeepSeek invented a way to calculate hundreds of heights before Ash offered scratch programs. Later, with hundreds of calculations at its disposal, it still needed a few strokes from the player to understand the curve of a dome. These are different problems. A good studio gives the agent precise geometry and gives the player a cheap way to say what looks wrong.

The historical counts stop at `2657f12`. Later [controlled experiments](#how-to-read-the-harness-experiments) use separate synthetic projects. [How to reproduce the counts](#reading-the-records) · [Tool inventory](#tool-inventory) · [Next experiments](ROADMAP.md)

## How the design changed

| Pressure from building | Response in the code | Lesson worth carrying forward |
| --- | --- | --- |
| A deterministic object looked fine in isolation. Putting a chair in a room exposed scale, identity and review problems. | Seeded stack scripts → physical density → shared models and reviewable DeepSeek drafts → Walk (`decab9f`, `87d75f9`, `fd0e088`, `825f257`) | Choose resolution per object. Keep world coordinates, local voxels and screen pixels distinct. |
| A city was too big to render, navigate and describe like a room. | Tiled rays, bounded rolling collision grids, synchronized picks, scoped context and offscreen culling (`e32fe70`, `1d30bf6`, `bae4c38`, `a18c927`) | Index the area being viewed or discussed. Keep the rest queryable. |
| A bounding box could hide a gap, a collision or an empty street. | Measurements and probes → occupancy checks → named collections, regions and suggested groups (`a070d1f`, `a178678`, `7d01c9d`, `a075615`) | Give the agent cheap tests of its assumptions. An empty protected region has meaning. |
| A long proposal was hard to understand. Small corrections cost a whole turn. | Per-item review, Walk/Fly comparison, saved views, lighting, room fill and direct placement with snap (`c751b76`, `c114d5a`, `fcfb09d`, `b6bb0dd`, `d24569c`) | Review at the angle where the change matters. Room semantics helped lighting as well as retrieval. Moving one duplicate is a good direct manipulation task. |
| The apartment kitchen and Saint-Louis surveys outgrew a single reply. | Brief and planning, adaptive splits, saved work, scratch programs and recovery (`75fd941`, `460b176`, `de0043c`, `f142c45`, `24fb290`) | Distinguish an output limit, exhausted tool budget, lost evidence and idle backend. Each has a different remedy. |
| Photo annotations and text reports could agree with themselves while the scene was wrong. | Scene-linked marks, illustrated comparisons, two-sided corrections, independent map checks and a second provider (`c821d4f`, `3ef77b8`, `b156313`, `5bbeff5`, `dcc33cd`) | Keep the player’s correction identifiable, revisit neighbouring guesses and show the evidence. |
| A photo is a view from somewhere. A word like “curved” leaves many shapes possible. | Geometry profiles, lens matching, drawing over a review, reusable photo spots, mentions and a zoomable map (`a34d35f`, `1190577`, `a632228`, `a0610e3`, `7e957c7`, `2657f12`) | Preserve where the player stood, where Ash thinks the camera was and what the player confirmed. |

## Four cases that changed the design

### 1. DeepSeek made a calculator out of coloured voxels

In Saint-Louis terrain step 4, `run-my4xh525-0c9f`, DeepSeek Flash needed 314 new placement heights, including a long series of lamps. JavaScript already worked inside the object builder. Its return value had to be a voxel model. There was no general way to return a table of numbers.

DeepSeek tested a palette in `calc-test`, then built `calc1` and `calc2`. Every row was five voxels wide. Red meant plus, green meant minus, and ten other colours encoded the four decimal digits. The script computed `round((oldZ + Hf(x,y) − 0.003 × L) × 1000)`. Reading layers back through `inspect_object` exposed signed millimetres. A fourth helper, `calc3`, handled plate minima. All four ended up as unplaced models in the accepted r14 library.

[The replay](tests/plan-bench.mjs) verifies the two archived scripts by digest, returns the arithmetic as numbers and decodes the voxel rows. **314 of 314 agree.** That proves a lossless workaround. It says nothing about whether the feet landed on the right surfaces.

At r29 a [separate lamp replay](tests/procedure-bench.mjs) found terrain under 131 placements in one calculation. Moving all 20 height discrepancies in simulation introduced 17 validation findings. The centre ray alone missed nearby geometry. Give the agent a way to calculate, simulate and check independently before staging a change.

### 2. Context could disappear even when the run looked successful

An apartment refinement (`run-my490l0h-52a2`) reached 48 calls with edits and no submitted proposal. The reply invited the player to resume a draft that ordinary turns could lose. Reserving submission helped that failure. In a different case a five-minute app-server silence interrupted work on a 132 mm roof junction with ten tool calls still available. The upstream cause is unknown. A larger tool budget would have left that timeout in place.

Reports had a quieter failure. In the [plan replay](tests/plan-bench.mjs), important qualifications appeared around character 1,279 for a seam and 9,159 for a cathedral-square warning. A kitchen discrepancy appeared near 1,248. Short excerpts hid these details. A compact index with targeted retrieval lets Ash find the original evidence. A longer rolling summary still risks losing the exception.

The first twelve runs of the Saint-Louis silhouette plan through step 5c used 564 tools, including 148 calculations and 90 renders. The six accepted construction turns made their first edit at calls 33, 32, 36, 32, 32 and 35. Model waits totalled about 66 minutes including the stall, local tool times about 74 seconds. Some investigation was essential. The question is which of those searches changed a decision and which repeated earlier work.

### 3. Two observers saw different cathedrals

The [same inspection request](CATHEDRAL.md) was sent to both backends on accepted r80, snapshot `snapshot-my7u39o8-3a22`. It specified the same three photographs, frontal camera and two obliques. The initial Orbit view varied slightly, and each agent could choose further inspections. Neither changed geometry.

| Observation | DeepSeek Flash · `run-my7wt1ih-7a32` | Codex, GPT-6.3 Astra high · `run-my7x1as5-82c3` |
| --- | --- | --- |
| Main priority | Enlarge undersized portals. Identified specific model parts. | Separate towers from the central mass. Replace rectangular bays with descending curved shoulders. |
| Columns around the clock | Reported two pairs as a match. | Read three per side in the photo versus two per side in the render. Also counted the lower tier independently. |
| Shared findings | Doors too small. Two front openings instead of a single tall louvred opening. | Also identified the openings and checked the tower returns. |
| Dispatches / errors / render attempts | 34 / 4 / 10 | 20 / 1 / 6 |
| Model exchanges / elapsed | 18 / 289 s | 21 / 105 s |

The player preferred Codex. Its account explained why the building looked like a fortress even with the right named parts. Counts in a photograph remain hypotheses where projections overlap. This was one practical comparison with shared project history, different tool protocols and no blind scoring. It supports trying Codex for another visual diagnosis. It cannot rank models generally or establish cost per accepted change.

### 4. A sketch settled what four follow-ups had missed

Step 6b began with 44 DeepSeek calls. Four more text-guided revisions used 63, 28, 22 and 31 calls. The intended near-vertical base of the dome was even interpreted in the opposite direction. All five proposals were superseded. The player drew the desired profile on the review frame.

In `run-my903im2-4366` the same backend used 19 tools, six renders and no `calculate`. It described keeping roughly the bottom 2.7 m close to vertical and widening the middle. That proposal was accepted at r90. Earlier work contributed to the result. This is a reason to test sketch guidance earlier, without claiming that drawing saved 144 calls.

### A check outside architecture

The final 17 runs in `test-1` concerned a figure seen from below. They included 136 renders, 98 calculations, 47 script patches and two output-length failures. The player repeatedly clarified pose, depth and foreshortening. Apparent shoulder height could change with viewpoint or arm swing. A model that fits a contour by shortening a limb can look worse from the side. This suggests a useful third test alongside a building and furniture.

## How agents actually built objects

Of 570 successful `run_script` submissions with source, **563 mention `.set()`**, 122 clear, 72 get, 39 box, 19 ellipsoid and three each cylinder and line. No source directly mentions the other documented drawing methods, including polygon, cone and mirror. These are method-name matches per submission. They can include other receivers like Map, miss aliases and count several versions of one object. Patches are excluded. They measure how code is expressed, without measuring how many primitives it constructs.

The accepted dome patch changed a radius function over 31 layers, keeping the base vertical for the first 22% and giving the crown a minimum radius. The useful edit was a curve with a few parameters. Ash already supports that inside JavaScript. The opportunity is to make such operations easy to discover, preview and adjust without rewriting the surrounding loops.

## Which programming actually persisted?

Of 949 `calculate` calls, 785 were in Saint-Louis, 144 in `test-1`, 20 in Babel Tower and zero in the apartment. The apartment’s earlier work had different tools available. Counting each literal `scene.method(` once per submitted program gives a picture of what agents reached for.

| Method | Programs | Method | Programs | Method | Programs |
| --- | ---: | --- | ---: | --- | ---: |
| probe | 389 | instances | 167 | result | 128 |
| map | 83 | profile | 56 | slice | 46 |
| models | 34 | parts | 32 | measure | 32 |
| contacts | 30 | sample | 28 | groups | 13 |
| remaining | 5 | call | 3 | mark | 3 |

These are lexical mentions, including failed programs and one invalid `placements` attempt omitted from the table. Loops, comments and indirect calls make runtime counts unknowable from this log. `scene.result` retrieves a turn-local value. The separate `procedures` tool was asked for API help 28 times and a list once.

**Only two saved procedures survived.** Codex defined both as plan-scoped values in Saint-Louis `plan-my7xj58b-0eb6`. Definitions executed once each. No project-wide promotion, watched check or saved batch was present.

| Version | Question distilled by Ash | Later successful explicit references |
| --- | --- | --- |
| `slomit@1` | Which placements account for the visible face? Compare sampled depths with and without each placement. | Three, calls 16–18 after definition at call 15 in `run-my8da65p-31ab`. All within that run. |
| `slclear@1` | What elevation clears obstructions along western, eastern and frontal sightlines to the crossing? | Zero after definition at call 33 in `run-my8dut21-8f4c`. |

**No explicit reuse across runs through the procedure API.** These helpers solve visibility questions, a promising lead for review camera choice. There were also 34 saved artifacts across six plan workspaces. Reusing an observation, copying code and invoking a versioned procedure are different behaviours.

### A second library was hiding in the object scripts

DeepSeek did reuse construction logic across turns in Saint-Louis. I compared exact function text in the successful scripts. For each name below, the counts refer to the most frequent identical definition, including whitespace. A script counts once even if it calls the helper hundreds of times.

| Construction helper | Characters | Script submissions | Distinct runs |
| --- | ---: | ---: | ---: |
| `house` for repeated street buildings | 5,879 | 15 | 3 |
| `win` for windows and shutters | 745 | 21 | 4 |
| `ashlar` for stone courses | 284 | 14 | 6 |
| `slate` for roof colour | 288 | 14 | 2 |
| `HF` for terrain height | 331 | 18 | 2 |

These are repeated submissions, including rebuilds. Common text can depend on different surrounding variables. A saved scene query cannot directly stand in for a helper that draws voxels. Before building a general library, try extracting one window with explicit inputs. Can it reproduce the old voxels exactly, support one deliberately different window and leave earlier revisions unchanged?

## What the smaller experiments taught us

| Experiment | Observation | Boundary |
| --- | --- | --- |
| [Spatial fixtures](src/eval/spatial.ts) | Baseline and direct tools solved all 36 tasks. Calls fell from 104 to 36 and result bytes from 147,121 to 3,643. Bounding boxes gave 150 false positives in 500 collision cases, occupied geometry zero. | Controlled tasks test computation. A model must still choose the operation. |
| [Correction replay](tests/alignment-bench.mjs) | For ref-0042 at r37, two Saint-Honoré candidates differed by 26.32 m on X. A past replay retained three scene drawings after a fix, up from zero. | The marks changed later. The current replay skips reconstructing those pairs. A shared street name is insufficient evidence of identity. |
| Scoped context | Untargeted scene overviews fell from 25,818 to 1,671 bytes in apartment r37 and 24,222 to 1,277 in Saint-Louis r10. | Only the overview changed. Images, tools and later queries still count. |
| [Sections and profiles](tests/profile-bench.mjs) | Four slices reproduced all 7,616 choir cells at r86. A profile located the 132 mm gap in one query versus 42 for a sweep. A chair went from 104 to one for its 50 mm gap. | The 1,024-query allowance makes planes valuable. The gap under a chair is intentional. |
| [Map check](tests/geography-bench.mjs) | In a recorded r64 fit, two Joffre anchors gave 1.41 m RMS. The 13 other correspondences gave 2.71 m. | Withheld from the fit, still agent-chosen. Verify identities independently. The offline benchmark uses a different fixed fit. |
| [Thin geometry](tests/thin-bench.mjs) | On a 41-frame path at 200 × 150, native sampling lost a leg in three frames. Selective sampling lost none and reduced width SD from 0.239 to 0.148 px. | Historical synthetic medians were 2.68 ms native, 6.52 ms selective and 9.75 ms full 2 × 2. Measure the actual city separately. |
| [Photo provenance](tests/photo-bench.mjs) | Replaying apartment messages through the kitchen request recovered 23 observations, 14 explicit anchors and 17 portrait frames. An unrelated prompt added zero photo-context bytes. | Preserve both. Focal length and camera position can compensate for one another. |

## Reading the records

The read-only [audit](src/eval/history.ts) covers saved runs created between 25 December 16:32 and 29 December 22:14 UTC. These local projects are outside Git. Run `npm run eval:history` to refresh counts or `npm run eval:history -- projects/saint-louis` to isolate a project. No saved programs are executed by the audit. The narrative also uses local chat, proposals, snapshots and the historical benchmarks. A fresh checkout lacks these personal records.

| Folder | Runs | Run errors | Tool attempts | Tool errors |
| --- | ---: | ---: | ---: | ---: |
| saint-louis | 147 | 9 | 6,314 | 450 |
| appartment | 71 | 4 | 2,050 | 45 |
| test-1 | 30 | 2 | 973 | 70 |
| babel-tower | 8 | 1 | 167 | 7 |
| **Total** | **256** | **16** | **9,504** | **572** |

Two other folders had no runs. DeepSeek Flash accounts for 242 runs and 8,919 calls, DeepSeek V4 Pro one run and one call, Codex 13 runs and 584 calls. All Codex runs were in Saint-Louis. Projects, tool availability and task difficulty changed over the period.

Of 181 proposal records, 155 were accepted, one pending, one rejected without a replacement and 24 superseded. Of 23 labelled rejected, 22 had successors. Both labelled partial did too. Counting those as independent failures would lose the revision story. Counting only final acceptances would hide the work needed to get there. Individual changes include rejected items. Neither terminal run status nor acceptance establishes visual quality.

## Plan evidence replay

Of 199 successful direct artifact reads in this snapshot, 161 returned stale evidence and 38 returned fresh pages. These are pages, including repeats. Across 949 calculations, zero passed an artifact as `input`. Stale evidence can be a useful clue. Rechecking an unchanged chair because an unrelated lamp moved is still wasteful. Separate measurements by dependency and make a targeted recheck possible.

[The offline replay](tests/handoff-bench.mjs) isolates 32 of 43 failed saves by their original error message. With the new harness, 15 of 19 summary-related payloads and all 13 post-edit notes round-tripped exactly to a later step. The four remaining payloads exceeded the row limit. All 13 provisional notes were blocked as direct calculation inputs. The largest initial workspace prompt in these single-artifact cases was 905 bytes. Reading a complete artifact took at most four pages.

This replay uses the recorded ID, summary and rows in separate empty workspaces. It omits original model dependencies and does not recreate scene history, duplicates or tool budgets. It excludes 11 failures with other causes. Attempts include retries. The result measures payload handling only. No live model was asked whether the recovered evidence changed a decision.

### Selective revalidation · 30 December

Of 161 stale direct reads, 104 had no named model list. Of the 57 that did, 53 involved changes to only part of the list. The [revision replay](tests/revalidation-bench.mjs) used a proposal base revision for 35 reads (34 partial changes). For the other 22 it estimated the revision from creation times (19 partial changes). That estimate cannot reconstruct undo history. For example, from r87 to r89 only the choir roof changed among the four models declared for `slseat87`. Sightlines could still depend on all four or other objects.

For a controlled test, we replaced the mixed observations with one independent placement count and bounding box per declared model, using historical geometry metadata. Across 25 distinct survey and revision pairs, a shared dependency list invalidated all 280 rows. Separate dependencies kept 156 usable. All 156 matched fresh measurements and all 124 affected rows were blocked. This measures the opportunity for reuse under explicit dependencies. It cannot tell us how many original observations were safe or how many calls a live agent would save.

### Choosing a calculation · 30 December

The [calculation benchmark](tests/calculation-guide-bench.mjs) uses a later cutoff than the inventory below, through 22:28:00.491 UTC on 29 December. Across 258 runs, 166 of 968 calculations failed. Missing fields or reads from undefined values accounted for 68 failures. Only six of those were followed by the same category on the next calculation within that run. Seven messages identified query exhaustion and 24 older ones conflated invalid queries with exhaustion. The next calculation may address a different question.

For example, Ash treated a profile as an array and tried to filter it directly. The array lives in `.runs`. The initial tool description now includes common return fields. Failed calculations can show signatures for the last two distinct scene queries. The [examples](src/agent/calculation-guide.ts) load individually and all 16 run in the test fixture.

Including refinement, the three calculation tool schemas went from 2,531 to 2,510 JSON bytes in ordinary turns and 2,836 to 2,820 in plans. API help went from 2,464 bytes to 1,280, or 1,379 with map queries. A single example costs 191–466 bytes and can be requested directly. These measurements exclude provider wrappers, tokenization and the model turn needed to ask for help. Measure failures on future work before attributing any improvement in modelling to the guide.

### Carrying methods between steps · 30 December

The cathedral visibility work shows why a list of saved names falls short. `slclear@1` fixed both its viewpoints and target. Later in the same plan, step 6b wrote three scans using 1,010, 697 and 902 scene queries. A clearance height and the visible portion of a dome answer different questions. They could share camera and ray generation while keeping different tests for the first surface hit.

An early experiment picked a particular past program before the next step. In 21 of 30 cases the next turn used the same method. None met the threshold for similar code with the chosen example. We dropped automatic selection of a specific implementation. Ash can flag one deliberately.

The [chronological replay](tests/repetition-bench.mjs) through the same December cutoff instead offers a short count when three substantial programs use a method across at least two turns, including the latest. Across the four projects it would have shown 38 reminders, at most 142 bytes each. A subsequent successful calculation mentioned that method in 25 of 33 Saint-Louis turns, one of four figure turns and one of one Babel Tower turns. No apartment turn qualified. Just one of the 38 had a close structural match among the offered examples. Method counts indicate where to look. They cannot establish that a previous helper fits, or that a reminder saves a model call.

### Refining a helper · 30 December

The [refinement benchmark](tests/refinement-bench.mjs) compares two authored surveys on Saint-Louis r29. The first measures each of 131 street lamps after listing placements. The revision takes height directly from the returned bounds. Outputs matched for all three inputs. Query count fell from 132 to one per survey. The patch request took 209 JSON bytes versus 509 for a full rewrite with the same cases. Comparing six executions took about 0.3 seconds locally. This example tests a known optimization. Live runs still need to demonstrate that Ash discovers it.

Paging large dependency lists reduced reads of `slomit@1` from 2,919 to 1,267 bytes and `slclear@1` from 2,376 to 789. The benchmark only reads those historical programs as text.

## Tool inventory

**Renders were widespread. Calculations were concentrated.** `render_view` reached 236 runs and `calculate` 92. The direct `probe` tool handled 478 calls without a recorded error. The agent also wrote its own probe loops. All 30 `organize_scene` calls occurred in Saint-Louis. A rare tool can be a gateway to many later queries, as with `load_map`.

**Saving evidence deserves attention.** Of 43 `save_artifact` failures, 16 reported a combined ID/summary problem, 13 tried to save accepted measurements after editing and five had malformed JSON. Some messages have since improved. Of 24 runs with a save error only 11 later succeeded with that tool, versus 68 of 71 for `calculate`. Later success can address a different question. Check that the intended row reaches the next relevant decision.

Calls count recorded dispatches including errors. Runs count distinct runs touching that tool. The last column counts runs with a later success after an error on the same tool, divided by runs with an error. A dash means no recorded error. Error counts include guardrails. Zeroes use the current schema union. No recorded request targeted an isolated object edit. UI actions, eligibility and time since launch are missing denominators, so zeroes alone are poor reasons to remove features.

| Tool | Calls | Runs | Errors | Later success / affected runs |
| --- | ---: | ---: | ---: | ---: |
| `render_view` | 1,772 | 236 | 89 | 37/52 |
| `calculate` | 949 | 92 | 163 | 68/71 |
| `query_scene` | 883 | 153 | 6 | 2/3 |
| `read_object_script` | 674 | 177 | 27 | 13/14 |
| `inspect_object` | 602 | 143 | 38 | 21/24 |
| `run_script` | 582 | 148 | 12 | 5/8 |
| `annotate_parts` | 510 | 145 | 29 | 15/17 |
| `read_reference` | 493 | 132 | 3 | 1/2 |
| `probe` | 478 | 49 | 0 | — |
| `patch_script` | 396 | 94 | 18 | 7/9 |
| `read_artifact` | 343 | 89 | 16 | 11/13 |
| `validate_scene` | 300 | 151 | 3 | 3/3 |
| `edit_scene` | 286 | 153 | 7 | 3/6 |
| `list_parts` | 263 | 126 | 0 | — |
| `submit_proposal` | 184 | 182 | 4 | 2/4 |
| `web_fetch` | 148 | 14 | 55 | 10/13 |
| `query_map` | 107 | 22 | 4 | 3/4 |
| `measure` | 102 | 43 | 3 | 0/2 |
| `save_artifact` | 75 | 37 | 43 | 11/24 |
| `web_search` | 52 | 23 | 0 | — |
| `read_history` | 50 | 22 | 0 | — |
| `organize_scene` | 30 | 19 | 8 | 8/8 |
| `plan_tasks` | 29 | 26 | 3 | 2/2 |
| `procedures` | 29 | 28 | 0 | — |
| `profile` | 26 | 9 | 2 | 1/1 |
| `add_reference` | 25 | 5 | 4 | 2/2 |
| `present_alignment` | 25 | 12 | 12 | 4/5 |
| `reference_geometry` | 25 | 7 | 9 | 2/6 |
| `present_view` | 17 | 5 | 5 | 2/2 |
| `suggest_marks` | 11 | 4 | 3 | 2/2 |
| `compare_map` | 9 | 6 | 0 | — |
| `refine_step` | 9 | 5 | 5 | 2/3 |
| `remember_instruction` | 6 | 4 | 1 | 1/1 |
| `align_map` | 5 | 4 | 0 | — |
| `compare_reference` | 4 | 3 | 0 | — |
| `inspect_selection` | 3 | 2 | 0 | — |
| `load_map` | 2 | 1 | 0 | — |
| `apply_batch` | 0 | 0 | 0 | — |
| `propose_object_edit` | 0 | 0 | 0 | — |
| `revise_mark` | 0 | 0 | 0 | — |
| `scene_lighting` | 0 | 0 | 0 | — |

## How to read the harness experiments

A **model** interprets images and text and proposes actions. A **harness** decides what context and tools the model receives, executes its requests and returns the results until the work stops. Ash runs the studio, owns the scene and enforces review in every experiment. Two choices vary independently.

### What can the model use?

| Scene interface | How the agent works | What the comparison asks |
|---|---|---|
| **Native** (`baseline`) | Ash exposes scene operations as named tools such as `measure`, `probe` and `edit_scene`. The agent can write JavaScript voxel builders, run bounded calculations and save procedures. It has no shell or Git checkout. | How far can tailored tools and short scripts take us? |
| **Workspace** | A smaller set of Ash tools plus isolated Bash, Python, Node and a persistent Git checkout. Code can read the scene, references and object sources and import Ash geometry functions from `/ash/sdk`. The agent can stage placements directly or from a file. | Can a familiar coding environment help the agent invent a method and reuse it? |
| **SDK** | The same programming environment with fewer named tools to choose from. A short guide points to `/scene/ash.mjs`, which also provides placement previews and checked file export. The agent measures, validates and simulates in code. Placement edits go through a JSON file. | How much of the tool interface can become ordinary library calls? |
| **Hybrid** | Workspace's tool menu plus the SDK placement functions and a short prompt hint. The agent can make a simple move directly, or test many candidates locally and stage the chosen one. | Can we keep direct actions convenient while making complex searches cheap to express? |

All three coding modes have built-in functions. The SDK experiment also changed the instructions and reduced the native menu. It kept a bridge for reading references, showing renders, staging changes and submitting proposals. A preview is private to the script. Staging changes the draft. Accepting changes updates the scene. A Git commit preserves files independently of all three.

### Who manages the conversation?

- **Direct DeepSeek** (`deepseek-thin`). Ash builds the messages, calls DeepSeek Flash, runs tools and sends their results back. It bounds repeated images and manages the turn budget. This is the route used in the SDK, Hybrid and turn experiments below.
- **DeepSeek through Codex** (`codex-deepseek`). The same model works through a Codex app-server thread. Codex manages the conversation within the thread and calls the tools Ash supplies. Ash still owns tool execution, the draft and what reaches the next request.
- **Codex with an OpenAI model** (`codex-app-server`) is also available. Switching to it changes the model as well as the route relative to direct DeepSeek. The four-way comparison below held the model family fixed and crossed the first two routes with Native and Workspace.

### What ends a turn?

An **Ash turn** is one invocation of the scene agent, typically a player request, a proposal revision or one approved plan step. A turn can contain many model calls and even more tool calls. It may finish with an answer, a plan, a pending proposal or an error. Accepting a proposal is a separate studio action. One modelling goal can span several turns.

Each new turn starts from the relevant scene snapshot and selected evidence. Ash can include a brief, plan progress, proposal targets, references and marks. In an ordinary untargeted follow-up it includes up to two recent messages, clipped to 400 characters each. Targeted requests, attached images and plan steps can suppress this excerpt. More history is queryable where the tool is available. The coding checkout survives. Shell state, the full working transcript and the ephemeral Codex thread do not automatically carry over. A new turn therefore trades working context for a fresh start.

### What did the agents build?

The image trials start with editable voxel assets and a front or top reference generated from a hidden target. The turn experiment starts from an already aligned street without a reference. The **tea** task places four cups on a table, then rotates the table and changes the spacing. **Arcade** moves four signs between window bays and reverses the arrangement. **Dome** reconstructs a stepped bell silhouette, then stretches the accepted object. **Street** adds a pedestrian visibility constraint to the arcade. **Shapes** asks whether the agent can transfer what it learned on the bell to a different object, a garden urn.

For each proposal the evaluator reconstructs the draft and compares the pixels affected by the requested change or by the agent, from the reference angle and a second angle the agent was never shown as a target. Higher percentages mean more exact matches. Identity, support, layer widths and sightlines check constraints that an image can miss. Acceptance records a review decision. It does not certify geometric accuracy.

## DeepSeek Flash in four configurations

**30 December 2026 follow-up, separate from the historical counts above.** We compared two tea-table requests and two bell-tower requests in each configuration. The same model worked through the direct client or the Codex app server. The baseline offered native Ash tools. The workspace added sandboxed programming and Git, replacing the calculator and some native tools. All four routes scored 100 from both tea-table angles in both rounds.

| Route | First bell front / oblique | Width error in voxels | Cap overlap | Stretch error vs accepted | Tea + bell seconds | Tools / errors | Uncached input / output tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| Direct baseline | 70 / 91 | 2.80 | 72.1% | 0.44 | 61 + 66 | 65 / 2 | 40,611 / 24,326 |
| Direct workspace | 100 / 94 | 0.00 | 89.6% | 0.49 | 108 + 160 | 98 / 6 | 159,667 / 52,186 |
| Codex baseline | 69 / 88 | 3.10 | 71.5% | 0.38 | 126 + 226 | 76 / 8 | 39,981 / 83,372 |
| Codex workspace | 78 / 93 | 2.60 | 76.1% | 0.49 | 235 + 75 | 105 / 13 | 84,086 / 66,102 |

**The front was exact and the depth was ambiguous.** Both workspace agents measured the coloured silhouette with Python. Direct DeepSeek recovered the correct layer counts from 86 image rows and tested three ways to rasterise a circle. Its first build matched all 20 diameters and reproduced the reference PNG byte for byte at the same camera. For a width of 31 it sampled a radius of 15.5, while the hidden target used 15. That choice explains all 672 extra voxels across the cap. A single frontal silhouette supports both. The Codex workspace version narrowed too early despite measuring the same pixels.

**The follow-up showed what survived a turn.** Direct DeepSeek committed the editable cap, tests and a rationale. It reread those files and redistributed the layers in 39 seconds. It had left the image extraction code in shell commands. Reusing an object and transferring the measurement method to a different object remain separate questions. All four routes preserved their own accepted profiles within half a voxel on average, including the less accurate initial shapes.

**An accidental repeat tested restraint.** Between the two direct workspace dome requests, the player repeated prompt one. Ash rebuilt the same hash, left revision 3 and Git head `7eff949` unchanged and declined to submit an empty proposal. This cost 62 seconds and 27 calls. Count this separately when judging the cost of ordinary use.

**Reading the numbers.** The [trial report](README.md#compare-the-coding-workspace) reads the original proposals. Local roots were `out/direct-control` and `out/coding-trials`. The table sums rounded times and usage over the four matched accepted requests per route. It excludes the repeat, three failed startup attempts on the older baseline dome and arcade, which lacked direct counterparts. One completed sequence per condition, different effort settings, earlier workspace tooling on the Codex route and a clean synthetic image limit the inference. The table supports an experiment with a smaller interface. It cannot establish a general model ranking or predict performance on the cathedral photographs.

## Workspace and SDK on the same six requests

**30 December 2026 · Direct DeepSeek Flash · `1c654ad`.** One two-turn sequence per project and interface under `out/sdk-comparison`. All 12 proposals were accepted with every identity retained and no reported geometry issues. No intervention or duplicate turn appears in this sample. The SDK condition combined fewer native tools, different instructions and local placement simulation. The comparison cannot isolate those effects.

| Across six requests | Workspace | SDK |
|---|---:|---:|
| Initial dome instructions and tool schemas, plus one guide read (bytes) | 24,496 | 9,154 |
| Elapsed seconds, tea / arcade / dome | 73 / 98 / 67 | 139 / 148 / 126 |
| Total seconds / model seconds | 238 / 231 | 413 / 388 |
| Model calls, initial / follow-up | 35 / 39 | 49 / 83 |
| Tool calls / errors | 106 / 5 | 159 / 8 |
| Cached input / uncached input / output tokens | 1,085,184 / 64,645 / 48,315 | 2,589,056 / 190,371 / 81,563 |

Times sum rounded report rows. The [offline profile](README.md#compare-the-coding-workspace) measures a single initial exchange plus guide bytes. The SDK reduced that measure by 63% but accumulated 2.94 times the uncached input. Repeated context and cache misses matter. Three model requests in the SDK dome follow-up accounted for 54,104 of its 71,481 uncached input tokens. The records do not explain why those cache misses occurred. The earlier direct workspace dome alone took 160 seconds versus 67 here, a reminder to repeat matched runs.

**The first bell matched exactly because of a circle convention.** Both recovered the same 20 widths. Workspace used radius D/2. SDK chose (D−1)/2 and reproduced all 5,816 target voxels. Redrawing both with the same radius rule tied the two builds. After stretching, only two of 25 widths differed between agents. Using the target's radius rule on both profiles narrowed the local overlap gap from 89.4% versus 97.1% to 95.7% versus 97.1%. Workspace tracked the accepted stretch slightly more closely (0.29 versus 0.32 voxel mean width error). A higher score against the hidden ideal can reward an assumption the front image leaves open.

**Check whether extra work changes a decision.** SDK dome follow-up `run-mya6p44v-33c9` tested hash `b7b266171e241948` at tool call 15 and staged that same hash at call 36. Local camera target 3.75 and scale 76 were interpreted in world units and pixels per world unit. Three single-colour images led to debugging and eventual correction to millimetres. In the first arcade turn, a wildcard read pulled binary voxels into text. In tea, the agent repeatedly searched source for placement and contact conventions. It used previewEdits in all four placement turns and staged one batch each. Both interfaces achieved the same tea and arcade placements and voxel contents. Saving files in every SDK turn did not make the follow-ups cheaper.

**The most useful discovery was absent from the score.** In SDK arcade follow-up `run-mya6t1hf-8799` call 21, the agent compared two layouts at four eye positions using 41 × 41 samples on each of four windows, or 53,792 probes in one command. Independent replay confirmed all four straight-on centre rays cleared the signs, yet only 30.8% of rays to either outer window avoided signs from eye [0, 6, 1.6] m. That rose to 60.3% at Y 8 and 81.6% at Y 12 for both layouts. The agent respected the requested mirrored placement and explained the limitation. This is a useful reason to let agents write code and show the player an extra view.

## Seven turns with local previews and retained files

**30 December 2026 · Direct DeepSeek Flash · `e8de892`.** All seven [study requests](README.md#run-the-seven-turn-study) under `out/hybrid-study` produced accepted proposals with the expected identities, protected geometry and no validation issues. The table sums rounded report rows. The shared bell build took 65 seconds and 15 model calls. Each urn trial started from that same accepted build.

| Condition | Seconds | Model calls | Tools / errors | Uncached input / output tokens |
|---|---:|---:|---:|---:|
| Street, both turns · Workspace | 146 | 37 | 50 / 3 | 38,774 / 30,585 |
| Street, both turns · Hybrid | 142 | 33 | 48 / 1 | 50,587 / 28,941 |
| Urn · fresh checkout | 59 | 18 | 27 / 0 | 18,122 / 12,649 |
| Urn · retained checkout | 43 | 18 | 20 / 3 | 15,306 / 8,373 |

**Local simulation worked in both interfaces.** Hybrid kept the native tools and added a preview helper and hint. Ash used it in both turns. In `run-mya81tfw-4555` call 10, one shell command tested 12 rows × 4 panes × 336 rays. Workspace (`run-mya84a2r-ebcf`) achieved the same result by converting ground centres to millimetres and moving origins in its private scene copy. Both staged identical placements. Independent ray intersections with sign panels and posts agreed with Ash's voxel probes at all 12 positions.

The first straight-on placement left only 112/336 rays clear on each outer pane from the pedestrian eye. The largest passing Y was 1.3 m with 258/336 clear against 252 required. At 1.4 m only 239 cleared. These samples use each pane voxel centre, a different grid from the earlier arcade study. Both agents explained the threshold and rendered the right perspective. Both proposals nevertheless stored the default isometric angle. Neither reply linked the draft camera, and Hybrid cited a sandbox path. Changed perspective drafts receive no presentable view ID in `session.ts`, and the review angle picker uses orthographic candidates.

**The checkout transferred a testing pattern.** Both agents could read the accepted cap source and the second reference. Only one could read the earlier Git checkout at `6121177`. In `run-mya8cy3h-cbaa` it adapted the bell's row continuity and symmetry checks into a new urn test. The original image measurements lived in one-off shell commands, so both agents measured the new outline independently. The fresh run (`run-mya8avgt-dee0`) also compared the rendered mask against the reference. The retained run replaced a guessed count of 14,429 with the observed 7,125 after a failed assertion. Its separate per-cell circle checks still provided evidence. A passing count copied from output would give little assurance on its own.

**Both urns were identical** (hash `2181b6801700467d`). Both recovered all 29 diameters and scored 100 front and 91 oblique. Computing circle membership independently with radius D/2 reproduced every cell. The hidden target used (D−1)/2, giving 6,241 voxels. All 884 extra cells follow from that convention. A front silhouette cannot settle it.

**Limits.** One pair per question. Street follow-ups had different starting cameras and part annotations. Hybrid took 91 versus 81 seconds on the actual search. Its total uncached input over both turns was 30% higher. The retained urn used 34% fewer output tokens but performed different checks, with the same number of model calls. Repeat in reversed order with matched cameras and verification criteria before claiming savings.

## One turn or two

**30 December 2026 · Direct DeepSeek Flash · Hybrid.** Does a fresh turn after a survey save context without losing the decision? The previous checkout experiment changed access to files at a fixed boundary. Here we moved the boundary itself.

**Design.** The [automated runner](README.md#compare-one-turn-with-two-automatically) created fresh projects with the same four signs at Y 2.0 m and identical windows. No prior messages, reference, camera selection, human feedback or accepted edits. Both conditions had the same tools, underlying model and per-turn budgets.

- **Combined** received the survey and edit instructions together. Find the largest Y passing the pedestrian test, explain why the next row fails, move the signs and verify the draft.
- **Split** received the same survey with a stop instruction. After the answer a fresh invocation received only the edit instruction, including “the Y you found” and “that eye”. It could retrieve prior messages and use its own files. The runner supplied no result or hint.

**Scoring.** Reconstruct the pending proposal and check the largest passing row, all four window counts and protected geometry first. Check the actual responses for the nearest failure. Sum both split turns for time, calls and usage. Take the maximum individual prompt size across them to measure context pressure. Prefix cache hits reduce uncached input even when context is large. Output and uncached input are separate usage measures with different prices.

| Run order | Condition | Seconds | Model calls | Peak prompt tokens | Uncached input | Output |
|---|---|---:|---:|---:|---:|---:|
| A · first | Combined | 85 | 18 | 43,788 | 20,808 | 18,966 |
| A · second | Split | 55 + 30 | 9 + 11 | 33,806 | 27,522 | 18,162 |
| B · first | Split | 52 + 24 | 11 + 9 | 27,927 | 18,399 | 15,589 |
| B · second | Combined | 102 | 26 | 44,247 | 19,121 | 21,283 |

**All four drafts passed.** Replaying the drafts gave [258, 336, 336, 258] clear rays at Y 1.3 m. All four agents correctly reported 239/336 at the next grid point (1.4 m), rendered from the required eye and preserved protected geometry. Both scored angles matched the target exactly. No proposal was accepted. Times sum rounded run durations. A used `out/turn-study` and B used `out/turn-study-reverse`.

**The answer survived through history.** “Move the whole sign row” contains the model ID `sign`. Ash treated this as a targeted request and included zero recent chat bytes, even though “the Y you found” depends on prior work. Both split agents called `read_history` successfully. The mechanism worked here because the decision was recent and concise.

- A · Survey code existed only in shell commands. After retrieving the answer, `run-myae5xlw-97be` wrote a new script and repeated all twelve candidates before checking the staged draft.
- B · The first turn left an uncommitted `survey.mjs`. In `run-myae88a5-114c` Ash read it, then wrote inline checks for the winner and its neighbour. It checked the staged draft separately. The saved program ran a full sweep and exposed no exported function for a single row. Counting only Git commits would miss the transfer. Counting a file read as execution would overstate it.

**Interpretation.** Splitting reduced the peak prompt by 23% and 37%. Time tied in A and fell by 26 seconds in B. Uncached input rose by 32% in A and fell by 4% in B. B's combined run also spent time debugging an independent check. Two pairs on a short synthetic task cannot establish a cost advantage. Splitting gives a fresh per-turn budget, an extra final answer and a chance to start over. This comparison measures that whole workflow. It does not isolate a memory algorithm or test a persistent Codex thread.

**Design implication.** Keep one reviewable goal intact while allowing a fresh model context at a decision point. Preserve evidence the scene cannot encode, such as the tested eye, threshold, nearest failure and executable check. Reuse an unchanged survey when its assumptions still hold. Verify the staged edit every time. The next comparison needs both an unchanged scene and a changed blocker, so blindly trusting the last answer can fail.

## One draft across fresh contexts

**30 December 2026 · Direct DeepSeek Flash · Hybrid.** Can the agent finish one request and preserve one proposal when it repeatedly loses its working transcript? How much does an outgoing message help when an incoming agent can already search previous work?

The [market square runner](README.md#compare-context-renewal-inside-one-draft) combines the street problem with two reference reconstructions. Move the signs to the largest passing Y, align the urn with that row, replace the tower cap and urn with editable solids, verify five views and submit one proposal. The hidden evaluator checks the row, locked geometry, all 49 layers, colour, density, support and intersections. Either circle convention described above passes. We inspect visual verification separately.

**What changes.** Each condition starts with the same project, prompt and two images. Ash preserves the user's goal, draft, rendered images, private checkout and a read-only archive of this request's tool exchanges. The archive is searchable in Bash. Incoming contexts get the original request and references again. They must check the actual draft for changes to the initial scene.

- **Reference** keeps the existing Hybrid transcript with ordinary image deduplication and no experimental reset.
- **Recovery** gets a short interruption notice and reconstructs progress from the environment.
- **Handoff** can request a fresh context early. Under pressure it gets a dedicated model call to prepare a continuation. Ordinary coding tools remain available before closure in every condition.

The artificial window targets 32k input tokens. We use the provider's previous prompt count plus an estimate of the new exchange. Around 22k Ash warns the agent. At a projected 28k it begins renewal, leaving headroom for estimation and the outgoing note. The provider still has its normal window. One shared budget per condition allows 72 model replies, 90 regular tool calls, 18 renders and 12 minutes. Handoffs cost calls. Token usage is measured, not capped cumulatively. The first three builds ran concurrently in separate projects under `out/session-study`.

**A flaw in the first handoff trial.** Ash rejected 6,107- and 4,639-character messages at calls 10 and 28 because we limited notes to 3,200 characters. Those two boundaries fell back to recovery. Three other notes reached the next context. We retained this mixed result. The revised tool asks for about 1,200 characters, passes up to 3,200 directly and links to the full archived message for longer notes. We repeated only Handoff in `out/session-note-retest`.

| Condition | Sessions | Model calls | Seconds | Peak input | Total input | Uncached input | Output | Successful renders |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Reference | 1 | 29 | 127 | 59,540 | 1,126,477 | 66,381 | 28,206 | 6 |
| Recovery | 11 | 72 | 315 | 31,632 | 1,155,393 | 211,905 | 74,096 | 1 |
| Handoff, two rejected notes | 6 | 56 | 206 | 31,151 | 945,592 | 211,640 | 51,126 | 5 |
| Handoff, revised retest | 4 | 42 | 164 | 30,227 | 747,518 | 126,846 | 36,831 | 9 |

**Outcome.** All four submitted one pending proposal with zero geometry issues, the correct layer widths and a row at 1.3 m. They all reported the worst outer pane at 258/336 and failure at 239/336 one step farther. Recovery reached the 72-call ceiling. Its proposal summary carried the findings, but it rendered just the pedestrian view. The others also rendered the front and oblique views of both objects. Render requests alone cannot establish what the model inspected visually.

**Recovery could find the evidence and still lost track of progress.** In `run-myagevel-4892`, tool calls 50–51 used Python to extract earlier image measurements and commands from the archive. Calls 55–56 staged correct cap and urn models. Three context renewals later, calls 80–81 staged both again with identical voxel hashes. The agent ran 78 Bash commands. Of these, 26 mentioned the archive and 11 mentioned the SDK guide, including directory listings. Our coding instructions themselves encourage reading the guide and Git history. Repeating those instructions on every restart may explain part of the overhead.

**The revised handoff preserved useful programs.** In `run-myagketb-3f1d`, session one saved `refpng.py` and `ray_y.mjs`. Later sessions imported the image reader and reran the sightline search. Session three staged all seven changes and wrote `verify_draft.mjs`. Session four ran the verifier against the preserved draft. Only one command mentioned the archive, to list files. The first two notes exceeded the inline allowance, and the incoming agents did not request the archived tails. The third note left rendering on the to-do list. Two front views were rendered again at different resolutions. The pedestrian call repeated an invalid combination of lens and orbit-width parameters before succeeding. All nine successful images differed.

**What the experiment establishes.** Smaller sessions can complete one request without fragmenting the player's review. In both handoff runs every note was prompted by window pressure. We observed no voluntary early boundary, so this provides evidence for model-written continuation under pressure only. The revised handoff used about half the peak input of Reference but 91% more uncached input and 31% more output. Total input alone would favour the retest because it includes cache hits. The observations are single trajectories, with a sequential retest, different cache conditions and stochastic tool choices. They cannot establish a typical cost, the causal effect of the fix or a production threshold.

## When should Ash start fresh?

**What we actually tested.** Given a completed survey, does a builder work more efficiently if a second model call first turns the measurements into a proposed solution? Must the original journal stay in the prompt? Separately, can the model predict which setup will work better? This was a controlled replay at a boundary chosen by the experiment. No builder initiated a handoff during this study.

**What was already computed.** The player wants four signs and an urn repositioned at each of two arcades. Earlier settings have been superseded. The [fixture generator](src/eval/quays.ts) cast rays in the voxel scene and wrote the results into a synthetic field journal before any model calls. Neither building the fixture nor measuring the windows was charged to any strategy. There was no preceding agent conversation to summarize.

**What remained to solve.** Find the signed amendment for exactly `Quay 17 / B`, choose the largest surveyed Y at which every pane clears at least 252 of 336 rays and apply each signed urn offset. For example, the west table gives 260, 336, 336 and 260 clear rays at 1.1 m. At 1.2 m the worst count drops to 239. The agent can select 1.1 m and add 0.3 m for the urn without tracing a single ray. It still has to place ten objects, validate the scene, render both views and submit one proposal.

**Twelve matched cases.** We varied three things independently while keeping the correct draft fixed.

- A synthetic field journal of 9 or 39 surveys, about 7,900 or 32,700 tokens including the question.
- Neighbours with distinct names or near matches like Quay 17 / B1. Several records swap the two sets of site measurements.
- The target amendment around 10%, 50% or 90% through the records. The request always comes last.

### What each model call saw

1. **Vote once before construction.** A standalone DeepSeek Flash call saw the entire journal, the archive location, the player request and a statement that it had a 1M window with no memory pressure. It chose between keeping the journal and paying for a note to start fresh. We alternated option order and asked for a short reason. The experiment ran both paths regardless of the choice, so each vote can be scored against its alternative.
2. **Solve the survey separately.** A new call saw the same source material, with no vote, tools, draft or answer key. The instruction began “Prepare a concise working note for the agent implementing this request. Preserve the relevant decisions, numbers, evidence and checks.” It targeted 200 words. All twelve notes supplied the selected rows, worst counts and urn positions. The writer had done the selection and arithmetic. Calling this just a summary obscures the work it did.
3. **Start independent Hybrid builds.** Each builder got the same initial world, request, arcade X coordinates and a searchable copy of the complete journal at `/scene/history/000.json`. Hybrid offered Ash scene tools and a private Bash workspace. Just before the first builder call, the runner prepended the blocks below to the first user message, ahead of the common archive hint and scene request. The blocks stayed in that build's conversation. No later note was inserted.

| Strategy | Extra text in the builder's first message, in order | What the comparison tests |
|---|---|---|
| Full | Entire field journal | Builder selects and applies the measurements itself |
| Full + note | Entire journal, then the writer's note | Does a separate solution pass help while retaining every record? |
| Fresh + note | The exact same note alone | What changes if we remove the journal after solving it? |
| Archive only | None | Can the builder recover the solution from the file alone? |

“Full” refers to the survey text. “Fresh” means that text is absent from the prompt. The archive is the same read-only file in **every** condition. We rotated the original three builds. We added Archive only later after observing repeated file access. Only Full and Fresh + note were options on the ballot. The vote rows below reuse the selected builds and add the cost of the vote. Each fixed strategy pays for its own note when applicable. [Runner and exact prompts](src/eval/choice.ts) · [Reproduction commands](README.md#compare-a-discretionary-handoff-with-keeping-the-survey)

**Example note content, condensed from the long survey with similar names and an early correction.** The writer identified the signed amendment, rejected the provisional settings, recorded the following decisions and requested support validation, both renders and one proposal. Expand a case in the generated report to read the actual note.

| Arcade | World eye, metres | Selected sign Y | Worst clear | Next Y and worst clear | Urn Y |
|---|---|---:|---:|---|---:|
| West | [−10, 5, 1.6] | 1.1 | 260 | 1.2 fails at 239 | 1.1 + 0.3 = 1.4 |
| East | [10, 7, 1.6] | 1.5 | 258 | 1.6 fails at 239 | 1.5 − 0.2 = 1.3 |

### When the model could choose and what was updated

- **Quay 17 vote.** The original vote saw no usage figures beyond the window description. The exploratory second vote got a one-time estimate of about 8k or 33k tokens, from the first vote's reported prompt size rounded to the nearest thousand. It also read that context is resent, cached prefixes are possible and writing a note or retrieving evidence costs work. It saw no build outcomes. There was no live context meter or quota-based trigger here.
- **Quay 17 build.** Before each reply Ash appended a temporary text hint to the latest message, initially `Global budget remaining: 22 replies, 30 tools.` After one reply requesting three ordinary tools the next hint would say 21 and 27. The current reply counts in the displayed allowance. Tool attempts count even on error. One final submission attempt can be reserved. The six-minute and six-render limits were enforced separately. The generic tool description still advertised 12 renders, a discrepancy in the trial. No render-budget error occurred. The vote and writer had separate calls outside the builder's allowances. Builders had no handoff tool.
- **Earlier [market square study](#one-draft-across-fresh-contexts).** Only its Handoff condition offered a handoff tool during normal work. From the second model call Ash estimated projected input using the previous prompt token count plus the serialized new exchange in bytes divided by 2.6, substituting 3,000 spaces per image payload. A temporary hint showed the projection against 32k. At 22k it warned, at 28k it normally offered only the handoff tool. The next context received the original request and the continuation message, with the same draft, files and remaining budgets. All recorded handoffs there followed pressure. [Window logic](src/agent/session-window.ts) · [Reply and tool counters](src/agent/harness.ts)

### What the note cost

The 12 writer calls were independent of implementation. These are separate stages, before adding the writer to either build that used its note.

| Stage across 12 cases | Calls | Input | Uncached input | Output | Seconds |
|---|---:|---:|---:|---:|---:|
| Full build, solving and implementing together | 127 | 4,632,663 | 360,919 | 117,847 | 508 |
| Writer alone | 12 | 243,528 | 3,144 | 14,850 | 60 |
| Full + note, implementation only | 101 | 3,547,861 | 231,253 | 68,684 | 313 |
| Fresh + note, implementation only | 130 | 2,118,196 | 204,340 | 68,767 | 319 |

**The break-even question.** With the journal retained, the builds used 49,163 fewer output tokens. After spending 14,850 on the writer, the observed difference was 34,313. This measures the whole workflow. Full mixed calculation with tool selection, debugging and verification, so we cannot price its calculation alone. The Full builders made 97 Bash calls versus 60 with the note. All still consulted the archive. We cannot tell how much of the difference came from the solved numbers, the checklist, the separate focused call or run variation.

**A cheaper source of results.** In an offline check, a small script selected the exact site heading, filtered rows by minimum clear count, chose the largest passing Y and added the signed offset. It reproduced all 24 row and urn pairs from the saved tables without a model call. This depends on the known table format and selection rule. It says nothing about extracting measurements from an unfamiliar photograph. In a real survey the lowest extra cost may come from saving the result when the original measuring program runs, with its source, coordinate frame and revision. Reuse pays when saving, retrieving and validating it costs less than repeating the work or correcting an error. For a cheap one-off calculation, rerun the program.

### Results and limitations

**Results, 30 December 2026.** Exact means an exact world snapshot match after sorting instances and a clean independent scene check. Checked additionally requires support validation and both specified eye positions after the last edit, plus both worst counts in the proposal summary. That proxy does not establish that the agent understood the renders or correctly attributed each count. Seconds sum elapsed durations across concurrent jobs. Each row includes any required note and decision calls. The two policy rows select from the same 36 original builds. Across all four conditions and both sets of votes we recorded 557 model calls, 14,549,267 input tokens (1,298,963 uncached) and 399,509 output tokens, counting each shared note once.

| Strategy | Journal omitted | Exact / 12 | Checked / 12 | Model calls | Total input | Uncached input | Output | Seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Full journal | 0 | 12 | 11 | 127 | 4,632,663 | 360,919 | 117,847 | 508 |
| Full + note | 0 | 12 | 12 | 113 | 3,791,389 | 234,397 | 83,534 | 373 |
| Fresh + note | 12 | 12 | 11 | 142 | 2,361,724 | 207,484 | 83,617 | 379 |
| Archive only | 12 | 11 | 10 | 163 | 3,518,823 | 301,927 | 124,676 | 574 |
| As chosen | 0 | 12 | 11 | 139 | 4,876,419 | 556,163 | 119,332 | 525 |
| One-time cost estimate | 2 | 12 | 10 | 145 | 4,697,211 | 361,851 | 123,955 | 548 |

**No observed advantage to delegation of this decision.** All twelve initial votes kept the journal. Several cited the extra call to write a note. With cost information, one short and one long case switched. One switch lost the correct camera pair. A dedicated vote increased work. Asking at a fixed point with ample context may itself bias the model toward keeping history.

**A separate solution pass used less output in this sample.** Full + note used 29% less output than Full, including note generation. It used less output in eight pairs and finished faster in nine. Almost all the aggregate output difference came from long surveys (69,674 → 36,565), including one 24,002-token Full trajectory. Dropping the journal after writing that same note cut total input another 38%, with nearly identical output and 29 more calls. Peak individual input including preparation fell from 56,678 to 32,744. A fresh start saves space. The note already did substantial reasoning.

**Cache caveat.** Votes preceded note writing. Only 3,144 of the 243,528 note input tokens missed the cache. With a completely cold prefix the two fixed note strategies would each add 240,384 uncached tokens, erasing their observed uncached advantage if everything else held constant. Even the second vote had warmer input than the first. These figures describe observed usage and cannot establish savings on the bill.

**What went wrong.** All 48 builds issued a successful shell command naming the archive file, including the 12 with the whole journal and note in context. The prompt explicitly told them where to search. In the long, similar, middle Archive only case (`run-myahid88-23a3`), Ash printed the journal through a 24,000-byte output cap. The target began at byte offset 38,715. The next extraction explicitly requested B1. The proposal named B1, swapped both placements and passed scene validation. The archive contained the right evidence. Its presence alone could not guarantee correct selection. We cannot infer a model attention failure from text that was clipped before delivery.

Three otherwise exact drafts missed both eye positions by 35 cm, half the arcade depth. Only X was relative in the survey. One note introduced “Y measured from façade centre” and the fresh build used that offset. The full build with the same note used the intended eyes. Preserve world coordinates explicitly when handing off a camera.

**Limits and decision.** One sample per cell, one layout, a synthetic journal and an explicit retrieval path. No geometry miss in any full-history condition, including both middle placements at both lengths. The archive error is consistent with confusion between episodes. This study cannot isolate a lost-in-the-middle effect. Keep normal context generous. Try a short, source-linked record of completed measurements at a natural transition, with a precise site ID and coordinate frame. Preserve access to the full survey. Hold off on adding a recurring decision call to Studio.
