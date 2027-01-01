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
