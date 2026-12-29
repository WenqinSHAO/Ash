# Reference alignment and agent presentation

Agreed direction, 28 December 2026. Revisit after observing real builds. Keep this alongside [reference evidence and replay results](REFERENCE_ANNOTATIONS.md) and [Studio priorities](ROADMAP.md).

See the [updated modelling sequence](MODELLING.md) for automatic reference context, camera estimation and how these controls converge in Compare.

## Why

The user wants a world that follows their intentions. A reference annotation is a means of diagnosing a mismatch. Requiring a person to annotate the entire map, validate every inference or pick IDs from a list shifts the work back onto them. Studio should let a person point at either representation, say what seems wrong in ordinary language and let Ash investigate. Precise editing stays available.

Separate two jobs.

1. Ash interprets references, relates them to what it built, and verifies consequential decisions during construction. This work should function without the user opening a special interface.
2. Human review makes an uncertain or contested correspondence visible. Invoke it when it would help someone decide, from a user request or an explicit agent tool. Avoid forcing a split view for a palette, mood, loose object list or every model call.

Fidelity is local and can change over time. One instruction can require strict street topology, approximate footprints and invented shopfronts. An apartment may need measured room dimensions and warmer lighting than its photographs. Prioritise the current request, explicit user corrections and scoped brief. A model inference or a label in an image cannot impose a standing rule. Keep verification effort separate from desired fidelity. Spend extra renders or calls where uncertainty, changed geometry and cost of a mistake justify them. A café chair should not trigger a street survey. A terrain refactor might.

Perception, identity, correspondence, implementation and intended departures can fail independently. A user should not have to diagnose which one failed. In Saint-Louis the named street part and a candidate clearance region differed by 26.32 m. That proves a disagreement within scene records. It says nothing about distance to the photographed street without a checked registration. A stronger vision model may need less help reading the map. Retain the evidence needed to distinguish a model mistake from a context, retrieval, mapping or building mistake.

## Sequence

1. **Agent-directed presentation.** Let Ash privately inspect orbit and perspective views, recommend a specific inspected frame and explain why it matters. Focus on existing selections, instances, parts and groups. Offer temporary highlights and navigation. Never pull the camera out of the user's hands. Return to the previous view, preserve picks and leave bookmarks untouched. Reuse this for explaining problems, presenting edits and eventually camera paths.
2. **Interactive alignment review.** Open a reference alongside an agent-selected scene view, with reasons, uncertainty and an optional question. Keep the scene tree, existing picking tools, navigation and composer. Let rough reference gestures and scene selections travel together with feedback. Make persistent marks optional. Support both entry directions, starting with explicit requests and agent invitations. Use registered overlays only on appropriate plans. Perspective photos may only admit a useful approximation. No automated pose solver required.
3. **Adaptive checks and propagation.** A corrected cathedral location should prompt examination of the square, frontages, roads and vegetation that depended on it. Check nearby and related assumptions selectively using parts, groups, marks and workspace artifacts. Report what is affected, unchanged and uncertain, then plan corrections for normal approval. Propagate investigation, never unapproved edits. Distinguish durable user intent, revisable hypotheses and disposable exploration. Retrieve compact evidence by scene context, avoid duplicating a gallery or importing old chat. Prefer existing structures over a general constraint solver or parallel knowledge graph.
4. **Evaluation and refinement.** Measure as each stage lands. Tune triggers after real use. Compare a street plan, apartment photo, strict drawing, loose style request and intentional deviations. Record model and fixture, correct identities and false matches, held-out geometric error, downstream discrepancies recovered per user correction, false corrections, intervention count, renders, calls, bytes, latency and evidence reuse. Compare models on the same inputs. Scripted and deterministic replays measure the harness separately from model judgement.

## Acceptance examples

- Ask for two views of a problem. The original view stays put until opened. Inspect a detail and step back to the wider context. Returning restores a prior Walk, Fly or Orbit view. A stale snapshot cannot masquerade as the one inspected.
- Ask how Ash matched a street. See the relevant reference with the proposed view and rationale. Point to a different intersection and a scene pin, then explain the mistake in one message without authoring permanent labels.
- Correct one landmark. Ash checks dependent layout assumptions, honours one intentional departure and leaves unrelated structures alone. If the context lacks evidence, Ash names what remains uncertain.
- Ask for a warmer mood. No map calibration, compulsory review or automatic camera motion.

## Stage 1 implementation

`render_view` supports a scene focus (selection, placement IDs, part or group), explicit orbit width in metres, or a perspective eye aimed at a target. `present_view` references the returned view ID after the image reaches a model call. Empty, object-only and edited draft frames are ineligible. Offers are limited to four 4:3 views per turn, with the same zero-based cutaway Studio can reproduce. The run carries the camera, lighting, focus, explanation and snapshot. Chat carries the titles. The interactive view is rendered at Studio resolution on demand. A saved bookmark is a separate user action.

In the scripted chair test four private renders and two shared views produced four saved images. Presenting added no render or image input. The final model call retained two images under the usual rolling limit. Browser coverage checks the original pose before opening, hands-on navigation through Orbit and Fly and restoration without saving a bookmark.

## Stage 2 implementation

Studio can enter review from a reference or a model invitation. A temporary pick has an R number, distinct from a scene selection number. The same reference is attached once per request. A model invitation is checked against the stored presentation and current snapshot. Its reason, question, uncertainty and chosen scene focus are prior hypotheses. The gesture is a pointer. The user's message expresses intent. No permanent correspondence is created by a gesture.

An explicit comparison can offer its initial frame with `present_alignment` and viewId `comparison`, saving a second render. Other camera angles require inspection. Registered plans fit into the 4:3 viewport at uniform scale with letterboxing. Studio drops overlay eligibility on mark book changes. The model still needs to judge whether a requested scene view is useful. Camera matching for ordinary photographs remains approximate.

## Stage 3 implementation

The current task sets the required fidelity. A gesture names evidence. Ash chooses whether to query a placement, compare records, validate a clearance, render or leave a deliberate departure alone. No automatic model round, correction or scene write. Same-snapshot alignment feedback can include up to eight nearby placements, five relevant groups and five related human-reviewed marks, with intentional exceptions first. Up to four individual footprints seed a cheap bounding-box search. Long narrow named features also get a check against potentially displaced scene records. Overlap in plan is a lead to investigate. It cannot establish a collision, purpose or match. Large enclosing objects, other storeys and distant dependencies can be missed. The model still needs scene queries and scoped artifacts for consequential work.

For a later direct selection, retrieve at most two compact prior remarks on the exact placement, placed part or group. Reference and selection numbers stay local to the quote. Mark earlier snapshots for rechecking. Never reattach old images on this path. An unrelated step naming another image skips the parent alignment. Run records expose sceneContext.alignmentBytes separately. The active feedback and prompt guidance count as context, while model calls and image counts are recorded independently.

## Stage 4 baseline

Run `node tests/alignment-bench.mjs` with the local archives. Missing fixtures are skipped. The script reads frozen world revisions and supplies synthetic user picks. It runs the same context assembly without provider calls or image analysis. Timings below are indicative local medians over 21 runs after loading the world, excluding scene focus and model inference.

| Selection | Placements | Overlap candidates | Other nearby leads shown | Feedback bytes | Later recall bytes | Check time |
|---|---:|---:|---:|---:|---:|---:|
| Saint-Louis r37, street part | 481 | 4 | 4 | 1,461 | 409 | 7.43 ms |
| Apartment r20, desk | 36 | 2 | 2 | 1,197 | 372 | 0.12 ms |

- In the street test we supply the later ref-0042 mark-9 label to investigate the earlier failure. The accepted clearance check found zero issues for three known frontage placements. Replacing just that corridor with the r36 protected definition in memory found all three. A single road selection surfaced all three in the first four bounding-box overlaps. The other candidate was a lamp. Another 57 nearby placements competed for the remaining four slots. The 26.32 m warning measures disagreement between scene records. The test does not locate the street in the satellite image.
- The desk returned the monitor and desk lamp as overlaps, plus two bags nearby. No bed. This measures locality with a simulated pointer, not interpretation of the photograph or proof that anything needs moving.
- Explicit appearance, invention and intentional departure fixtures suppressed the spatial search. Changed snapshots suppressed fresh bounds. A different selection recalled zero prior feedback bytes. The harness tests also cover one reference attachment on feedback, zero extra images on recall and exclusion from a step using a different reference.
- The rotated drawing fixture in `tests/reference-comparison.test.ts` projects three exact synthetic anchors with zero held-out error. A two-point fit cannot supply that independent check. Run `node tests/reference-bench.mjs` for the separate unregistered map experiment. The image seeds are selected by hand.
- `node tests/studio-browser.mjs` exercises both entry points, matched overlay, camera restoration, reopening with unsent picks and a single message containing both sides of the comparison. The agent is scripted.

### Next real trial

For each model, start from identical snapshots and references. Give each model the same fidelity instructions and accepted departures. Keep the scoring labels and independent control points hidden. Compare the same task with plain chat, then a single correspondence correction. Score the proposed view, landmark identities, corrections recovered, missed dependencies and unintended changes before revealing the remaining controls. Record the user's interventions and use run metadata for renders, request bytes, calls and latency. Keep perception errors separate from retrieval misses and unsupported claims of verification. No live model improvement is established by these replays.

## Illustrated review after the first live comparison

The first built-in match request on ref-0042, archived as `run-my75ea75-1732`, used deepseek-flash, 16 model calls and 29 tool calls. The agent did inspect the accepted world. It tried to present a comparison five times. Studio rejected a square frame, two long reasons and one long uncertainty. The fifth attempt succeeded. The result nevertheless looked text-only. A button came after 7,556 characters, the selected reference polygon had no paired scene highlight, and clicking a citation left the scene.

The explicit match request should return a visual artifact whenever a usable inspected frame exists. Guarantee the entry point, preserve uncertainty about correspondence. The user can read a short explanation, see both images, choose a pair and send a correction. For routine construction Ash can still decide whether the cost of visual review is justified.

- Studio leads with the actual saved render alongside the reference. Longer reports fold. The camera changes when the user opens a presented view. Orthographic frames fit by expanding the visible area at uniform scale. Studio shortens oversized captions with an ellipsis. Perspective frames still require 4:3.
- Ash can present up to six pairs using marks or temporary image points and explicit scene targets. Distinguish model-proposed, saved and heuristic links. Letters travel with the active view and feedback. A temporary pointer never confirms a mapping. The server resolves letters again against stored evidence.
- If a successful comparison omits the requested presentation, surface the existing nonempty comparison frame as a labelled Studio overview. An empty scene has no matching scene image. No silent retries or new renders. For older reports, derive only candidates for cited marks on the same snapshot and mark version. Skip stale targets. Prioritise the primary mark and conflicting records.
- Clicking a citation or a search result keeps the live scene available. Editing vertices, wording, fidelity or a scene link happens inside the reference panel. Explicit saves use the normal version checks. The dedicated editor remains available for advanced authoring.
- The archived example recovers one linked pair and five candidates without writing the project or calling the model. The first square frame and oversized fields now pass presentation validation in isolation. The replay does not predict how many calls a future model would make or whether it would choose the right view. Reproduce with `node tests/alignment-bench.mjs` while the mark version is unchanged.

## Correcting the relationship as a batch

The Saint-Louis user rejected all six displayed matches. The recovery count measured available leads. It gave no evidence of correct interpretation. A pairing can fail on the reference outline, the scene target or the meaning itself. The reviewer may also know that an important concept is absent from both lists. Editing one persistent mark at a time changes the evidence version, and can invalidate the comparison being reviewed.

The correction panel therefore keeps a working set of lettered alternatives for one view. New pairs can start from either side or a verbal concept. A user can reject a match without supplying its replacement. Unchanged sides remain unconfirmed. Keep explicit saved-mark edits separate. A joint inference request is a single read-only comparison. Suppress automatic reintroduction of disputed candidates in its fallback. Preserve input letters through the revised presentation, including open questions and omitted rows. Inferred refinements stay separate from the user's evidence.

Scene picks are re-resolved against the accepted snapshot. Area samples give bounds and a limited list of hits. Pins, lines and outlines give world coordinates. Any supplied image coordinates are pointers, never survey anchors. A batch uses the same reference attachment and one comparison frame, framed around corrected scene geometry for an unregistered reference. Further model calls and inspection tools remain discretionary.

Browser replay on a disposable copy of the archived ref-0042 comparison exercised six corrections and a new pair in one request. It included an area, a road line on each side, four rejections and a new entrance point. The saved mark version remained 23. Scripted regression tests cover a revised presentation, stale evidence, standalone additions and read-only enforcement. These exercise the interface and context. Evaluate the correctness of inferred identities separately with the user.

## When the explanation and illustration diverge

In the December 28 ref-0042 review, the model described the smaller square correctly but supplied its fountain as a point. It also replaced two other drawn regions with individual instances. The presentation tool allowed explicit overrides. The system prompt assigned labels by output order even on a correction turn. C described a partial match while the UI highlighted the whole parterre again. Another saved mark suggested that same target. Successful delivery of all seven corrections proved insufficient.

A correction asks Ash to diagnose the discrepancy. Preserve the letter and direct observations, separate scene edits from interpretation errors, check related features and identify a concrete next step. A suggestion can disagree with the user. It must remain inspectable separately. Paired records are removed from the review's ordinary mark retrieval and comparison pages. Supply each reference shape, note, scene evidence and any unconfirmed prior in the same row. The harness computes XY discrepancies and potential neighbours per letter. Bounds and their overlap indicate scale and possible leads only. They do not establish registration or semantic identity.

A challenged target repeated in full remains unresolved. To suggest a partial match, Ash can return a smaller sceneXY rectangle within the named target's bounds. An omitted feature remains available for follow-up. Model-authored suggestions and saved annotations are independent. Reassessing a reviewed view reuses the recorded corrections on the same scene snapshot and mark version. This has no effect on a fresh comparison started from the reference library.

Run `node tests/alignment-bench.mjs` with the local archive to replay the recorded tool arguments. On the original snapshot, three of three submitted scene drawings survive, up from zero. A's rectangle covers 9.3% of the prior target's rectangle. C and F remain open. No model is called. For a live evaluation, measure separately whether the reply identifies the mistaken assumption, checks adjacent features, accounts for uncertainty and proposes an appropriate next action for each disputed area.
