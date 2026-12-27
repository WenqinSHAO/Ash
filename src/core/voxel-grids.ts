import { type AABB, type Instance, type ObjectVersion, type World, worldToLocalPoint } from "./model.ts";
import { instanceBoundsMetres } from "./spatial.ts";

export interface Body extends AABB {
  inst: Instance;
  obj: ObjectVersion;
}

export const EPS = 1e-8;

export function bodies(world: World) {
  if (!world.metersPerUnit) throw new Error("Scene checks require a metric world.");
  return new Map(world.instances.map(inst => {
    const obj = world.objects[inst.objectId];
    return [inst.id, { inst, obj, ...instanceBoundsMetres(obj, inst, world) }];
  }));
}

export function near(a: AABB, b: AABB, pad: number) {
  return a.min.every((v, i) => v <= b.max[i] + pad + EPS && b.min[i] <= a.max[i] + pad + EPS);
}

// Column strides stay vertical at every allowed yaw. Merge the two grids'
// boundary coordinates rather than sampling at the coarser voxel resolution.
export function bands(a: Body, b: Body, axis: number) {
  const end = Math.min(a.max[axis], b.max[axis]);
  let start = Math.max(a.min[axis], b.min[axis]);
  const result = [];
  while (start < end - EPS) {
    const i = Math.floor((start - a.min[axis] + EPS) * a.obj.density);
    const j = Math.floor((start - b.min[axis] + EPS) * b.obj.density);
    const next = Math.min(end, a.min[axis] + (i+1)/a.obj.density, b.min[axis] + (j+1)/b.obj.density);
    if (!(next > start)) throw new Error("Coordinates exceed validation precision.");
    result.push({ i, j, min: start, max: next, mid: (start + next)/2 });
    start = next;
  }
  return result;
}

export function column({ obj, inst }: Body, x: number, y: number) {
  const [u,v] = worldToLocalPoint(x + 0.5, y + 0.5, obj.w, obj.d, inst.yaw);
  return Math.floor(u) + obj.w * Math.floor(v);
}
