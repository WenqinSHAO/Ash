import { sceneOverview } from "../agent/harness.ts";
import { resolveSelection } from "../agent/selection.ts";
import { type SceneGroup, updateGroups } from "../core/groups.ts";
import { addObject, createWorld, makeObjectVersion, placeInstance } from "../core/model.ts";

// Rotate the target across the entire authored order. Each request selects
// one work area with three distinct models, a parent and an empty child path.
export function evaluateContext() {
  const count = 32;
  const world = createWorld({ metersPerUnit: 0.001 });
  const definitions: Extract<SceneGroup, {kind:"region"}>[] = [];
  for (let i = 0; i < count; i++) {
    const x = (i%8)*10, y = Math.floor(i/8)*10;
    for (let n = 0; n < 3; n++) {
      const id = "m" + i + "_" + n;
      const model = makeObjectVersion({ name:id, w:1, d:1, h:1, density:1,
        voxels: Uint32Array.of(1 + i*3 + n), script:"", seed:0, dslVersion:"fixture" });
      model.parts = [{ id:"part_" + id, kind:"body", boxes:[[0,0,0,0,0,0]], source:"script" }];
      addObject(world,model);
      placeInstance(world,{ id:"p" + i + "_" + n, objectId:id, at:[(x+n)*1000,y*1000,0] });
    }
    definitions.push(
      { id:"zone"+i, kind:"region", label:"Zone "+i, bounds:{ min:[x,y,0], max:[x+8,y+8,3] } },
      { id:"area"+i, kind:"region", parentId:"zone"+i, label:"Work area "+i,
        bounds:{ min:[x,y,0], max:[x+5,y+5,3] } },
      { id:"path"+i, kind:"region", parentId:"area"+i, label:"Path "+i, keepClear:true,
        bounds:{ min:[x,y+2,0], max:[x+5,y+3,3] } },
    );
  }
  world.groups = updateGroups(world,definitions,[]);
  function score(focused: boolean) {
    let bytes = 0, hierarchy = 0, parts = 0, positions = 0, protectedBounds = 0;
    for (let i = 0; i < count; i++) {
      const s = resolveSelection(world,{kind:"group",groupId:"area"+i},1,1);
      // Previously a named selection had no hits or instance ids, so the
      // overview matched an untargeted turn. Its selection chip is unchanged.
      const text = sceneOverview(world,focused ? [s] : [],undefined,[],{expandAll:!focused});
      bytes += Buffer.byteLength(text);
      if (["zone","area","path"].every(prefix => text.includes("region " + prefix + i + " "))) hierarchy++;
      const path = definitions[i*3+2];
      if (text.includes("keep clear " + JSON.stringify(path.bounds))) protectedBounds++;
      if ([0,1,2].every(n => text.includes("part_m" + i + "_" + n + "[body]"))) parts++;
      if ([0,1,2].every(n => text.includes('"p' + i + "_" + n + '": object "m' + i + "_" + n + '" at ground-centre'))) positions++;
    }
    return { bytes, hierarchy, protectedBounds, parts, positions };
  }
  return { requests:count, static:score(false), focused:score(true) };
}
