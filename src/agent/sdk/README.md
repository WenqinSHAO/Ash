# Core SDK · Workspace, SDK-first and Hybrid

Each command starts in /work with a fresh /tmp. Use Node .mjs, node --test,
Python stdlib, grep and Git. Bash has no network. Use Ash research tools
outside Bash when offered. Imported images appear under /scene/refs/ on the
next command. Save reusable code, tests and brief rationale in /work.
A later turn may have a different scene even at the same revision.

Bash uses pipefail. Check the producer if a pipeline fails (head can close
a pipe early). Each process has 20 CPU seconds and the full command gets
25 seconds elapsed. For expensive fits, save interim results in /work and
continue the next batch from the best candidates. Verify the output exists.

- Import `world` directly from `/ash/sdk/index.mjs`. Each new Node process
  reads the current draft. There is no `loadScene` function.
- /scene/scene.json holds the current draft. Instance origin is the minimum
  corner in world units. Multiply by metersPerUnit for metres. +Z up, +Y south.
  Model dimensions are local voxels. Divide by density for metres.
- /scene/objects/ID.js holds the editable function body. ID.bin stores packed
  RGBA uint32 voxels at x+w*(y+d*z). /scene/references.json and /scene/refs/
  hold marks and images. Use read_reference and render_view to see images.
  Read a render at shellPath under /scene/renders/. The saved field is a Studio
  record, outside /work. view_image accepts either render path in this run.
- For a reusable Node module use if (import.meta.main) for CLI-only code.
  An inline Node program may have no process.argv[1]. Import writeFileSync
  from node:fs. query_scene is a Studio tool where offered. In code use world.instances.
  List available SDK exports with Object.keys(await import("/ash/sdk/index.mjs")).
- /ash/core/*.ts is the actual engine. Inspect signatures there. For example

```sh
node --input-type=module <<'JS'
import {world,measure,voxelSlice} from "/ash/sdk/index.mjs";
const first=world.instances[0];
console.log(measure(world,first.id));
console.log(voxelSlice(world.objects[first.objectId],"z",0));
JS
```

Frequently used Core SDK signatures

- measure(world, instanceId) returns min, max and size in metres. Use an instance
  ID string, e.g. first.id. A model can have several placements.
- probe(world, eyeMetres, directionVector, rangeMetres) gives the first occupied
  voxel. Check hit, instanceId and localVoxel. For sightlines use target minus
  eye as direction. Specify the eye and what must be visible.
- validateScene(world, world, {scope:"scene",support:true}) scans the current
  scene. If !result.complete, read result.reason and narrow the scope before
  using result.issues. For a complete check, follow nextOffset pages. Where offered,
  call validate_scene to compare the staged draft with the accepted scene.
- renderWorld(world,{camera:"front",size:[480,360]}) returns width, height,
  pixels. For several views of one immutable scene use const draw =
  rendererForSnapshot(world), then draw({camera:"front",size:[480,360]}).
  Recreate draw after edits. Target and scale use world units and px per unit.
  readPlanPixels(pngBuffer) returns {width,height,data} with RGBA byte data.

To inspect an experiment, use Node to write encodePng(renderWorld(world))
to a local file and call view_image({file:"preview.png"}). File tools also
accept absolute paths inside /work, e.g. /work/preview.png. Supply an RGB(A)
PNG or, with Pillow, a static JPEG, WebP or indexed PNG. Source limits are
8 MiB, 8 MP and 8192 per side. The preview fits 1024 per side and 2 MiB.
Measure the unchanged original. For staged views use render_view, which
fits 640 per side. Use its actual width and height in calculations.

Use /ash/DSL_REFERENCE.md to build a model. Copy a source to /work or write
a generator emitting a self-contained DSL body. Test with runScript(source,
{name,seed,density}) from the SDK. Then build_object({file:"body.js",name:"slug",
density:20}) or use objectId instead of name for replacement. In Hybrid and
SDK-first, /scene/ash.mjs re-exports Core and adds previewEdits and writeEdits.
SDK calls run locally. Ask Ash to stage a JSON array of operations in metres
with edit_scene({file:"placements.json"}). Workspace and Hybrid also take
inline ops. SDK-first requires a file.

A successful stage refreshes /scene on the next command. Local edits to the
SDK's in-memory world are private experiments. Submit the staged draft through
submit_proposal for user review. Git history is independent of acceptance.
