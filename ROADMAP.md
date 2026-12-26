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

## Next candidate · Project memory and working context

The accepted scene, scripts, semantics, plans and pending proposals are authoritative. Preserve durable user intent in an editable project brief with source messages, scope, undo and supersession. Retrieve global rules every turn and local rules for the targeted room, model or collection. Distinguish temporary experiments and exceptions. Let the existing agent record explicit preferences even without a geometry edit. Surface inferred preferences for review.

Assemble fresh context for independent requests. Keep follow-up referents and the active review target explicit. Fetch historical detail on demand. Benchmark before introducing rolling summaries. Within a long turn, test bounded tool outputs, invalidating stale measurements, deduplicating old scripts and keeping a concise draft ledger. Protect cache reuse and exact constraints.

Baseline from ten successful multi-call apartment runs (focus-v1, mixed tasks and attachments) was 19,936 median initial prompt tokens, 86,866 median final, 162,317 maximum and 93% aggregate prompt cache hits. Re-measure by task family. Track uncached input per successful edit, latency, peak tokens, tool calls, proposal delivery, follow-up accuracy, preference recall and leakage. Replay fifty mixed edits including unrelated tasks, local overrides and contradictory instructions.

## Revisit later

- Review remaining spatial organization questions in [RESEARCH.md](RESEARCH.md#deferred-pending-a-project-wide-review) against actual editing behaviour.
- Reassess rendering and navigation with the next user observations and existing performance benchmarks.
