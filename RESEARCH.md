# Background research · 25 December 2026

Two questions, asked before committing to the build:

1. Who is building things similar to Ash?
2. For people making HD-2D games, should this become a fundamental tool in
   their chain?

Method: four parallel web-research passes (sprite-stacking ecosystem; HD-2D
production reality; AI pixel/voxel asset market; agentic code-to-3D research
and tools), followed by direct spot-checks of the claims most load-bearing for
our positioning. Everything below is dated to 2026-12-25. Sources at the end.

## Short answer

- **Pieces exist; the full combination does not.** Sprite-stack editors have
  been stalled since 2019–2021, while a five-week-old wave of AI/agent
  sprite-stack projects is moving fast. AI pixel/voxel generators are crowded
  at the single-asset level. Agentic code-to-3D research has proven the
  write → render → inspect → refine loop but shown its critic is weak. Nobody
  combines a deterministic scene DSL, a canonical renderer shared by agent and
  human, reusable objects on a shared integer grid, and staged per-change
  human review.
- **Not for HD-2D proper.** HD-2D is Square Enix's art direction — hand-drawn
  2D pixel sprites billboarded inside fully 3D-modelled, lit environments
  (Maya → Unreal/Unity). No verified HD-2D title uses sprite stacking, voxel
  art or MagicaVoxel. Its binding constraint is character sprite volume and
  lighting cohesion, not environment blockout.
- **Genuinely close to fundamental in an adjacent niche:** sprite-stacked /
  voxel-pixel diorama games ("3D pixel art"), where the whole world is pixels
  and there is no 3D-artist pipeline. That niche is small but real, its
  incumbents are stalled, and its tooling is being rebuilt right now by
  agents-first projects.
- **HD-2D can still be served as a complement:** whitebox/previz and concept
  iteration, and fixed-camera stacked props — but only if Ash exports
  engine-usable assets (direction sheets, slices, depth/normal), not just
  rendered PNGs.

## 1. Landscape

### 1.1 Sprite stacking: stalled editors, then a five-week-old agent wave

**The reference tool is a one-person project stalled since 2021.**
SpriteStack (spritestack.io, Rezoner) shipped on Steam in July 2019 and has
had no official news since September 2021; Steam reviews sit around Mixed and
users report a broken `.vox` exporter and truncated GIF export. It is a
slice-by-slice voxel editor with a retro renderer, 128³ voxel cap, palette,
MagicaVoxel/Qubicle import, and sprite-sheet/slice/.vox export. No scripting,
no API, no batch mode, no clip, no environment tool; per the developer,
multiple models can share one scene but there is no scene/level authoring. The
/studio web page is still the 2019 prototype.

**Other editors are small and similarly quiet.** SpritePile (Steam 2019, free;
SpritePile 2.0 2022, low traction), Pixel Builder (Steam June 2026, almost no
users). The open-source voxel toolset vengi added sprite-stack read/write in
late 2025. Aseprite has no native support — only community scripts. Engine
support is community-level: Godot addons (most notable VitSoonYoung's
4-view-to-stack, ~236 stars, 2026), GameMaker (fauxton3D), official Defold and
Phaser examples; no Unity Asset Store package.

**A sudden AI/agent wave began 14–20 November 2026.** After a viral pixel-car
demo, repos rushed in:

- **danielwh2/ply2d** (MIT, TypeScript, ~3.1k stars in five weeks, spot-checked
  directly): zero-WebGL 2.5D pixel-art engine and CLI. Importers for
  `.glb/.obj/.vox/.aseprite`/PNG slice strips/4-view carving; emits slice
  strips, maps, a `ply2d-stack/1` manifest and optional turntable sheets;
  vanilla/React/Godot 4/Phaser 3/Unity adapters; an installable coding-agent
  skill. Explicitly "not a 3D engine": no perspective camera, weak at high
  fill rates, single-object conversion or runtime scene module — not an
  authored-scene tool.
- **SpriteCook** (spritecook.ai): free browser 4-view → slice generator
  (cuts one slice per row of the side view; optional AI image generation for
  the views; paid 8/16/32-direction sheets, REST API, hosted MCP). Its own
  limitations: hidden cavities fill in, undersides are estimated, soft edges
  smear.
- **Baylel-Games/susuki** (MIT, Rust/wgpu): "agent-friendly game engine" built
  around sprite stacks; art and levels as code, `AGENTS.md`, headless PASS/FAIL
  tests, a "sculptor" page where a human selects a region and an agent writes
  candidates. Prototype.
- Others: loktar00/sprite-stack-engine (WebGL2 renderer), hybrid-voxel-sprite,
  sprite-stack-studio, several zero-traction repos. Most are days old and
  unvetted; aggregators are republishing the same claims.

**Games: technique proven, no breakout commercial title yet.** Detective
Fantasia: EXCALIMURDER (GameMaker, solo dev Teo Chhim) went viral in January
2026 but is slated for 2027; Wee Boats (Bevy, in development) draws slices by
hand as Aseprite frames and notes that judging 3D form while drawing is hard
and cross-slice animation was skipped; Legend of Radiance (Steam, 2023) and
several game-jam titles ship sprite stacking. Deck RX tried it and pivoted to
full 3D.

**Pain points, consistently reported:** manual slicing is slow; form is hard
to judge in 2D; cross-slice animation is near-impossible; no scripting (until
the Nov 2026 wave); no environment authoring; rendering breaks at low camera
angles ("deck of cards"); AI view-carving fails geometrically (filled cavities,
smeared shading).

### 1.2 AI pixel/voxel asset generation: crowded at the asset level

**Pixel art is commoditised.** PixelLab (sprites, 4/8-direction rotations,
animations, tilesets, Aseprite extension, REST API, MCP; roughly $12–50/mo),
Retro Diffusion ($10–60/mo, Aseprite extension, palette locking, pay-as-you-go
from ~$0.05/image), Scenario (pivoted toward general game art, no pixel-art
positioning on its site by Dec 2026), Layer.ai, Ludo.ai, Rosebud AI, and
community LoRAs. They generate single sprites, sheets, animations or tilesets —
not scenes. Recurring quality complaints: frame drift, palette drift, partial
alpha, "mixels"; 2025–26 forum reports that single-call sprite-sheet animation
still recycles poses.

**Voxel AI targets 3D games, not sprite-stack layers.** VoxiGen (browser voxel
studio, actively shipping through 2026; spot-checked) is the closest commercial
analogue: AI generation for voxel characters/props (its changelog also claims
whole-scene generation and natural-language edits), level building, exports
to GLB plus a `level.json` placement map and a Godot plugin. Editing is manual
with undo; no staged proposals. VoxAI is early. Meshy has text-to-voxel; Tripo,
Rodin, Sloyd sell meshes; TRELLIS 2 and Hunyuan3D are open image-to-mesh/voxel
models. None emit layered slices or authored multi-object pixel-art scenes.

**Human review gates are barely present.** kiste, sticks-and-clay and
pixelkiln are tiny early projects that add candidate/approve/reject around
generated assets. In academic HCI, "Typed Edits, Reviewable Models" (MODELS
2026) formalises exactly the propose → validate → bounded repair → human
accept/reject protocol against a modeling kernel — non-visual, non-3D, not
evaluated with users.

**Market mood: adoption high, trust low.** GDC surveys show widespread
company adoption of generative AI alongside strongly negative developer
sentiment (2026 survey reported at 52% negative vs 7% positive). Trust,
consistency and game-readiness are the constraint, not generation capability.

### 1.3 Agentic code-to-3D: the loop is proven, the critic is weak

**The write → render → inspect → refine loop helps, measurably.** SceneCraft
(ICML 2024) writes Blender scripts, has a VLM reviewer inspect renders, and
keeps a reusable function library; removing the VLM feedback loop cost 38.4
constraint points — its largest ablation drop. BlenderAlchemy (ECCV 2024)
proposes program edits, renders, runs pairwise VLM tournaments and can revert.
LL3M (Aug 2025) is a six-agent Blender pipeline with a critic and a
verification agent comparing before/after renders. VIGA (Jan 2026) is
training-free write → run → render → compare → revise with render history and
skill memory (+35% on BlenderGym over strong baselines). VoxelCodeBench
(Apr 2026) is the counterpoint: a one-shot voxel API with no render feedback —
executable code is easy, spatially correct code is not (~40% of errors are
invented API names; geometry construction 66.7% vs 87.9% shape correctness).

**PixelBench (Nov 2026) is almost exactly our loop for 2D.** Agents write
Python against a drawing API in a sandbox, call `view()` for a ~512px
nearest-neighbour render, and get a bounded number of write/edit calls.
Reported findings most relevant to Ash: direct pixel-row output collapses at
larger canvases; removing image observation hurts editing far more than
one-shot generation; an MLLM judge tracks human leaderboards at model level
but is only about as reliable as an average human rater per artifact.

**What fails.** VLM critics are noisy: below human reliability at the artifact
level, prone to missing spatial errors and misreading renderings; model-written
critiques can hurt (VISCO, CVPR 2025); iterative visual self-checking without
an external oracle can collapse rather than converge. Deterministic feedback —
line-annotated errors, constraints, lint, property checks — is consistently
more reliable, and verification compute is a better investment than more
generation.

**Products let agents write directly.** Blender MCP (~40k stars), Unity's
official MCP/AI, Unreal and Godot MCP servers, Spline's AI Agent, Zoo/Adam/
Backflip in CAD, World Labs' Chisel graybox agent: all edit the live scene with
an undo stack as the only gate. Staged, per-change pre-approval with
before/after evidence is absent from products; it exists as a protocol in
Typed Edits (MODELS 2026) and as a design pattern in the "Before It Acts"
review (previews, editable pending objects, approval/confirmation, undo).

**The closest harness engineering analogue** is Game-Creation-Agents (Tencent,
Oct 2026): machine-readable contracts, deterministic tests, bounded repair
routed to the owning agent, and a code-blind critic judging rendered evidence.

### 1.4 HD-2D: what it actually is and how it is made

**Definition.** HD-2D is Square Enix's art direction, coined for Octopath
Traveler (2018, Acquire / Team Asano): 2D pixel-art character sprites
(billboards via UE Paper Flipbook) inside fully 3D-modelled environments, lit
by real-time lights and finished with colour grading, bloom, depth of field /
tilt-shift, lens flare and vignette. Normal maps are not definitional
(implementation varies by title). Canon: Octopath I/II, Champions of the
Continent, Triangle Strategy, Live A Live remake, Dragon Quest III HD-2D,
DQ I & II HD-2D, Octopath Traveler 0, The Adventures of Elliot, Final Fantasy
Resonance. HD-2D-likes: Star Ocean: The Second Story R, Wandering Sword,
Eiyuden Chronicle, SacriFire. Often mislabelled: Eastward, Sea of Stars,
Chained Echoes (2D) and Romancing SaGa 2, FFT Ivalice Chronicles (3D/remaster).

**How environments are made.** Real 3D assets in a DCC → engine:

- Octopath I: Maya prototype → Unreal Engine 4; ~6 programmers at peak; 3D
  assets share one master material (world-space UV, circular alpha cutout
  around the hero, top-surface snow/sand, wind sway); in-house block-terrain
  map editor plus modular props; UE Landscape and splines; town landmarks
  start as whitebox → screenshot → designer paint-over → pixel-style 3D model.
  **Animation dominates:** 365 sprites per character-job, ~35,000 sprites and
  10,000+ motions for the main cast, mass-produced with Photoshop Puppet Warp
  and repaired pixel-by-pixel.
- Octopath II: higher-resolution maps, day/night via UE Sequencer, camera
  pushed ~90° in battle effects and 180° in events — possible only because
  backgrounds are 3D.
- Triangle Strategy: Artdink; 360°-rotatable maps; pixel-art materials first,
  realistic lighting on top; 8-direction sprites existed but only four
  characters got full 8-direction art because of schedule.
- Star Ocean 2R: team was 1 2D character artist vs **7 3D background artists**,
  2 VFX, 1 UI; Maya + Unity URP, custom billboard shaders, stencil ordering,
  Houdini/SpeedTree/Simplygon/Substance/Megascans; ~2 years 10 months.
- Dragon Quest III HD-2D: Artdink + Square Enix, UE4; **backgrounds contain
  zero pixel art** — everything except characters is 3D; rescaling locations
  was the biggest challenge.
- Eiyuden Chronicle: 3.5 years, more than two years iterating lighting;
  massed-army scenes had to be 3D. Live A Live: pixel artists drew twice the
  planned animations.

**Sprite stacking and voxels in this world.** Zero verified HD-2D titles use
sprite stacking, voxel art or MagicaVoxel. Sprite-stack games (Legend of
Radiance, Detective Fantasia, jam games) are their own micro-scene. Voxel
"3D pixel art" games (The Touryst, Cococucumber titles, RPG in a Box) are the
nearest cousin. "Voxel HD-2D" hybrids exist only as fan/small projects.
As of 2026 HD-2D is an established style, but Asano warns it is expensive
("costs more than you'd think") and does not by itself sell games.

**Indie tooling aimed at HD-2D** (Bakin, RPG Maker U2U's P2D, hd2d-kit, Godot
billboard/tilt-shift tutorials) focuses on 2D characters in 3D maps. Agent-era
experiments in HD-2D (SpriteCook tutorials, image → layers/normals/depth →
Godot repos) use billboards, a separate cluster from sprite-stack agents.

**Agents** serving this space: blockout/previz and concept iteration for the
whitebox → paint-over → model workflow, and fixed-camera stacked props **if**
exported as engine-usable assets. Ash does not touch the binding constraint
(hand-drawn 8-direction character animation and art direction).

## 2. Closest analogues

| Tool (date) | What it is | Script/DSL | Authored scenes, shared grid | Agent loop | Staged human review |
| --- | --- | --- | --- | --- | --- |
| SpriteStack.io (2019, stalled 2021) | Slice editor + retro renderer | No | Single model (128³); no scene tool | No | No |
| ply2d (Nov 2026, 3.1k★) | Renderer + CLI + agent skill | TS API/CLI | Runtime scene module, not authored rooms | Yes (skill) | No |
| susuki (Dec 2026) | Agent-first Rust/wgpu engine | Rust/JSON levels | Starter game scenes | Yes (`AGENTS.md`, "sculptor") | Single-step suggestion |
| SpriteCook / sprite-stacking skills | 4-view → slices + AI views | Slice recipe | Single object | Yes (MCP/skill) | No |
| VoxiGen (2026) | Voxel studio + AI | No | Levels from pieces; GLB + level.json | Partial (AI gen/edit) | No (undo) |
| PixelLab / Retro Diffusion | Pixel-art generation | API/MCP | No | Optional | No |
| Blender MCP / Unity AI / Spline | Live editor agents | Arbitrary code / API | Engine scenes | Yes | Undo only |
| SceneCraft / LL3M / VIGA | Academic code-to-3D | Blender bpy | Blender scenes | Yes | No |
| PixelBench (Nov 2026) | 2D pixel-art agent benchmark | Python drawing API | 2D canvas | Yes | Human eval only |
| Typed Edits (MODELS 2026) | Proposal protocol research | Typed kernel edits | Non-visual | Propose/validate/repair | Yes (protocol) |
| kiste / sticks-and-clay | Asset review pipes | — | Single assets | Yes | Yes (assets only) |

## 3. What is unoccupied

Not novel (do not claim):

- code → render → inspect → refine loops for 3D or 2D pixel art;
- VLM critics / self-review;
- single-object sprite-stack generation from views or scripts;
- agent skills and MCP servers for pixel art and voxel editors;
- human approval gates for single generated assets.

Unoccupied (Ash's actual whitespace):

1. Sprite stacks as a first-class **authored scene format** on a shared integer
   voxel grid: reusable immutable object versions + placed instances, spanning
   object → room → city/mountain.
2. A deterministic scene DSL with recipe provenance, and **one canonical
   renderer** shared by the agent and the human reviewer.
3. Staged, typed, per-change proposals with before/after renders, locks,
   accept/reject, revisions and replay for a visual 3D world.
4. The combination — verified against all four research passes; nothing found
   that does it as of 2026-12-25.

Caveat: the space is closing fast. Sprite stacking went from a viral demo
(14 Nov 2026) to a 3.1k-star agent skill (20 Nov 2026); voxel AI studios ship
weekly.

## 4. Implications for Ash

**Positioning.**

- Optimise for sprite-stack / voxel-pixel diorama authoring, not HD-2D
  production. HD-2D proper needs a different substrate (3D environments + 2D
  billboard sprites) and is driven by character art volume.
- HD-2D is a possible secondary story only with engine-usable export and
  previz framing — after the core loop works.
- Do not build a runtime or engine: rendering is already solved by ply2d,
  susuki, Godot/Phaser/Defold adapters. Be the authoring, review and
  provenance layer that exports strips/sheets/manifests to them.
- Do not compete on per-sprite image generation; it is commoditised. The unit
  of value is the reusable authored object and the scene that reuses it, with
  a reviewable change history.

**Design changes suggested by the evidence.**

1. **Trust deterministic checks over VLM self-critique.** Line-annotated
   errors, bounds/occupancy/colour stats, floating/connectivity lint, overlap
   warnings, exact ASCII slice inspection; consider a separate verifier pass
   and render-diff checks. Renders are for human judgement and agent
   exploration, not proof.
2. **Budget writes as well as renders.** Cap scripts, scene ops, renders and
   image bytes per turn; evict old render images from model context while
   keeping metadata and previews in the record (VIGA-style memory).
3. **Bank the review protocol.** Typed Edits (MODELS 2026) is prior art for
   propose → validate → bounded repair → accept/reject; cite it and make locks,
   conflicts and the decision trail explicit.
4. **Table stakes from neighbours:** export direction sheets/turntables
   (8/16/32 angles), slice strips and manifests (consider `ply2d-stack/1`
   compatibility), Godot/Unity importers, palette locking/quantisation, scoped
   palette-change proposals (before/after swatches — nobody has this), and
   collision/bounds/depth metadata.
5. **Evaluation:** keep transcripts and build a held-out task set from them;
   human accept/reject decisions are the gold signal (LLM judges are reliable
   across models, not per artifact); replay scripts deterministically, not
   model trajectories.
6. **Interop and importers as ecosystem gravity:** accepting `.vox`/`.glb`
   as starting points, and agent skills, are what the Dec 2026 wave is
   rewarding.

## 5. Caveats

- Several repos are days or weeks old and unvetted; star counts and feature
  claims come from repository pages at fetch time.
- Some pricing and feature details come from trackers or secondary sources
  (PixelLab tiers, VoxAI pricing); VoxiGen's whole-scene generation is from
  its changelog, while its site currently foregrounds AI characters/props.
- Reddit and some Japanese pages were read through search snippets rather than
  direct fetches.
- No independent benchmark of game-readiness for commercial pixel-art tools
  exists; evidence is vendor docs, forum anecdotes and small studies.
- The "no verified HD-2D title uses sprite stacking/voxel/MagicaVoxel" claim
  is a negative finding from our four passes, not an exhaustive proof.

## Sources

Sprite stacking and tools:

- https://spritestack.io/ , https://spritestack.io/manual/ , https://spritestack.io/studio
- https://store.steampowered.com/app/1106180/ , https://rezoner.itch.io/spritestack
- https://store.steampowered.com/app/1757120/SpritePile_20/ , https://store.steampowered.com/app/4226060/
- https://github.com/danielwh2/ply2d , https://sprite-stacking.dev
- https://www.spritecook.ai/sprite-stack-generator , https://www.spritecook.ai/pricing
- https://github.com/Baylel-Games/susuki , https://github.com/loktar00/sprite-stack-engine
- https://github.com/yskim3271/hybrid-voxel-sprite , https://github.com/vengi-voxel/vengi/issues/569
- https://github.com/VitSoonYoung/SpriteStack2D , https://github.com/Gizmo199/fauxton3D
- https://defold.com/examples/movement/car_sprite_stack/ , https://www.phaser.io/oss/examples/v4.3.0/games/interphase/view/super-fake-3d
- https://store.steampowered.com/app/2622180/Detective_Fantasia_EXCALIMURDER/ , https://store.steampowered.com/app/1906800/Legend_of_Radiance/
- https://wee.boats/notes/stack.html
- https://80.lv/articles/developer-shows-how-to-make-2d-game-look-3d-with-sprite-stacking

AI pixel / voxel asset tools:

- https://www.pixellab.ai/ , https://www.pixellab.ai/docs/faq
- https://retrodiffusion.ai/pricing , https://retrodiffusion.ai/aseprite-ai-plugin
- https://www.scenario.com/ , https://www.layer.ai/pricing , https://ludo.ai/pricing , https://rosebud.ai/ai-game-assets
- https://voxigen.io/ , https://voxigen.io/en/updates , https://www.voxelai.ai/
- https://docs.meshy.ai/ , https://www.sloyd.ai/ , https://hyper3d.ai/
- https://github.com/quirkfish/kiste , https://github.com/michidk/sticks-and-clay , https://www.npmjs.com/package/pixelkiln
- https://www.theverge.com/entertainment/869386/ai-game-development-gdc-survey

Agentic code-to-3D:

- https://arxiv.org/abs/2403.01248 (SceneCraft) , https://arxiv.org/abs/2404.17672 (BlenderAlchemy)
- https://arxiv.org/abs/2508.08228 (LL3M) , https://arxiv.org/abs/2504.01786 (BlenderGym)
- https://arxiv.org/abs/2601.11109 (VIGA) , https://arxiv.org/abs/2611.20628 (PixelBench)
- https://arxiv.org/abs/2604.02580 (VoxelCodeBench) , https://arxiv.org/abs/2505.20148 (MineAnyBuild)
- https://arxiv.org/abs/2610.16776 (Game-Creation-Agents) , https://arxiv.org/abs/2611.01860 (Agentic Computer Graphics)
- https://dl.acm.org/doi/10.1145/3822455.3838771 (Typed Edits, Reviewable Models)
- https://zenodo.org/records/23214950 (Before It Acts)
- https://arxiv.org/abs/2412.02172 (VISCO) , https://arxiv.org/abs/2606.13156 (IVT)
- https://github.com/ahujasid/mcp-for-blender , https://unity.com/blog/unity-ai-mcp-how-to-get-started
- https://docs.spline.design/spline-ai/ai-agent , https://zoo.dev/design-studio , https://www.backflip.ai/
- https://www.anthropic.com/engineering/writing-tools-for-agents

HD-2D production:

- https://en.wikipedia.org/wiki/HD-2D
- http://business.4gamer.net/article/1810/18101801/ (Octopath I)
- https://www.unrealengine.com/spotlights/octopath-traveler-s-hd-2d-art-style-and-story-make-for-a-jrpg-dream-come-true
- https://www.unrealengine.com/developer-interviews/octopath-traveler-ii-builds-a-bigger-bolder-world-in-its-stunning-hd-2d-style
- https://www.nintendolife.com/news/2022/05/triangle-strategy-producers-talk-hd-2d-and-why-other-devs-havent-used-it
- https://cgworld.jp/article/202404-so2r-1.html , https://cgworld.jp/article/202404-so2r-2.html (Star Ocean 2R)
- https://news.xbox.com/en-us/2024/11/14/dragon-quest-iii-hd-2d-remake-how-square-enix-recreated-a-modern-classic/ (DQ III)
- https://news.xbox.com/ja-jp/2024/04/23/eiyuden-chronicle-hundred-heroes-launch-interview/ (Eiyuden)
- https://www.nintendolife.com/news/2022/05/live-a-live-switch-remake-took-three-years-to-make-says-original-director
- https://www.theverge.com/entertainment/840080/square-enix-hd2d-games-octopath-dragon-quest
- https://dengekionline.com/article/202607/81764
- https://store.steampowered.com/app/1876890/ (Wandering Sword)
- https://www.rpgsite.net/interview/15055-theres-been-a-real-rediscovery-of-its-beauty-star-ocean-the-second-story-rs-developers-talk-the-great-pixel-art-revival
- https://automaton-media.com/en/game-development/japanese-no-code-rpg-engine-bakin-makes-developing-hd-2d-style-games-easy-just-start-making-your-game-and-stop-overthinking/
- https://rpgmakerofficial.com/en/news/4314/ (RPG Maker U2U P2D)
- https://github.com/PrizrakZamkov/hd2d-kit-replaced-style

## When should a semantic part become a scene group?

The first implementation ranks temporary candidates from the current request,
semantic containment, repeated rows and shared motion. It records promotion
evidence and isolated rejections. See the README for the two benchmarks.

### Deferred pending a project-wide review

The first candidate matched the exact target in 16 of 20 controlled cases.
At the time of this review, only four apartment edits and no Saint-Louis
edits qualified for historical replay. One of the four matched exactly.
Moved placements are an imperfect proxy for a useful group. These results
leave the effect on completed edits, user effort and model cost open.

| Deferred work | Evidence worth collecting before expanding it |
|---|---|
| Compare complete edits with suggestions enabled and disabled | Replay the same requests from matched snapshots. Track correct results, unrelated changes, review rounds, time to acceptance, tool calls and tokens including setup. |
| Infer adjacency, support, connectivity, irregular assemblies and regions attached to moving hosts | Find recurring edits where today's groups miss the target. Test individual relationships against those cases and on a different scene. |
| Promote, split, merge and retire groups over time | Check whether people reuse accepted groups across later edits and how often they correct or remove them. Separate individual decisions from batch approval. |

Revisit these alongside interaction, navigation, rendering and agent
reliability. Trace representative tasks from the initial request through
review and correction. Rank recurring problems by frequency, impact on
the user, confidence in the evidence and effort to fix them.

A user might ask for a room to feel brighter. During construction the agent
may discover a window, shutter and curtain that need to move together. The
request supplies a goal. The implementation supplies evidence about which
parts and placements are related. Keep those signals distinct.

- Record explicit user names, selections, corrections, reuse and constraints
  such as a passage that must stay open. An isolated click is weak evidence.
- Look for structures the agent builds, edits or measures together. Project
  model-local part boxes through each placement's transform. Compare those
  bounds with other placements, looking for containment, adjacency and
  repeated assemblies. Sharing a tool batch alone is weak evidence.
- Distinguish a fixed region from a collection that follows its members.
  Decide how a region anchored to a movable model should behave before
  proposing it. Recheck candidates after moves or model replacement.
- Keep suggestions temporary until reviewed. Track the supporting evidence
  and distinguish explicit approval from acceptance of a larger scene edit.

Test user signals, geometry, agent declarations and their combination against
flat parts. Use earlier edits to suggest groups and later edits to evaluate
them. Hold out entire scenes and include unsuccessful suggestions. Measure
target precision and recall, successful proposals, subsequent corrections,
unnecessary groups, model calls and total tokens including setup. Check that
a method useful for interiors also works on streets and small assemblies.
