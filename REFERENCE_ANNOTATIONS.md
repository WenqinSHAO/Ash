# Reference annotations

## Product direction

An image can support many decisions across turns. Keep the original file, give each observation a stable address, let the user and Ash compare interpretations before building, and retrieve only what bears on the current request. This works before the first voxel exists. A fabric swatch can guide colour, an elevation can constrain proportions, and an arrow on a plan can describe the camera for another photograph.

The Saint-Louis failure makes the distinction important. At revisions 37–39 the northern Saint-Honoré region was 26 m from the road part. In a replay, re-enabling clearance on the displaced region found zero of three buildings above the actual road. Checking the original corridor found all three. Preserve evidence separately from the geometry it describes.

## First branch

1. Save whole-image notes and normalized point, line, arrow, box and polygon marks separately from the original image and scene history. Store intention, optional scene anchors and a peer mark. Check edits against project, snapshot and annotation version.
2. Make marks visible and editable from Refs, chat and newly uploaded images. Reuse an existing image or cite a mark in chat. Distinguish user marks, Ash suggestions and confirmed readings. Allow corrections and dismissal without a scene edit.
3. Give Ash a bounded read interface and a suggestion tool. Rank explicit marks, attached images, linked scene targets, related marks and matching labels. Include provenance and flag missing or changed scene links. Give planning, building and object editing access to the same evidence. No automatic expansion into a gallery of images.
4. Exercise persistence, rejection, changing scene targets, context budgets, reference reuse, and browser interactions on disposable projects. Benchmark with unrelated annotations and no network calls.

## Correcting one mark

Keep permanent guidance separate from the one-off instruction to edit a mark. Studio offers existing selections directly or temporarily replaces chat with the marked image while the user picks in the accepted scene. Restore chat selections on return. A snapped semantic part and the exact pin are separate choices.

The inline correction uses the existing agent loop with one reference, validated unsaved geometry, optional linked target and bounds, and the user's words. It omits the ordinary chat transcript, unrelated marks and project overview. The dedicated `revise_mark` tool can return replacement geometry, label or note. Scene inspection is available. The tool cannot replace the link, change design authority or write marks. The run log captures the input draft, tool calls and preview. No chat messages are appended. Saving follows the existing project, snapshot and mark version checks. Previewing requires an existing mark. An unsaved preview is local to the editor.

## Comparing evidence

Studio compares marks with accepted placements, groups and parts. The separate `/compare` turn sends the chosen reference, a scene render and the first eight ranked rows even if the model makes no tool calls. The run stores the scene snapshot, mark version, evidence page and rendered PNG. Only inspection tools are available. When building, Ash can request `compare_reference` against its draft and page through the results. Name matches are leads only. A gap between parallel named strips describes the two scene records. It does not establish a map discrepancy.

Plan registration fits a translation, rotation and uniform scale to user-authorized control points in image pixels. Two points permit preview only. With three or more independent landmarks, each left-out prediction must be within 2% of the plan diagonal. This heuristic catches gross disagreements. Repeated mistakes across all anchors can still pass. Only reviewed match/layout marks with current spatial links get a centre offset in metres. The offset compares axis-aligned bounds and cannot establish shape or orientation accuracy.

Studio and `reference_geometry` share pixel-aware box rotation and a flat-colour fit. The latter follows adjacent pixels from up to six samples and tests enclosing rectangles in half-degree increments. Agent pixel operations currently require 8-bit non-interlaced RGB(A) PNG. Fits are bounded to 8 megapixels and one million selected pixels. Treat them as suggestions.

### Archived replay

`node tests/reference-bench.mjs` optionally reads Saint-Louis r39 and the 16 original suggestions from run `run-my67fsi1-8161`. The original request retrieves six cathedral placements. Mark 9 surfaces the 26.32 m Saint-Honoré discrepancy with and without that focus. No image-to-world distance is inferred.

| Original mark | Original overlap | Rotation only | Colour fit |
| --- | ---: | ---: | ---: |
| 2 | 31.2% | 28.8% | 85.0% |
| 3 | 44.5% | 44.4% | 90.7% |

Overlap is pixel intersection over union with the connected green regions, extracted with a separate tighter colour threshold. The seeds were picked by hand. This measures a geometry helper on two flat regions. It cannot tell us whether any model will choose the correct feature, seeds or scene identity.

## Next experiments

- Compare correctly identified features, user corrections, unintended changes, false alarms, tool calls and context bytes with and without annotations. Test ambiguous similar objects, appearance-only requests, and switches from invention to strict layout. Test real image interpretation separately from scripted tool use.
- Check registered overlays on rotated apartment plans as well as streets. Evaluate independent landmarks that were never used in fitting.
- Compare linked clearances with actual parts, flag silent loss of protection and check continuity. Include legitimate rerouting. Distinguish an intentional design departure from an observation. Do not silently relocate geometry.
- Introduce typed constraints and scoped protection only where deterministic checks justify them. A note expresses intent. It does not impose a physics constraint or lock geometry.

## Evaluation on this branch

Run `npm run typecheck`, `npm test`, `node tests/studio-browser.mjs` and `node tests/annotation-bench.mjs`. The browser test uses a disposable project and isolated Chrome profile. The agent integration tests use scripted replies. They exercise mark creation, retrieval, authority, correction, search and plan context without a provider call.

| Synthetic marks | Stored JSON bytes | Text bytes for the same two linked marks |
| ---: | ---: | ---: |
| 2 | 380 | 695 |
| 100 | 16,736 | 695 |
| 1,000 | 169,699 | 695 |
| 5,000 | 860,759 | 695 |

The unrelated request added zero mark text. The crowded example added 2,387 bytes. Retrieval over 5,000 in-memory records took roughly 2–3 ms median locally. This excludes file reads, model latency, image inputs and other prompt sections. The suggestion schema adds 1,434 serialized bytes while a reference is in view. The harness limits automatic inclusion to 12 rows and 5,600 bytes of row data. Explicit reads and search page through more records. Recheck these figures when changing the schema.

The branch measures retrieval and interaction correctness. An actual improvement in image interpretation or reconstruction accuracy still needs repeated trials with a vision model. The local map screenshot uses hand-authored example marks in a temporary project.
