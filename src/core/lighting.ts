// Display settings belong to a camera view. They never enter voxel data.
import { cameraBasis, type Vec3 } from "./camera.ts";
import { blue, green, red, rgba } from "./color.ts";
import { localToWorldOffset, type AABB, type ObjectVersion, type Yaw } from "./model.ts";
import { lampsOf, anchorKey, type FixtureRule } from "./fixtures.ts";
import { environmentSettings, type Environment } from "./environment.ts";
import { skyPalette } from "./sky.ts";
import type { PartBox } from "./semantic.ts";

export const LAMP_RADIUS_M = 5;

export interface Lamp {
  instanceId: string;
  partId?: string;
  voxel?: Vec3;
  automatic?: boolean;
  on: boolean;
  power: number;
}
export interface Lighting {
  /** Optional Studio display treatment, saved with the look. */
  illustrated?: boolean;
  environment?: Environment;
  bounce?: number;
  ceilings?: boolean;
  sky: number;
  sun: number;
  azimuth: number;
  elevation: number;
  haze: number;
  shadows: boolean;
  lamp?: Lamp;
  lamps?: Lamp[];
  rules?: FixtureRule[];
}

export function validateLighting(value: unknown): Lighting {
  function range(n: unknown, min: number, max: number) {
    return typeof n === "number" && n >= min && n <= max;
  }
  function id(s: unknown) {
    return typeof s === "string" && s.length > 0 && s.length <= 160 && !/[\x00-\x1f]/.test(s);
  }
  if (!value || typeof value !== "object") throw Error("Expected lighting settings");
  const {sky,sun,azimuth,elevation,haze,shadows,lamp,lamps,rules,environment,bounce,ceilings,illustrated} = value as Lighting;
  if (!range(sky,0,1.5) || !range(sun,0,1.5) || !range(azimuth,0,360) ||
      !range(elevation,5,90) || !range(haze,0,1) || typeof shadows !== "boolean") {
    throw Error("Invalid sky, sun or haze settings");
  }
  const settings: Lighting = {sky,sun,azimuth,elevation,haze,shadows};
  if (illustrated !== undefined) {
    if (typeof illustrated !== "boolean") throw Error("Expected a boolean illustrated setting");
    if (illustrated) settings.illustrated = true;
  }
  if (bounce !== undefined) {
    if (!range(bounce,0,2)) throw Error("Indoor bounce must be between 0 and 2");
    settings.bounce = bounce;
  }
  if (ceilings !== undefined) {
    if (typeof ceilings !== "boolean") throw Error("Expected a ceiling switch");
    settings.ceilings = ceilings;
  }
  if (environment !== undefined) settings.environment = environmentSettings(environment);
  if (lamps !== undefined && (!Array.isArray(lamps) || lamps.length>1024 || lamp !== undefined)) {
    throw Error("Expected at most 1024 light anchors");
  }
  function validateLamp(lamp: Lamp) {
    if (!lamp || typeof lamp !== "object") throw Error("Invalid lamp");
    const {instanceId,partId,voxel,on,power,automatic} = lamp;
    if (!id(instanceId) || typeof on !== "boolean" || !range(power,0,3) ||
        (automatic !== undefined && (automatic !== true || partId !== undefined || voxel !== undefined)) ||
        (partId !== undefined && !id(partId)) ||
        (voxel !== undefined && (partId !== undefined || !Array.isArray(voxel) || voxel.length !== 3 ||
          !voxel.every(n => Number.isSafeInteger(n) && n >= 0)))) throw Error("Invalid lamp anchor or power");
    return {instanceId,partId,voxel,on,power,automatic};
  }
  if (lamp !== undefined) settings.lamp = validateLamp(lamp);
  if (lamps) {
    settings.lamps = lamps.map(validateLamp);
    if (new Set(settings.lamps.map(anchorKey)).size !== lamps.length) throw Error("Duplicate lamp anchor");
  }
  if (rules !== undefined) {
    if (!Array.isArray(rules) || rules.length>256) throw Error("Invalid fixture rules");
    settings.rules = rules.map(r => {
      if (!r || !id(r.objectId)) throw Error("Expected fixture model ID");
      const {objectId,parts,boxes,hash,exclude} = r;
      if (exclude === true && !parts && !boxes) return {objectId,exclude};
      if (!exclude && !boxes && Array.isArray(parts) && parts.length && parts.length<=16 &&
          parts.every(id) && new Set(parts).size===parts.length) return {objectId,parts};
      if (!exclude && !parts && Array.isArray(boxes) && boxes.length && boxes.length<=16 && id(hash) &&
          boxes.every(b=>Array.isArray(b) && b.length===6 && b.every(n=>Number.isSafeInteger(n) && n>=0) &&
            b[0]<=b[3] && b[1]<=b[4] && b[2]<=b[5])) return {objectId,boxes,hash};
      throw Error("Choose parts, local boxes or exclude for each fixture rule");
    });
    if (new Set(settings.rules.map(r=>r.objectId)).size!==rules.length) throw Error("Duplicate model rule");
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
export type Blocked = (point: Vec3, direction: Vec3, distance: number, source?: Source) => boolean;

function cellCenter(item: RenderItem, x: number, y: number, z: number): Vec3 {
  const {origin,scale,object,yaw} = item;
  const [rx,ry] = localToWorldOffset(x+.5,y+.5,object.w,object.d,yaw);
  return [origin[0]+rx*scale, origin[1]+ry*scale, origin[2]+(z+.5)*scale];
}

export interface Source {
  item: RenderItem;
  emits: Emitter;
  transparent: Emitter;
  center: Vec3;
  power: number;
  reach: number;
}

// Only for an explicitly enabled, unannotated fixture. Split bright voxels
// at empty slices so a two-arm lamp gets two sources. Bound work for models
// that do not resemble a small fixture. Never illuminate the whole post.
export function brightRegions(obj: ObjectVersion): PartBox[] {
  if (obj.voxels.length > 2_000_000) return [];
  const points: Vec3[] = [];
  for (let i=0; i<obj.voxels.length; i++) {
    const c = obj.voxels[i];
    if (red(c)+green(c)+blue(c) >= 555) {
      points.push([i%obj.w,Math.floor(i/obj.w)%obj.d,Math.floor(i/(obj.w*obj.d))]);
      if (points.length>50_000) return [];
    }
  }
  const boxes: PartBox[] = [];
  function split(group: Vec3[], remaining: number) {
    if (!group.length) return;
    const box: PartBox = [Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for (const p of group) for (let k=0;k<3;k++) {
      box[k] = Math.min(box[k],p[k]);
      box[k+3] = Math.max(box[k+3],p[k]);
    }
    if (remaining) for (let k=0;k<3;k++) {
      const occupied = new Set(group.map(p=>p[k]));
      for (let v=box[k]+1;v<box[k+3];v++) if (!occupied.has(v) && !occupied.has(v+1)) {
        split(group.filter(p=>p[k]<v),remaining-1);
        split(group.filter(p=>p[k]>v),remaining-1);
        return;
      }
    }
    // Glass can sit just behind a one-voxel opaque shell.
    boxes.push([Math.max(0,box[0]-1),Math.max(0,box[1]-1),box[2],
      Math.min(obj.w-1,box[3]+1),Math.min(obj.d-1,box[4]+1),box[5]]);
  }
  split(points,3);
  return boxes;
}

export function resolveLamps(items: RenderItem[], light?: Lighting, clip?: [number,number]) {
  const lamps = light && lampsOf(light);
  const sources: Source[] = [];
  const active = new Set<string>();
  if (!lamps?.length) return {sources,count:0};
  const byId = new Map(items.map(item=>[item.id,item]));
  const regions = new Map<ObjectVersion,PartBox[]>();
  for (const lamp of lamps) {
    if (!lamp.on || !lamp.power) continue;
    const item = byId.get(lamp.instanceId);
    if (!item) continue;
    const {w,d,h,parts,voxels} = item.object;
    const part = parts?.find(p => p.id === lamp.partId);
    if (lamp.partId && !part) continue;
    const pin = lamp.voxel;
    if (pin && (pin[0]>=w || pin[1]>=d || pin[2]>=h || !voxels[pin[0]+w*(pin[1]+d*pin[2])])) continue;
    if (lamp.automatic && !regions.has(item.object)) {
      const rule = light?.rules?.find(r=>r.objectId===item.object.id);
      regions.set(item.object,rule ? (rule.hash===item.object.hash && rule.boxes || []) : brightRegions(item.object));
    }
    const boxes: PartBox[] = lamp.automatic ? regions.get(item.object)! : pin ? [[...pin,...pin]] :
      part ? part.boxes : [[0,0,0,w-1,d-1,h-1]];
    for (const [x0,y0,z0,x1,y1,z1] of boxes) {
      const c: Vec3 = [(x0+x1)/2,(y0+y1)/2,(z0+z1)/2];
      const base = item.origin[2] + Math.floor(c[2])*item.scale;
      if (clip && (base < clip[0] || base >= clip[1])) continue;
      const inside: Emitter = (x,y,z) => x>=x0 && x<=x1 && y>=y0 && y<=y1 && z>=z0 && z<=z1;
      // Let light escape the thin enclosing frame of inferred glass panes.
      const transparent: Emitter = lamp.automatic ?
        (x,y,z) => x>=x0-1 && x<=x1+1 && y>=y0-1 && y<=y1+1 && z>=z0-1 && z<=z1+1 : inside;
      const reach = Math.min(3,Math.max(1,c[2]/item.object.density));
      sources.push({item,emits:inside,transparent,center:cellCenter(item,...c),power:lamp.power,reach});
      active.add(anchorKey(lamp));
    }
  }
  return {sources,count:active.size};
}

// Each face visits just one spatial bucket. A lamp occupies the buckets
// touched by its influence. Raised lanterns reach up to three times further.
function nearbySources(sources: Source[], metres: number) {
  const cell = (v:number) => Math.floor(v*metres/(3*LAMP_RADIUS_M));
  const bins = new Map<string,Source[]>();
  for (const lamp of sources) {
    const [x,y,z] = lamp.center.map(cell);
    for (let i=x-1;i<=x+1;i++) for (let j=y-1;j<=y+1;j++) for (let k=z-1;k<=z+1;k++) {
      const key = i+","+j+","+k;
      if (!bins.has(key)) bins.set(key,[]);
      bins.get(key)!.push(lamp);
    }
  }
  const empty: Source[] = [];
  return ([x,y,z]:Vec3) => bins.get(cell(x)+","+cell(y)+","+cell(z)) ?? empty;
}

export function geometryBuffer(length: number) {
  return { depth:new Float32Array(length), face:new Int8Array(length), instance:new Uint32Array(length) };
}
export type Geometry = ReturnType<typeof geometryBuffer> & { cell?:Uint32Array; incident?:Uint8Array };

/** Visible surfaces for a single centre sample. Instance zero means background.
 * cell is the local row-major voxel offset, independent of placement and camera. */
export function surfaceBuffer(width:number,height:number) {
  const size=width*height;
  return {...geometryBuffer(size),cell:new Uint32Array(size)};
}
export type Surfaces = ReturnType<typeof surfaceBuffer> & {incident?:Uint8Array};

function entry(c: number, origin: number, dir: number, half: number) {
  return Math.abs(dir) < 1e-12 ? -Infinity : (c - Math.sign(dir)*half - origin)/dir;
}

const byte = (n: number) => Math.min(255,Math.round(n));

// Shade a voxel face once per lighting setup. Blocky, camera-independent light samples
// keep surfaces stable in motion. Haze is evaluated per ray after the cache.
export function makeShader(items: RenderItem[], metres: number, light: Lighting | undefined,
    lamps: Source[], blocked?: Blocked, bounce?: (p:Vec3)=>Vec3 | undefined,
    albedo?: (color:number)=>number, captureIncident=false) {
  const palette = light?.environment && skyPalette(light.environment);
  const horizon = palette?.horizon ?? rgba(184,207,224);
  const warmSun = palette?.warmth ?? 0;
  const night = palette?.night ?? 0;
  const nearby = lamps.length > 4 ? nearbySources(lamps,metres) : () => lamps;
  const sun = cameraBasis(light?.azimuth ?? 0,light?.elevation ?? 45).forward.map(n => -n) as Vec3;
  const cache = light ? items.map(() => new Map<number,number>()) : [];
  let entries = 0;

  function shade(item: RenderItem, hit: Hit, point: Vec3, axis: number, sign: number) {
    const {cx,cy,cz} = hit;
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
    for (const lamp of nearby(point)) {
      if (item === lamp.item && lamp.emits(cx,cy,cz)) {
        glow = Math.max(glow,Math.min(1,lamp.power));
      } else {
        const d: Vec3 = [lamp.center[0]-point[0],lamp.center[1]-point[1],lamp.center[2]-point[2]];
        const len = Math.hypot(...d);
        const m = len*metres/lamp.reach;
        if (m < LAMP_RADIUS_M && sign*d[axis] > 0) {
          const dir: Vec3 = [d[0]/len,d[1]/len,d[2]/len];
          if (!blocked?.(point,dir,len,lamp)) {
            warm += lamp.power*sign*dir[axis]*(1-m/LAMP_RADIUS_M)**2/(.45+m*m);
          }
        }
      }
    }
    const fill = bounce?.(point);
    const color = albedo ? albedo(hit.color) : hit.color;
    const lit = rgba(
      byte(red(color)*(sky*(.97-.26*night)+direct*(1.08+.28*warmSun)+warm+(fill?.[0] ?? 0))+glow*210),
      byte(green(color)*(sky*(1-.12*night)+direct*(1-.13*warmSun)+warm*.68+(fill?.[1] ?? 0))+glow*145),
      byte(blue(color)*(sky*(1.06+.29*night)+direct*(.84-.35*warmSun)+warm*.36+(fill?.[2] ?? 0))+glow*64));
    // Bound a long walk across a large city. Start filling near the new
    // viewpoint after saturation so the cache cannot freeze on old streets.
    if (entries >= 150_000) {
      for (const map of cache) map.clear();
      entries = 0;
    }
    // The material study also needs unoccluded direct light, independent
    // of pigment brightness. Cache that byte above the packed 32-bit colour
    // so even previously seen faces have it without a second shadow query.
    const sample = captureIncident ? lit + byte((direct+warm+glow)*255)*0x100000000 : lit;
    faces.set(key,sample);
    entries++;
    return sample;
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
      if (geometry.cell) geometry.cell[i]=(hit.cz*item.object.d+hit.cy)*item.object.w+hit.cx;
    }
    if (!light) return hit.color;
    const sample = shade(item,hit,p,axis,sign);
    if (geometry?.incident) geometry.incident[i] = Math.floor(sample/0x100000000);
    const c = sample >>> 0;
    if (!light.haze) return c;
    const fog = 1-Math.exp(-depth*light.haze/160);
    return rgba(byte(red(c)*(1-fog)+red(horizon)*fog),byte(green(c)*(1-fog)+green(horizon)*fog),byte(blue(c)*(1-fog)+blue(horizon)*fog));
  };
}
