// Advisory geometry checks. All dimensions in metres. Only positive-volume
// intersections count. A face or an edge in common is not a collision.
import { type AABB, type Instance, type ObjectVersion, type World, worldToLocalPoint } from "./model.ts";
import { instanceBoundsMetres } from "./spatial.ts";
import type { Vec3 } from "./camera.ts";

export interface CheckOptions {
  scope?: "changes" | "scene";
  support?: boolean;
  groundZ?: number;
  clearance?: number;
  offset?: number;
}
export interface Finding {
  kind: "duplicate" | "intersection" | "unsupported" | "box_clearance" | "keep_clear";
  regionId?: string;
  ids: string[];
  point?: Vec3;
  gap?: number;
  required?: number;
}

interface Body extends AABB {
  inst: Instance;
  obj: ObjectVersion;
}

const EPS = 1e-8;

function bodies(world: World) {
  if (!world.metersPerUnit) throw new Error("Scene checks require a metric world.");
  return new Map(world.instances.map(inst => {
    const obj = world.objects[inst.objectId];
    return [inst.id, { inst, obj, ...instanceBoundsMetres(obj, inst, world) }];
  }));
}

function unchanged(a: Body | undefined, b: Body | undefined) {
  return a && b && a.obj.hash === b.obj.hash && a.obj.density === b.obj.density &&
    a.inst.objectId === b.inst.objectId && a.inst.yaw === b.inst.yaw &&
    a.inst.origin.every((v,i) => v === b.inst.origin[i]);
}

function near(a: AABB, b: AABB, pad: number) {
  return a.min.every((v, i) => v <= b.max[i] + pad + EPS && b.min[i] <= a.max[i] + pad + EPS);
}

// A median split along the longest dimension avoids fixed cell sizes. Long
// roads and thin shelves are stored once each, regardless of spatial extent.
class Index implements AABB {
  min: Vec3 = [Infinity, Infinity, Infinity];
  max: Vec3 = [-Infinity, -Infinity, -Infinity];
  children?: Index[];
  leaf?: Body[];

  constructor(items: Body[]) {
    for (const item of items) {
      for (let i = 0; i < 3; i++) {
        this.min[i] = Math.min(this.min[i], item.min[i]);
        this.max[i] = Math.max(this.max[i], item.max[i]);
      }
    }
    if (items.length <= 8) { this.leaf = items; return; }
    const spans = this.max.map((v, i) => v - this.min[i]);
    const axis = spans.indexOf(Math.max(...spans));
    items.sort((a,b) => a.min[axis] + a.max[axis] - b.min[axis] - b.max[axis]);
    const mid = items.length >> 1;
    this.children = [new Index(items.slice(0,mid)), new Index(items.slice(mid))];
  }

  search(box: AABB, pad: number, found: (other: Body) => void) {
    if (!near(box, this, pad)) return;
    if (this.leaf) {
      for (const item of this.leaf) if (item !== box && near(item, box, pad)) found(item);
    } else for (const child of this.children!) child.search(box, pad, found);
  }
}

// Column strides stay vertical at every allowed yaw. Merge the two grids'
// boundary coordinates rather than sampling at the coarser voxel resolution.
function bands(a: Body, b: Body, axis: number) {
  const end = Math.min(a.max[axis], b.max[axis]);
  let start = Math.max(a.min[axis], b.min[axis]);
  const result = [];
  while (start < end - EPS) {
    const i = Math.floor((start - a.min[axis] + EPS) * a.obj.density);
    const j = Math.floor((start - b.min[axis] + EPS) * b.obj.density);
    const next = Math.min(end, a.min[axis] + (i+1)/a.obj.density, b.min[axis] + (j+1)/b.obj.density);
    if (!(next > start)) throw new Error("Coordinates exceed validation precision.");
    result.push({ i, j, mid: (start + next)/2 });
    start = next;
  }
  return result;
}

function column({ obj, inst }: Body, x: number, y: number) {
  const [u,v] = worldToLocalPoint(x + 0.5, y + 0.5, obj.w, obj.d, inst.yaw);
  return Math.floor(u) + obj.w * Math.floor(v);
}

interface Work { pairs: number; cells: number }
class BudgetExceeded extends Error {}

function countPair(work: Work) {
  if (++work.pairs > 100_000) throw new BudgetExceeded("Candidate pair budget reached");
}

// Occupancy is immutable per voxel buffer. Remember vertical extents lazily
// across placements and checks, including empty columns in hollow structures.
const extents = new WeakMap<Uint32Array, Int32Array>();
function extent(obj: ObjectVersion, index: number, work: Work) {
  const stride = obj.w * obj.d;
  let cache = extents.get(obj.voxels);
  if (!cache) {
    cache = new Int32Array(stride);
    extents.set(obj.voxels, cache);
  }
  if (cache[index]) return cache[index];
  let low = 0, high = obj.h;
  while (low < high && !obj.voxels[index + low*stride]) low++;
  while (high > low && !obj.voxels[index + (high-1)*stride]) high--;
  work.cells += low + obj.h - high;
  // high is exclusive, -1 denotes an empty column, 0 an unexamined one.
  return cache[index] = low === high ? -1 : (low << 16) | high;
}

// With support=true seek any exposed top face of b touching an occupied
// bottom cell of a. This is a contact test, not a stability simulation.
function witness(a: Body, b: Body, work: Work, support = false): Vec3 | undefined {
  const height = (a.min[2] - b.min[2]) * b.obj.density;
  const layer = Math.round(height) - 1;
  if (support && (layer < 0 || layer >= b.obj.h || Math.abs(height - layer - 1) > EPS * b.obj.density)) return;
  const z = support ? [] : bands(a,b,2);
  if (!support && !z.length) return;
  const xs = bands(a,b,0), ys = bands(a,b,1);
  const sa = a.obj.w * a.obj.d, sb = b.obj.w * b.obj.d;
  const last = z[z.length-1];
  for (const y of ys) for (const x of xs) {
    const ca = column(a, x.i, y.i), cb = column(b, x.j, y.j);
    if (++work.cells > 16_000_000) throw new BudgetExceeded("Voxel comparison budget reached");
    if (support) {
      if (a.obj.voxels[ca] && b.obj.voxels[cb + layer*sb] && !b.obj.voxels[cb + (layer+1)*sb]) {
        return [x.mid, y.mid, a.min[2]];
      }
      continue;
    }
    if (z.length > 4) {
      const ea = extent(a.obj, ca, work);
      if (ea < 0 || (ea & 65535) <= z[0].i || (ea >>> 16) > last.i) continue;
      const eb = extent(b.obj, cb, work);
      if (eb < 0 || (eb & 65535) <= z[0].j || (eb >>> 16) > last.j) continue;
    }
    for (let k = 0; k < z.length; k++) {
      work.cells++;
      const band = z[k];
      if (a.obj.voxels[ca + band.i*sa] && b.obj.voxels[cb + band.j*sb]) return [x.mid, y.mid, band.mid];
    }
  }
}

function inspect(items: Map<string, Body>, index: Index, changed: Set<string>, supportIds: Set<string>,
  opts: CheckOptions, work: Work) {
  const result = new Map<string, Finding>();
  const add = (issue: Finding) => result.set(JSON.stringify([issue.kind, ...issue.ids]), issue);
  const pad = opts.clearance ?? 0;
  for (const id of changed) {
    const a = items.get(id);
    if (!a) continue;
    index.search(a, pad, b => {
      const other = b.inst.id;
      if (changed.has(other) && other < id) return;
      countPair(work);
      const ids = [id, other].sort();
      if (Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]) <= EPS) return;
      if (unchanged(a,b)) { add({ kind: "duplicate", ids }); return; }
      const point = witness(a, b, work);
      if (point) { add({ kind: "intersection", ids, point }); return; }
      if (!pad) return;
      const gap = Math.hypot(...[0,1].map(i => Math.max(0, a.min[i]-b.max[i], b.min[i]-a.max[i])));
      if (gap < pad - EPS) add({ kind: "box_clearance", ids, gap, required: pad });
    });
  }
  for (const id of supportIds) {
    const a = items.get(id);
    if (!a || a.min[2] <= (opts.groundZ ?? 0) + EPS) continue;
    let supported = false;
    index.search(a, 0, b => {
      countPair(work);
      if (!supported && witness(a,b,work,true)) supported = true;
    });
    if (!supported) add({ kind: "unsupported", ids: [id] });
  }
  return result;
}

// A placement may intrude into a region without being contained by it.
// Test individual occupied cells clipped to the protected volume.
function intrusion(a: Body, bounds: AABB, work: Work): Vec3 | undefined {
  const scale = a.obj.density;
  const min = a.min.map((v,i) => Math.max(v, bounds.min[i]));
  const max = a.max.map((v,i) => Math.min(v, bounds.max[i]));
  if (min.some((v,i) => v >= max[i]-EPS)) return;
  const start = min.map((v,i) => Math.floor((v-a.min[i]+EPS)*scale));
  const stop = max.map((v,i) => Math.ceil((v-a.min[i]-EPS)*scale));
  const stride = a.obj.w * a.obj.d;
  for (let y = start[1]; y < stop[1]; y++) for (let x = start[0]; x < stop[0]; x++) {
    const c = column(a, x, y);
    for (let z = start[2]; z < stop[2]; z++) {
      if (++work.cells > 16_000_000) throw new BudgetExceeded("Voxel comparison budget reached");
      if (a.obj.voxels[c + stride*z]) return [x,y,z].map((n,i) =>
        (Math.max(min[i], a.min[i] + n/scale) + Math.min(max[i], a.min[i] + (n+1)/scale))/2) as Vec3;
    }
  }
}

function protectedAreas(world: World) {
  const areas = new Map<string,AABB>();
  for (const g of world.groups ?? []) if (g.kind === "region" && g.keepClear) areas.set(g.id,g.bounds);
  return areas;
}

function checkAreas(areas: Map<string,AABB>, index: Index, changed: Set<string>, changedAreas: Set<string>,
  work: Work, result: Map<string,Finding>) {
  for (const [regionId, box] of areas) {
    index.search(box, 0, body => {
      if (!changed.has(body.inst.id) && !changedAreas.has(regionId)) return;
      countPair(work);
      const point = intrusion(body,box,work);
      if (point) result.set(JSON.stringify(["keep_clear",regionId,body.inst.id]),
        { kind: "keep_clear", ids: [body.inst.id], regionId, point });
    });
  }
}

export function validateScene(base: World, draft: World, opts: CheckOptions = {}) {
  const before = bodies(base), after = bodies(draft);
  const all = new Set([...before.keys(), ...after.keys()]);
  const changed = new Set([...all].filter(id => !unchanged(before.get(id), after.get(id))));
  const left = new Index([...before.values()]), right = new Index([...after.values()]);
  const supportIds = new Set<string>();
  const work = { pairs: 0, cells: 0 };
  try {
    if (opts.support) {
      for (const id of changed) {
        supportIds.add(id);
        // A moved or deleted platform can leave an unchanged object floating.
        for (const [items, tree] of [[before,left], [after,right]] as const) {
          const a = items.get(id);
          if (a) tree.search(a, 0, b => {
            countPair(work);
            if (b.min[2] > a.min[2] && b.min[2] <= a.max[2]+EPS) supportIds.add(b.inst.id);
          });
        }
      }
    }
    const old = inspect(before,left,changed,supportIds,opts,work);
    const scene = opts.scope === "scene";
    const current = inspect(after, right, scene ? all : changed, scene && opts.support ? all : supportIds, opts, work);
    const was = protectedAreas(base), now = protectedAreas(draft);
    const changedAreas = new Set([...was.keys(), ...now.keys()].filter(id =>
      JSON.stringify(was.get(id)) !== JSON.stringify(now.get(id))));
    checkAreas(was, left, changed, changedAreas, work, old);
    checkAreas(now, right, scene ? all : changed, changedAreas, work, current);
    type Issue = Finding & { status: "introduced" | "existing" | "resolved" };
    const introduced: Issue[] = [], existing: Issue[] = [], resolved: Issue[] = [];
    const counts = { introduced: 0, existing: 0, resolved: 0 };
    for (const [key, finding] of current) {
      // Pairs outside the edited area have identical geometry in both snapshots.
      const affected = finding.kind === "unsupported" ? supportIds : changed;
      const relevant = finding.ids.some(id => affected.has(id)) || (finding.regionId && changedAreas.has(finding.regionId));
      const status = old.has(key) || !relevant ? "existing" : "introduced";
      counts[status]++;
      (status === "introduced" ? introduced : existing).push({ status, ...finding });
    }
    for (const [key, finding] of old) if (!current.has(key)) {
      counts.resolved++;
      resolved.push({ status: "resolved", ...finding });
    }
    // Keep new problems on page one even when an existing scene has many overlaps.
    const issues = [...introduced, ...existing, ...resolved];
    const offset = opts.offset ?? 0;
    const page = issues.slice(offset, offset+20);
    const next = offset + page.length;
    return { complete: true as const, counts, issues: page, work,
      ...(next < issues.length ? { nextOffset: next } : {}) };
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
    return { complete: false as const, reason: e.message, work };
  }
}
