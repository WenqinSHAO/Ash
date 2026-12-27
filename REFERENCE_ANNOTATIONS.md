# Reference annotations

## Product direction

An image can support many decisions across turns. Keep the original file, give each observation a stable address, let the user and Ash compare interpretations before building, and retrieve only what bears on the current request. This works before the first voxel exists. A fabric swatch can guide colour, an elevation can constrain proportions, and an arrow on a plan can describe the camera for another photograph.

The Saint-Louis failure makes the distinction important. At revisions 37–39 the northern Saint-Honoré region was 26 m from the road part. In a replay, re-enabling clearance on the displaced region found zero of three buildings above the actual road. Checking the original corridor found all three. Preserve evidence separately from the geometry it describes.

## First branch

1. Save whole-image notes and normalized point, line, arrow, box and polygon marks separately from the original image and scene history. Store intention, optional scene anchors and a peer mark. Check edits against project, snapshot and annotation version.
2. Make marks visible and editable from Refs, chat and newly uploaded images. Reuse an existing image or cite a mark in chat. Distinguish user marks, Ash suggestions and confirmed readings. Allow corrections and dismissal without a scene edit.
3. Give Ash a bounded read interface and a suggestion tool. Rank explicit marks, attached images, linked scene targets, related marks and matching labels. Include provenance and flag missing or changed scene links. Give planning, building and object editing access to the same evidence. No automatic expansion into a gallery of images.
4. Exercise persistence, rejection, changing scene targets, context budgets, reference reuse, and browser interactions on disposable projects. Benchmark with unrelated annotations and no network calls.

## Next experiments

- Compare correctly identified features, user corrections, unintended changes, false alarms, tool calls and context bytes with and without annotations. Test ambiguous similar objects, appearance-only requests, and switches from invention to strict layout. Test real image interpretation separately from scripted tool use.
- Use point correspondences for optional image registration with held-out landmarks, matched crops and overlays. Preserve controlling evidence into verification. Test rotated apartment plans as well as streets.
- Compare linked clearances with actual parts, flag silent loss of protection and check continuity. Include legitimate rerouting. Distinguish an intentional design departure from an observation. Do not silently relocate geometry.
- Introduce typed constraints and scoped protection only where deterministic checks justify them. A note expresses intent. It does not impose a physics constraint or lock geometry.

## Evaluation on this branch

Run `npm run typecheck`, `npm test`, `node tests/studio-browser.mjs` and `node tests/annotation-bench.mjs`. The browser test uses a disposable project and isolated Chrome profile. The agent integration tests use scripted replies. They exercise mark creation, retrieval, authority, correction, search and plan context without a provider call.

| Synthetic marks | Stored JSON bytes | Text bytes for the same two linked marks |
| ---: | ---: | ---: |
| 2 | 380 | 641 |
| 100 | 16,736 | 641 |
| 1,000 | 169,699 | 641 |
| 5,000 | 860,759 | 641 |

The unrelated request added zero mark text. The crowded example added 2,333 bytes. Retrieval over 5,000 in-memory records took roughly 2 ms median locally. This excludes file reads, model latency, image inputs and other prompt sections. The suggestion schema adds 1,371 serialized bytes while a reference is in view. The harness limits automatic inclusion to 12 rows and 5,600 bytes of row data. Explicit reads and search page through more records. Recheck these figures when changing the schema.

The branch measures retrieval and interaction correctness. An actual improvement in image interpretation or reconstruction accuracy still needs repeated trials with a vision model. The local map screenshot uses hand-authored example marks in a temporary project.
