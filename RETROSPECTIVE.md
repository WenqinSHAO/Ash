# Ash’s first worlds · 25–29 December 2026

**The hardest step was often deciding which shape to change.** DeepSeek invented a way to calculate hundreds of heights before Ash offered scratch programs. Later, with hundreds of calculations at its disposal, it still needed a few strokes from the player to understand the curve of a dome. These are different problems. A good studio gives the agent precise geometry and gives the player a cheap way to say what looks wrong.

This is a fixed review of the local records through `2657f12`. [How to reproduce the counts](#reading-the-records) · [Tool inventory](#tool-inventory) · [Next experiments](ROADMAP.md)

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
