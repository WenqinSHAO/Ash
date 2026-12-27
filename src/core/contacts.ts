import type { AABB, World } from "./model.ts";
import { type Body, EPS, bodies, near, bands, column } from "./voxel-grids.ts";

interface Patch extends AABB { axis: number; unsupported: boolean }
interface Snap { axis: number; shift: number; area: number }

function occupied(b: Body, cell: number[]) {
  return !!b.obj.voxels[column(b,cell[0],cell[1]) + cell[2]*b.obj.w*b.obj.d];
}

// Inspect the moving object's outer faces against the neighbour's exposed
// voxel faces. The latter can be deep inside a shell, shelf or alcove.
// A patch is a flat rectangle in world metres. Merge runs in both directions
// so e.g. a solid tabletop costs one rectangle regardless of density.
export function placementContacts(world: World, id: string, range = 0, slide = false) {
  const items = bodies(world), a = items.get(id)!;
  const patches: Patch[] = [];
  const candidates = new Map<string,Snap>();
  const touches = new Set<string>();
  const supports = new Set<string>();
  let complete = true, truncated = false, remaining = 400_000;

  function face(b: Body | undefined, axis: number, sign: number) {
    const bottom = axis === 2 && sign < 0;
    const pos = sign < 0 ? a.min[axis] : a.max[axis];
    const radius = bottom || (slide && axis !== 2) ? range : 0;
    const other = b ?? a;
    const u = (axis+1)%3, v = (axis+2)%3;
    const size = Math.round((other.max[axis]-other.min[axis])*other.obj.density);
    const start = b ? Math.max(0, Math.ceil((pos-radius-b.min[axis]-EPS)*b.obj.density)) : 0;
    const end = b ? Math.min(size, Math.floor((pos+radius-b.min[axis]+EPS)*b.obj.density)) : 0;
    if (start > end) return;
    const xs = bands(a,other,u), ys = bands(a,other,v);
    if (!xs.length || !ys.length) return;
    const ai = [0,0,0], bi = [0,0,0];
    ai[axis] = sign < 0 ? 0 : Math.round((a.max[axis]-a.min[axis])*a.obj.density)-1;
    for (let j=start; j<=end; j++) {
      const layer = sign < 0 ? j-1 : j;
      if (b && (layer<0 || layer>=size)) continue;
      const gap = (b ? b.min[axis]+j/b.obj.density : 0) - pos;
      const touching = Math.abs(gap)<=EPS;
      // The ground doubles as a stencil for unsupported feet above it.
      const unsupported = !b && pos>EPS && !supports.size;
      const unit = world.metersPerUnit!;
      const shift = Math.round(gap/unit)*unit;
      // Correct a shallow penetration, but never pull a small object back
      // through a thin wall after it has already cleared the far side.
      const crossed = b && gap*sign<0 && Math.abs(gap)>=a.max[axis]-a.min[axis]+1/b.obj.density-EPS;
      const magnetic = !touching && !crossed && Math.abs(gap)<=radius+EPS && Math.abs(gap-shift)<=EPS;
      if (!touching && !magnetic && !unsupported) continue;
      if ((remaining -= xs.length*ys.length)<0) { complete = false; return; }
      let area = 0;
      const runs = new Map<number,Patch>();
      for (const y of ys) {
        ai[v] = y.i;
        bi[v] = y.j;
        let left: number | undefined;
        for (const x of xs) {
          ai[u] = x.i;
          bi[u] = x.j;
          bi[axis] = layer;
          let hit = occupied(a,ai);
          if (hit && b) {
            hit = occupied(b,bi);
            bi[axis] -= sign;
            if (hit && bi[axis]>=0 && bi[axis]<size && occupied(b,bi)) hit = false;
          }
          if (hit) {
            area += (x.max-x.min)*(y.max-y.min);
            left ??= x.min;
            if (x!==xs[xs.length-1]) continue;
          }
          if (left===undefined || !(touching || unsupported)) continue;
          const right = hit ? x.max : x.min;
          const prev = runs.get(left);
          if (prev && prev.max[u]===right && prev.max[v]===y.min) prev.max[v] = y.max;
          else if (patches.length<256) {
            const patch: Patch = {axis,unsupported,min:[0,0,0],max:[0,0,0]};
            patch.min[axis] = patch.max[axis] = pos;
            patch.min[u] = left;
            patch.max[u] = right;
            patch.min[v] = y.min;
            patch.max[v] = y.max;
            patches.push(patch);
            runs.set(left,patch);
          } else truncated = true;
          left = undefined;
        }
      }
      if (!area) continue;
      if (touching) (bottom ? supports : touches).add(b?.inst.id ?? "ground");
      if (magnetic) {
        const key = axis+"/"+shift;
        const candidate = candidates.get(key) ?? {axis,shift,area:0};
        candidate.area += area;
        candidates.set(key,candidate);
      }
    }
  }

  for (const b of items.values()) {
    if (a===b || !near(a,b,range)) continue;
    for (const axis of [2,0,1]) {
      if (!complete) break;
      face(b,axis,-1);
      if (complete) face(b,axis,1);
    }
    if (!complete) break;
  }
  if (complete) face(undefined,2,-1);
  // Prefer landing to lateral alignment. Never lift off a support to
  // follow a neighbouring ledge. Final collision checks belong to the caller.
  const snap = complete ? [...candidates.values()].filter(c=>c.axis!==2 || !supports.size)
    .sort((a,b)=>Number(b.axis===2)-Number(a.axis===2) || Math.abs(a.shift)-Math.abs(b.shift) || b.area-a.area)[0] : undefined;
  return {patches,complete,truncated,snap,supports:[...supports],touches:[...touches]};
}
