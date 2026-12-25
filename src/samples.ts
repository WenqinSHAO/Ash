// The M0 sample objects (name, script file, seed) and the placed scene used by
// the m0 pipeline, the render CLI and the viewer.

import {
  addObject,
  createWorld,
  placeInstance,
  topSurfaceZ,
  type ObjectVersion,
  type World,
  type Yaw,
} from "./core/model.ts";

export interface Sample {
  name: string;
  file: string;
  seed: number;
}

export const SAMPLES: Sample[] = [
  { name: "pine-tree", file: "pine-tree.js", seed: 11 },
  { name: "bench", file: "bench.js", seed: 7 },
  { name: "house", file: "house.js", seed: 23 },
  { name: "room", file: "room.js", seed: 31 },
  { name: "terrain-patch", file: "terrain-patch.js", seed: 5 },
  { name: "mountain", file: "mountain.js", seed: 17 },
];

export interface PlacementInfo {
  id: string;
  objectId: string;
  origin: [number, number, number];
  yaw: Yaw;
  note: string;
}

/** Objects needed to assemble the little yard scene (plus any extras to include). */
export const SCENE_OBJECTS = ["terrain-patch", "house", "pine-tree", "bench"] as const;

export function buildSampleScene(objects: Record<string, ObjectVersion>): {
  world: World;
  placements: PlacementInfo[];
} {
  const world = createWorld();
  for (const obj of Object.values(objects)) addObject(world, obj);

  const terrain = objects["terrain-patch"];
  if (!terrain) throw new Error("scene needs the terrain-patch object");
  const placements: PlacementInfo[] = [];
  const record = (
    id: string,
    objectId: string,
    at: [number, number, number],
    yaw: Yaw,
    anchor: "origin" | "ground-center",
    note: string,
  ) => {
    const inst = placeInstance(world, { id, objectId, at, yaw, anchor });
    placements.push({ id: inst.id, objectId, origin: inst.origin, yaw, note });
    return inst;
  };

  record("terrain", "terrain-patch", [0, 0, 0], 0, "origin", "ground slab");

  // Helpers for grounding things on the terrain surface.
  const surfaceAt = (x: number, y: number): number => {
    const lx = Math.min(terrain.w - 1, Math.max(0, x));
    const ly = Math.min(terrain.d - 1, Math.max(0, y));
    return topSurfaceZ(terrain, lx, ly) ?? 0;
  };
  // The terrain script flattens a yard (rounded rectangle x 4..42, y 13..47).
  const yardZ = surfaceAt(20, 23);
  const footprintMinZ = (anchor: [number, number], rw: number, rd: number): number => {
    const x0 = anchor[0] - Math.floor(rw / 2);
    const y0 = anchor[1] - Math.floor(rd / 2);
    let min = Infinity;
    const xs = [x0 + 1, anchor[0], x0 + rw - 2];
    const ys = [y0 + 1, anchor[1], y0 + rd - 2];
    for (const x of xs) for (const y of ys) min = Math.min(min, surfaceAt(x, y));
    return min;
  };

  if (objects["house"]) {
    record("house", "house", [26, 23, yardZ - 1], 0, "ground-center", "on the flattened yard");
  }
  if (objects["pine-tree"]) {
    record("tree", "pine-tree", [48, 28, surfaceAt(48, 28) - 1], 0, "ground-center", "east of the house, by the pond");
  }
  if (objects["bench"]) {
    const bench = objects["bench"];
    const base = footprintMinZ([16, 43], bench.w, bench.d);
    record("bench", "bench", [16, 43, base], 0, "ground-center", "front-left of the house, facing the viewer");
  }
  return { world, placements };
}
