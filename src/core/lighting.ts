// Display settings belong to a camera view. They never enter voxel data.
import { cameraBasis, type Vec3 } from "./camera.ts";
import { blue, green, red, rgba } from "./color.ts";
import { localToWorldOffset, type AABB, type ObjectVersion, type Yaw } from "./model.ts";
import { partContainsVoxel } from "./semantic.ts";

export const LAMP_RADIUS_M = 5;

export interface Lamp {
  instanceId: string;
  partId?: string;
  voxel?: Vec3;
  on: boolean;
  power: number;
}
export interface Lighting {
  sky: number;
  sun: number;
  azimuth: number;
  elevation: number;
  haze: number;
  shadows: boolean;
  lamp?: Lamp;
}

export function validateLighting(value: unknown): Lighting {
  function range(n: unknown, min: number, max: number) {
    return typeof n === "number" && n >= min && n <= max;
  }
  function id(s: unknown) {
    return typeof s === "string" && s.length > 0 && s.length <= 160 && !/[\x00-\x1f]/.test(s);
  }
  if (!value || typeof value !== "object") throw Error("Expected lighting settings");
  const {sky,sun,azimuth,elevation,haze,shadows,lamp} = value as Lighting;
  if (!range(sky,0,1.5) || !range(sun,0,1.5) || !range(azimuth,0,360) ||
      !range(elevation,5,90) || !range(haze,0,1) || typeof shadows !== "boolean") {
    throw Error("Invalid sky, sun or haze settings");
  }
  const settings: Lighting = {sky,sun,azimuth,elevation,haze,shadows};
  if (lamp !== undefined) {
    if (!lamp || typeof lamp !== "object") throw Error("Invalid lamp");
    const {instanceId,partId,voxel,on,power} = lamp;
    if (!id(instanceId) || typeof on !== "boolean" || !range(power,0,3) ||
        (partId !== undefined && !id(partId)) ||
        (voxel !== undefined && (partId !== undefined || !Array.isArray(voxel) || voxel.length !== 3 ||
          !voxel.every(n => Number.isSafeInteger(n) && n >= 0)))) throw Error("Invalid lamp anchor or power");
    settings.lamp = {instanceId,partId,voxel,on,power};
  }
  return settings;
}

export interface RenderItem {
  id?: string;
  object: ObjectVersion;
  origin: Vec3;
  yaw: Yaw;
  /** World units per local voxel. */
  scale: number;
  aabb: AABB;
  /** Stable index for the face cache and geometry buffer. */
  order: number;
}
interface Hit { color: number; t: number; cx: number; cy: number; cz: number }
export type Emitter = (x: number, y: number, z: number) => boolean;
export type Blocked = (point: Vec3, direction: Vec3, distance: number, source?: RenderItem, emits?: Emitter) => boolean;

function cellCenter(item: RenderItem, x: number, y: number, z: number): Vec3 {
  const {origin,scale,object,yaw} = item;
  const [rx,ry] = localToWorldOffset(x+.5,y+.5,object.w,object.d,yaw);
  return [origin[0]+rx*scale, origin[1]+ry*scale, origin[2]+(z+.5)*scale];
}

export function resolveLamp(items: RenderItem[], lamp?: Lamp, clip?: [number,number]) {
  if (!lamp?.on || !lamp.power) return;
  const item = items.find(it => it.id === lamp.instanceId);
  if (!item) return;
  const {w,d,h,parts,voxels} = item.object;
  const part = parts?.find(p => p.id === lamp.partId);
  if (lamp.partId && !part) return;
  const pin = lamp.voxel;
  const emits: Emitter = pin ? (x,y,z) => x === pin[0] && y === pin[1] && z === pin[2]
    : part ? (x,y,z) => partContainsVoxel(part,[x,y,z]) : () => true;
  if (pin && (pin[0]>=w || pin[1]>=d || pin[2]>=h || !voxels[pin[0]+w*(pin[1]+d*pin[2])])) return;
  // Anchor at the centre of the selected volume, in local space so it
  // follows the placement. Never substitute the entire fixture for a lost part.
  const c: Vec3 = pin ?? [(w-1)/2,(d-1)/2,(h-1)/2];
  if (part) {
    for (let i=0; i<3; i++) {
      const lo = Math.min(...part.boxes.map(b => b[i]));
      const hi = Math.max(...part.boxes.map(b => b[i+3]));
      c[i] = (lo+hi)/2;
    }
  }
  const base = item.origin[2] + Math.floor(c[2])*item.scale;
  if (clip && (base < clip[0] || base >= clip[1])) return;
  return {item, emits, center:cellCenter(item,...c), power:lamp.power};
}

export function geometryBuffer(length: number) {
  return { depth:new Float32Array(length), face:new Int8Array(length), instance:new Uint32Array(length) };
}
export type Geometry = ReturnType<typeof geometryBuffer>;

function entry(c: number, origin: number, dir: number, half: number) {
  return Math.abs(dir) < 1e-12 ? -Infinity : (c - Math.sign(dir)*half - origin)/dir;
}

const byte = (n: number) => Math.min(255,Math.round(n));

// Shade a voxel face once per lighting setup. Blocky, camera-independent light samples
// keep surfaces stable in motion. Haze is evaluated per ray after the cache.
export function makeShader(items: RenderItem[], metres: number, light: Lighting | undefined,
    lamp: ReturnType<typeof resolveLamp>, blocked?: Blocked) {
  const sun = cameraBasis(light?.azimuth ?? 0,light?.elevation ?? 45).forward.map(n => -n) as Vec3;
  const cache = light ? items.map(() => new Map<number,number>()) : [];
  let entries = 0;

  function shade(item: RenderItem, hit: Hit, point: Vec3, axis: number, sign: number) {
    const {cx,cy,cz,color} = hit;
    const key = ((cz*item.object.d+cy)*item.object.w+cx)*6+axis*2+(sign>0 ? 1 : 0);
    const faces = cache[item.order];
    const cached = faces.get(key);
    if (cached !== undefined) return cached;
    point[axis] += sign*item.scale*.50001;
    const sky = light!.sky * (axis === 2 ? (sign>0 ? 1.08 : .70) : axis === 0 ? .87 : .94);
    const band = Math.round(sign*sun[axis]*5)/5;
    const direct = light!.sun && band > 0 && !blocked?.(point,sun,Infinity) ? light!.sun*band : 0;
    let warm = 0;
    let glow = 0;
    if (lamp) {
      if (item === lamp.item && lamp.emits(cx,cy,cz)) {
        glow = Math.min(1,lamp.power);
      } else {
        const d: Vec3 = [lamp.center[0]-point[0],lamp.center[1]-point[1],lamp.center[2]-point[2]];
        const len = Math.hypot(...d);
        const m = len*metres;
        if (m < LAMP_RADIUS_M && sign*d[axis] > 0) {
          const dir: Vec3 = [d[0]/len,d[1]/len,d[2]/len];
          if (!blocked?.(point,dir,len,lamp.item,lamp.emits)) {
            warm = lamp.power*sign*dir[axis]*(1-m/LAMP_RADIUS_M)**2/(.45+m*m);
          }
        }
      }
    }
    const lit = rgba(
      byte(red(color)*(sky*.97+direct*1.08+warm)+glow*210),
      byte(green(color)*(sky+direct+warm*.68)+glow*145),
      byte(blue(color)*(sky*1.06+direct*.84+warm*.36)+glow*64));
    // Bound a long walk across a large city. Start filling near the new
    // viewpoint after saturation so the cache cannot freeze on old streets.
    if (entries >= 150_000) {
      for (const map of cache) map.clear();
      entries = 0;
    }
    faces.set(key,lit);
    entries++;
    return lit;
  }

  return (i: number, item: RenderItem, hit: Hit, ox: number, oy: number, oz: number,
          dx: number, dy: number, dz: number, front: number, geometry?: Geometry) => {
    const p = cellCenter(item,hit.cx,hit.cy,hit.cz);
    const half = item.scale/2;
    const x = entry(p[0],ox,dx,half), y = entry(p[1],oy,dy,half), z = entry(p[2],oz,dz,half);
    const axis = x>=y && x>=z ? 0 : y>=z ? 1 : 2;
    const sign = -Math.sign(axis===0 ? dx : axis===1 ? dy : dz);
    const depth = Math.max(0,hit.t-front)*metres;
    if (geometry) {
      geometry.depth[i] = depth;
      geometry.face[i] = sign*(axis+1);
      geometry.instance[i] = item.order+1;
    }
    if (!light) return hit.color;
    const c = shade(item,hit,p,axis,sign);
    if (!light.haze) return c;
    const fog = 1-Math.exp(-depth*light.haze/160);
    return rgba(byte(red(c)*(1-fog)+184*fog),byte(green(c)*(1-fog)+207*fog),byte(blue(c)*(1-fog)+224*fog));
  };
}
