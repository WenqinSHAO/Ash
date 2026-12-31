# Code review · 31 December 2026

**All six findings were fixed in `3d9fad9`.** The original review covered `d417ec4` through `3e5d92c`. Scripted model replies reproduced each issue again on `8c1d485`. The cases below explain how to recognise the failures and what the current harness guarantees. They do not measure how frequently a model encounters them.

Run the [request and proposal regressions](../tests/harness-robustness.test.ts) and [context renewal tests](../tests/session-window.test.ts) on a Linux host with Bubblewrap.

```sh
node --test tests/harness-robustness.test.ts tests/session-window.test.ts
```

The [Studio guide](../README.md) explains player controls. The [engineering guide](../CORE_CONTRACT.md) describes the runtime contract and the [roadmap](../ROADMAP.md) lists the remaining experiments.

## What worked

- **Review isolates changes.** Local simulations operate on a snapshot. Staging uses the session. A pending proposal leaves the accepted world alone. In the failed correction below the original proposal survived. The regression tests preserve this separation.
- **Recovery has a useful boundary.** [Draft restoration](../src/agent/recovery.ts) checks snapshot identity and locks, then validates saved voxel buffers. [Store writes](../src/store/project.ts) put blobs before the manifest. [Studio tests](../tests/app.test.ts) cover a wrong project, changed snapshot and repeated resume. Keep a new timed run distinct from a renewal inside a run.
- **The agent can choose the right level of effort.** The [SDK](../src/agent/scene-sdk.mjs) shares placement logic with Ash. Direct tools can stage a simple move without a program. [The extended build test](../tests/resources.test.ts) stages a proposal beyond the former call counts. The acceptance decision remains with the player.
- **Intent has an owner.** [Instruction changes](../src/agent/context.ts) validate scope and source quotes, keep suggestions inactive and check the target again on replacement. Exact words still leave duration and intent open to interpretation.

## 1. A correction can disappear after a successful reply

A review comment starts with the existing proposal’s pending edits. A scripted builder moved one placement and answered “Done” without submitting. The player still saw the old proposal.

The [harness](../src/agent/harness.ts) now checks for changes relative to the starting draft on every exit. A question with no edits needs no card. If the builder stops after changing the draft and time and calls remain, Ash gives it one opportunity to submit a replacement. Failure identifies the proposal still pending. Unsubmitted corrections have no private checkpoint. A successful replacement preserves prior acceptance decisions.

## 2. The planner can see a drawing that the builder cannot

A plan for an arch included a marked frame during planning and lost it on approval. The builder received only the new viewport.

The [plan request](../src/agent/plan.ts) now points to the saved PNG with its strokes, snapshot, scene key, camera and review scope. Plan revision, splitting, execution and context renewal retain this evidence. A new drawing replaces the previous one for the revised plan. Older plans can recover a drawing from the planning run if it exists. An unavailable saved image raises an explicit error. The original drawing and current viewport are labelled separately. A camera move never reprojects the strokes.

## 3. A large first batch can defeat context renewal

A 32,000-token test window renewed after a 28,000-token prompt. The first new exchange added 90,000 ASCII characters to a 7,500-token prompt. The old guard ignored the resulting estimate of over 42,000 tokens.

The [window manager](../src/agent/session-window.ts) now archives the complete exchange before checking whether the fixed prompt itself is large. Above 93.75% of the window, the inline batch gives way to its archive path. The continuation retains that path. The same deadline, draft and tool budget apply. The limit is a working estimate. It cannot shrink an oversized initial request.

## 4. A batched command can run after submission

A response submitted a proposal and then ran a Bash command that wrote a marker into the persistent checkout.

Successful submission closes tool dispatch. Each remaining call in that response gets a skipped result with its original ID. The run lists those requests in `skippedTools`. They consume no tool budget and do not enter execution statistics. A rejected submission leaves the draft open for repair.

## 5. An optional report can make a submitted build look failed

A provider timeout during the closing reply once left a real proposal paired with an error in the saved run.

The saved proposal now determines success. Chat falls back to the proposal summary. The run preserves the failed call’s timing, any available usage and a separate `reportWarning`. [Project history](../src/eval/project.ts) counts those warnings and skipped tool requests separately. Pre-submission failures still count as errors. Existing records keep their original status.

## 6. A new project cannot inspect its first model directly

The initial empty library removed `inspect_object` for the whole turn. Staging a first cube did not restore it.

[Workspace and Hybrid](../src/agent/coding-workspace.ts) keep inspection available throughout a build. Before the model exists the tool reports a missing draft object. After staging it reads the new model immediately. SDK-first retains its smaller menu.

## Measurement and review limits

- At the original review, TypeScript and all **274** repository tests passed with no skips on Node 24.16.0. The reproductions above used temporary fixtures and scripted responses outside the suite. They establish possible failures. Their frequency in ordinary builds remains unknown.
- After the fixes in `3d9fad9`, all **297** tests passed with no skips. TypeScript and the Studio browser test on disposable projects also passed.
- Recounting the 48 saved [Quay builds](../RETROSPECTIVE.md#does-solving-the-survey-first-pay-for-itself) reproduced the reported exact and checked counts, calls, input and output with the note writer charged to each note strategy. The [scorer](../src/eval/choice.ts) checks eye positions and the presence of two numbers. It cannot tell whether the camera faced the subject or the counts were assigned to the right sides. Keep independent geometry scoring and add a view check before comparing review quality.
- Scope was the changed harness and its integration points. No live player session, provider traffic, new renderer benchmark or comprehensive security audit was part of this review.

### What does a repeated shell snapshot cost?

Every [shell command](../src/agent/coding-workspace.ts) refreshes the [scene export](../src/agent/coding-workspace.ts). Ash reuses voxel buffers by hash and writes every script and the scene JSON again. To isolate that cost, I timed `CodingWorkspace.snapshot()` on temporary local projects with distinct model IDs, one placement per model and the synthetic Quay sign script padded to 1,024 characters. I reused the same geometry, kept the scene unchanged, alternated the order of the three sizes and discarded two warm-ups after the initial export.

| Models | Initial export, one sample | Repeated export, median of 31 | 95th percentile |
|---:|---:|---:|---:|
| 10 | 1.97 ms | 0.14 ms | 0.19 ms |
| 100 | 3.99 ms | 1.24 ms | 1.64 ms |
| 500 | 25.49 ms | 6.57 ms | 9.33 ms |

Repeated work grows with the model library even when nothing changes. This fixture excludes large references, real city geometry, process startup, the command itself, rendering and model latency. The measured cost alone gives little reason to prioritize an export cache. Profile a real slow interaction before attributing navigation delays to the agent workspace.
