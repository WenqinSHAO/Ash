// Offline spatial tool benchmark. Each task starts with a fresh draft and
// receives only ids or coordinates. Expected values stay with the scorer.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TurnSession } from "../agent/session.ts";
import { createWorld, addObject, placeInstance, worldToLocalPoint, type AABB, type Yaw } from "../core/model.ts";
import type { Vec3 } from "../core/camera.ts";
import { runScript } from "../dsl/sandbox.ts";
import { ProjectStore } from "../store/project.ts";

type Question = { kind: "gap"; a: string; b: string } | { kind: "down"; origin: Vec3 };
type Answer = number | null;
type Ask = (name: string, args: Record<string, unknown>) => Promise<string>;
export type Strategy = (question: Question, ask: Ask) => Promise<Answer>;

interface Layout {
  id: string;
  cellMm: number;
  offset: Vec3;
  yaw: Yaw;
  gap: number;
  rise: number;
  columns: number;
}

// Dimensions and offsets are specified independently of the query implementation.
// Span from small assemblies to sparse kilometre-scale scenes, without project files.
const layouts: Layout[] = [
  { id: "assembly", cellMm: 10, offset: [0,0,0], yaw: 0, gap: 1, rise: 0, columns: 0 },
  { id: "shelf", cellMm: 25, offset: [-30,4,40], yaw: 90, gap: 0, rise: 3, columns: 6 },
  { id: "room", cellMm: 100, offset: [12,25,5], yaw: 180, gap: 4, rise: 2, columns: 12 },
  { id: "stack", cellMm: 250, offset: [-8,-8,-10], yaw: 270, gap: 0, rise: 10, columns: 40 },
  { id: "grove", cellMm: 500, offset: [20,-88,0], yaw: 0, gap: 12, rise: 5, columns: 84 },
  { id: "district", cellMm: 2000, offset: [640,95,2], yaw: 90, gap: 7, rise: 0, columns: 400 },
];

function fixture({ cellMm, offset, yaw, gap, rise, columns }: Layout) {
  const world = createWorld({ metersPerUnit: 0.001 });
  const point = (x: number, y: number, z: number) =>
    [x,y,z].map((n, i) => (n + offset[i]) * cellMm) as Vec3;
  const metres = (n: number) => n * cellMm / 1000;
  // A rectangular frame with a through-hole, over a thinner plate. A single
  // bounding box gives the wrong answer for a downward ray through the hole.
  const rotated = yaw === 90 || yaw === 270;
  const w = rotated ? 4 : 6, d = rotated ? 6 : 4;
  addObject(world, runScript(`
    const s = stack({w:6,d:4,h:2});
    for(let x=0;x<6;x++) for(let y=0;y<4;y++) {
      if(x===0 || x===5 || y===0 || y===3) s.box([x,y,0],[x,y,1],"#478381");
    }
    return s;`, { name: "frame", density: 1000 / cellMm }));
  addObject(world, runScript(`
    const s=stack({w:12,d:12,h:1});s.box([0,0,0],[11,11,0],"#bbbbbb");return s;`,
    { name: "plate", density: 2000 / cellMm }));
  placeInstance(world, { id: "a", objectId: "frame", at: point(0,0,2), yaw });
  placeInstance(world, { id: "b", objectId: "plate", at: point(0,0,0) });
  for (let i = 0; i < columns; i++) {
    placeInstance(world, { id: "extra-" + i, objectId: "frame", at: point(0, 20 + i * 8, 0), yaw });
  }
  placeInstance(world, { id: "c", objectId: "frame", at: point(w + gap,0,2 + rise), yaw });
  const tasks: { question: Question; expected: Answer }[] = [];
  const distance = (a: string, b: string, value: number) =>
    tasks.push({ question: { kind: "gap", a, b }, expected: metres(value) });
  distance("a", "b", 1.5);
  distance("a", "c", Math.hypot(gap, Math.max(0, rise - 2)));
  distance("b", "c", Math.hypot(Math.max(0, w + gap - 6), 1.5 + rise));
  for (const [x, y, z] of [[0.25, 0.25, 4], [w / 2 + 0.25, d / 2 + 0.25, 0.5], [-1, -1, null]] as const) {
    const origin = point(x,y,20).map(n => n / 1000) as Vec3;
    tasks.push({ question: { kind: "down", origin }, expected: z === null ? null : metres(z + offset[2]) });
  }
  return { world, tasks };
}

type Row = AABB & { id: string; objectId: string; yaw: Yaw };

// Fixed legacy strategy. Fetch only as many pages as needed for known ids.
// For a vertical ray, narrow the search to one column and inspect voxel slices.
export const baseline: Strategy = async (q, ask) => {
  const rows: Row[] = [];
  const bounds = q.kind === "down" ? [...q.origin.slice(0,2), -1e6, ...q.origin] : undefined;
  let offset = 0;
  for (;;) {
    const page = JSON.parse(await ask("query_scene", { bounds, offset }));
    rows.push(...page.rows);
    if (q.kind === "gap" && rows.some(r => r.id === q.a) && rows.some(r => r.id === q.b)) break;
    if (page.nextOffset === undefined) break;
    if (!(page.nextOffset > offset)) throw new Error("Non-advancing page");
    offset = page.nextOffset;
  }
  if (q.kind === "gap") {
    const a = rows.find(r => r.id === q.a)!;
    const b = rows.find(r => r.id === q.b)!;
    return Math.hypot(...a.min.map((lo,i) => Math.max(0, lo - b.max[i], b.min[i] - a.max[i])));
  }
  let highest: Answer = null;
  for (const row of rows.sort((a,b) => b.max[2] - a.max[2])) {
    if (highest !== null && row.max[2] <= highest) break;
    const objectId = row.objectId;
    const { density, voxels: [w,d,h] } = JSON.parse(await ask("inspect_object", { objectId }));
    const [x,y] = worldToLocalPoint((q.origin[0] - row.min[0]) * density,
      (q.origin[1] - row.min[1]) * density, w, d, row.yaw).map(Math.floor);
    for (let layer = h - 1; layer >= 0; layer--) {
      const slice = await ask("inspect_object", { objectId, layer, region: [x,y,x,y] });
      if (slice.endsWith("\n.")) continue;
      const top = row.min[2] + (layer + 1) / density;
      highest = Math.max(highest ?? -Infinity, top);
      break;
    }
  }
  return highest;
};

export const direct: Strategy = async (q, ask) => {
  if (q.kind === "gap") return JSON.parse(await ask("measure", { a: q.a, b: q.b })).distance;
  const result = JSON.parse(await ask("probe", { origin: q.origin, direction: [0,0,-1], maxDistance: 1000 }));
  return result.hit ? result.position[2] : null;
};

export async function evaluate(strategy: Strategy) {
  const dir = mkdtempSync(join(tmpdir(), "ash-eval-"));
  try {
    const store = ProjectStore.open(dir, { createIfMissing: true });
    const results = [];
    for (const layout of layouts) {
      const { world, tasks } = fixture(layout);
      for (const [index, { question, expected }] of tasks.entries()) {
        const session = new TurnSession({ store, runId: "eval", baseRevision: 1, baseWorld: world, locked: new Map() });
        let calls = 0, resultBytes = 0;
        const actual = await strategy(question, async (name, args) => {
          const result = await session.execute(name, args);
          calls++;
          resultBytes += Buffer.byteLength(result.text);
          if (result.error) throw new Error(layout.id + ": " + result.text);
          return result.text;
        });
        const pass = expected === null ? actual === null : actual !== null && Math.abs(actual - expected) < 1e-8;
        results.push({ id: layout.id + "/" + index, question, expected, actual, pass, calls, resultBytes });
      }
    }
    return results;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
