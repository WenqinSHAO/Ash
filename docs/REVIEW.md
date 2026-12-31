# Code review · 31 December 2026

**Fix the way Ash finishes a correction first.** A player can receive a success message while still looking at the earlier proposal. The next priority is preserving the player’s drawing when a build becomes a plan. Both problems can waste a good model response.

This review covers the workspace branch from `d417ec4` through `3e5d92c`. It follows a request through Studio, model calls, the coding workspace, review, recovery and measurement. The findings below describe that snapshot. The [roadmap](../ROADMAP.md) tracks priorities. The [engineering guide](../CORE_CONTRACT.md) explains the intended behaviour.

| Order | Finding | Effect |
|---|---|---|
| 1 · High | [Unsubmitted correction](#1-a-correction-can-disappear-after-a-successful-reply) | The player may accept the old version by mistake. |
| 2 · High | [Sketch lost between planning and execution](#2-the-planner-can-see-a-drawing-that-the-builder-cannot) | An approved step can lack the evidence needed to reproduce a shape. |
| 3 · Medium | [Renewal skips a large tool result](#3-a-large-first-batch-can-defeat-context-renewal) | An oversized request can reach the provider despite local pressure detection. |
| 4 · Medium | [Tools run after submission](#4-a-batched-command-can-run-after-submission) | Saved working files can diverge from the submitted work. |
| 5 · Medium | [Proposal and run status disagree](#5-an-optional-report-can-make-a-submitted-build-look-failed) | The player and the evaluation report get different completion signals. |
| 6 · Low | [First model lacks direct inspection](#6-a-new-project-cannot-inspect-its-first-model-directly) | A new builder needs an SDK workaround. |

## What worked

- **Review isolates changes.** Local simulations operate on a snapshot. Staging uses the session. A pending proposal leaves the accepted world alone. In the failed correction below the original proposal survived. Keep this separation in any repair.
- **Recovery has a useful boundary.** [Draft restoration](../src/agent/recovery.ts) checks snapshot identity and locks, then validates saved voxel buffers. [Store writes](../src/store/project.ts#L693) put blobs before the manifest. [Studio tests](../tests/app.test.ts#L1727) cover a wrong project, changed snapshot and repeated resume. Keep a new timed run distinct from a renewal inside a run.
- **The agent can choose the right level of effort.** The [SDK](../src/agent/scene-sdk.mjs) shares placement logic with Ash. Direct tools can stage a simple move without a program. [The extended build test](../tests/resources.test.ts) stages a proposal beyond the former call counts. The acceptance decision remains with the player.
- **Intent has an owner.** [Instruction changes](../src/agent/context.ts#L22) validate scope and source quotes, keep suggestions inactive and check the target again on replacement. Exact words still leave duration and intent open to interpretation.

## 1. A correction can disappear after a successful reply

**Reproduced with direct Hybrid and a scripted client.** Stage a cube and a placement, submit them and leave both pending. Start a request with that `revisingProposalId`. Have the client successfully move the placement with `edit_scene`, then reply “Done” without calling `submit_proposal`. The run returned `ok`, no proposal ID and no private draft. The old proposal was still pending with its original placement.

[Request classification](../src/agent/harness.ts#L672) excludes review comments from [standalone checkpoints](../src/agent/harness.ts#L750). The [exit check](../src/agent/harness.ts#L1496) also uses checkpoint eligibility to decide whether to report unfinished edits on an ordinary text finish. [The session](../src/agent/session.ts#L1103) can already tell inherited changes from new edits.

**Repair and test.** Check for newly staged work on every exit without a submission, independently of checkpoint eligibility. Give the agent a chance to submit if appropriate. Otherwise say the correction was unfinished and identify which proposal remains pending. Test an edited comment, a question with no edits, a valid replacement and a partial prior acceptance. A question must still finish without a new card.

## 2. The planner can see a drawing that the builder cannot

**Reproduced with the Scene harness.** Send “Plan first. Build the arch to this outline” with a two-point stroke over a synthetic 256 × 256 frame. Save a two-step plan with “Measure the outline in the sketch” first. Approve and start that step. The first model input carried the image and stroke coordinates. The step input carried neither. The original drawing still exists in the planning run.

[Plan creation](../src/agent/harness.ts#L1251) saves references, selections and alignment. [The plan request](../src/agent/plan.ts#L37) has no sketch pointer. [Step launch](../src/app/server.ts#L773) supplies a viewport, which can differ from the one used to draw. The Hybrid [chat index](../src/agent/coding-workspace.ts#L138) exposes message text and IDs, omitting the drawing. An uploaded reference image follows a separate path.

**Repair and test.** Carry a reference to the original drawing with its snapshot, review side and camera. Make it retrievable from relevant steps, including after a split. Reopen after an intervening edit and camera move. The builder should be able to inspect the original marked frame and distinguish it from a current render. Never apply old pixel coordinates to a new angle.

## 3. A large first batch can defeat context renewal

**Reproduced at the window manager boundary.** Start a 32,000-token Studio window, supply a 28,000-token usage reading, write a note and renew. On the first fresh exchange supply a 7,500-token input reading and 90,000 ASCII characters of new tool text. Ash recorded a projected 42,127 tokens, left the batch inline and requested no handoff. This tests the estimate. No oversized provider request was sent.

[The guard](../src/agent/session-window.ts#L67) avoids renewing repeatedly when the seed alone is large. It also skips the [oversize fallback](../src/agent/session-window.ts#L74) for new results on that exchange.

**Repair and test.** Separate fixed seed cost from new material. Preserve the archive pointer when a batch is too large and avoid repeating its actions. Check a large first batch, an ordinary first batch, a seed already above threshold and a second renewal without looping. Keep the same deadline.

## 4. A batched command can run after submission

**Reproduced with Bubblewrap.** Return `submit_proposal` and then `bash` writing a marker file in one model response. Both succeeded. The file appeared in the persistent test checkout. The proposal stayed pending and the accepted scene was unchanged.

[Dispatch](../src/agent/harness.ts#L1415) visits every call in the same response. [Shell commands](../src/agent/harness.ts#L1132) bypass the session’s individual mutation guards. A tool-free next reply only addresses a later batch.

**Repair and test.** After successful submission, return a skipped result for each remaining tool call ID without dispatching it. Cover shell writes, edits, a rejected submission followed by a repair and a valid batch that ends with submission.

## 5. An optional report can make a submitted build look failed

**Reproduced by failing the final mock call.** The proposal existed and the player received the review message. The saved run had status `error`. [The harness](../src/agent/harness.ts#L1446) asks for optional prose after submission, [chat](../src/agent/harness.ts#L1546) suppresses the error when a proposal exists, and the [run record](../src/agent/harness.ts#L1577) preserves it. [Project history](../src/eval/project.ts#L102) counts errors and outcomes independently.

**Repair and test.** Preserve both facts. Use a submitted outcome with a separate final-report warning, or skip the extra call when the summary suffices. Simulate a timeout before and after submission. Only the first case should offer recovery of unsubmitted work. Both attempts should retain cost and latency.

## 6. A new project cannot inspect its first model directly

**Reproduced in an empty Hybrid project.** Build a cube from a file, then request `inspect_object` for the newly staged cube. The harness returns “tool unavailable in the coding workspace.” The SDK can still read the cube. [Tool selection](../src/agent/harness.ts#L963) checks the initial library once, and [dispatch](../src/agent/harness.ts#L1106) enforces that initial menu.

**Repair and test.** Keep the tool available in build modes that can create a model. Test an empty library before and after staging, and keep SDK-first’s intentionally smaller menu intact.

## Measurement and review limits

- TypeScript passed. All **274** repository tests passed with no skips on Node 24.16.0. The reproductions above used temporary fixtures and scripted responses outside the suite. They establish possible failures. Their frequency in ordinary builds remains unknown.
- Recounting the 48 saved [Quay builds](../RETROSPECTIVE.md#does-solving-the-survey-first-pay-for-itself) reproduced the reported exact and checked counts, calls, input and output with the note writer charged to each note strategy. The [scorer](../src/eval/choice.ts#L82) checks eye positions and the presence of two numbers. It cannot tell whether the camera faced the subject or the counts were assigned to the right sides. Keep independent geometry scoring and add a view check before comparing review quality.
- Scope was the changed harness and its integration points. No live player session, provider traffic, new renderer benchmark or comprehensive security audit was part of this review.

### What does a repeated shell snapshot cost?

Every [shell command](../src/agent/coding-workspace.ts#L188) refreshes the [scene export](../src/agent/coding-workspace.ts#L146). Ash reuses voxel buffers by hash and writes every script and the scene JSON again. To isolate that cost, I timed `CodingWorkspace.snapshot()` on temporary local projects with distinct model IDs, one placement per model and the synthetic Quay sign script padded to 1,024 characters. I reused the same geometry, kept the scene unchanged, alternated the order of the three sizes and discarded two warm-ups after the initial export.

| Models | Initial export, one sample | Repeated export, median of 31 | 95th percentile |
|---:|---:|---:|---:|
| 10 | 1.97 ms | 0.14 ms | 0.19 ms |
| 100 | 3.99 ms | 1.24 ms | 1.64 ms |
| 500 | 25.49 ms | 6.57 ms | 9.33 ms |

Repeated work grows with the model library even when nothing changes. This fixture excludes large references, real city geometry, process startup, the command itself, rendering and model latency. The measured cost alone gives little reason to prioritize an export cache. Profile a real slow interaction before attributing navigation delays to the agent workspace.
