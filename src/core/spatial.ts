// Geometric queries on a single snapshot. Public coordinates are in metres.
import type { Vec3 } from "./camera.ts";
import {
  instanceAABB, instanceScale, rotatedDims, worldToLocalPoint,
  type AABB, type Instance, type ObjectVersion, type World,
} from "./model.ts";

export function instanceBoundsMetres(object: ObjectVersion, instance: Instance, world: World): AABB {
  const mpu = world.metersPerUnit ?? 1;
  const scale = instanceScale(object, world);
  const aabb = instanceAABB(object, instance, scale);
  return {
    min: [aabb.min[0] * mpu, aabb.min[1] * mpu, aabb.min[2] * mpu],
    max: [aabb.max[0] * mpu, aabb.max[1] * mpu, aabb.max[2] * mpu],
  };
}

function bounds(world: World, target: string | Vec3): AABB {
  if (typeof target !== "string") return { min: target, max: target };
  const inst = world.instances.find(i => i.id === target);
  if (!inst) throw new Error(`Unknown instance "${target}". Use query_scene for placement ids.`);
  return instanceBoundsMetres(world.objects[inst.objectId], inst, world);
}

export function measure(world: World, a: string | Vec3, b?: string | Vec3) {
  if (!world.metersPerUnit) throw new Error("measure requires a metric world");
  const box = bounds(world, a);
  const size = box.max.map((v, i) => v - box.min[i]);
  if (b === undefined) return { method: "bounds", units: "m", ...box, size };
  const other = bounds(world, b);
  const spans = box.min.map((lo, i) => Math.min(box.max[i], other.max[i]) - Math.max(lo, other.min[i]));
  const gap = spans.map(v => Math.max(0, -v));
  return {
    method: typeof a === "string" || typeof b === "string" ? "bounds" : "points",
    units: "m", distance: Math.hypot(...gap), gap, overlap: spans.map(v => Math.max(0, v)),
  };
}

interface Hit {
  instanceId: string;
  objectId: string;
  localVoxel: Vec3;
  distance: number;
  position: Vec3;
  normal: Vec3 | null;
}

// Unlike pixel picking, probes need the exact entry face, including at a
// distance of zero. Traverse in world-axis order and rotate only cell indices.
function trace(world: World, inst: Instance, origin: Vec3, dir: Vec3, limit: number): Hit | null {
  const obj = world.objects[inst.objectId];
  const { min, max } = instanceBoundsMetres(obj, inst, world);
  let t = 0, exit = Infinity, face = -1;
  for (let i = 0; i < 3; i++) {
    if (!dir[i]) {
      if (origin[i] < min[i] || origin[i] >= max[i]) return null;
      continue;
    }
    const a = (min[i] - origin[i]) / dir[i], b = (max[i] - origin[i]) / dir[i];
    const enter = Math.min(a, b);
    if (enter > t || (enter === t && face < 0)) { t = enter; face = i; }
    exit = Math.min(exit, Math.max(a, b));
    if (t >= exit || t > limit) return null;
  }

  const { rw, rd, h } = rotatedDims(obj, inst.yaw);
  const dims = [rw, rd, h];
  const cell = origin.map((v, i) => {
    const p = (v + t * dir[i] - min[i]) * obj.density;
    const snapped = Math.abs(p - Math.round(p)) < 1e-9 ? Math.round(p) : p;
    const index = dir[i] < 0 ? Math.ceil(snapped) - 1 : Math.floor(snapped);
    return Math.max(0, Math.min(dims[i] - 1, index));
  });
  const crossing = (i: number) => {
    if (!dir[i]) return Infinity;
    const edge = cell[i] + (dir[i] > 0 ? 1 : 0);
    return (min[i] + edge / obj.density - origin[i]) / dir[i];
  };
  const next = [crossing(0), crossing(1), crossing(2)];
  while (t < exit && t <= limit) {
    const [x, y] = worldToLocalPoint(cell[0] + 0.5, cell[1] + 0.5, obj.w, obj.d, inst.yaw);
    const localVoxel: Vec3 = [Math.floor(x), Math.floor(y), cell[2]];
    if (obj.voxels[localVoxel[0] + obj.w * (localVoxel[1] + obj.d * cell[2])]) {
      const normal: Vec3 | null = face < 0 ? null : [0, 0, 0];
      if (normal) normal[face] = -Math.sign(dir[face]);
      return {
        instanceId: inst.id, objectId: inst.objectId, localVoxel, distance: t, normal,
        position: origin.map((v,i) => v + t * dir[i]) as Vec3,
      };
    }
    t = Math.min(...next);
    face = next.indexOf(t);
    // Advance all tied axes at a corner to skip cells touched only at an edge.
    for (let i = 0; i < 3; i++) {
      if (next[i] !== t) continue;
      cell[i] += Math.sign(dir[i]);
      if (cell[i] < 0 || cell[i] >= dims[i]) return null;
      next[i] = crossing(i);
    }
  }
  return null;
}

export function probe(world: World, origin: Vec3, direction: Vec3, maxDistance: number) {
  if (!world.metersPerUnit) throw new Error("probe requires a metric world");
  const length = Math.hypot(...direction);
  if (!Number.isFinite(length) || !length || !origin.every(Number.isFinite)) {
    throw new Error("Provide a finite origin and a nonzero finite direction.");
  }
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) throw new Error("maxDistance must be positive in metres.");
  const dir = direction.map(n => n / length) as Vec3;
  let best: Hit | null = null;
  for (const inst of world.instances) {
    const hit = trace(world, inst, origin, dir, best?.distance ?? maxDistance);
    if (hit && (!best || hit.distance < best.distance)) best = hit;
  }
  return best ? { hit: true as const, ...best } : { hit: false as const };
}

// A one-dimensional section of actual occupancy. Sweep the boundaries of
// solid runs from each grid together, even when resolutions differ. A single
// sampling interval would miss narrow voids and invent contacts.
export function profile(world: World, from: Vec3, to: Vec3, modelIds?: unknown) {
  if (!world.metersPerUnit) throw Error("profile requires a metric world");
  // Collapse arithmetic noise at coincident faces far below world precision.
  const metres = (v:number) => Number(v.toFixed(9));
  const a = from.map(metres), b = to.map(metres);
  const axis = a.findIndex((v,i)=>v!==b[i]);
  if (!a.every(Number.isFinite) || !b.every(Number.isFinite) || axis<0 ||
      a.some((v,i)=>i!==axis && v!==b[i])) {
    throw Error("Change exactly one coordinate between two finite [x,y,z] points. Use probe for angled rays.");
  }
  let models:Set<string>|undefined;
  if (modelIds!==undefined) {
    if (!Array.isArray(modelIds) || !modelIds.length || modelIds.length>64 ||
        modelIds.some(id=>typeof id!=="string" || !Object.hasOwn(world.objects,id)))
      throw Error("Use 1–64 existing model IDs for the profile filter.");
    models=new Set(modelIds);
  }
  const low=Math.min(a[axis],b[axis]), high=Math.max(a[axis],b[axis]);
  const events:{at:number;id:string;enter:boolean}[]=[];
  const tooLarge="Profile too complex. Shorten the line or filter by modelIds (128 runs maximum).";
  for (const inst of world.instances) {
    if (models && !models.has(inst.objectId)) continue;
    const obj=world.objects[inst.objectId];
    const {min,max}=instanceBoundsMetres(obj,inst,world);
    if (max[axis]<=low || min[axis]>=high ||
        a.some((v,i)=>i!==axis && (v<metres(min[i]) || v>=metres(max[i])))) continue;
    const {rw,rd,h}=rotatedDims(obj,inst.yaw);
    const dims=[rw,rd,h];
    // Fixed axes use half-open cells, including at a rotated grid boundary.
    const cell=a.map((v,i)=>{
      const p=(v-min[i])*obj.density;
      const nearest=Math.round(p);
      return metres(min[i]+nearest/obj.density)===v ? nearest : Math.floor(p);
    });
    const end=Math.min(dims[axis],Math.ceil((high-min[axis])*obj.density));
    let inside=false;
    for (let n=Math.max(0,Math.floor((low-min[axis])*obj.density)); n<=end; n++) {
      cell[axis]=n;
      const [x,y]=worldToLocalPoint(cell[0]+0.5,cell[1]+0.5,obj.w,obj.d,inst.yaw);
      const solid=n<end && !!obj.voxels[Math.floor(x)+obj.w*(Math.floor(y)+obj.d*cell[2])];
      if (solid===inside) continue;
      const at=Math.max(low,Math.min(high,metres(min[axis]+n/obj.density)));
      events.push({at,id:inst.id,enter:solid});
      if (events.length>1024) throw Error(tooLarge);
      inside=solid;
    }
  }
  const runs:{lo:number;hi:number;length:number;ids:string[]}[]=[];
  const active=new Set<string>();
  let lo=low;
  function emit(hi:number) {
    if (hi<=lo) return;
    if (runs.length>=128) throw Error(tooLarge);
    runs.push({lo,hi,length:metres(hi-lo),ids:[...active].sort()});
    lo=hi;
  }
  for (const {at,id,enter} of events.sort((a,b)=>a.at-b.at)) {
    emit(at);
    if (enter) active.add(id);
    else active.delete(id);
  }
  emit(high);
  if (JSON.stringify(runs).length>16000) throw Error(tooLarge);
  return {axis:"xyz"[axis],units:"m",runs};
}

// Object-local sections use integer grid indices, independent of placement,
// density and yaw. Return a mask so large sections stay inside the IPC budget.
export function voxelSlice(obj:ObjectVersion, axis:unknown, index:unknown) {
  const fixed=["x","y","z"].findIndex(a=>a===axis);
  if (fixed<0) throw Error('Use "x", "y" or "z" for the fixed local axis.');
  const size=[obj.w,obj.d,obj.h];
  if (typeof index!=="number" || !Number.isInteger(index) || index<0 || index>=size[fixed])
    throw Error(`Use a local ${axis} voxel index from 0 to ${size[fixed]-1}.`);
  const [u,v]=[0,1,2].filter(i=>i!==fixed);
  const stride=[1,obj.w,obj.w*obj.d];
  const rows:string[]=[];
  for(let j=0;j<size[v];j++) {
    const start=index*stride[fixed]+j*stride[v];
    let row="";
    for(let i=0;i<size[u];i++) row+=obj.voxels[start+i*stride[u]] ? "#" : ".";
    rows.push(row);
  }
  return {u:"xyz"[u],v:"xyz"[v],density:obj.density,rows};
}
