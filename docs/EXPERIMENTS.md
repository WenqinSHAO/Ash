# Reproducing the Ash experiments

Use this page for commands. The [retrospective](../RETROSPECTIVE.md) explains what each comparison can establish. **Reading the saved HTML reports is free and offline.** Open the files from `docs/experiments/2026-12-30/` in a browser. The reports contain synthetic examples. Repeating a live experiment uses provider credits and may give a different result.

| Question | Saved evidence | Instructions |
|---|---|---|
| Can the same model use a programming environment effectively? | [Bell profiles](experiments/2026-12-30/bell.html) · [SDK-first](experiments/2026-12-30/sdk.html) | [Native, Workspace and SDK-first](#compare-the-coding-workspace) |
| Can Ash transfer a method to another shape? | [Street and urn](experiments/2026-12-30/review.html) · [Sightlines and circles](experiments/2026-12-30/decisions.html) | [Workspace and Hybrid](#test-placement-previews-and-reuse-of-saved-code) |
| Can a later request recover a measurement? | [Street history](experiments/2026-12-30/history.html) | [Together or split](#compare-survey-and-edit-together-or-in-separate-requests) |
| What survives a forced restart? | [Market square](experiments/2026-12-30/pressure.html) | [Recovery and handoff](#compare-recovery-and-prepared-handoffs-under-context-pressure) |
| When would the agent restart? What did the note save? | [Quay 17](experiments/2026-12-30/quay.html) | [Journal and note](#compare-a-solved-survey-with-and-without-the-original-journal) |
| Which instructions and photo clues should persist? | [Message replay](experiments/2026-12-30/intent.html) | [Observer and parser](#replay-player-instructions-and-reference-notes) |

## Before running a comparison

- Run from the repository root with Node 24+ after `npm install`. For coding runs check the [Linux workspace requirements](../CORE_CONTRACT.md#use-hybrid-in-studio). For direct DeepSeek examples set `export DEEPSEEK_API_KEY="$DS_API_KEY"` once if your key is stored under that name. Omit the inline assignment if you already use `DEEPSEEK_API_KEY`.
- Use a new directory under `out/` for each repeat. Keep the same `ASH_TRIAL_ROOT` across stages of a repeat, including reporting. Use only synthetic trial projects. Keep the player’s projects separate.
- Record the commit, model, route, interface, camera and interventions. A **route** chooses who runs the conversation. An **interface** chooses the tools and libraries. Trial Hybrid uses the Extended SDK and controlled study budgets. The current [Studio policy](../CORE_CONTRACT.md#which-memory-to-use) adds project indexes and different renewal rules. Repeating on current code tests that version.
- Inspect the final draft, protected parts and independent view first. Compare all attempts including failures and note generation. Keep peak input, total usage, cache misses and wall time separate. A missing usage reading is unknown. A single run illustrates behaviour and cannot establish average savings.

## Compare the coding workspace

The [bell comparison](../RETROSPECTIVE.md#keep-the-model-and-the-conversation-loop-separate) tests the effects of adding a coding workspace and changing the conversation loop. An arm is a separate set of projects with identical starter assets and prompts. Each arm can use DeepSeek directly (`deepseek`), DeepSeek through Codex (`codex-deepseek`) or Codex with its configured OpenAI model (`codex`, the default unless `ASH_BACKEND` is set).

| Arm | How the agent works | Local Studio |
|---|---|---|
| `baseline` | Native · standard Ash tools and bounded scripting | [4411](http://127.0.0.1:4411) |
| `workspace` | Workspace · selected native tools and the [Core SDK](../src/agent/sdk/README.md) | [4412](http://127.0.0.1:4412) |
| `sdk` | SDK-first · minimal native tools and the [Extended SDK](../src/agent/scene-sdk.md). Placements require a JSON file. | [4413](http://127.0.0.1:4413) |

Use the same fresh trial root and provider in separate terminals. Wait for the first Studio to start before launching the second. The first launch prepares all nine projects. To prepare them offline first, run `ASH_TRIAL_ROOT=out/sdk-repeat-a npm run trials -- prepare` once. Existing two-arm roots remain readable.

```sh
ASH_TRIAL_ROOT=out/sdk-repeat-a npm run trials -- workspace tea deepseek
ASH_TRIAL_ROOT=out/sdk-repeat-a npm run trials -- sdk tea deepseek
```

1. In both Scene composers choose **1 · Load prompt + ref**. Send when ready. Each real turn consumes provider usage. Keep camera, backend and guidance matched.
2. Review the two drafts. If usable, accept all on each side and send **2 · Follow-up**. Record any intervention. A partial acceptance or custom correction changes the starting conditions.
3. Switch projects to compare **Bell tower** (profile from one image, then stretch) and **Arcade** (window sightlines). Repeat with another unused root. The optional Native trial (`baseline`) uses the same launch syntax.
4. Use `ASH_TRIAL_ROOT=out/sdk-repeat-a npm run trials -- report` and `ASH_TRIAL_ROOT=out/sdk-repeat-a npm run trials -- visual`. The latter writes `dome-comparison.html`. Inspect the actual commands and results in each project's `runs/` to judge reuse. A Git commit saves code independently of review, rejection and undo. Only accepting a proposal changes the scene.

The report scores exact pixel matches where either the draft or the target changed from the previous ideal. One angle is held out. For dome edits, `idealWidthVox` measures average absolute width error against the hidden target in 10 cm voxels. `widthErrorVox` compares the follow-up with the accepted profile stretched to 25 layers, interpolating with aligned endpoints. `capIoUPct` measures local occupied voxel intersection over union on matching grids. It ignores pose and colour. Check those in the renders.

`npm run trials -- profile` measures first-request instructions and schemas offline for each adapter. `withGuide` adds one read of the corresponding workspace guide. These byte counts exclude user context, images and subsequent exchanges. Compare wall time, errors, model calls and provider-reported cached input, uncached input and output in the live report. Total tokens include repeated context.

## Test placement previews and reuse of saved code

The [earlier SDK-first comparison](../RETROSPECTIVE.md#give-the-model-a-programming-environment-and-keep-direct-actions) suggested two questions. Does local simulation help when the agent keeps its native tools? Do saved files help it measure a different shape? These trials use **DeepSeek direct** and the existing Linux workspace requirements above. Run one turn at a time. Both launchers use one terminal for two local Studios. Only sending a prompt uses provider credits.

### 1. Compare interfaces and build the shared example

Use a shell with `DEEPSEEK_API_KEY` set. Choose a fresh root for this pair of Studios and keep it for transfer and reporting.

```sh
export ASH_TRIAL_ROOT=out/hybrid-repeat-a
npm run trials -- study
```

Open [Workspace](http://127.0.0.1:4414) and [Hybrid](http://127.0.0.1:4415). The Scene composer offers the current prompt with the correct attachments. Click once to load, then send. Keep the provider, camera and wording unchanged. Review each proposal and accept all if usable. No manual notes or corrections during the comparison.

| Turn | Where | Scene button |
|---|---|---|
| 1 | Workspace · Street | Load prompt + ref |
| 2 | Hybrid · Street | Load prompt + ref |
| 3 | Hybrid · Street | Follow-up |
| 4 | Workspace · Street | Follow-up |
| 5 | In Hybrid, open Projects → Shapes | Load prompt + ref |

The second street request checks visibility at eye level. Hybrid has the same native tools as Workspace and adds the Extended SDK’s placement previews and checked file export. Optional control for routine placement, adding four requests, is **Tea table** in both Studios. Do it before turn 5. After accepting the Shapes cap, stop the servers with **Ctrl+C**.

### 2. Compare retained and fresh files

```sh
npm run trials -- transfer
```

The launcher adds the urn reference, copies the actual accepted Shapes project without the coding checkout, then opens both projects in Hybrid mode. It preserves the same scene, object scripts, references and conversation. The only intended difference is access to the agent's previous files and Git history. Use the same **2 · Load prompt + ref** button in each.

| Turn | Where |
|---|---|
| 6 | [Fresh files](http://127.0.0.1:4416) · Shapes |
| 7 | [Retained files](http://127.0.0.1:4417) · Shapes |

Stop the servers with **Ctrl+C**. To get scores, commands, usage and the local side-by-side `$ASH_TRIAL_ROOT/review.html`, run

```sh
npm run trials -- results
```

If a proposal is unusable, leave it for inspection and skip its dependent follow-up. The Shapes fork needs one fully accepted cap. Other projects can continue independently. Report any retries or interventions. Results include unsuccessful attempts and exclude copied history. Relaunching preserves existing runs. For an independent repeat set `ASH_TRIAL_ROOT` to an unused directory for all commands and reverse the order within each pair.

## Compare survey and edit together or in separate requests

The [survey retrieval comparison](../RETROSPECTIVE.md#make-evidence-retrievable-and-identifiable) tests whether Ash can recover an earlier decision when chat is absent from the prompt. The automated comparison runs **Hybrid with direct DeepSeek Flash**. It uses the Linux coding workspace described above and sends only synthetic street tasks and their tool context to the official DeepSeek API. Each invocation of `turns` starts up to three paid agent turns, each of which can make many model calls. `turn-results` is offline.

```sh
# With DS_API_KEY available in your shell, use a fresh directory per repeat.
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/turns-a npm run trials -- turns
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/turns-b npm run trials -- turns --reverse
ASH_TRIAL_ROOT=out/turns-a npm run trials -- turn-results
ASH_TRIAL_ROOT=out/turns-b npm run trials -- turn-results
```

The runner creates identical initial scenes, leaves proposals pending and refuses to reuse a directory. The combined task asks for a survey and an edit together. The split task stops after the survey, then asks Ash to apply the result in a new turn without supplying the answer. Reversing swaps which condition runs first. No user actions or app servers are needed. The default root is `out/turn-study`. After interruption use `turn-results` on that root to inspect completed turns.

Check the final row and geometry issues first. Compare the **sum** of both split turns with the combined task. Peak prompt tokens measure the largest single model input. Cumulative uncached input counts cache misses across all calls. A smaller peak can coexist with more overall work. Check `runs/` for the actual calculations, history lookups and evidence behind the answer.

## Compare recovery and prepared handoffs under context pressure

The [market square study](../RETROSPECTIVE.md#prepare-a-continuation-when-a-restart-is-unavoidable) uses the Linux coding workspace above. It runs **three paid DeepSeek Flash builds concurrently**, on identical synthetic projects. Use a new directory each time. If you already export `DEEPSEEK_API_KEY`, omit the inline assignment.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/plaza-a npm run sessions -- run
# Offline, after all three runs have finished
ASH_TRIAL_ROOT=out/plaza-a npm run sessions -- review
```

Open `review.html` in the chosen directory. Compare the drafts at matched cameras, inspect the prompt size at each model call and expand the handoff notes. Each condition writes a JSON summary and a project with the original run log. No proposals are accepted. The default root is `out/session-study`. To repeat only the handoff condition, use `sessions -- handoff` with a fresh root and the same key assignment. To include it as a fourth column, pass that directory after `sessions -- review` with the original root selected.

The reference keeps its working transcript. Recovery starts fresh under context pressure. Handoff also lets the agent choose a boundary and pass a note. All three keep the same request, private draft, checkout, references and access to earlier tool exchanges within their own run. These experimental settings apply only to this command. The artificial 32k window uses provider-reported input plus an estimate for new tool exchanges. The limit is approximate. No automatic retries spend credits after failure.

## Compare a solved survey with and without the original journal

The [Quay 17 study](../RETROSPECTIVE.md#can-the-model-choose-a-useful-restart) uses direct DeepSeek Flash and the same Linux Hybrid workspace. Use an unused directory for `run`. It makes 12 decisions, writes 12 independent notes and runs 36 paid builds, with up to six requests in flight. Two optional follow-ups reuse the directory. All tasks use synthetic data. Studio settings and player projects stay unchanged.

```sh
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/quays-a npm run choice -- run
# Optional paid follow-ups, once each
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/quays-a npm run choice -- meter
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/quays-a npm run choice -- archive
# Offline
ASH_TRIAL_ROOT=out/quays-a npm run choice -- review
```

`meter` adds 12 decisions with cost information. `archive` adds 12 builds with just the goal and access to the survey. Open `review.html` in the output directory for matched results, decisions and notes. `metrics.json` includes breakdowns by journal length, site names and correction position. Review the saved runs for errors before interpreting the totals. The default directory is `out/choice-study`.

## Replay player instructions and reference notes

The [intent study](../RETROSPECTIVE.md#what-should-ash-remember-from-a-player-message) is separate from Studio. `node tests/intent-bench.mjs` reads local apartment and Saint-Louis records offline when available. The commands below use synthetic examples only. Use a fresh directory for `run` (56 paid DeepSeek Flash calls, up to four concurrent). `report` regenerates `review.html` and `report.json` offline.

```bash
DEEPSEEK_API_KEY="$DS_API_KEY" ASH_TRIAL_ROOT=out/intent-a npm run intent -- run
ASH_TRIAL_ROOT=out/intent-a npm run intent -- report
```

## Image retention and preview recovery

[Read the comparison](../RETROSPECTIVE.md#how-often-should-ash-drop-images). The offline synthetic fixture shows frame traffic and eviction counts. Live mode sends 56 paid DeepSeek Flash requests with synthetic images only. Check that each row reports all 14 calls. Sum the two rows per policy for input and correctness and take the maximum prompt size.

```sh
node tests/image-window-bench.mjs
DEEPSEEK_API_KEY="$DS_API_KEY" node tests/image-window-bench.mjs --live
```

The following offline audit reads local run records, selecting direct Hybrid Flash proposals with complete usage by start time. It counts calls immediately following a successful submission and tries failed preview paths in the current coding directories using the Linux read-only sandbox. It never reruns saved commands. Supply the actual project paths on this machine. A later checkout can have different files, and the offline importer has no active Studio render directory.

```sh
ASH_AFTER=2026-12-31T00:00:00Z ASH_BEFORE=2027-01-01T09:30:00Z \
  node tests/preview-replay.mjs projects/saint-louis projects/louvre-square
```

## Live sketch commentary

`DEEPSEEK_API_KEY="$DS_API_KEY" node tests/live-progress-bench.mjs --live` runs two paid direct Flash builds in separate disposable Hybrid projects. Each allows up to 24 replies and two minutes. Both start with a box roof on the same tower, use the same request and ask for front and side checks. One orange sketch traces the whole front silhouette. The other stops at the crown. Neither specifies the depth. The runner prints public updates alongside the corresponding tool and the final answer, then removes the projects.

Check whether Ash names the mismatch before editing, identifies an inference about the missing side or depth, and distinguishes intended checks from observed results. Check for repetitive captions and unsupported claims as well. A saved proposal alone establishes none of these. This checks adoption and phrasing on two examples, without a control for modelling quality.

**1 January 2027.** Three iterations of the prompt, one attempt per sketch each. All six builds produced proposals and used structured updates. Each cell below gives the number of comments and the model call when the first one appeared.

| Prompt | Full outline | Left half only |
|---|---|---|
| Optional public update | 3, call 5 of 20 | 1, call 12 of 17 |
| Ask for interpretation before edits and caption the view | 3, call 6 of 14 | 6, call 12 of 16 |
| Also remind beside the sketch | 3, call 6 of 7 | 2, call 12 of 16 |

The first half-outline build disclosed its symmetry assumption only in the final answer. The next two mentioned it during the build, once before staging the object and once at staging. Both had already spent eleven model calls. One complete-outline build reported that its first pass was too narrow. These are model reports. The experiment did not independently verify them or establish a causal effect of the wording.

Several angles in one batch sometimes produced three comments between browser polls. We subsequently asked for one shared check on the last preview. That wording still needs a live comparison. The card keeps the latest hint until replaced, with earlier comments in Activity. Check how early the player can actually intervene on longer builds.

## Visual review study

The [design question](../ROADMAP.md#show-the-player-what-ash-checked) is whether a player can communicate a precise correction in everyday words when Ash and the player share the same picture. This is a private, offline prototype. No model calls, writes to the project or decisions about a proposal. Drawings and text last until reload. The file embeds project images and identifiers. Keep it local.

Run `node tests/visual-review-study.mjs PROJECT STUDY.json` on Linux with the coding sandbox available. Open `out/visual-review/RUN_ID.html`. Use a trusted project with the original revision, object versions and renders. Choose one to nine topics. Each needs a successful authored perspective draft render, the one-based tool index in the saved run, a change ID, a reference ID and an existing crop file in the project's coding checkout. Replace the illustrative fields below with your own. The author supplies the finding and question after viewing the evidence.

```json
{
  "title": "Arcade",
  "run": "run-example",
  "views": [{
    "title": "West opening", "tool": 12, "change": "c1",
    "ref": "ref-0001", "crop": "west-opening.png",
    "finding": "The top is flatter, but the left side still leans in.",
    "question": "Should the sides be vertical?",
    "example": "Straighten the left side. Keep the height."
  }]
}
```

The [generator](../tests/visual-review-study.mjs) reconstructs the original proposal even if later accepted or rejected. It rejects a missing snapshot, a pixel mismatch with the saved full draft or an invisible edit. This verifies reproducibility, not whether the model actually saw the image. The photo crop comes from the current checkout and its association is supplied by the author. Photo and scene can have different lenses and angles.

**Before** shows the accepted revision. **This edit** applies just the linked operations in the selected review group to that revision. **All edits** shows the complete submission. The brackets bound the pixels that changed for the isolated edit. **Close-up** aims a narrower lens from the same eye. It is a new render. The original framing is always available. Draw on either side or type alone. Expand **What would Ash receive?** to see how the text and strokes retain their original views.

In the Saint-Louis step 7 study, the tower crown and belfry share an inspected view but need distinct corrections. The north pediment needs a close-up and a distance check. The east entrance tests whether the player can flag the wall behind a triangular roof without silently authorising changes to neighbouring objects. Compare the long report and the illustrated version by asking which part needs correction, what should remain fixed, and whether a second person can identify the intended edit from the feedback alone.

## Pixel illustration study

**Question.** How much of a distinctive picture can come from the finished image, how much needs scene depth, and what extra value does direct access to cells provide? This is an offline CPU study. It leaves Studio, proposal previews, agent renders and the saved scene unchanged.

Run from the checkout with your projects directory and a separate output directory. The [live treatment](#illustrated-in-studio) follows the final contour study.

```bash
npm run study:render -- "$HOME/ash/projects" "$HOME/ash/out/illustration"
```

Open `index.html` in the output directory. The page embeds every image and works offline. Choose a shot and use keys **1–4**. **Compare** reveals a draggable divider. **Difference** shows where pixels differ between the left choice and the selected treatment. Even a small colour change counts. **Play** moves both views together at eight saved frames per second. Open **Measurements & method** for the selected shot. **Save PNG** exports the selected frame at its native resolution.

The [shot list](../tests/illustration-shots.json) is a local recipe for five views across three existing projects. For other scenes, pass your own JSON file as a third argument. This example uses a camera five metres south of a subject at the origin.

```json
[{"project":"myworld","title":"Window","eye":[0,5,1.6],"target":[0,0,1.2],"fov":48,"travel":0.5,"hour":16,"question":"Does the sill stay clear?"}]
```

Use a metric scene. Eye and target are in metres, FOV is vertical in degrees, and travel is the total lateral distance in metres. The heading stays fixed as the camera slides sideways. Set an optional revision, or use the latest. An explicit lighting object takes precedence over hour, then saved scene lighting and finally daylight. An optional probe names a placement whose boundary contrast matters. Keep the output directory separate from the project. Its four generated files are replaced on each run.

The [runner](../tests/illustration-study.mjs) records the chosen snapshots and lighting in `shots.json`. Use that file as the third argument to repeat the run against the same projects. A changed snapshot ID stops the repeat. Save the original `metrics.json` before rerunning. Part annotations are separate from geometry revisions and may have changed. The middle frames form `contact.png`. These local files can contain private scenes and placement IDs.

| Column | Available inputs | What to compare |
|---|---|---|
| A · Original | Existing lighting and single-sample raycast at 448 × 280 | Starting image and warm render time |
| B · Palette | Finished pixels alone | Stepped colour ramps and broad shadow shapes |
| C · Depth | B plus distance, face direction, placement boundaries and projected cell scale | Selective contours, quieter distant detail and aerial perspective |
| D · Voxel | C plus local cell positions, nearby occupancy and named parts | Anchored marks, shade in recesses and accents along selected part boundaries |

Each of the 13 poses per shot uses the same scene, lighting, lens, resolution and nearest-neighbour display. The runner asserts byte equality of the control and the render collecting [surface data](../src/core/lighting.ts) before any [treatment](../src/core/illustration.ts). It warms the renderer and alternates the order of the two renders and filter passes. Times exclude encoding, the gallery and measurement. C and D share the same capture including the cell index. C ignores that index. The extra planes take 13 bytes per pixel. Peak resident memory is cumulative for the process, including scene data, earlier shots and generated images.

**Interpretation.** Look at B against A for colour, C against B for legibility and D against C for the incremental effect of the local information. Several effects change together. C could be implemented on a surface mesh with scale metadata. D tests the convenience of data already available in Ash. A mesh could also carry attributes. This experiment cannot choose a modelling representation or prove that a player prefers an image.

### First rendering results

On 1 January 2027 the five shots were rendered twice on the local CPU. The second pass reused the world between consecutive shots of the same snapshot. The contact sheets matched byte for byte. Across all 65 warmed poses the median total times for A/B/C/D were 182/184/197/206 ms and 194/196/208/222 ms. Other work on the machine can shift timings. These figures describe a single-process experiment. Studio uses different scheduling and resolutions.

| Shot | A ms | B ms | C ms | D ms | Visible geometry pixels changed by D vs C |
|---|---:|---:|---:|---:|---:|
| Louvre courtyard | 202 | 204 | 221 | 228 | 17.97% |
| Living room | 203 | 205 | 222 | 233 | 8.65% |
| Saint-Louis dome | 156 | 158 | 180 | 180 | 10.74% |
| North entrance | 197 | 199 | 208 | 229 | 8.13% |
| North façade at a distance | 152 | 154 | 164 | 171 | 1.52% |

The table shows the second run. D spent 18–35 ms in the filter alone, B 2–3 ms. Captured surfaces used 1.56 MiB per frame. Peak process memory was 968 MiB in the second run. The gallery difference overlay counts the whole frame, including sky. The table counts only geometry hits across the track.

**What appears useful.** The palette establishes most of the colour character. C separates the dome from the town and the drying rack from the floor. Across 21,082 visible boundary comparisons on the rack, mean absolute brightness contrast rose from 37.2 in A and 39.1 in B to 65.9 in C. D measured 65.7. This measures the contrast of visible edges. It cannot count rails lost between rays. D picks out recessed stone near the entrance, but also brings back texture on the figure and wall indoors. More changed pixels can mean more clutter.

**Motion check.** Compare mean brightness for each local voxel face of the same placement visible in consecutive frames with at least four pixels in both. At the entrance, 0.01% of 60,592 matches jumped by at least 15 levels in C and 0.20% in D. Across the square the corresponding shares were 0.17% and 0.16%. Changes in projected coverage alone can affect this diagnostic. The small samples omit thin features and disappearing faces. Inspect playback as well.

**Next decision.** Try C first as the candidate for finished images. Ask which of B, C or D a player would keep in each shot, before revealing timings. Test recess shading and marks independently on selected materials. Keep geometry inspection neutral. Before attempting live rendering, profile the underlying raycast and check subpixel coverage of rails and cornices.

### Light and form

**Player feedback.** Depth helped the city. Inside, the light broke into noisy bands. A change of paint on a wall should not earn a line. The sunlit lip of a desk, a shaded corner and the steps around a dome call for different strokes.

Run from the experiment checkout. Open the new output's `index.html`. Use a separate directory to keep the first gallery available.

```bash
npm run study:render -- --relief "$HOME/ash/projects" "$HOME/ash/out/relief"
```

As before, an optional file after the output directory selects shots. The new `shots.json` records lighting, revisions and any measurement patches for repeat runs. For this comparison we reused the first study's saved light and snapshots with the new questions and wall patch. All 65 control PNGs matched the first study's Depth images byte for byte. The runner checks that changing the pigment preserves hit instance, local cell, face and depth for every pixel.

| Key | Treatment | What changes | Median total at 448 × 280 |
|---|---|---|---:|
| A | Depth | Previous study C. Reduce the lit image to stepped ramps. | 236 ms |
| B | Pigment | Blend 58% palette pigment with 42% authored colour before shading. Preserve continuous light, shadow tint and distance grading. Keep depth outlines. | 252 ms |
| C | Lit edges | Replace the previous outline rules with bright or dark strokes on depth breaks and face turns. Emphasize every qualifying crease equally at a given scale. | 255 ms |
| D | Form | Weaken strokes where the adjoining planes are short. Blend light and colour across small turns in one material. | 268 ms |

**Reading the comparison.** A to B tests a colour pipeline as a whole. It changes palette strength and grading as well as order. The palette applies to the receiving surface's base colour (albedo). Ash still estimates indoor bounce from room reflectance and lamp energy. The experiment leaves that estimate and shadow tests alone. Background pixels still use the earlier palette. C adds a byte per pixel for the strength of visible direct sun, lamp light and emission, also collected for B and D. Bright paint alone cannot turn a shadow into a highlight. D looks up to four local cells along each adjoining face. Long exposed runs favour crisp corners, including a special check for thin straight lips. This is a scale-dependent guess. A little carved step can look like part of a curve.

**The lamp.** A 120 × 75 patch of the wall starting at pixel (290, 55) showed a median of 8 distinct rounded brightness levels per frame in A and 92 in B through D. Among 231,465 horizontal and vertical neighbour pairs over 13 frames, 3,966 differed by at least 8 levels in A and none did in B through D. The runner checks placement, face direction and authored colour throughout the patch. This is a banding check on a smooth wall. It says little about textured surfaces.

**Where to look next.** Compare C and D on the dome and the figure's shoulders. The checkerboard on curved surfaces is quieter in D, though steps remain. The drying rack exposes a cost. Its mean visible boundary contrast was 65.9 / 68.9 / 56.1 / 56.6 in A–D. The apartment's matched-face brightness jumps were 0.09% / 0.00% / 0.00% / 0.07%, rounded. Smoothing between visible neighbours can move with the camera. Try keeping a dark outside silhouette on narrow objects while reserving light-catching strokes for internal creases. Compare a model-space estimate of curvature for stability at different camera distances.

These are CPU timings for the same 65 warmed poses, excluding encoding and display. Median filter times were 14 / 33 / 33 / 46 ms. The two renderers used to check geometry agreement coexist in the study process. Each treatment's total includes just its own render and filter. Playback is precomputed and gives no live frame-rate guarantee.

### Line and volume

**Question.** Can we strengthen the outline without tracing every voxel inside it? Study 03 reuses the same five camera tracks. The 65 Form controls matched study 02's D PNGs byte for byte. The [terrace](../tests/terrace.ts) adds two controls anyone can generate without saved projects. First the camera moves sideways under fixed light. Then only the sun azimuth changes. Play both and check the thin rail, the stripe painted on the cube, the column trim and the ball where it meets the ground.

```bash
npm run study:render -- --lines --stage
npm run study:render -- --lines "$HOME/ash/projects" "$HOME/ash/out/lines"
```

Open `out/lines/index.html` under the selected checkout. Use separate output paths to keep both runs. The full run includes the terrace. An optional final argument accepts a pinned shot list as above. **Ink only** exposes the strokes D2 adds to Form. For legibility even highlight strokes appear dark on paper. Use Compare and Save PNG with this view as well.

| Key | Treatment | Distinguishing choice | Median total | Rack edge contrast | Terrace brightness jumps |
|---|---|---|---:|---:|---:|
| D | Form | Study 02 control | 277 ms | 56.6 | 0.29% |
| D1 | Silhouette | Strong one or two pixel strokes on outer and overlapping boundaries | 291 ms | 79.7 | 5.05% |
| D2 | Hierarchy | Separate skyline, depth breaks, ground contact and strong folds. Taper on lit faces. | 293 ms | 78.4 | 1.19% |
| D3 | Print | D2 plus grouped daylight tones, colour gathering over small turns and contact shade | 343 ms | 76.3 | 3.12% |

**Reading the numbers.** The timings cover the 65 project frames and charge each treatment for the base render. The rack has 21,082 visible boundary comparisons. Terrace jumps use 2,434 face matches on the moving camera track. Do not mix in the rotating sun, which changes brightness intentionally. All four treatments preserved zero large steps in the lamp patch. D2 reduced jumps compared with D1 on the terrace and the apartment, but increased them slightly on the dome (0.53% to 0.58%). The plate and saved PNGs are excluded from timing.

**What to take forward.** D2 recovers most of the thin-line contrast while staying close to D1 in cost. D3 gives the ball a softer interior, with higher cost and more motion sensitivity. Its contact shade estimates how much nearby visible geometry rises above the receiving plane, up to 38 cm away. Hidden neighbours cannot contribute. The added linework uses placement and geometry. Semantic groups remain untested. D2 is the provisional baseline for distance.

### Distance, colour and motion

**Question.** How much of the city disappears at the walk camera's draw limit? Can the rendering suggest depth without erasing the skyline, and can it quiet distant movement without losing the character of the roofs?

```bash
npm run study:render -- --distance "$HOME/ash/projects" "$HOME/ash/out/distance"
```

Open `index.html` in the output directory. Start with **Long avenue**, A against B. Scrub through the gap where the cathedral should be. Then compare B and C above the square. For C against D, play the Louvre and look at the far windows. The [four tracks](../tests/distance-shots.json) use a fixed heading and lens per track. Each frame has one sample per pixel at 448 × 280. The 52 poses use the same D2 line style. Only A shares Studio's 300 m limit. Studio itself still uses its existing renderer.

| Key | Treatment | What changes | Median CPU total |
|---|---|---|---:|
| A | 300 m | D2, short rays | 268 ms |
| B | 1,600 m | D2, longer rays with the same atmospheric wash | 341 ms |
| C | Air | Replace the extra 45–255 m wash with warm nearby highlights, cooler layers and a fade into the rendered sky | 381 ms |
| D | Layers | Same colour as C. Reduce small variations within nearby depth ranges beyond 72 m. | 417 ms |

**Distance.** On each pose the runner verifies that every short-ray hit retains the same placement and cell at long range. The table counts the percentage of all pixels that hit geometry beyond each distance, averaged over 13 frames. A hit can fade into the sky. This counts geometry available to draw, independent of how visible it becomes. The prior gallery used a 500 m limit.

| Track | Beyond 300 m | Beyond 500 m | Large brightness changes C → D |
|---|---:|---:|---:|
| Over the square | 32.06% | 16.77% | 8.68% → 5.77% |
| Dome & skyline | 7.97% | 4.80% | 12.89% → 10.53% |
| Long avenue | 20.62% | 10.98% | 3.79% → 3.01% |
| Louvre wings | 9.46% | 3.95% | 7.69% → 5.87% |

**Motion.** Individual distant cells often project to less than one pixel. For each visible point beyond 140 m, project it onto the preceding frame using the known lateral camera travel. Keep the nearest pixel if its placement matches and its depth differs by at most 1.8%. Count brightness changes of at least 12 on a 0–255 scale for C and D on the same samples. The runner also checks that D preserves C within 72 m. [Measurement code](../tests/distance-study.mjs).

**Interpretation.** Grouping helps on all four short tracks, with softer windows as the tradeoff. This measure still includes changes in coverage and missed matches. It can reward excessive blur. The daylight palette is tuned for these outdoor shots. The last part of the fade reaches the sky at 1,100 m. Empty space beyond the modeled terrain stays empty. Both C and D still trace the long rays at full resolution. The study answers an art direction question. It provides no live speedup.

**Next engineering test.** Compare full rays with a lower-resolution distant pass or a cached, simplified representation of far blocks. Keep near geometry, editing and picking exact. Check the same tracks for missing landmarks, moving seams and abrupt transitions, along with median and slow-frame costs.

### Contour colour

**Player choice.** D3 Print felt more cohesive than D2 Hierarchy. D Layers was the preferred distance treatment. The next question came from tree crowns. Could their outline resemble the shaded side of the leaves, with more definition where two dark crowns meet?

```bash
npm run study:render -- --contours "$HOME/ash/projects" "$HOME/ash/out/contours"
```

Open `index.html`. Use **3× detail** on Plane trees, then **Compare** to slide between A and D. Click a detail in the unsplit image to centre the zoom there. Try In the shade next. Play Moving sun to see the response to changing light with the camera fixed. Save PNG always exports the full right image.

**Design.** The [five shots](../tests/contour-shots.json) use the same D3 stroke locations and 1,600 m draw distance in each treatment. Daylight views use D Layers with its colour grade phased in from 42 to 128 m, avoiding a second warm tint on foreground objects. The apartment retains its existing indoor lighting. The 26 control images for the terrace and apartment matched D3 in study 03 byte for byte. Timings include the shared work and selected passes, measured across 65 poses at 448 × 280.

| Key | Stroke colour | Stroke opacity | Median CPU total | Lit tree contrast | Shaded tree contrast | Rack contrast |
|---|---|---|---:|---:|---:|---:|
| A · Print | Original | Original | 368 ms | 114.1 | 86.6 | 76.3 |
| B · Pigment | Adapted | Original | 378 ms | 94.1 | 72.7 | 76.0 |
| C · Weight | Original | Adapted | 377 ms | 102.0 | 84.6 | 76.2 |
| D · Both | Adapted | Adapted | 378 ms | 88.8 | 73.4 | 76.0 |

**How it works.** The [contour pass](../src/core/contours.ts) estimates a shaded swatch from the voxel’s pigment, sky fill and local lit colour. Direct light can lift the line and reduce its opacity. The swatch is an artistic estimate. It needs no additional shadow rays. At a silhouette only one face may be visible, so the pass checks for extended planes meeting in the underlying voxel grid. It preserves crease accents and favours stronger ink at corners, on sparse rods and across similarly coloured overlapping forms. No tree or building labels are needed.

**Reading the numbers.** The contrast probes cover each entire placement, including the trunk and overlapping silhouettes. Reduced contrast is desirable for some edges only. D retained the wall gradient and most of the rack contrast. On Plane trees the share of matched faces with large brightness jumps fell from 0.76% to 0.45%. On the dome it fell from 0.86% to 0.58%. These are motion diagnostics, not preference scores. The estimates depend on local cell counts and projected scale. The live test should include a range of densities and lighting conditions.

### Illustrated in Studio

**Decision, 2 January 2027.** Choose **Light → Illustrated** for the [live treatment](../src/core/print.ts). It combines D3 Print with D Both on contours and D Layers in daylight perspective views with a visible sky. Orbit uses a fixed pixel footprint and parallel rays for contact shadows. Its depth starts at the front of the scene bounds, so it has no perspective distance fade. The player can save the look per scene or camera.

**Check the picture.** Keep a copy of the contour gallery from the previous section. Run these commands from the same checkout as the projects, passing different paths if needed. The checker reads the saved project revisions, lighting and gallery files locally.

```bash
node tests/studio-print.mjs projects out/contours
node tests/studio-print.mjs --time projects out/contours
```

All 65 Studio renderer PNGs at 448 × 280 matched the saved D images byte for byte, including the moving sun. This checks the renderer at identical camera settings. The [browser test](../tests/studio-browser.mjs) checks the controls, scene reload, switching between Diff and After, portrait capture and lighting adjustments. The [fixture tests](../tests/studio-illustrated.test.ts) cover clipping, top and low angles, transparent exports and picking beyond 300 m.

**Check the cost.** Each entry is the median time in milliseconds for **Lit / Illustrated**, including PNG encoding. The benchmark warms the face cache once per setting, then takes seven measurements, or three for full Orbit. Perspective follows the first seven positions of each track. Orbit fits the whole project at 35° elevation and rotates one degree per frame. The city rows share the same orbit route under different lighting. These measurements exclude project loading, worker messaging, HTTP and browser display.

| Shot | Moving perspective | Still perspective | Moving Orbit | Still Orbit |
|---|---:|---:|---:|---:|
| Plane trees | 46 / 66 | 203 / 329 | 92 / 67 | 278 / 459 |
| In the shade | 54 / 59 | 232 / 451 | 81 / 54 | 289 / 471 |
| Dome & skyline | 34 / 47 | 192 / 406 | 105 / 55 | 330 / 632 |
| Lamp by the window | 50 / 55 | 288 / 400 | 72 / 75 | 224 / 469 |

**Trade-off.** Both modes settle at 480 × 300 in this perspective test and 800 × 600 in Orbit. Illustrated takes longer at these resolutions. During movement the full ink treatment stays active at 160 × 100 against Lit’s 200 × 125, or 240 × 180 against 400 × 300 in Orbit. This reduces preview detail. The orbit speedup on the city comes from rendering fewer pixels. Perspective also compares different draw distances, 300 m for Lit and 1,600 m for Illustrated. Use the contour study above to isolate the cost of adapting strokes.
