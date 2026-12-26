import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorld, addObject, makeObjectVersion, placeInstance } from "../core/model.ts";
import { ProjectStore } from "../store/project.ts";
import { TurnSession } from "../agent/session.ts";

// Follow a known assembly through a rearrangement. All units share one model.
// The target ids are given during setup, never inferred from the answer.
export async function evaluateGroups() {
  const dir = mkdtempSync(join(tmpdir(), "ash-eval-groups-"));
  try {
    const store = ProjectStore.open(dir,{ createIfMissing:true });
    const world = createWorld({ metersPerUnit: 0.001 });
    addObject(world,makeObjectVersion({ name:"unit", w:1, d:1, h:1, density:1,
      voxels: Uint32Array.of(1), script:"", seed:0, dslVersion:"fixture" }));
    const ids: string[] = [];
    for (let i = 0; i < 400; i++) {
      const id = "u" + i;
      const x = i%20, y = Math.floor(i/20);
      if (x >= 8 && x < 12 && y >= 8 && y < 12 && (x+y)%2 === 0) ids.push(id);
      placeInstance(world,{ id, objectId:"unit", at:[x*2000,y*2000,0] });
    }
    const session = new TurnSession({store,runId:"groups",baseRevision:1,baseWorld:world,locked:new Map()});
    const bounds = [16,16,0,23,23,1];
    const args = { upsert: [
      { id:"assembly", label:"Assembly", kind:"collection", instanceIds:[] },
      ...[0,1].map(n => ({ id:"side-"+n, label:"Side "+n, kind:"collection",
        parentId:"assembly", instanceIds:ids.slice(n*4,n*4+4) })),
    ] };
    const setup = await session.execute("organize_scene",args);
    if (setup.error) throw new Error(setup.text);
    async function retrieve(filter: Record<string,unknown>) {
      const found = new Set<string>();
      let calls = 0, bytes = 0, offset = 0;
      do {
        const response = await session.execute("query_scene",{ ...filter, offset });
        if (response.error) throw new Error(response.text);
        calls++;
        bytes += Buffer.byteLength(response.text);
        const page = JSON.parse(response.text);
        for (const row of page.rows) found.add(row.id);
        offset = page.nextOffset;
      } while (offset);
      const relevant = ids.filter(id => found.has(id)).length;
      return { retrieved:found.size, precision:relevant/found.size, recall:relevant/ids.length, calls, bytes };
    }
    async function compare() {
      return {
        all: await retrieve({}), area: await retrieve({ bounds }),
        collection: await retrieve({ groupId:"assembly" }),
      };
    }
    const initial = await compare();
    const move = await session.execute("edit_scene",{ ops:ids.slice(0,4).map((instanceId,i) =>
      ({ op:"move", instanceId, anchor:"origin", at:[50,i*2,0] })) });
    if (move.error) throw new Error(move.text);
    return { setupBytes:Buffer.byteLength(JSON.stringify(args))+Buffer.byteLength(setup.text),
      initial, moved:await compare() };
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
