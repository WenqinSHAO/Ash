# Saint-Louis · restart from the silhouette

**Pause the east-wing plan. Keep revision 80.** As inspected on 29 December 2026, plan `plan-my7r1655-e0be` covers the east wing and annex. Steps 4–8 were accepted. The survey at 9.a failed. The remaining work centres on bases, consolidation and inspection. Finishing those steps would leave the main façade problem intact. No proposal was pending. Leave that plan parked and check for obsolete or overlapping masses before reusing its work. A separate Scene request can start a new plan without cancelling this one.

## Launch

Stop any previous Studio server for this project first. In the Ash checkout run

```bash
cd /home/wenqin/ash
codex login status
ASH_MOCK=0 ASH_CODEX_MODEL=gpt-6.3-astra npm run app -- --project projects/saint-louis --backend codex
```

If signed out, run `codex login` first. Open the printed address in a fresh tab. Confirm **Codex · gpt-6.3-astra · high** in the header or hover over the Assistant selector. Use **Scene** with no comment target, pins or old alignment chips. The provider selection resets to the launch default on reload. Confirm the plan title before approving or running a step.

## 1 · Test the eyes first

Paste this as a fresh Scene message. The `/compare` command loads the frontal photograph and restricts Ash to inspection. It can save the report and view links in chat. It cannot change the scene. The supplied overhead image helps locate the building.

```text
/compare ref-0005 Compare the accepted Cathédrale Saint-Louis in Versailles against this street photograph. For the main comparison use render_view with {"of":"base","eye":[113.5,151,2.4],"yaw":180,"pitch":14,"fov":40,"size":[480,360]}. Use present_alignment on that street view with up to four supported landmark pairs, including one mismatch. Do not use the overhead view to judge elevation.

Read ref-0032 and ref-0035 with read_reference for cross-checks. Render two matching base views at 480×360 with eye [70,192,2.4] and [157,192,2.4] respectively, each aimed at target [113.5,231,20.4] with fov 50. Use present_view for each useful angle. Distinguish camera differences from geometry errors.

Report the biggest structural errors before surface detail. Count visible shafts separately by level and projection, and belfry openings per visible face. Compare both tower widths, their crowns, the outline between towers and centre, door heights relative to their storey, and the position of the dome. Cite visible evidence on both sides. Flag uncertainty. Which change would most improve recognition from the square?
```

For a second opinion, repeat that exact message on DeepSeek **before** sending the planning prompt. Use the same revision, viewport, references and empty selection. Avoid passing one answer to the other. Switch back to Codex afterwards. Both models receive project context, so this is a practical comparison with shared history. Check each observation against the photographs. A fluent report alone gets no credit.

| Check | Evidence to look for at r80 |
| --- | --- |
| Belfries | One tall, dark louvred opening on the front of each tower in ref-0005. The model splits each into two. Ref-0035 shows the front and return together. |
| Skyline | Short curved slate caps, corner ornaments and globes. The model reads as pointed turrets. Separate the distant crossing lantern from the small cross on the pediment. |
| Shoulders | The centre falls away in concave curves with scrolls. Rectangular panels and niches fill that space in the model. Check depth from both corners. |
| Order and relief | Around the clock, three visible shafts on each side in the frontal photo are a starting count. Check offsets, returns and pilasters in both obliques. Count the lower order independently. |
| Portals | In ref-0005 the central arch rises through roughly ¾ of the lower storey, against about ½ in the current street render. The narrower side doors also need height. Check the tall clock window and the small circular holes invented above the side doors. |
| Material | Broad pale stone planes, shadows from real recesses, restrained joints, dark slate and a few gold accents. Repeated high-contrast masonry and tiny slits reinforce the fortress impression. |

These are visual estimates from the local images. Each front tower is roughly a fifth of the façade width in both images. Test height, projection, opening area and cap profile before widening either one. No photograph here establishes exact dimensions. The two oblique camera positions avoid neighbouring buildings at r80 and approximate the directions of the photos. They are not calibrated camera matches.

## 2 · Start a new plan

Send the following as a **new Scene message**. This request is self-contained. Attach ref-0005, ref-0032 and ref-0035 from Refs if convenient. The instructions also request the images by ID. Look for a fresh plan beginning **Saint-Louis silhouette**. Approval starts the survey. Keep the two survey steps free of scene edits.

```text
Propose a plan called “Saint-Louis silhouette” for the Cathédrale Saint-Louis in Versailles. Start independently of the east-wing plan. Only plan now. The accepted city is the baseline. Protect all unrelated geometry, terrain, streets and user corrections. Reassess the cathedral, including the previously accepted north front. Keep what survives visual checks. Preserve revision history.

First pass goal: a recognisable three-dimensional silhouette, convincing depth and correct major openings at street distance. Fine carving comes later. Read ref-0005 (front), ref-0032 and ref-0035 (opposite corners). Verify their identities. Name the relevant ref IDs in every step instruction. For each of 9–12 separately reviewable steps include a concrete visible acceptance check. Split expensive steps with refine_step before making edits.

1. Survey only. Locate individual assemblies, duplicate shells, unsupported parts, old east-wing masses and shared models. Measure the accepted footprint, tower setbacks and widths, cornice and ridge heights, crossing and dome positions. Use the cached map-a76437580700 and way/74627467 only after verifying identity and checking map fit on independent junctions. Map evidence guides footprint. Photographs govern elevations.
2. Survey only. Match all three cameras below. Compare photo vs render using ratios within the same plane. Trace the outline, storeys, openings and projections. Count columns separately on both levels. Separate free shafts, engaged shafts, pilasters and returns. Separate the front cross from the crossing lantern. Save compact keyed survey rows with source, current vs desired, confidence, dependencies and unknowns. Use save_artifact with a new short ID per survey and a summary under 180 characters. Recheck stale rows against accepted revisions.
3 onward. Prioritise the largest measured errors. Resolve the main nave, aisle, transept, crossing and dome envelope before local decoration. Give independent volume corrections separate steps. Use editable, parameterised coarse profiles and replaceable components. Keep the useful existing detail where it fits. Test major volumes as neutral shapes in the draft. Remove obsolete mass only alongside its replacement. Never leave a second overlapping shell. Do not wipe the building or raise density globally.
Give the north front its own passes for tower bodies and single dark louvred bays per face, curved slate caps and globes, stepped central projection and sweeping concave shoulders, the two tiers of columns, tall central arch, rectangular side portals and clock window. Check these hypotheses against the actual images. Assess tower scale before resizing. Use real recesses and quiet pale stone. Defer ornate capitals, inscriptions, fine joints and gilding. Keep uncertain unseen parts simple and reversible. Label all inferences.
For every changed assembly, render base and draft at identical settings from its most revealing exterior angle and a second angle, compare against the photos, correct once and validate neighbours and support before submit_proposal. Record the remaining mismatch. Finish with a separate read-only inspection from all three cameras, overhead and the rear. Leave further refinements for a later plan.
Fixed views at 480×360: ref-0005 eye [113.5,151,2.4], yaw 180, pitch 14, fov 40. ref-0032 eye [70,192,2.4] and ref-0035 eye [157,192,2.4], both target [113.5,231,20.4], fov 50.
```

**Review gate.** Stop at the first incorrect outline. Comment on that proposal with the affected landmark and view. Review a replacement and removal together. An unsubmitted draft expires at the end of its turn, so persist decisions and dimensions in the plan workspace. If a volume still needs redesign, request a corrected proposal before spending a step on its details.

```text
Keep this proposal open for revision. From the same front and corner cameras, show which outline or opening still differs from the reference, change only that component and its joins, then check support and the opposite corner. Keep other accepted work intact. State the remaining uncertainty.
```

## 3 · Detail only after the proportions hold

Start a separate plan per assembly that still needs work. Confirm the reference identities first. Reuse the accepted silhouette, camera settings and named dimensions. Increase local density only when it resolves a visible feature, such as a moulding that disappears or an arch that reads as a staircase. Prototype one bay before repetition. Look for changes to depth and shadow from both obliques.

| Pass | Evidence to inspect | Review separately |
| --- | --- | --- |
| West wing | ref-0033, ref-0034, ref-0029 | Actual extent, connection to aisle, face rhythm and recesses, roof silhouette, end wall, corner details, reverse view |
| East wing and annex | ref-0033, ref-0034, ref-0025, ref-0029 | Distinguish the annex, offsets from the west wing, openings, roof transitions, corner forms, ground contact |
| Chevet and apse | ref-0025, ref-0027, ref-0029 | Curved footprint, window spacing along the arc, depth of reveals, cornices, roof and junction with choir |
| Crossing dome | ref-0027, ref-0028, ref-0029, ref-0030 | Drum proportions and openings, rib profile, dormers, lantern, finial, skyline from two directions |
| Chapel of the Virgin | ref-0025, ref-0029, ref-0031 | Distinguish the chapel from the crossing, verify the drum and curved profile, roof termination and junctions |

Finish with a whole-building inspection from the square, both flanks, the rear, and overhead. Keep an explicit list of unresolved mismatches. Compare the projected ground plan with the map and judge architectural detail from the photos. An improved footprint score says little about window depth or the skyline.
