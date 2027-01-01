# What should Ash’s agent harness do?

**Evidence through 1 January 2027.** A harness is the software that decides what a model sees, runs its tools and carries work forward. For Ash the hardest part is keeping a player’s intention connected to a particular scene, reference and view while the agent experiments.

**Current choice.** For development use [Hybrid with direct DeepSeek](CORE_CONTRACT.md#use-hybrid-in-studio). The model can write and test programs, Ash controls changes and the player reviews them. Keep the conversation while it fits. Ask for a continuation as pressure rises. The default launch still uses Native. The [harness review](docs/REVIEW.md) records six failures and the regression tests for their fixes.

## Three observations behind that choice

1. **Let the agent program.** Before general calculation was available, DeepSeek [encoded 314 heights as coloured voxels](FIRST_WORLDS.md#1-deepseek-made-a-calculator-out-of-coloured-voxels). With a shell it could test thousands of sightlines in one command. On straightforward tasks the SDK-first runs took more work than Workspace. The instructions also differed.
2. **Keep the evidence and its identity.** Ash recovered a missing street measurement twice. It also chose the wrong block from a long journal and produced a perfectly valid layout for the wrong site. Scene validation alone cannot tell which site a player meant.
3. **Pay for preparation selectively.** An outgoing note helped a build that had to restart. In a separate survey study a solution note helped even with the whole journal still present. Most of the output savings came from long surveys. These experiments answer different questions.

[Decisions](#decisions-for-ash) · [Study terms](#how-to-read-the-experiments) · [Studio limits](#which-limits-actually-interrupted-construction) · [Recent build costs](#where-did-the-model-time-and-cache-misses-go) · [Reports and commands](docs/EXPERIMENTS.md) · [Next tests](ROADMAP.md)

## Decisions for Ash

### What should always be available?

| Recommendation | Strongest evidence | Still open |
|---|---|---|
| **Keep direct scene actions alongside Bash, Python, Node and Git.** Use this combination in Hybrid. | [The bell and the street](#give-the-model-a-programming-environment-and-keep-direct-actions) rewarded custom measurement. Routine placement took longer with the smaller tool menu. | Which helpers deserve a direct tool as well as a library function? |
| **Let the agent keep its programs and tests.** Preserve unfinished files between requests. | [The urn](#preserve-the-agents-own-programs-and-tests) inherited a useful test from the bell. An uncommitted survey script informed a later check. | Will Ash recognize and execute a reusable method on a new problem? |
| **Keep prior decisions searchable beyond the code checkout.** Give each observation a precise source and scope. | [The street follow-up](#make-evidence-retrievable-and-identifiable) recovered a missing answer twice. At Quay 17, a plausible answer from the wrong site passed validation. | Studio indexes chat and revision headers. How often do they prevent a stale decision after a player edit or undo? |

### What should Ash decide as work unfolds?

| Recommendation | Strongest evidence | Still open |
|---|---|---|
| **Use direct DeepSeek Flash with Ash’s own loop for controlled trials.** Keep Codex available. | [The same model through two routes](#keep-the-model-and-the-conversation-loop-separate) showed no consistent advantage to an extra harness. | The routes differed in effort and tooling. A stronger visual model is a separate choice. |
| **At a forced restart, let the outgoing agent prepare the continuation.** Preserve the draft, files and evidence. | [Market square](#prepare-a-continuation-when-a-restart-is-unavoidable) took 72 replies to recover unaided and 42 in the revised handoff run. | The uninterrupted build took 29. How often is any restart worthwhile? |
| **Keep player intent distinct from scene state.** Require confirmation for suggested instructions. Keep the separate observer experimental. | [The photo replay](#what-should-ash-remember-from-a-player-message) found 13 additional facts. The observer also promoted a one-off edit into a standing rule. | Can a later build use the correct reference without inheriting a stale instruction? |
| **Skip recurring votes on whether to start fresh.** | No early handoffs under the small window. With ample room, [12 of 12 initial votes](#can-the-model-choose-a-useful-restart) kept the journal. | Can a model recognize a useful boundary for itself during a real build? |
| **Test a focused survey subtask first.** Save measurements when they are made. | [The separate solution pass](#does-solving-the-survey-first-pay-for-itself) used 29% less output overall with the full journal still present. | Did specialization, the solved numbers or a checklist help? Would a separate specialist add anything? |

The [first worlds](FIRST_WORLDS.md) show how people and agents actually worked. The synthetic comparisons below change selected conditions. Offline replays check calculations against saved outputs. Most live conditions have only one trajectory. Treat results as evidence for a design choice, with uncertainty about how often it will help.

## How to read the experiments

The player has a **goal** and reviews a **proposal**. Ash may need many model replies, tool calls and even several working contexts to get there. A **turn** in these logs is one invocation of Ash’s agent loop. A new turn may start with a new budget. A **context renewal** within a turn replaces the messages sent to the model while the same draft and remaining budget continue. A **handoff** adds an outgoing message to that renewal.

**What “history” means depends on the test.** On the street, Ash could search earlier player messages and answers. In Market square it could reopen its own tool exchanges within one request. At Quay 17 we supplied a synthetic journal of measurements to every builder as a searchable file. Only some builders also received the journal in their initial prompt. None of those tests directly measured the newer Studio revision index.

**Reading costs.** Peak input measures the size of the largest prompt. Total input sums all prompts, including cached prefixes. Uncached input and generated output contribute differently to the bill. A smaller peak can coexist with more total work. A draft can pass geometry checks and still be difficult for the player to judge.

A **native tool** is a named action the model asks Ash to perform. An **SDK function** is an ordinary JavaScript import used inside a Node program. Workspace, SDK-first and Hybrid all offer Bash, Python, Node, Git and the Core SDK. The historical identifier `sdk` means **SDK-first**, the trial with the smallest native menu.

| Scene interface | Native tools | Programmatic access | Question |
|---|---|---|---|
| **Native** (`baseline`) | Standard Ash actions, including `measure`, `probe` and `edit_scene` | Voxel DSL and bounded `calculate` scripts, no shell | How far do specialized tools take us? |
| **Workspace** (`workspace`) | Selected Ash actions plus coding tools | Core SDK at `/ash/sdk/index.mjs` | Can the agent write its own measurement method? |
| **SDK-first** (`sdk`) | Minimal coding, image, plan and review tools. File-only placements. | Extended SDK at `/scene/ash.mjs` | What happens when we move more work into programs? |
| **Hybrid** (`hybrid`) | Same menu as Workspace. Inline or file placements. | Same Extended SDK as SDK-first | Can we keep direct actions and use programmable placement previews? |

The Extended SDK re-exports Core and adds `previewEdits` and `writeEdits`. In Hybrid the model can run a program that calls `probe` thousands of times. It must call the native `edit_scene` tool separately to stage a placement. A local preview, a Git commit, a staged draft and an accepted scene are distinct. [Full tool catalogue and example](CORE_CONTRACT.md#hybrid-tools-and-sdk-functions).

**Conversation routes.** With direct DeepSeek, Ash sends each request, runs the tools and returns results to the model. With DeepSeek through Codex, a Codex app-server thread manages the conversation within the request and invokes the tools supplied by Ash. Both leave the scene, locks and review with Ash. “Codex” can also mean using an OpenAI model through that thread. The latter changes two variables at once.

<details>
<summary>Task glossary, scoring and what survives a turn</summary>

Each new turn starts from the relevant scene snapshot and selected evidence. Ash can include a brief, plan progress, proposal targets, references and marks. In an ordinary untargeted follow-up it includes up to two recent messages, clipped to 400 characters each. Targeted requests, attached images and plan steps can suppress this excerpt. More history is queryable where the tool is available. The coding checkout survives. Shell state, the full working transcript and the ephemeral Codex thread do not automatically carry over. A new turn therefore trades working context for a fresh start.

**Tasks and scoring**

The image trials start with editable voxel assets and a front or top reference generated from a hidden target. The turn experiment starts from an already aligned street without a reference. The **tea** task places four cups on a table, then rotates the table and changes the spacing. **Arcade** moves four signs between window bays and reverses the arrangement. **Dome** reconstructs a stepped bell silhouette, then stretches the accepted object. **Street** adds a pedestrian visibility constraint to the arcade. **Shapes** asks whether the agent can transfer what it learned on the bell to a different object, a garden urn.

For each proposal the evaluator reconstructs the draft and compares the pixels affected by the requested change or by the agent, from the reference angle and a second angle the agent was never shown as a target. Higher percentages mean more exact matches. Identity, support, layer widths and sightlines check constraints that an image can miss. Acceptance records a review decision. It does not certify geometric accuracy.

</details>

## Give the model a programming environment and keep direct actions

**Why we tried it.** In Saint-Louis, before Ash offered scratch calculations, DeepSeek encoded 314 heights as rows of coloured voxels so it could read the numbers back. [Every value survived](FIRST_WORLDS.md#1-deepseek-made-a-calculator-out-of-coloured-voxels). JavaScript could express the computation. The object builder only accepted a voxel model as its result. That distinction matters when deciding what to expose.

**Test 1 · What does a coding workspace buy?** We held the model family fixed, crossed Native and Workspace with two conversation routes and asked for the same tea arrangement and bell reconstruction, each followed by a revision. The tea tasks were exact everywhere. Direct DeepSeek with a workspace measured 86 image rows in Python, recovered all 20 bell diameters and tested three circle rules. The Native build missed the target widths by 2.8 voxels on average. Workspace also took 108 seconds for the tea requests versus 61 with Native.

[Compare the four bell profiles and their revisions](docs/experiments/2026-12-30/bell.html) · [Route results and controls](#keep-the-model-and-the-conversation-loop-separate)

**Test 2 · Could library functions replace more tools?** We gave direct DeepSeek the same six requests with Workspace and SDK-first. SDK-first reduced the first exchange and guide by 63%. It took 132 model calls versus 74 across the work. Both produced identical cup and sign arrangements. The SDK-first agent spent time searching the source for placement conventions and debugging camera units.

The extra work sometimes revealed a better question. The SDK-first agent wrote a single command that ran 53,792 probes. Four rays through the pane centres looked fine. From a pedestrian’s eye only 30.8% of each outer pane was actually clear. That observation became the next experiment’s success criterion.

[Move the pedestrian camera and compare the SDK-first results](docs/experiments/2026-12-30/sdk.html) · [Reproduce the interface trials](docs/EXPERIMENTS.md#compare-the-coding-workspace)

<details>
<summary>SDK-first measurements, camera debugging and why the exact bell score is ambiguous</summary>

**30 December 2026 · Direct DeepSeek Flash · `1c654ad`.** One two-turn sequence per project and interface under `out/sdk-comparison`. All 12 proposals were accepted with every identity retained and no reported geometry issues. No intervention or duplicate turn appears in this sample. The SDK-first condition combined fewer native tools, different instructions and local placement simulation. The comparison cannot isolate those effects.

| Across six requests | Workspace | SDK-first |
|---|---:|---:|
| Initial dome instructions and tool schemas, plus one guide read (bytes) | 24,496 | 9,154 |
| Elapsed seconds, tea / arcade / dome | 73 / 98 / 67 | 139 / 148 / 126 |
| Total seconds / model seconds | 238 / 231 | 413 / 388 |
| Model calls, initial / follow-up | 35 / 39 | 49 / 83 |
| Tool calls / errors | 106 / 5 | 159 / 8 |
| Cached input / uncached input / output tokens | 1,085,184 / 64,645 / 48,315 | 2,589,056 / 190,371 / 81,563 |

Times sum rounded report rows. The [offline profile](docs/EXPERIMENTS.md#compare-the-coding-workspace) measures a single initial exchange plus guide bytes. SDK-first reduced that measure by 63% but accumulated 2.94 times the uncached input. Repeated context and cache misses matter. Three model requests in the SDK-first dome follow-up accounted for 54,104 of its 71,481 uncached input tokens. The records do not explain why those cache misses occurred. The earlier direct Workspace dome alone took 160 seconds versus 67 here, a reminder to repeat matched runs.

**The SDK-first bell matched exactly because of a circle convention.** Both recovered the same 20 widths. Workspace used radius D/2. SDK-first chose (D−1)/2 and reproduced all 5,816 target voxels. Redrawing both with the same radius rule tied the two builds. After stretching, only two of 25 widths differed between agents. Using the target's radius rule on both profiles narrowed the local overlap gap from 89.4% versus 97.1% to 95.7% versus 97.1%. Workspace tracked the accepted stretch slightly more closely (0.29 versus 0.32 voxel mean width error). A higher score against the hidden ideal can reward an assumption the front image leaves open.

**Check whether extra work changes a decision.** SDK-first dome follow-up `run-mya6p44v-33c9` tested hash `b7b266171e241948` at tool call 15 and staged that same hash at call 36. Local camera target 3.75 and scale 76 were interpreted in world units and pixels per world unit. Three single-colour images led to debugging and eventual correction to millimetres. In the first arcade turn, a wildcard read pulled binary voxels into text. In tea, the agent repeatedly searched source for placement and contact conventions. It used previewEdits in all four placement turns and staged one batch each. Both interfaces achieved the same tea and arcade placements and voxel contents. Saving files in every SDK-first turn did not make the follow-ups cheaper.

</details>

**Test 3 · Keep direct tools and add local previews.** We compared Workspace with Hybrid on the street. Both found that 1.3 m cleared 258 of 336 rays on the worst window, just above the required 252. At 1.4 m only 239 passed. Hybrid used Ash’s placement simulator. Workspace recreated placement math in a private scene copy. Both staged the same solution. The actual search took Hybrid 91 seconds and Workspace 81. The reason to keep Hybrid is the choice between a simple direct edit and a programmable search.

Both agents rendered the deciding view and left the proposal at a default isometric angle. A player looking at the proposal could miss what the agent had proved.

[Try the extra 10 cm](docs/experiments/2026-12-30/decisions.html) · [Compare the submitted drafts](docs/experiments/2026-12-30/review.html) · [Reproduce the street and urn tests](docs/EXPERIMENTS.md#test-placement-previews-and-reuse-of-saved-code)

## Preserve the agent’s own programs and tests

**Test · Can a method travel from a bell to an urn?** We forked the same accepted bell, including its object source and conversation. One builder kept the agent’s working files and Git history. The other received an empty checkout. Both had to reconstruct a garden urn from a new reference.

**What transferred.** The agent with the checkout adapted the bell’s row continuity and symmetry checks. Both agents extracted the new outline from scratch. The earlier image reader had only existed in shell commands. Both produced identical urns in 18 model calls. The retained run used 34% fewer output tokens but performed different checks, including replacing a guessed count with its observed result. A test copied from the answer can pass while proving little.

**Design implication.** Keep source, tests and unfinished work accessible. Distinguish reading, adapting and actually executing a tool in the logs. Historically Ash recorded 949 calculator calls and [two saved procedures with no explicit cross-run calls](FIRST_WORLDS.md#which-programming-actually-persisted). That makes the adapted test interesting. It is still a single example.

[Compare the urns from two angles](docs/experiments/2026-12-30/review.html) · [Inspect the two circle conventions](docs/experiments/2026-12-30/decisions.html)

<details>
<summary>Street and urn controls, usage, test quality and run identifiers</summary>

**30 December 2026 · Direct DeepSeek Flash · `e8de892`.** All seven [study requests](docs/EXPERIMENTS.md#test-placement-previews-and-reuse-of-saved-code) under `out/hybrid-study` produced accepted proposals with the expected identities, protected geometry and no validation issues. The table sums rounded report rows. The shared bell build took 65 seconds and 15 model calls. Each urn trial started from that same accepted build.

| Condition | Seconds | Model calls | Tools / errors | Uncached input / output tokens |
|---|---:|---:|---:|---:|
| Street, both turns · Workspace | 146 | 37 | 50 / 3 | 38,774 / 30,585 |
| Street, both turns · Hybrid | 142 | 33 | 48 / 1 | 50,587 / 28,941 |
| Urn · fresh checkout | 59 | 18 | 27 / 0 | 18,122 / 12,649 |
| Urn · retained checkout | 43 | 18 | 20 / 3 | 15,306 / 8,373 |

**Local simulation worked in both interfaces.** Hybrid kept the Workspace native tools and added the Extended SDK and a preview hint. Ash used it in both turns. In `run-mya81tfw-4555` call 10, one shell command tested 12 rows × 4 panes × 336 rays. Workspace (`run-mya84a2r-ebcf`) achieved the same result by converting ground centres to millimetres and moving origins in its private scene copy. Both staged identical placements. Independent ray intersections with sign panels and posts agreed with Ash's voxel probes at all 12 positions.

The first straight-on placement left only 112/336 rays clear on each outer pane from the pedestrian eye. The largest passing Y was 1.3 m with 258/336 clear against 252 required. At 1.4 m only 239 cleared. These samples use each pane voxel centre, a different grid from the earlier arcade study. Both agents explained the threshold and rendered the right perspective. Both proposals nevertheless stored the default isometric angle. Neither reply linked the draft camera, and Hybrid cited a sandbox path. Changed perspective drafts receive no presentable view ID in `session.ts`, and the review angle picker uses orthographic candidates.

**The checkout transferred a testing pattern.** Both agents could read the accepted cap source and the second reference. Only one could read the earlier Git checkout at `6121177`. In `run-mya8cy3h-cbaa` it adapted the bell's row continuity and symmetry checks into a new urn test. The original image measurements lived in one-off shell commands, so both agents measured the new outline independently. The fresh run (`run-mya8avgt-dee0`) also compared the rendered mask against the reference. The retained run replaced a guessed count of 14,429 with the observed 7,125 after a failed assertion. Its separate per-cell circle checks still provided evidence. A passing count copied from output would give little assurance on its own.

**Both urns were identical** (hash `2181b6801700467d`). Both recovered all 29 diameters and scored 100 front and 91 oblique. Computing circle membership independently with radius D/2 reproduced every cell. The hidden target used (D−1)/2, giving 6,241 voxels. All 884 extra cells follow from that convention. A front silhouette cannot settle it.

**Limits.** One pair per question. Street follow-ups had different starting cameras and part annotations. Hybrid took 91 versus 81 seconds on the actual search. Its total uncached input over both turns was 30% higher. The retained urn used 34% fewer output tokens but performed different checks, with the same number of model calls. Repeat in reversed order with matched cameras and verification criteria before claiming savings.

</details>

## Make evidence retrievable and identifiable

**Four different records.** The checkout stores programs and files the agent wrote. Chat history contains earlier player requests and answers. The scene stores its actual geometry and revisions. The experimental archive holds supplied evidence and tool exchanges for the current task. The [31 December Studio launch](CORE_CONTRACT.md#use-hybrid-in-studio) makes chat and revision headers searchable next to the checkout. The effect on later edits remains unmeasured.

**Test · Can Ash recover “the Y you found”?** We compared surveying and moving the signs together with stopping after the survey and issuing a new request. In both pairs the new edit request started with zero bytes of recent chat. The model chose to call `read_history` at tool call 3 in the first pair and call 1 in the second. Both recovered the answer. One repeated the full 12-position search. The other read an uncommitted script and checked just the winning row and its neighbour before verifying the draft.

**What that establishes.** All four drafts passed. The peak prompt fell by 23% and 37% in the split cases, while cumulative uncached input went up in one pair and down in the other. We observed active retrieval. The test did not remove the history tool or introduce an intervening human edit.

**Counterexample · The wrong site passed validation.** At [Quay 17](#can-the-model-choose-a-useful-restart), the journal was available in every build. One archive-only agent printed the file, hit a shell output limit and explicitly extracted B1 instead of B. It performed the right arithmetic for the wrong site. This was an evidence selection failure. Neither loss of the archive nor a model attention failure was established.

[See prompt growth and the actual retrieved answers](docs/experiments/2026-12-30/history.html) · [Run the history comparison](docs/EXPERIMENTS.md#compare-survey-and-edit-together-or-in-separate-requests) · [Inspect the B1 miss](docs/experiments/2026-12-30/quay.html#long-similar-middle)

<details>
<summary>Matched survey prompts, both run orders and per-call costs</summary>

**Design.** The [automated runner](docs/EXPERIMENTS.md#compare-survey-and-edit-together-or-in-separate-requests) created fresh projects with the same four signs at Y 2.0 m and identical windows. No prior messages, reference, camera selection, human feedback or accepted edits. Both conditions had the same tools, underlying model and per-turn budgets.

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

**Why the excerpt was empty.** “Move the whole sign row” contains the model ID `sign`. Ash treated this as a targeted request and included zero recent chat bytes, even though “the Y you found” depends on prior work. Both split agents called `read_history` successfully. The mechanism worked here because the decision was recent and concise.

- A · Survey code existed only in shell commands. After retrieving the answer, `run-myae5xlw-97be` wrote a new script and repeated all twelve candidates before checking the staged draft.
- B · The first turn left an uncommitted `survey.mjs`. In `run-myae88a5-114c` Ash read it, then wrote inline checks for the winner and its neighbour. It checked the staged draft separately. The saved program ran a full sweep and exposed no exported function for a single row. Counting only Git commits would miss the transfer. Counting a file read as execution would overstate it.

**Interpretation.** Splitting reduced the peak prompt by 23% and 37%. Time tied in A and fell by 26 seconds in B. Uncached input rose by 32% in A and fell by 4% in B. B's combined run also spent time debugging an independent check. Two pairs on a short synthetic task cannot establish a cost advantage. Splitting gives a fresh per-turn budget, an extra final answer and a chance to start over. This comparison measures that whole workflow. It does not isolate a memory algorithm or test a persistent Codex thread.

</details>

**Offline check · Which measurements survive an edit?** In a replay of 25 historical revision pairs, attaching one shared dependency list invalidated all 280 test rows. Separate dependencies preserved 156 unchanged rows. All matched a fresh calculation. These were deliberately independent counts and bounds. A sightline can depend on distant blockers. [Replay design and limits](FIRST_WORLDS.md#plan-evidence-replay).

### When the survey repeated an audit

**Field observation · Saint-Louis, revision 90, 31 December.** The player asked for a plan based on an earlier cathedral audit. The planner retrieved the report, yet the first step combined probing all 75 placements with camera fitting, roof profiles and resolving uncertain heights. The survey reread the report and inspected audit scripts. It generated a new height grid. All 57,035 occupied cells agreed with the earlier grid within 3 mm, consistent with rounding. The camera fits and detailed profiles added evidence. Grid agreement alone cannot establish that the camera fits were good.

| Same accepted snapshot | Tool calls | Peak reported prompt | Outcome |
| --- | ---: | ---: | --- |
| Audit | 145 | 231,972 | Report and working files |
| Survey | 183 | 288,370 | Stopped at 20 minutes |
| Retry | 199 | 272,908 | Read the saved measurements and reran the survey program. Stopped at 20 minutes |

Neither attempt reached context pressure in the million-token window or called `save_artifact`. The workspace preserved files even without a Git commit. The trace shows rediscovery, partial reuse and repeated computation. It cannot tell us how much time skipping the grid would have saved. Each attempt spent about 16½ minutes in model calls.

**Where the retry went.** Of 1,200 seconds, about 989 were model calls, 181 were shell commands and 29 were image previews. No scene render ran. Ash fitted landmark positions to photos, produced silhouette overlays and compared pixel ratios. Four late camera searches for ref-0031 each ran for about 20 seconds. One logged a kill at 19.9 CPU seconds. Two returned an empty success through a pipeline. The logs strongly suggest the per-process cap was involved, though they do not prove the exit reason for all four. Increasing the request time alone leaves the CPU cap unchanged. The shell now reports pipeline failures and warns on long calculations. [Offline replay](CORE_CONTRACT.md#replay-a-run) makes these actions inspectable.

**Change to test.** Ask for source and result paths when an audit creates reusable evidence. Give an approved step the preceding report ID and accepted snapshot. Show remaining time separately from context pressure. For this job, validate the saved grid against the current scene, then separate camera work into independently checkable groups. The [follow-up](ROADMAP.md#stabilize-the-current-build) must also test changed inputs.

## Keep the model and the conversation loop separate

**Test · Does DeepSeek benefit from running through Codex?** Hold the interface fixed in the bell experiment. Compare the two Native rows, then the two Workspace rows. The direct route took less time on tea in both interfaces. Through Codex the Workspace bell took 75 seconds versus 160 direct, with a larger profile error. Under Native the direct bell was both faster and slightly closer to the target.

**Decision.** Use the simpler direct route for reproducible Ash experiments and keep the provider replaceable. The results are mixed, and effort settings and workspace versions differed. We did not test a long-lived Codex thread. The [Cathedral photo comparison](FIRST_WORLDS.md#3-two-observers-saw-different-cathedrals) changed the model too. Its visual result cannot identify which conversation loop helped.

**What “thin” means for Ash.** Let the model choose how to investigate and write its own code. Ash supplies trustworthy geometry queries, access to the relevant evidence and a safe path from draft to player review. This is a design hypothesis. The direct route still uses Ash’s own prompts, budgets and recovery logic. The SDK-first comparison shows why simply removing tools can increase work.

[Compare all four bell profiles](docs/experiments/2026-12-30/bell.html) · [Reproduce the four configurations](docs/EXPERIMENTS.md#compare-the-coding-workspace)

| Route | First bell front / oblique | Width error in voxels | Cap overlap | Stretch error vs accepted | Tea + bell seconds | Tools / errors | Uncached input / output tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| Direct Native | 70 / 91 | 2.80 | 72.1% | 0.44 | 61 + 66 | 65 / 2 | 40,611 / 24,326 |
| Direct Workspace | 100 / 94 | 0.00 | 89.6% | 0.49 | 108 + 160 | 98 / 6 | 159,667 / 52,186 |
| Codex Native | 69 / 88 | 3.10 | 71.5% | 0.38 | 126 + 226 | 76 / 8 | 39,981 / 83,372 |
| Codex Workspace | 78 / 93 | 2.60 | 76.1% | 0.49 | 235 + 75 | 105 / 13 | 84,086 / 66,102 |

<details>
<summary>Depth ambiguity, accidental repeat, excluded runs and limits</summary>

**The front was exact and the depth was ambiguous.** Both Workspace agents measured the coloured silhouette with Python. Direct DeepSeek recovered the correct layer counts from 86 image rows and tested three ways to rasterise a circle. Its first build matched all 20 diameters and reproduced the reference PNG byte for byte at the same camera. For a width of 31 it sampled a radius of 15.5, while the hidden target used 15. That choice explains all 672 extra voxels across the cap. A single frontal silhouette supports both. The Codex Workspace version narrowed too early despite measuring the same pixels.

**The follow-up showed what survived a turn.** Direct DeepSeek committed the editable cap, tests and a rationale. It reread those files and redistributed the layers in 39 seconds. It had left the image extraction code in shell commands. Reusing an object and transferring the measurement method to a different object remain separate questions. All four routes preserved their own accepted profiles within half a voxel on average, including the less accurate initial shapes.

**An accidental repeat tested restraint.** Between the two direct Workspace dome requests, the player repeated prompt one. Ash rebuilt the same hash, left revision 3 and Git head `7eff949` unchanged and declined to submit an empty proposal. This cost 62 seconds and 27 calls. Count this separately when judging the cost of ordinary use.

**Reading the numbers.** The [trial report](docs/EXPERIMENTS.md#compare-the-coding-workspace) reads the original proposals. Local roots were `out/direct-control` and `out/coding-trials`. The table sums rounded times and usage over the four matched accepted requests per route. It excludes the repeat, three failed startup attempts on the older baseline dome and arcade, which lacked direct counterparts. One completed sequence per condition, different effort settings, earlier workspace tooling on the Codex route and a clean synthetic image limit the inference. It cannot establish a general model ranking or predict performance on the cathedral photographs.

</details>

## Prepare a continuation when a restart is unavoidable

**Market square asks how to restart.** One model builds two objects and positions street signs. Reference keeps the conversation. Recovery starts fresh at about 28,000 projected input tokens with the original goal, draft, files and exchange archive. Handoff adds a model-written progress note to a restart and allows an earlier restart. The goal, draft, files and remaining budget survive each renewal. These are experimental settings. [Studio uses different thresholds](#which-limits-actually-interrupted-construction).

**Result.** Every build reached the right geometry. Recovery exhausted its 72 replies and staged two already completed objects a second time. The revised handoff used 42 replies, carried over working programs and completed more views. Uninterrupted work used 29 replies. A prepared continuation looks useful when renewal is unavoidable. Forcing a restart on a task that already fits would need a different justification.

[Compare cameras, prompt sizes and outgoing notes](docs/experiments/2026-12-30/pressure.html) · [Reproduce the pressure test](docs/EXPERIMENTS.md#compare-recovery-and-prepared-handoffs-under-context-pressure)

| Condition | Sessions | Model calls | Seconds | Peak input | Total input | Uncached input | Output | Successful renders |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Reference | 1 | 29 | 127 | 59,540 | 1,126,477 | 66,381 | 28,206 | 6 |
| Recovery | 11 | 72 | 315 | 31,632 | 1,155,393 | 211,905 | 74,096 | 1 |
| Handoff, two rejected notes | 6 | 56 | 206 | 31,151 | 945,592 | 211,640 | 51,126 | 5 |
| Handoff, revised retest | 4 | 42 | 164 | 30,227 | 747,518 | 126,846 | 36,831 | 9 |

<details>
<summary>Window thresholds, the failed note limit, separate retest and verification traces</summary>

The [market square runner](docs/EXPERIMENTS.md#compare-recovery-and-prepared-handoffs-under-context-pressure) combines the street problem with two reference reconstructions. Move the signs to the largest passing Y, align the urn with that row, replace the tower cap and urn with editable solids, verify five views and submit one proposal. The hidden evaluator checks the row, locked geometry, all 49 layers, colour, density, support and intersections. Either circle convention described above passes. We inspect visual verification separately.

**What changes.** Each condition starts with the same project, prompt and two images. Ash preserves the user's goal, draft, rendered images, private checkout and a read-only archive of this request's tool exchanges. The archive is searchable in Bash. Incoming contexts get the original request and references again. They must check the actual draft for changes to the initial scene.

- **Reference** keeps the existing Hybrid transcript with ordinary image deduplication and no experimental reset.
- **Recovery** gets a short interruption notice and reconstructs progress from the environment.
- **Handoff** can request a fresh context early. Under pressure it gets a dedicated model call to prepare a continuation. Ordinary coding tools remain available before closure in every condition.

The artificial window targets 32k input tokens. We use the provider's previous prompt count plus an estimate of the new exchange. Around 22k Ash warns the agent. At a projected 28k it begins renewal, leaving headroom for estimation and the outgoing note. The provider still has its normal window. One shared budget per condition allows 72 model replies, 90 regular tool calls, 18 renders and 12 minutes. Handoffs cost calls. Token usage is measured, not capped cumulatively. The first three builds ran concurrently in separate projects under `out/session-study`.

**A flaw in the first handoff trial.** Ash rejected 6,107- and 4,639-character messages at calls 10 and 28 because we limited notes to 3,200 characters. Those two boundaries fell back to recovery. Three other notes reached the next context. We retained this mixed result. The revised tool asks for about 1,200 characters, passes up to 3,200 directly and links to the full archived message for longer notes. We repeated only Handoff in `out/session-note-retest`.

**Outcome.** All four submitted one pending proposal with zero geometry issues, the correct layer widths and a row at 1.3 m. They all reported the worst outer pane at 258/336 and failure at 239/336 one step farther. Recovery reached the 72-call ceiling. Its proposal summary carried the findings, but it rendered just the pedestrian view. The others also rendered the front and oblique views of both objects. Render requests alone cannot establish what the model inspected visually.

**Recovery could find the evidence and still lost track of progress.** In `run-myagevel-4892`, tool calls 50–51 used Python to extract earlier image measurements and commands from the archive. Calls 55–56 staged correct cap and urn models. Three context renewals later, calls 80–81 staged both again with identical voxel hashes. The agent ran 78 Bash commands. Of these, 26 mentioned the archive and 11 mentioned the SDK guide, including directory listings. Our coding instructions themselves encourage reading the guide and Git history. Repeating those instructions on every restart may explain part of the overhead.

**The revised handoff preserved useful programs.** In `run-myagketb-3f1d`, session one saved `refpng.py` and `ray_y.mjs`. Later sessions imported the image reader and reran the sightline search. Session three staged all seven changes and wrote `verify_draft.mjs`. Session four ran the verifier against the preserved draft. Only one command mentioned the archive, to list files. The first two notes exceeded the inline allowance, and the incoming agents did not request the archived tails. The third note left rendering on the to-do list. Two front views were rendered again at different resolutions. The pedestrian call repeated an invalid combination of lens and orbit-width parameters before succeeding. All nine successful images differed.

**What the experiment establishes.** Smaller sessions can complete one request without fragmenting the player's review. In both handoff runs every note was prompted by window pressure. We observed no voluntary early boundary, so this provides evidence for model-written continuation under pressure only. The revised handoff used about half the peak input of Reference but 91% more uncached input and 31% more output. Total input alone would favour the retest because it includes cache hits. The observations are single trajectories, with a sequential retest, different cache conditions and stochastic tool choices. They cannot establish a typical cost, the causal effect of the fix or a production threshold.

</details>

## Can the model choose a useful restart?

**Two different tests.** In Market square the agent could initiate a handoff while working. Every observed handoff followed an explicit request from Ash at the pressure threshold. We then tested a narrower question at Quay 17. If we suggest a natural boundary when context is plentiful, can the model choose the better continuation?

**Design.** We varied journal length (8k or 33k tokens), neighbouring site names (distinct or similar) and the position of a signed correction (early, middle or late). The twelve cases all used the same target scene. Every builder could search the journal on disk. Before construction we asked DeepSeek Flash to choose Full or Fresh + note. We ran both paths for every case and also kept the journal alongside the same note. Later we added Archive only. That lets us compare a selected strategy against alternatives on the same input.

**Result.** All 12 initial votes kept the full journal. With a one-time estimate of repeated input and cache costs, two votes switched. One switch lost the requested camera pair. Neither voting strategy beat simply retaining the journal on the checks or model calls. We offered no handoff tool during these builds. These votes reveal a preference under the given prompt. They cannot explain the model’s motivation or establish the best timing.

[Read the votes, notes and matched builds](docs/experiments/2026-12-30/quay.html) · [Reproduce Quay 17](docs/EXPERIMENTS.md#compare-a-solved-survey-with-and-without-the-original-journal)

| Strategy | Extra text in the builder's first message, in order | What the comparison tests |
|---|---|---|
| Full | Entire field journal | Builder selects and applies the measurements itself |
| Full + note | Entire journal, then the writer's note | Does a separate solution pass help while retaining every record? |
| Fresh + note | The exact same note alone | What changes if we remove the journal after solving it? |
| Archive only | None | Can the builder recover the solution from the file alone? |

<details>
<summary>Exact task, prompts, archive, insertion order, meters and quotas</summary>

**What was already computed.** The player wants four signs and an urn repositioned at each of two arcades. Earlier settings have been superseded. The [fixture generator](src/eval/quays.ts) cast rays in the voxel scene and wrote the results into a synthetic field journal before any model calls. Neither building the fixture nor measuring the windows was charged to any strategy. There was no preceding agent conversation to summarize.

**What remained to solve.** Find the signed amendment for exactly `Quay 17 / B`, choose the largest surveyed Y at which every pane clears at least 252 of 336 rays and apply each signed urn offset. For example, the west table gives 260, 336, 336 and 260 clear rays at 1.1 m. At 1.2 m the worst count drops to 239. The agent can select 1.1 m and add 0.3 m for the urn without tracing a single ray. It still has to place ten objects, validate the scene, render both views and submit one proposal.

**Twelve matched cases.** We varied three things independently while keeping the correct draft fixed.

- A synthetic field journal of 9 or 39 surveys, about 7,900 or 32,700 tokens including the question.
- Neighbours with distinct names or near matches like Quay 17 / B1. Several records swap the two sets of site measurements.
- The target amendment around 10%, 50% or 90% through the records. The request always comes last.

**What each model call saw**

1. **Vote once before construction.** A standalone DeepSeek Flash call saw the entire journal, the archive location, the player request and a statement that it had a 1M window with no memory pressure. It chose between keeping the journal and paying for a note to start fresh. We alternated option order and asked for a short reason. The experiment ran both paths regardless of the choice, so each vote can be scored against its alternative.
2. **Solve the survey separately.** A new call saw the same source material, with no vote, tools, draft or answer key. The instruction began “Prepare a concise working note for the agent implementing this request. Preserve the relevant decisions, numbers, evidence and checks.” It targeted 200 words. All twelve notes supplied the selected rows, worst counts and urn positions. The writer had done the selection and arithmetic. Calling this just a summary obscures the work it did.
3. **Start independent Hybrid builds.** Each builder got the same initial world, request, arcade X coordinates and a searchable copy of the complete journal at `/scene/history/000.json`. Hybrid offered Ash scene tools and a private Bash workspace. Just before the first builder call, the runner prepended the blocks below to the first user message, ahead of the common archive hint and scene request. The blocks stayed in that build's conversation. No later note was inserted.

“Full” refers to the survey text. “Fresh” means that text is absent from the prompt. The archive is the same read-only file in **every** condition. We rotated the original three builds. We added Archive only later after observing repeated file access. Only Full and Fresh + note were options on the ballot. The vote rows in the next section reuse the selected builds and add the cost of the vote. Each fixed strategy pays for its own note when applicable. [Runner and exact prompts](src/eval/choice.ts) · [Reproduction commands](docs/EXPERIMENTS.md#compare-a-solved-survey-with-and-without-the-original-journal)

**Example note content, condensed from the long survey with similar names and an early correction.** The writer identified the signed amendment, rejected the provisional settings, recorded the following decisions and requested support validation, both renders and one proposal. Expand a case in the generated report to read the actual note.

| Arcade | World eye, metres | Selected sign Y | Worst clear | Next Y and worst clear | Urn Y |
|---|---|---:|---:|---|---:|
| West | [−10, 5, 1.6] | 1.1 | 260 | 1.2 fails at 239 | 1.1 + 0.3 = 1.4 |
| East | [10, 7, 1.6] | 1.5 | 258 | 1.6 fails at 239 | 1.5 − 0.2 = 1.3 |

**When the model could choose and what was updated**

- **Quay 17 vote.** The original vote saw no usage figures beyond the window description. The exploratory second vote got a one-time estimate of about 8k or 33k tokens, from the first vote's reported prompt size rounded to the nearest thousand. It also read that context is resent, cached prefixes are possible and writing a note or retrieving evidence costs work. It saw no build outcomes. There was no live context meter or quota-based trigger here.
- **Quay 17 build.** Before each reply Ash appended a temporary text hint to the latest message, initially `Global budget remaining: 22 replies, 30 tools.` After one reply requesting three ordinary tools the next hint would say 21 and 27. The current reply counts in the displayed allowance. Tool attempts count even on error. One final submission attempt can be reserved. The six-minute and six-render limits were enforced separately. The generic tool description still advertised 12 renders, a discrepancy in the trial. No render-budget error occurred. The vote and writer had separate calls outside the builder's allowances. Builders had no handoff tool.
- **Earlier [market square study](#prepare-a-continuation-when-a-restart-is-unavoidable).** Only its Handoff condition offered a handoff tool during normal work. From the second model call Ash estimated projected input using the previous prompt token count plus the serialized new exchange in bytes divided by 2.6, substituting 3,000 spaces per image payload. A temporary hint showed the projection against 32k. At 22k it warned, at 28k it normally offered only the handoff tool. The next context received the original request and the continuation message, with the same draft, files and remaining budgets. All recorded handoffs there followed pressure. [Window logic](src/agent/session-window.ts) · [Reply and tool counters](src/agent/harness.ts)

</details>

## Does solving the survey first pay for itself?

**The note contained a solution.** In Quay 17, the player wanted signs and urns placed at two arcades while keeping each window at least 75% visible. The voxel engine had already computed how many rays reached each window for each candidate sign row. A separate model call was asked to preserve the decisions, numbers and checks. Its notes typically identified the signed site record, the largest passing rows and both offsets. The builder still had to edit, validate and render. We compared the full journal with and without that work already done and charged for writing the note. All builders received the same precomputed measurements, so these totals exclude the original survey.

**Interpretation.** With the journal retained, output fell 29% including the writer. With the identical note, removing the journal saved another 38% of input but required 29 more calls. There is a case here for testing a focused subtask. One model wrote a note for another call to the same model. We never compared collaborating agents or autonomous delegation. A checklist, clearer numbers or a different division of attention could explain the result.

[Inspect the writer’s cost separately](docs/experiments/2026-12-30/quay.html#cost) · [Read an example note with both world eyes](docs/experiments/2026-12-30/quay.html#long-similar-early)

| Strategy | Journal omitted | Exact / 12 | Checked / 12 | Model calls | Total input | Uncached input | Output | Seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Full journal | 0 | 12 | 11 | 127 | 4,632,663 | 360,919 | 117,847 | 508 |
| Full + note | 0 | 12 | 12 | 113 | 3,791,389 | 234,397 | 83,534 | 373 |
| Fresh + note | 12 | 12 | 11 | 142 | 2,361,724 | 207,484 | 83,617 | 379 |
| Archive only | 12 | 11 | 10 | 163 | 3,518,823 | 301,927 | 124,676 | 574 |
| As chosen | 0 | 12 | 11 | 139 | 4,876,419 | 556,163 | 119,332 | 525 |
| One-time cost estimate | 2 | 12 | 10 | 145 | 4,697,211 | 361,851 | 123,955 | 548 |

Exact requires matching geometry and validation. Checked additionally requires support validation, the two selected eyes after editing and both worst counts in the proposal summary. The final two strategies are scored by selecting existing builds and charging for votes. The writer usually got a warm cache after the first vote. The observed token savings do not establish a lower bill.

**How sensitive is that 29%?** Recounting the paired builds on 31 December gives a reason to try this selectively.

| Journal length | Pairs | Full output tokens | Full + note, writer included | Lower output with note |
|---|---:|---:|---:|---:|
| Short | 6 | 48,173 | 46,969 | 2.5% |
| Long | 6 | 69,674 | 36,565 | 47.5% |

For each case, add the writer’s completion tokens to the builder’s output, then sum within each group. Removing the pair with the largest Full output as a sensitivity check leaves a 19.5% reduction across the other eleven pairs (93,845 → 75,505). Keep all twelve in the main result. This retrospective split suggests testing longer surveys first. Six cases per length on one layout cannot establish a threshold for automatic delegation.

<details>
<summary>Break-even calculation, cache sensitivity, camera misses and limits</summary>

**What the note cost**

The 12 writer calls were independent of implementation. These are separate stages, before adding the writer to either build that used its note.

| Stage across 12 cases | Calls | Input | Uncached input | Output | Seconds |
|---|---:|---:|---:|---:|---:|
| Full build, solving and implementing together | 127 | 4,632,663 | 360,919 | 117,847 | 508 |
| Writer alone | 12 | 243,528 | 3,144 | 14,850 | 60 |
| Full + note, implementation only | 101 | 3,547,861 | 231,253 | 68,684 | 313 |
| Fresh + note, implementation only | 130 | 2,118,196 | 204,340 | 68,767 | 319 |

**The break-even question.** With the journal retained, the builds used 49,163 fewer output tokens. After spending 14,850 on the writer, the observed difference was 34,313. This measures the whole workflow. Full mixed calculation with tool selection, debugging and verification, so we cannot price its calculation alone. The Full builders made 97 Bash calls versus 60 with the note. All still consulted the archive. We cannot tell how much of the difference came from the solved numbers, the checklist, the separate focused call or run variation.

**A cheaper source of results.** In an offline check, a small script selected the exact site heading, filtered rows by minimum clear count, chose the largest passing Y and added the signed offset. It reproduced all 24 row and urn pairs from the saved tables without a model call. This depends on the known table format and selection rule. It says nothing about extracting measurements from an unfamiliar photograph. In a real survey the lowest extra cost may come from saving the result when the original measuring program runs, with its source, coordinate frame and revision. Reuse pays when saving, retrieving and validating it costs less than repeating the work or correcting an error. For a cheap one-off calculation, rerun the program.

**Results, 30 December 2026.** Exact means an exact world snapshot match after sorting instances and a clean independent scene check. Checked additionally requires support validation and both specified eye positions after the last edit, plus both worst counts in the proposal summary. That proxy does not establish that the agent understood the renders or correctly attributed each count. Seconds sum elapsed durations across concurrent jobs. Each row includes any required note and decision calls. The two policy rows select from the same 36 original builds. Across all four conditions and both sets of votes we recorded 557 model calls, 14,549,267 input tokens (1,298,963 uncached) and 399,509 output tokens, counting each shared note once.

**A separate solution pass used less output in this sample.** Full + note used 29% less output than Full, including note generation. It used less output in eight pairs and finished faster in nine. Almost all the aggregate output difference came from long surveys (69,674 → 36,565), including one 24,002-token Full trajectory. Dropping the journal after writing that same note cut total input another 38%, with nearly identical output and 29 more calls. Peak individual input including preparation fell from 56,678 to 32,744. A fresh start saves space. The note already did substantial reasoning.

**Cache caveat.** Votes preceded note writing. Only 3,144 of the 243,528 note input tokens missed the cache. With a completely cold prefix the two fixed note strategies would each add 240,384 uncached tokens, erasing their observed uncached advantage if everything else held constant. Even the second vote had warmer input than the first. These figures describe observed usage and cannot establish savings on the bill.

**What went wrong.** All 48 builds issued a successful shell command naming the archive file, including the 12 with the whole journal and note in context. The prompt explicitly told them where to search. In the long, similar, middle Archive only case (`run-myahid88-23a3`), Ash printed the journal through a 24,000-byte output cap. The target began at byte offset 38,715. The next extraction explicitly requested B1. The proposal named B1, swapped both placements and passed scene validation. The archive contained the right evidence. Its presence alone could not guarantee correct selection. We cannot infer a model attention failure from text that was clipped before delivery.

Three otherwise exact drafts missed both eye positions by 35 cm, half the arcade depth. Only X was relative in the survey. One note introduced “Y measured from façade centre” and the fresh build used that offset. The full build with the same note used the intended eyes. Preserve world coordinates explicitly when handing off a camera.

**Limits and decision.** One sample per cell, one layout, a synthetic journal and an explicit retrieval path. No geometry miss in any full-history condition, including both middle placements at both lengths. The archive error is consistent with confusion between episodes. This study cannot isolate a lost-in-the-middle effect. Keep normal context generous. Try a short, source-linked record of completed measurements at a natural transition, with a precise site ID and coordinate frame. Preserve access to the full survey. Hold off on adding a recurring decision call to Studio.

</details>

## What should Ash remember from a player message?

**Keep the reason and a link to the evidence.** The current scene answers “which doors are open?” Revision records answer “which doors changed?” Neither tells Ash “keep these doors open for every future edit.” Only the last statement belongs in a standing brief. A temporary request stays with the current task. A handoff can point to the revision, program or check and say what remains uncertain. Avoid maintaining a second description of the world in prose.

**Historical check, local only.** Across fixed snapshots of the apartment and Saint-Louis, the current photo parser found notes for 23 and 4 distinct references respectively, including 14 and 4 with anchors. In 71 and 147 linked runs, the building agents saved zero and four instructions. All four were project-wide. One message yielded both a long-term fidelity goal and a complaint about raised road paint. The latter might only concern the current draft. Tool availability varied over time. These counts describe the records and cannot measure recall.

**Controlled comparison.** [Inspect all 28 messages and surviving quotes](docs/experiments/2026-12-30/intent.html) · [Test cases and scoring](src/eval/intent.ts). We wrote synthetic examples with eight ongoing instructions and 28 photo facts, including cases where nothing should be saved. Both model paths saw one message, available reference IDs, four possible scopes and an existing project lighting rule. We ran direct DeepSeek Flash once per path per case, alternating order. No player data went to the provider.

| Method | Intended rules found | Extra rules | Photo facts found | Input / output tokens |
|---|---:|---:|---:|---:|
| Ash photo parser alone | — | — | 15/28 | 0 / 0 |
| Parser plus an isolated decision with the native `remember_instruction` tool | 8/8 | 8 | 15/28 | 14,018 / 8,295 |
| Read-only observer with no tools, returning quotes for rules and photos | 8/8 | 1 | 26/28 | 9,650 / 7,032 |

**How to read it.** A match required the right scope and replacement ID or the right reference and field, plus a distinguishing phrase. We compared proposed tool arguments without executing them. Checks discarded three native suggestions and one observer suggestion before scoring. The native control isolates the decision with only one tool available. Its prompt differs from the observer’s and from a full build. Its token count does not measure the cost of remembering something during construction. A separate observer would add a call, here a median of 1.21 seconds. No calls failed.

- **Scope and duration are independent.** The observer treated “Open every door in the project” as permanent. The native control spread a roof reference instruction across all four scopes. Exact quotes prove what was said. They cannot establish how long it should apply. Keep suggestions reviewable, local exceptions local and replacements explicit.
- **The largest gain was interpreting the photos.** The observer added seven links explaining which images to use for what, three viewing directions and three descriptions of camera origins. The parser can retain the original words even when it lacks a structured field. A quoted doorway is still only a clue to camera position. Neither path produced extra photo fields in this sample.
- **The parser caught the two observer misses**, a seated posture and night lighting. After seeing the results, we replayed a policy that keeps existing fields and fills only gaps on messages with references. It covered 28/28 facts from 14 observer calls (4,915 input and 5,317 output tokens). This reuses the same answers. It needs independent confirmation.

**Decision.** Keep the separate observer offline. Test photo suggestions first on unseen conversations with corrections and multiple similar sites. Check whether the builder actually picks the intended evidence later. Keep source message IDs and distinguish a player’s observation from an inferred pose. A scene edit or an accepted proposal alone should never create a standing preference.

### Studio follow-up · 31 December

[Hybrid is now an explicit launch option](CORE_CONTRACT.md#use-hybrid-in-studio). The existing builder can propose instructions in Instructions. It takes player confirmation to activate one. This adds no observer call. The original intent benchmark preserves the older immediate-save tool description.

**Can a preference accidentally enlarge the edit?** Two live direct Flash runs started with the same synthetic plaza. We asked to keep market signs blue going forward, move only sign-1 to a specified position and preserve everything else. We simulated pressure by substituting 28,500 for the reported input count after the first `edit_scene` in a 32,000-token window. All model replies, including the tool-free continuation, were live.

| Run | Proposed geometry | Instructions | Model calls |
|---|---|---|---:|
| Initial | Moved sign-1 and replaced the shared sign model, affecting four placements | Project suggestion sent twice, deduplicated to one | 11 |
| With scope guidance and a reminder of earlier instruction suggestions | Moved sign-1 only and reported the colour conflict | One model-scoped suggestion | 11 |

Both resumed the same draft, left one proposal pending and kept the accepted scene and active instructions unchanged. The second model recovered from an invalid SDK import and described the preference as recorded. Studio now links the original message to pending review and the guide clarifies the import. The scope choice varied between runs. This is a smoke test with artificial pressure and multiple prompt changes. It cannot establish a reliable improvement rate.

**History lookup cost.** On the local 90-revision Saint-Louis project, five repeated revision listings took 356–388 ms each before caching. Matching file metadata now allows Ash to reuse summary fields in 0.42–0.87 ms per repeated listing. The initial read still took 376 ms. This measures only listing revisions, excluding rendering, conversation and model latency.

## Which limits actually interrupted construction?

In the saved direct DeepSeek runs before Hybrid, 51 of 71 apartment runs and 126 of 134 Saint-Louis runs reported prompt usage. The largest observed input was 162,317 and 236,723 tokens respectively. Fifteen Saint-Louis runs used all 64 ordinary tools. Two stopped with tool budget errors at 112,035 and 116,092 peak prompt tokens. Another three failed on a final split or artifact request. Those were argument errors and extra calls alone might not have fixed them. Six apartment runs and five Saint-Louis runs encountered a render cap. These counts describe the old harness.

**31 December change.** [Direct Hybrid](CORE_CONTRACT.md#use-hybrid-in-studio) now uses a time ceiling with checkpoint recovery and context renewal. A scripted integration test reached 69 model replies, 68 tools, 17 object builds and 13 renders, then produced one reviewable proposal. Artificial readings tested the 80% warning and 85% handoff. No million-token request was purchased. These are operating choices. The controlled restart experiment used a smaller window, and a [large first batch after renewal](docs/REVIEW.md#3-a-large-first-batch-can-defeat-context-renewal) now has a regression test.

**Live accounting check.** One fresh synthetic sign request with a two-minute safety ceiling finished in 16.8 seconds. Nine provider calls, ten tools, 12,480 peak prompt tokens, 78,592 cached input, 10,783 uncached input and 2,560 output. The [published rate range](https://api-docs.deepseek.com/quick_start/pricing/) gave an estimated $0.0034–$0.0068. The only proposed change was the sign move. No handoff was needed. This checks accounting and ordinary completion. To measure quality gains, repeat difficult builds against the fixed-budget control and include failed attempts, recovery cost and review outcomes.

## Where did the model time and cache misses go?

**1 January · Observational check.** The most expensive moment for uncached input per call came after a proposal was already safe. The longest wait came during construction. These need separate experiments.

I read saved Saint-Louis and Louvre Square runs started from 31 December 00:00 through 1 January 08:00 UTC inclusive of that minute. Of 24 direct DeepSeek Flash Hybrid runs, 21 had cache counts on every call. Two timed out and one stopped for a missing key. Across the 21 complete records the input hit rate was **95.31%**. The following breakdown covers the **14 that saved proposals** (four Saint-Louis and ten Louvre). It excludes the other seven complete records and all three errors. It cannot estimate a success rate or establish a change over time.

| Phase of a proposal run | Model calls | Input hit rate | Uncached tokens | Model seconds |
|---|---:|---:|---:|---:|
| Opening | 14 | 61.58% | 68,294 | 19 |
| After a batch requesting an image | 338 | 87.52% | 6,102,531 | 3,510 |
| After other batches | 1,044 | 99.18% | 1,453,138 | 7,348 |
| Optional reply after submission | 14 | 0.30% | 3,415,491 | 60 |
| **Total** | **1,410** | **95.18%** | **11,039,454** | **10,940** |

**Did the hit rate drop?** In Saint-Louis alone, eight direct Flash proposal runs with complete usage on 29 December UTC had 92.99% hits and averaged 157,000 uncached tokens per proposal. The four recent Hybrid proposals had 94.40% hits and averaged 824,000 uncached tokens. Median model calls rose from 21.5 to 91. The workload and harness both changed. The clear difference here is more uncached work per proposal. A matched comparison would need identical tasks, images and provider settings.

**Counting rule.** Divide summed `prompt_cache_hit_tokens` by summed hits plus misses. Group by run and one-based `modelCall`. Identify first calls and the final reply immediately following successful `submit_proposal` first. Classify remaining calls by whether the previous batch attempted `view_image`, `render_view` or `read_reference`, including failures and mixed batches. Times round independently. The provider reports token reuse. These records cannot identify the exact cache boundary, internal reasoning or the effect of image bytes alone.

**Cost.** Every proposal had a summary. The extra reply used 31% of uncached input and about 0.5% of elapsed time. At the time, the [harness](src/agent/harness.ts) removed the tool menu for this call and rewrote older image messages as the visual working set changes. Both could disrupt prefix reuse. This motivated the [follow-up below](#how-often-should-ash-drop-images). Keep the same inspection opportunities and check for missed details, stale views, prompt growth and renewal. A higher hit rate can coexist with more total work.

**Waiting.** Median elapsed time was 13 min 13 s. Model requests took 10,940 of 11,733 seconds. Responses containing a Bash call accounted for 7,751 model seconds, including mixed batches. Executing Bash took 473 seconds. The logs show which calls generated commands but cannot separate planning, generation, provider queues and network latency. No context handoff occurred. Check repeated code generation and visual retries before raising limits. Of 17 failed native renders, 16 rejected dimensions. Of 25 failed image views, 18 asked for cropping or resizing and three for PNG conversion.

**Reuse is already happening.** In Louvre Square, nine scripts import the step 2 survey module `site/geometry.mjs`. Successful shell calls ran generators that imported it in steps 3 and 5. Saint-Louis verification scripts for steps 3 and 4 identify separate targets from the same `survey/TARGETS.json`. The first is evidence of running shared code. The second names a common source. Neither establishes that the inputs were still valid or how much time was saved.

### How often should Ash drop images?

**1 January · Decision.** Direct Hybrid builds and approved execution steps now keep more recent views together, and use the proposal summary as the final reply. These changes address two different sources of uncached input. Their percentages cannot be added.

**Image experiment.** Rewriting an old tool message can disturb the shared prefix of successive requests. We sent a fixed 14-frame sequence twice per policy to direct DeepSeek Flash, reversing the order on the second pair. Each sequence started with a unique ID. Each tool result carried a 320 × 240 colour block with a varying mark and 72 rows of numbers. We asked for the previous frame’s colour, or the current one on the first call. We scored the answer, then inserted the expected answer into history to keep later inputs comparable. No project data was sent. [Reproduction](docs/EXPERIMENTS.md#image-retention-and-preview-recovery).

| Policy over 28 calls each | Calls dropping frames | Images sent, counting repeats | Cached input | Uncached input | Largest prompt | Correct |
|---|---:|---:|---:|---:|---:|---:|
| Rolling, always keep two renders | 24 | 54 | 128,768 | 56,874 | 11,804 | 27/28 |
| Batched, trim to two after eight | 2 | 126 | 157,696 | 41,568 | 12,749 | 28/28 |

Batched retention reduced uncached input by **26.9%** while increasing total input by **7.3%**. The production policy also trims on encoded size and allows three other tool images after trimming. The fixture never hit the size trigger. Two pairs of simple colour questions cannot establish architectural accuracy. Output length and elapsed time varied substantially. Measure both on real builds before claiming a speed or cost improvement.

**Closing replies.** Extending the audit above through 09:30 UTC exclusive gave 16 proposal runs with complete usage, including two later runs. Across 1,623 model calls, the 16 calls immediately after submission used 3,955,629 of 13,266,722 uncached tokens (**29.8%**) and 69.8 of 12,734.6 model seconds (**0.55%**). Removing these calls leaves the builder responsible for including uncertainties and missing checks in the submission. A longer summary may change generation cost. Test whether players still understand what to review.

**Programming friction.** The same runs had 20 rejected render sizes and 32 failed preview requests. The [new importer](src/agent/sdk/import.mjs) opened 27 of the 32 requested paths from the current checkouts. Four paths were missing and one was outside the workspace. Files may have changed, so this measures compatibility today. Two requests were Studio paths, now covered by separate current-run tests. We also documented inline Node entry points and validation coverage, and exposed the existing snapshot renderer for repeated local camera checks.

## Next experiments in order

See the [roadmap](ROADMAP.md) for product priorities. For the harness, compare summary usefulness, preview retries, image recall and uncached work per satisfactory proposal on matched builds first. Then [test evidence reuse](ROADMAP.md#experiments-that-could-change-the-harness) after an edit, separate the value of measurements from a separate survey call and test whether the agent can choose a useful time to restart.
