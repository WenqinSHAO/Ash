# A modelling companion for the player, a programmable environment for the agent

Agreed 29 December 2026. Revisit priorities after real editing sessions on the apartment, cathedral and wider Saint-Louis neighbourhood. Preserve quick, playful edits. A request to put down a chair should stay cheap. A question about a façade might merit several measured views.

## Why this sequence

The first 12 runs of the Saint-Louis silhouette plan through step 5c used 564 tools. There were 148 calculations, 90 renders, 69 script reads and 51 artifact reads. Six proposals were accepted. The first edit in those construction turns came at calls 33, 32, 36, 32, 32 and 35. Model waits took roughly 66 minutes including a five-minute stall, local tools roughly 74 seconds. Nineteen of 28 failed calls came from calculations. Repeated investigation is the main opportunity. An original calculation that changes a decision is often worth its cost.

At r86, step 5c saved the survey `slfit86`. Its last two calls built and placed a small folded lead stop at a 132 mm roof gap. Ash lost the draft after 300 seconds without an app-server event, ten calls short of the regular tool limit. The result illustrates two separate needs. Preserve unfinished work, and help the agent consider whether a tiny unseen junction deserves attention before major silhouette errors. The evidence supports an idle timeout. Its upstream cause is unknown.

## Revised sequence after the first geometry tools

The player should be able to build, compare and review without managing an annotation database. Keep one live scene, the existing comparison surface, scene tree, selections, chat and approval flow. Additional representations belong inside those experiences. The player supplies meaning in ordinary language. Ash interprets, investigates and explains. The engine computes geometry and keeps evidence traceable. Preserve the general programming interface alongside built-ins.

1. **Remember the reference.** Retain what the user said when sharing a photo, including position, direction, time, posture and linked pins. Keep original words separate from estimates. Reuse earlier descriptions without replaying unrelated work. Support corrections, historical locations and selective retrieval. Start cheaply. A mood image needs no camera analysis.
2. **Estimate and check cameras.** Use explicit observations and existing semantic geometry to suggest plausible viewpoints. Check projections, occlusion and independent landmarks. Compare alternatives. A poor fit can indicate camera, model or interpretation error. Never quietly move a historical camera to accommodate a changed object. Start these primitives alongside reference memory.
3. **Simplify Compare.** Converge reference alignment, paired corrections, map overlays, agent views and proposal inspection on common navigation and feedback. Keep the current view until invited, make inspected viewpoints easy to reopen, and restore the previous camera. Allow an approximate side-by-side match without implying registration. Keep precise annotation editing available on demand.
4. **Share drawings.** Bring plans, elevations, sections and silhouettes to the same comparison surface. Use existing picks and plain language for dimension feedback. Distinguish measured, inferred and intended dimensions. Offer a cheap outline before costly detail where useful.
5. **Guide adaptively.** Teach through choices explained in context. Help with briefs, massing and checks when the user benefits. No mandatory building sequence. Preserve direct creative edits and explicit proposal review.

Evaluate against apartment shots with known camera hints first, then street photos and the cathedral. Check for cross-photo leakage, anchor drift, visibility on held-out landmarks, user interventions, context bytes, latency and unnecessary renders. Include unrelated references and deliberate deviations. Replay tests establish engine behaviour. Assess interpretation quality in separate model trials.

## Original priorities and design constraints

1. **Reliability and recovery.** Distinguish inactivity, transport errors, account limits and exhausted Ash budgets. Keep actionable diagnostics without raw provider streams or secrets. Checkpoint private changes and notes. Resume only on the correct project snapshot and task with current locks and validation. Preserve explicit proposal review, support starting fresh and never replay side effects. Test interruption, restart, stale versions including undo and divergent edits, and real provider timeouts using synthetic fixtures.
2. **Composable operations and discovery.** A compact index should show common operations, then reveal signatures, limits and examples on demand. Share implementations across direct tools and scripts. Start with sections and profiles, junction inspection, hiding assemblies, visibility, camera comparisons and scoped assembly queries. Keep lower-level voxel access, transforms, occupancy and rays available to compose new analyses. Let specialists program novel operations. Trace failed calls and repeated probes before adding more tools.
3. **Shared drawings and evidence.** Build alongside geometry operations. Generate plans, orthographic elevations, cuts and annotated dimensions from the world. Match to photographs and design alternatives. Visually distinguish measured geometry, uncertain estimates and user-confirmed intentions. Preserve source, units, confidence, dependencies and viewpoint. A selected dimension plus ordinary language should carry both exact context and intent. Recompute affected measurements after edits. Use the same camera and denominator when comparing. Unregistered images alone establish no metric scale.
4. **Adaptive briefs and teaching.** Infer a lightweight, editable brief during complex planning. Include intent, evidence, fidelity, creative latitude, protected elements, current focus, visible success criteria, deferred details and unknowns. Keep assumptions separate from user instructions. Suggest survey, massing, structure, detail and finish independently per assembly. Explain useful techniques through illustrated choices. Let a player start with a window or invent a city. Stage and projected error inform recommendations only. Enforce data integrity, explicit constraints and review boundaries. Show the decision and evidence without storing private reasoning.
5. **Learn from trajectories.** Separate disposable scripts, reusable project procedures and built-in operations. Promote according to recurrence across projects, computational cost, correctness and generality. Include user intention and discoveries during construction as signals for reusable spatial groups. Avoid turning a cathedral-specific trick into a universal rule.

## How to tell if it helps

- Replay a stalled step after a script and placement. Measure retained draft fidelity, calls to first useful work, successful review, duplicate effects and recovery on stale state. Verify zero accepted-world changes without approval.
- For each tool compare an equivalent scripted baseline on synthetic shapes and on different projects. Track missed gaps, false positives, calls, bytes, provider wait, engine time and retries. Keep manual inspection available and compare visible outcomes at fixed viewpoints.
- For measured drawings start with the north elevation, tower faces and column cuts, an apartment doorway and a street frontage. Compare measurement accuracy, conflicting observations exposed and whether a user can point at a discrepancy and resolve it. Track wrong assumptions, corrections, reversals and time to the first useful preview. Include creative prompts where free invention is the right outcome.
- Record backend, snapshot, camera, inputs and cache conditions. Separate observed results from expectations. Never substitute raw tool counts or cross-provider token totals for quality.

## First implementation and evidence

**Recovery.** Studio now checkpoints private plan geometry separately from accepted revisions and only offers recovery for the same attempt, snapshot and unlocked edits. A restart fixture interrupted after creating and placing a roof repair, then resumed to one pending review. Zero edit calls were replayed. A different snapshot at the same revision and a conflicting proposal both blocked recovery. A pre-checkpoint failure such as the original 5c can still use its notes when retried. The lost geometry cannot be recovered from those notes alone.

**Sections.** Run `node tests/profile-bench.mjs` with the local snapshots below. The sweep samples every 20 mm and refines each discovered opening with two rays. Seeded rays get the extra information of a point inside the gap. A profile starts with just the line. Each strategy runs in one sandbox calculation. Times are medians of five fresh calculations with the world already loaded, including process startup. All values are local measurements without model calls.

| Vertical cut | Sweep queries / ms | Seeded queries / ms | Profile queries / ms | Interior opening |
| --- | ---: | ---: | ---: | --- |
| Synthetic plates | 10 / 56 | 2 / 51 | 1 / 50 | 4 mm missed by sweep |
| Saint-Louis r86, east choir roof | 42 / 103 | 2 / 89 | 1 / 90 | 132 mm |
| Apartment r59, office chair centre | 104 / 100 | 2 / 93 | 1 / 87 | 50 mm |

The Saint-Louis snapshot was `snapshot-my8fg4ez-a66d`, the apartment `snapshot-my5m46yp-4b25`. The latter cut sees open space under the chair centre. Other cuts are needed to check the feet. A single opening does not establish a defect. The same applies to inferred roof details.

A second replay checked local choir layers 14, 39, 55 and 66 over 56 × 34 cells per layer. The original loop would need 7,616 samples against a 1,024-query allowance. Four local slices matched all 7,616 stored cells. The resulting 8,033-byte mask exceeds the inline result allowance. Reduce it to counts, spans or exceptions in the calculation, or reuse its result handle.

The benefit measured here is coverage within one calculation. Whether Ash chooses these tools, saves provider time or makes better modelling decisions still needs live trials. Compare repeat survey calls and time to the first reviewable shape. Next investigate repeated camera rays and visibility, then connect measured cuts to drawings the player can discuss.

## Reference and lens evidence

A photograph may disagree with the model because of focal length, frame proportions or cropping. Keep these questions separate from where the photographer stood. The camera stores the vertical field of view and frame dimensions. Studio and the agent share one conversion to 35 mm equivalent focal length using diagonal angle of view. Lens adjustments do not translate the camera. Orthographic drawings have no focal length.

- Replayed the apartment history through kitchen request `m-my4i1iqo-e1a1` with `node tests/photo-bench.mjs`. Recovered descriptions for references 3–25 and 14 explicit historical anchors. The other nine have no unambiguous placement or pin in the recognised source clause. The JPEGs include 17 portrait and six landscape frames. No focal length or 35 mm equivalent tag was present. A five-photo kitchen prompt added 662 bytes of photo context. An unrelated prompt added zero.
- The lens fit keeps position and orientation fixed. It estimates one centred focal scale by least squares in image-height units. Fit at least two separated points and check another on independent evidence. Inspect geometry in front of each point. A perfect projection can still be hidden by a wall. Tests recover focal length for 20 ideal synthetic combinations of frame and lens. A 40-unit vertical error on a held-out point stays visible without changing the fit.
- Browser replay saved a 32 mm portrait frame during review, switched back and forth and verified both the eye and equivalent lens in a 576 × 1024 PNG. This checks rendering consistency. It does not evaluate vision quality on real photos.

Next evaluate whether Ash chooses useful landmarks, varies framing before blaming geometry and reuses a photograph across edits. The current matcher recognises selected English descriptions and carries an inspected camera forward as an estimate. It does not automatically solve camera position, distortion, cropping or intent from arbitrary photos. Keep any future pose search advisory, bounded and selective.
