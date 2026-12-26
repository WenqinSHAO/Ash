# Ash priorities · 26 December 2026

Revisit after each round of real scene editing. Compare apartment interiors, Saint-Louis and small synthetic fixtures. Record time, correctness and cost together. Promote a follow-up when the evidence warrants it.

## Current cycle · Review and studio

1. Make one design decision intelligible at a time. Show the real changes to models and placements, preserve camera position across Before / After, isolate a change in context and visualize differences. Keep shared-model effects explicit. Use one scope for the chat row, viewport, decisions and revision comments. Group dependencies, preserve instance identity and avoid guessing at ambiguous replacements.
2. Keep the viewport for inspection, chat for explanations and the composer for actions. Make plan progress read-only, expandable and bounded. Give selection individual outlines in the rendered snapshot. Keep the pixel aesthetic in the chrome, thumbnails and controls while retaining readable text.
3. Exercise first additions, last removals, moves, shared models, replacements, group edits, partial decisions, conflicts, revision comments and long plans. Check one-click inspection, zero camera drift, zero unrelated edits in isolated previews, no extra model calls, usable chat space and no stale picks. Track time to identify and decide on changes in real sessions.

### Verification on the combined branch

- `npm run typecheck`, 99 automated tests and `node tests/studio-browser.mjs` passed. The browser test uses scripted tools and checks plan approval, real pointer picks, two selection labels, scoped comparison, partial decisions and progression to the next step.
- A replay on a disposable apartment copy at revision 34 grouped 12 bathroom operations into five decisions. Three one-for-one refinements grouped automatically. The old and new pendant models had different IDs and no recorded link. New proposals can link swaps through `submit_proposal.replacements`.
- At 1440 × 940 and 1024 × 690 browser test window settings, the expanded plan stayed within its panel. Repeating After → Before → After for the hamper after warming the cache made zero additional render requests. Diff measures visible pixels. Check occluded areas from another angle or adjust the temporary clip.
- Still to measure in ordinary use are time to identify and review a change, mistaken decisions and how reliably live agents link replacements. Use those observations to reprioritize.

## Project brief and working context · brief-v1

- The accepted scene, scripts, semantics, plans and pending proposals remain authoritative. A small project brief keeps standing user instructions editable and scoped. Scene chat can save an exact quote with provenance. The model judges intent and scope, and the user can correct or undo it. Inferred rules stay out of the brief.
- Assemble fresh context for independent targets. Use the last exchange for untargeted follow-ups, with outcomes and older messages available on demand. Keep attached photos and a small reference catalog. No general auto-compaction or second classifier call.
- The kitchen incident ended in a provider output limit after nine inspection calls and zero edits. Explicit planning and some broad multi-reference builds now receive a planning-only prompt and tool set. A provider output limit before edits can switch a direct turn into planning once. Log why a turn was routed and whether a card was saved. Watch false triggers and missed plans, especially in other languages.
- Read-only paired measurements of untargeted overview bytes on the same snapshot fell from 25,818 to 1,671 for the apartment (revision 37, 67 models) and 24,222 to 1,277 for Saint-Louis (revision 10, 54 models). All model IDs remained visible. This excludes images, system prompts, tools and subsequent calls.
- Fifty scripted alternating requests kept prompt bytes constant per target. The tests check rule inclusion and isolation, retrieval, overwrite and undo, plan delivery and safe recovery. They test what reaches the model. Measure live instruction following, extra lookup calls and total cost separately.

### Re-evaluate after ordinary use

Baseline from ten successful multi-call apartment runs (focus-v1, mixed tasks and attachments) was 19,936 median initial prompt tokens, 86,866 median final, 162,317 maximum and 93% aggregate prompt cache hits. Re-measure by task family. Track uncached input per successful edit, latency, peak tokens, tool calls, proposal delivery, follow-up accuracy, preference recall and leakage. Use `npm run eval:project -- projects/<name> --history`. Compare similar tasks with similar photos and report complete samples. Review missed follow-ups, local overrides and contradictory instructions. Check whether model-selected scopes or rules applied to newly discovered targets need better coverage.

Defer rolling summaries, inferred preference suggestions and tool history rewriting. No repeated identical large text results were found among the complete apartment tool records checked (over 1,000 and under 6,000 characters, excluding errors). Longer clipped records were inconclusive. Before adding compaction, measure stale scripts, obsolete measurements and cache loss within individual turns.

## Revisit later

- Review remaining spatial organization questions in [RESEARCH.md](RESEARCH.md#deferred-pending-a-project-wide-review) against actual editing behaviour.
- Reassess rendering and navigation with the next user observations and existing performance benchmarks.
