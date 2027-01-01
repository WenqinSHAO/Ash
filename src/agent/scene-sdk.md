# Extended SDK · SDK-first and Hybrid

/scene/ash.mjs re-exports the Core SDK from /ash/sdk/index.mjs and adds
previewEdits and writeEdits. SDK functions run locally. Native tools are
separate requests to Ash. SDK-first requires a file for edit_scene. Hybrid
also accepts inline ops and offers validate_scene for the staged draft.

Run Node modules in /work. Use Python for images if helpful. Commands start
fresh, with no network. Commit reusable files here. Read the current draft
again after staging or changing turns. The app controls review and acceptance.

```js
import {world,measure,previewEdits,validateScene,writeEdits} from "/scene/ash.mjs";
const id = world.instances[0].id;
const {min,max,size} = measure(world,id); // metres
const ops = [{op:"move",instanceId:id,at:[0,0,0],yaw:90}]; // example only
const candidate = previewEdits(world,ops);
const report = validateScene(world,candidate,{support:true});
console.log(report);
if (report.complete && !report.counts.introduced) writeEdits("layout.json",ops);
```

- Loop over alternatives locally. previewEdits returns a new world with the
  same models. Treat inputs as immutable. writeEdits checks placement syntax
  and locks, then saves JSON. Call edit_scene with file "layout.json" to
  stage the chosen batch. Python can write the same JSON array directly.
- Each batch has up to 60 operations. Use move as above, {op:"remove",instanceId}
  or {op:"place",objectId,at,id?,yaw?}. For repeated place omit id and set count
  and spacing [dx,dy,dz]. Positions use metres, +X east, +Y south, +Z up.
  Default at is the rotated footprint's bottom centre. Use anchor:"origin" for
  its minimum corner. Yaw is 0, 90, 180 or 270. A move keeps yaw if omitted.
- world.instances stores origin in world units. Multiply by world.metersPerUnit
  for metres. Divide model dimensions by density for metres. Use measure(world,
  idA,idB) for box gaps. probe(world,eyeMetres,direction,rangeMetres) gives the
  first hit. validateScene(world,world,{scope:"scene",support:true}) checks the
  staged scene. Inspect existing issues and coverage before claiming success.
- world.objects[id].script and .voxels are lazy. See /ash/DSL_REFERENCE.md.
  Test with runScript(source,{name,seed,density}). Stage the DSL body using
  build_object with file and objectId to replace, or name and density to add.
- Inspect /scene/refs/ and /scene/references.json. render_view exposes PNG
  shellPath under /scene/renders/ for this turn. Local renderWorld(world,
  {camera:"front",size:[480,360]}) returns a frame for encodePng(frame).
  For many cameras, reuse rendererForSnapshot(world) until the world changes.
  view_image fits a copy within 1024 per side and 2 MiB. Measure the original.
  readPlanPixels(pngBuffer) returns width, height and RGBA bytes in data.
  Core SDK functions come from /ash/core/*.ts and /ash/dsl/sandbox.ts.
