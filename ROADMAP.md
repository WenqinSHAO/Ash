# Ash priorities · 26 December 2026

**Player feedback** · [Sketching, reusable photo places, tool friction and the voxel look](STUDIO-PRIORITIES.md).

**Current direction (29 December)** · [Reliability, programmable geometry, measured drawings and modelling guidance](MODELLING.md). Protect unfinished work first. Let players choose how to build.

**Prior direction (28 December)** · [Agent-directed views, adaptive reference alignment and user feedback](ALIGNMENT.md). Keep verification effort proportional to the decision and preserve supporting evidence.

Revisit after each round of real scene editing. Compare apartment interiors, Saint-Louis and small synthetic fixtures. Record time, correctness and cost together. Promote a follow-up when the evidence warrants it.

## Agreed sequence · Review from where you stand

1. **Camera and spatial review** (`feature/camera-spatial-review`) covers Walk/Fly review, saved viewpoints, manual reference alignment and PNG capture.
2. **Light and atmosphere** (`feature/light-atmosphere`) covers optional shading, sky and sun, local lighting, distance and motion quality experiments.
3. **Navigation and cinematography** covers a floor map, relocation, turntables and camera paths.

Keep subsequent experiments evidence-driven. Revisit this order after each branch.

**First test.** Stand in the kitchen doorway, align a view to a reference photo, then inspect one proposed cabinet from that exact position. Hold B for Before, release for After, stop for Diff, comment on the cabinet, and return after a revision. The camera, review item and picks should stay in agreement. Repeat from above a Saint-Louis street in Fly.

| Order | Work | Why now or what would move it up |
|---|---|---|
| 1 | Item review in Walk and Fly, then saved views and PNG | Closes a gap in everyday editing. Gives the user and agent repeatable angles for every later visual test. |
| 2 | Optional daylight, local light and atmosphere, paired with a test for shimmer | Biggest visual experiment. Use the same cameras to distinguish mood, silhouette readability and motion stability. |
| 3 | Floor-aware minimap and relocation | Do this sooner if finding a room or returning to it takes longer than judging the edit. Start with position and heading. |
| 4 | Turntables, camera paths and offline export | Start with one object and two saved scene views. Move up if sharing a scene becomes the main workflow. |
| As needed | Higher-density parts, materials, switchable objects | Implement the smallest example that an actual edit needs. Glass affects picking and collision. A switchable lamp is much smaller in scope. |
| Later | More styles, motion blur, floating ash, richer spatial inference | Compare with real edit and viewing tasks before building a plugin API, a state machine or an automatic hierarchy. |

### 1 · Keep the camera independent of the review target

- Today `src/app/index.html` hides the review controls and requests the accepted world in Walk and Fly. Selecting a review row exits Walk. The perspective path in `src/app/server.ts` can render a proposal but omits the Before world for Diff. Collision uses the accepted snapshot. This needs coordinated changes to interaction, rendering and picking.
- Keep the existing review row and composer. Carry the item, camera and snapshot through render requests, selection resolution, comments and cache keys. While moving, show one inexpensive view. Compute Diff at rest. Suppress stale frames, labels and picks. A pixel diff shows visible change, including occlusion. Keep the operation list for hidden changes.
- Initially walk on accepted geometry and inspect After as a preview. Freeze movement while comparing if necessary. Never teleport on a Before/After toggle. If a changed wall encloses the eye, flag it and offer Fly or a return to the last safe view. A later preview walkthrough would need a collision grid keyed to that same draft.
- Save a named camera bookmark with position and orientation or orbit target and scale, projection, field of view, aspect and cutaway. Keep it independent of the active proposal. Optionally pair it with a photo after manual alignment. A pin identifies a point, a camera also records where the viewer was looking. Let the agent reuse the view through the existing camera rendering path. Save a clean PNG without UI overlays and record the rendered revision and settings.
- Verify zero camera drift across toggles, no stale selections, no changes outside the reviewed scope, correct handling of empty Before/After, and no extra model calls for navigation. Time the path from opening an item to a decision. Record median and p95 input-to-frame time while moving, time to settle, and review cache hits. Compare to the same route on main before implementation.

### Camera branch checks · 26 December

- Walk and Fly now retain the active item and camera through comparison, comments and decisions. **Look at** rotates in place. The navigation surface stays on the accepted revision. A missing supporting floor after restore falls back to Fly. Manual overlays, saved cameras and clean PNG capture are available. See [the workflow](README.md#viewpoints-photo-alignment-and-pngs).
- Scripted Chrome checks exercise perspective picking, a held B peek, cached comparisons, changes of scope and camera mode, a downloaded PNG with matching camera metadata, partial acceptance and a saved view after removing its supporting floor. Repeating Before → Diff once warm required zero new render requests. Inspected layouts at 1440 × 900, 1024 × 690 and 890 × 640.
- `tests/camera-bench.mjs` measured 20 visible frames per pass after warm-up. Times in milliseconds include worker rendering, PNG encoding and the eye probe. Each cell gives median / p95. The apartment used a recorded interior camera and Saint-Louis used the default flyover.

| Revision pair | Moving 200 × 150 | Settled 480 × 360 | Uncached Diff 480 × 360 |
|---|---:|---:|---:|
| Apartment 55 → 56 | 53 / 69 | 261 / 277 | 524 / 556 |
| Saint-Louis 9 → 10 | 35 / 55 | 168 / 177 | 290 / 329 |

These are local timings. Repeat with the same pose before and after lighting experiments. Browser input-to-frame latency, time to reach a decision and accuracy of manual photo alignment still need real use.

### 2 · Keep authored colour, test a lit view

- The current renderer traces a ray to the first opaque voxel. Keep this unlit result available for inspection, picking, deterministic comparisons and old projects. Prototype optional depth, hit face normal and instance ID alongside colour inside the render worker. Derive the normal from the face crossed, respecting rotations and clipping. Borrow the idea of a [geometry buffer](https://dev.epicgames.com/documentation/unreal-engine/post-process-materials-in-unreal-engine) without committing to a new engine.
- First compare unlit with sky fill plus a directional sun, using a few brightness bands to preserve the palette. Add gentle distance haze outdoors, called **aerial perspective**. Use camera depth in metres in perspective and a stable scene-relative depth range in orbit. Leave haze off indoors by default. Simple face shading cannot tell whether a roof blocks the sun. Test a visibility ray on settled frames before calling it sunlight indoors.
- Next test one warm point light with distance falloff alongside daylight. **Emission** makes a bulb look bright. A **point light** lights its surroundings. Start with one emitter attached to a lamp part and a per-placement on/off flag. Avoid making every glowing voxel a light. Compare light leakage through a wall with and without an occlusion check. See [Godot's light types](https://docs.godotengine.org/en/4.5/tutorials/3d/lights_and_shadows.html).
- Distinguish authored blockiness, jagged edges in a still and flicker in motion (**temporal aliasing**). At 70° vertical field of view, a front-facing 2.5 cm cell at 3 m spans about 0.89 pixels at 150 px height and 2.14 at 360 px. Detail can vanish while moving. Compare a fixed slow pan with a higher moving resolution and with selective extra samples on depth or normal edges. Try supersampling offline. Compare thin-feature retention, flicker, frame time and memory before adding [temporal filtering](https://docs.godotengine.org/en/latest/tutorials/3d/3d_antialiasing.html). Motion blur is a separate artistic effect.
- Use the kitchen, a distant street, and a single prop with thin legs. Save paired frames and a short identical camera path. Judge shape, intended colour, groundedness, depth and stability separately. Ensure fixed settings reproduce the same pixels. Keep overlays and change masks independent of styling. Review lighting-only changes in a separate lit comparison with a locked exposure.

#### Branch 2 findings · `feature/light-atmosphere`

Unlit remains the default. **Light** changes the current view and saves with its camera. Use Lit / Unlit or the lamp switch for a fixed-camera comparison. Before and After share the settings, with no automatic exposure. Diff and default agent renders use authored colours. There is no scene lighting revision or per-voxel material schema.

- In apartment revision 56 the existing `pendant:bulb` part on `kitchen-pendant-black#1` made a useful source. Without visibility rays, the lamp illuminated upper cabinets through its own opaque shade. With them, the light reached the counter and table below. The wall, cutaway and roof fixtures isolate occlusion from other changes. Sky fill is an artistic ambient term and still reaches a closed room.
- In Saint-Louis revision 10, cast tree shadows separated the canopies from the plaza. On the high flyover, 48% haze washed out the distant blocks. The initial Outdoors preset used 24% with a transparent background. Voxel faces have hard shadow edges.
- Each worker reuses up to 150,000 shaded faces on the current snapshot. Changing the clip or light setup clears them. Haze stays per ray. No geometry buffers cross the worker boundary. Warm-cache tests compare with independent renders across projection, cut, quality and lamp changes.

**Pan timings** in ms, median / p95. Each pass uses the Branch 1 camera benchmark protocol with 20 measured frames after warm-up, one sample per pixel, PNG encoding and the eye probe. Each row pair uses the same path. The lamp case uses 53% fill and power 1.6. Day uses the Outdoors preset. These are local worker timings, with cold setup, browser transport and input latency outside the measurement.

| Scene | Look | Moving 200 × 150 | Settled 480 × 360 |
|---|---|---:|---:|
| Apartment | Unlit | 54 / 66 | 248 / 260 |
| Apartment | Day | 61 / 75 | 299 / 318 |
| Saint-Louis | Unlit | 34 / 51 | 154 / 189 |
| Saint-Louis | Day | 55 / 77 | 273 / 317 |
| Kitchen | Unlit | 57 / 65 | 311 / 342 |
| Kitchen | Sun and lamp | 72 / 80 | 383 / 407 |

An earlier run with a frame-local cache measured 49 ms unlit and 96 ms with the lamp during movement. Reuse across frames reduced that gap from 47 to 15 ms in these runs. Machine load varied. The city still has a substantial lighting cost, especially at rest.

**Thin prop experiment** · 41 steps over 6 cm, 70° field of view, 25 mm legs at 3 m. At each step, sum alpha across each half of a row through both legs. Report standard deviation of apparent leg width normalized to 150 px height as a proxy for flicker. A missed frame loses at least one leg. Timing here measures only the small synthetic scene. Memory counts allocated image and sampling arrays per frame and excludes scene, bins, cache and encoder.

| Sampling | Missed frames | Width SD (px) | Median ms | Image and sampling arrays (kB) |
|---|---:|---:|---:|---:|
| Native 200 × 150 | 3 | 0.239 | 2.68 | 120 |
| Native 320 × 240 | 0 | 0.312 | 6.11 | 307 |
| Selective 200 × 150 | 0 | 0.148 | 6.52 | 780 |
| Full 2 × 2 at 200 × 150 | 0 | 0.148 | 9.75 | 480 |

Refining only edges detected by a centre ray missed the same three frames as native sampling. Starting with two diagonal samples caught the legs on this path. Differences in colour or geometry trigger the other two rays. This cannot guarantee retention of every subpixel feature. The extra cost keeps smoothing opt-in at rest and full sampling an export option. Revisit movement quality with real editing paths before enabling more work during navigation.

**Reproduce** from the repo root. Snapshot comparisons need those local revisions. The thin fixture runs independently. Outputs stay out of project history. The four tiles show Unlit, Daylight, then either a lamp or outdoor haze with shadows disabled and enabled.

```sh
node tests/light-bench.mjs /tmp/ash-frames
node tests/thin-bench.mjs /tmp/ash-frames
for mode in raw day; do
  node tests/camera-bench.mjs projects/appartment 56 7.234,2.1923,1.2,72.43,-4.56 "$mode"
  node tests/camera-bench.mjs projects/saint-louis 10 "" "$mode"
done
for mode in raw lamp; do
  node tests/camera-bench.mjs projects/appartment 56 1.23,3.98,1.58,13,-10 "$mode"
done
```

#### Branch 2 follow-up · Finding and switching lights

- Apartment revision 57 yielded nine likely fixtures. Saint-Louis revision
  10 yielded 128 placements of one unannotated model. Its pair of lanterns
  has bright glass behind opaque metal. Bright voxels alone barely changed
  the visible surface. The fallback separates regions across gaps and
  includes the immediate outer shell. Agent review can replace that guess
  with named parts or model-local boxes, or reject a model. Reuse those
  decisions by saving the scene setup. No LLM call during rendering.
- Run `node tests/lamp-bench.mjs /tmp/ash-lamps.png` for the fixed street
  camera and paired frames. All 128 placements resolved. After warm-up,
  median 200 × 150 render and PNG time over 20 camera angles was 51 ms
  with the lamps disabled and 51 ms with them enabled. This measures a
  warm street view with cached faces. It excludes transport and cold
  setup and does not predict dense interior performance.
- Scripted Chrome checks exercise a 128-placement list, automatic reveal
  of parts, batch and individual switches, an agent preview and its undo,
  default persistence and fixed canvas geometry at three window widths.
  Agent checks use scripted tool calls. Real-model precision and recall on
  unfamiliar models remain open. Track false positives, missed fixtures
  and corrected emitter boxes per distinct model before automating more.

#### Branch 2 follow-up · Sky and time of day

- The studio exposes presets, a clock, sky visibility and cloud cover.
  Ash gets the same engine plus controls for cloud scale, opacity, seed,
  stars and palette. A lighting preview can be checked from the supplied
  camera, tried in chat and saved with a view or as the scene default.
  Authored colours remain available for modelling and Diff.
- The clock follows a fixed artistic east-to-west path. Clouds are static
  at infinity and do not cast shadows. Lamps stay under explicit control.
  No geometry, weather service or model call is needed to draw the sky.
- Run `node tests/sky-bench.mjs /tmp/ash-sky` with local Saint-Louis
  revision 10. The sheet shows 07:00, noon, 17:48 and 22:00 at the same
  pose. Only the last tile switches on lamps. Also inspect the west-facing
  sunset and Orbit PNGs. For the timing pass, hold the noon light and
  camera path constant and vary only sky visibility. Timings include PNG
  encoding over 20 angles after three warm-up frames. They exclude the
  eye probe, transport and browser display.

| Pan resolution | Hidden sky, median / p95 ms | Visible sky, median / p95 ms | Geometry pixels in each pass |
|---|---:|---:|---:|
| Moving 200 × 150 | 32.5 / 33.9 | 35.6 / 42.1 | 268,322 |
| Settled 480 × 360 | 157.2 / 178.5 | 186.6 / 224.5 | 1,545,155 |

Local timings vary with load and how much sky is visible. Cloud edits reuse
cached surface shading. Recheck wide-open views before adding moving clouds
or atmospheric effects. Scripted checks cover agent preview, independent
lamp states, camera recall, transparent and opaque PNG pixels, and Diff.

#### Branch 2 follow-up · Indoor light

Run `node tests/room-bench.mjs /tmp/ash-rooms` against apartment revision
57 and Saint-Louis revision 10. The indoor sheets compare direct lamps
with room fill and preview ceilings. In the bedroom triptych the third
frame also narrows the emitter from the whole shade to the bulb, using a
temporary model rule. The hall cone passes 15 of 64 downward rays over
0.5 m. The bedroom default passes all 64 because the entire shade is the
emitter. Check source definitions before editing geometry.

The warm apartment pan with nine active fixtures measured 68 / 67 ms at
200 × 150 and 380 / 370 ms at 480 × 360 (direct / room fill). These are
local medians over 16 alternating pairs with PNG encoding, after three
warm-up poses. Treat the differences as timing noise. Geometry coverage
matched and the fixed Saint-Louis night view was pixel-identical.
Cold lighting changes do extra work to sample obstructions. Examine
larger annotated buildings before scaling this approach. For open plans
or irregular rooms, evaluate sparse irradiance probes against this baseline.

### 3 · Navigation and physical behaviour

#### Placement feedback baseline

`node tests/placement-bench.mjs` previews a 2 cm slide and 1 cm lift on
read-only snapshots. At apartment revision 57 the wooden chair, drying
rack and office chair landed on the shell with 4, 5 and 5 patches.
At Saint-Louis revision 10 the first street lamp had no support within
the 3 cm range and stayed put at the requested offset. Local geometry
medians across those cases ranged from 0.8 to 1.9 ms, p95 from 1.3 to
3.1 ms over 50 warm calls each. This excludes the 150 ms pause, HTTP,
snapshot loading and drawing. The next usability check is how often people
undo a snap or need a second drag to land an object.

#### Navigation and materials

- A small floor slice can show walls, the current camera cone, saved views and the active change. Use a coarse extent or tiles for the overview. The rolling Walk grid covers only the immediate neighbourhood. Render the selected floor band so a roof or upper floor cannot obscure the room. Distinguish unknown space from empty space.
- Drag a destination ghost, validate on release, preserve heading and show where it will land. Walk needs support, headroom and the requested level. Fly can retain altitude. Reject invalid destinations and offer return. Test stacked floors, narrow doors, grid boundaries and far-away streets. Measure time to reacquire the same target and failed jumps.
- Treat opacity, light emission, selection and collision as separate properties. Glass can block walking while allowing sight. Water may be selectable and traversable. A cloud may ignore both picking and body collision. Start with pass-through exceptions for movement and intentional overlaps in validation. Alpha blending needs front-to-back compositing across instances, a rule for picking through panes, and a decision about thickness. A sheet of glass and a volume of water need different treatment.
- **Progressive refinement** adds real detail. **Level of detail (LOD)** chooses among versions at render time. At apartment revision 56, 78 of 93 models use 40 vox/m and 14 use 80. Only 14 scripts mention `DENSITY`. Doubling all three axes would exceed the per-object dimension limits for 12 models there and 49 of 54 at Saint-Louis revision 10. Split out a fine handle or regenerate one model with fixed metre dimensions, anchors and part IDs. Doubling each axis costs eight times the dense cells. Review shared placements before accepting.

### 4 · From a saved camera to a film

- Begin with an object turntable, fixed framing and a seamless loop. Keyframe pauses and zooms with easing. For scenes, join two or three named views with a timed camera path. A dolly moves the camera, zoom changes the field of view. Walk paths require collision checks along the route. Flyovers can use free camera curves.
- Let the agent translate natural language into a small editable shot list with duration, target, movement and easing. Preview cheaply. Lock the revision, render settings, sampling seed and time per frame. Render resumable [numbered images](https://docs.blender.org/manual/en/latest/render/output/animation.html) offline, then encode GIF or video. Measure seconds per frame, path collisions, repeatability and loop seams. No model call per frame.
- Try a high-contrast ink treatment first using depth and face edges. A brick aesthetic with studs needs geometry or procedural surface detail. Painterly strokes need to stay attached to the scene across frames. Realism needs light transport and materials. Compare these as distinct experiments before designing a common interface. Add slow, seeded ash particles later with depth occlusion and no impact on review or picking.

### Parallel observation, without adding agent work

Continue measuring the brief, planning and spatial suggestions on real edits. Promote a missed proposal, wrong review target, lost instruction or context-cost regression ahead of visual polish when it repeats. Keep the review and context baselines below. Revisit automatic group promotion only when repeated edits supply evidence of reuse.

## Completed cycle · Review and studio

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

### Adaptive steps and handoffs

Run `node tests/plan-bench.mjs` with the local project histories. It reads
archived reports and snapshots, using fixed search phrases to check
retrieval. The old 220-character progress excerpt and 1,000-character
history preview both missed these details in the original assistant answers.

| Handoff | Search position in report | Automatic report hints, bytes | Retrieved characters |
|---|---:|---:|---:|
| Terrain slope to town ground, seam heights | 1,279 | 274 | 533 |
| Road network to ground, Rue Royale | 3,000 | 593 | 3,200 |
| Cathedral audit to choir, square overrun risk | 9,159 | 859 | 1,076 |
| Kitchen counter to fixtures, rounding assumptions | 1,248 | 269 | 441 |

Hint sizes include earlier reports selected for the step and exclude the
fixed tool schemas and the rest of the prompt. The cathedral check also
requires the warning in the automatic excerpt. The hints look for headings,
explicit English step references and the previous answer's ending. Missing
a hint leaves the full report available by ID.

The terrain run used four temporary calculator models later accepted into
revision 14. Two held placement heights encoded as coloured digits.
Replaying the input arithmetic with JSON output matched all 314 signed
millimetre values. This checks arithmetic equivalence. Placement correctness
still needs a separate check against the intended surfaces.

For live comparisons track how often a split leads to accepted parts, how
often Ash retrieves a needed finding before editing, repeated measurements,
peak prompt and completion tokens, turnaround to first review and edits
rejected or reworked. A missing excerpt alone cannot establish that the
previous geometry was wrong. An agent may have measured the scene again.

### Programmable scene queries

Run `node tests/procedure-bench.mjs` with both local project histories.
Both programs returned the same IDs and values as direct native calls on
every run. Times are local medians of five calculations including process
startup and IPC. Each row uses one calculator tool call.

| Snapshot and calculation | Native queries | Raw JSON bytes | Returned bytes | Median ms |
|---|---:|---:|---:|---:|
| Saint-Louis r29, terrain under 131 street lamps | 132 | 23,959 | 4,363 | 60 |
| Apartment r57, supports under five chairs and racks | 5 | 271 | 181 | 46 |

Raw bytes count the array of native ray hits or contact reports. The
returned arrays keep IDs and heights or supports and completeness.
All 131 terrain rays hit. Simulating a rule that moves every lamp base
to that height changed 20 heights and introduced 17 validation findings.
The benchmark checks the intended coordinates and requires the validation
warning. A single centre ray cannot establish full support.

The table excludes tool definitions, program text and model latency. The
three extra tool schemas add 2,135 bytes to an ordinary scene request
with web tools disabled, before instructions and saved summaries. In live
runs track the overhead of unused tools, reuse across steps, invalid
batch retries, check failures and accepted corrections per uncached token.

### Cathedral harness replay

Run `node tests/cathedral-bench.mjs` with the local Saint-Louis history.
This fixture covers the revised step 4 proposal and the later move of
the dome. A step 6 check over an empty diff now reports no coverage.
Targeting façade, choir and dome from revision 28 to 34 checked 60
candidate pairs and returned four new and two existing intersections.
The contacts still need interpretation by the modeller.

| Replay | Earlier bytes | New bytes |
|---|---:|---:|
| 97-point footprint operand used seven times | 15,449 | 2,393 |
| First read of the three cathedral scripts | 62,575 | 10,052 |

The first row counts one literal and six result references against seven
literals. The second compares initial pages to full source. The replay
checks that paging reconstructs each script. Follow-on reads, envelopes,
model decisions and token costs are excluded. Compare future live runs
on uncached tokens, repeated data generation, time to acceptance and
whether reported checks have coverage. Keep the [scene group interface
follow-up](SCENE_GROUPS.md) separate.

### Re-evaluate after ordinary use

Baseline from ten successful multi-call apartment runs (focus-v1, mixed tasks and attachments) was 19,936 median initial prompt tokens, 86,866 median final, 162,317 maximum and 93% aggregate prompt cache hits. Re-measure by task family. Track uncached input per successful edit, latency, peak tokens, tool calls, proposal delivery, follow-up accuracy, preference recall and leakage. Use `npm run eval:project -- projects/<name> --history`. Compare similar tasks with similar photos and report complete samples. Review missed follow-ups, local overrides and contradictory instructions. Check whether model-selected scopes or rules applied to newly discovered targets need better coverage.

Defer rolling summaries, inferred preference suggestions and tool history rewriting. No repeated identical large text results were found among the complete apartment tool records checked (over 1,000 and under 6,000 characters, excluding errors). Longer clipped records were inconclusive. Before adding compaction, measure stale scripts, obsolete measurements and cache loss within individual turns.

## Revisit later

- Review remaining spatial organization questions in [RESEARCH.md](RESEARCH.md#deferred-pending-a-project-wide-review) against actual editing behaviour.
- Reorder the proposed cycle after timing a kitchen review and a street flyover.
