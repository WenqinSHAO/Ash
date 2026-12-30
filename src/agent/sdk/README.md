# Ash in Bash

Each command starts in /work with a fresh /tmp. Use Node .mjs, node --test,
Python stdlib, grep and Git. No network. Save reusable code, tests and brief
rationale here. A later turn may have a different scene even at the same revision.

- /scene/scene.json holds the current draft. Instance origin is the minimum
  corner in world units. Multiply by metersPerUnit for metres. +Z up, +Y south.
  Model dimensions are local voxels. Divide by density for metres.
- /scene/objects/ID.js holds the editable function body. ID.bin stores packed
  RGBA uint32 voxels at x+w*(y+d*z). /scene/references.json and /scene/refs/
  hold marks and images. Use read_reference and render_view to see images.
- /ash/core/*.ts is the actual engine. Inspect signatures there. For example

```sh
node --input-type=module <<'JS'
import {world,measure,voxelSlice} from "/ash/sdk/index.mjs";
const first=world.instances[0];
console.log(measure(world,first.id));
console.log(voxelSlice(world.objects[first.objectId],"z",0));
JS
```

To inspect an experiment, use Node to write encodePng(renderWorld(world))
to a local file and call view_image({file:"preview.png"}). Keep previews
within 1024 × 1024 and 2 MiB. Use render_view for reviewable scene views.

Use /ash/DSL_REFERENCE.md to build a model. Copy a source to /work or write
a generator emitting a self-contained DSL body. Test with runScript(source,
{name,seed,density}) from the SDK. Then build_object({file:"body.js",name:"slug",
density:20}) or use objectId instead of name for replacement. edit_scene accepts
ops directly or file:"placements.json" containing the JSON array of ops in
metres. A successful stage refreshes /scene on the next command. Local edits
to the SDK's in-memory world are private experiments. Submit the staged draft
through submit_proposal for user review. Git history is independent of acceptance.
