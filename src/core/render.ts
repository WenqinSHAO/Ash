// Voxel raycast renderer (orthographic + perspective). Pure and deterministic.
//
// Each opaque pixel of layer z is the unit cube [x,x+1] × [y,y+1] × [z,z+1].
// The default is one unlit ray per pixel. Presentation passes are opt-in.
import { type Surfaces, LAMP_RADIUS_M, makeShader, resolveLamps, type Source, type Lighting, type RenderItem, type Emitter, type Blocked } from "./lighting.ts";
import { findRooms, roomLighting } from "./rooms.ts";
import { compositeSky } from "./sky.ts";
import { multisample, type Sample } from "./sampling.ts";

import {
  cameraBasis,
  perspectiveBasis,
  perspectiveRayDirection,
  resolveCamera,
  resolvePerspectiveCamera,
  type CameraInput,
  type PerspectiveCameraSpec,
  type Vec3,
} from "./camera.ts";
import { makeImage, type Image } from "./png.ts";
import {
  instanceAABB,
  instanceScale,
  unionAABB,
  worldToLocalPoint,
  worldToLocalVector,
  type AABB,
  type Instance,
  type ObjectVersion,
  type World,
  type Yaw,
} from "./model.ts";

export interface RenderOptions {
  camera?: CameraInput;
  /**
   * Perspective/walkthrough camera. When set, overrides the orthographic
   * camera and renders with pinhole rays from `eye` through pixel centres.
   */
  perspective?: PerspectiveCameraSpec;
  /** Output image size in pixels; default [384, 288]; max 1024×1024. */
  size?: [number, number];
  /**
   * Keep only voxels whose z lies in [z0, z1): world units for world renders
   * (millimetres in a metric world; local voxels in a unitless world) and
   * local voxel layers for isolated object renders.
   */
  clip?: [number, number];
  /** Fraction of the frame auto-fit bounds may occupy (0, 1]; default 0.9. */
  margin?: number;
  /**
   * When true, auto-fit keeps the exact (fractional) scale instead of flooring
   * it to an integer. Static previews want the crisp integer scale (default);
   * the interactive viewer wants framing that is identical at every output
   * resolution, so it requests exactFit.
   */
  exactFit?: boolean;
  lighting?: Lighting;
  quality?: "edges" | "full";
  /** Visible cells for single-sample illustration. */
  surfaces?: Surfaces;
}

export interface RenderMeta {
  projection?: "orthographic" | "perspective";
  yaw: number;
  elevation: number;
  scale: number;
  target: Vec3;
  bounds: AABB;
  size: [number, number];
  opaquePixels: number;
  lampActive?: boolean;
  activeLamps?: number;
  perspective?: {
    eye: Vec3;
    yaw: number;
    pitch: number;
    fov: number;
    near: number;
    far: number;
  };
}

export interface RenderResult extends Image {
  meta: RenderMeta;
}

const MAX_RENDER_SIDE = 1024;

export function validateSize(size: [number, number] | undefined): [number, number] {
  const [w, h] = size ?? [384, 288];
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) {
    throw new Error(`render size must be positive integers [width, height] (got ${JSON.stringify(size)})`);
  }
  if (w > MAX_RENDER_SIDE || h > MAX_RENDER_SIDE) {
    throw new Error(`render size exceeds ${MAX_RENDER_SIDE}×${MAX_RENDER_SIDE} (got ${w}×${h})`);
  }
  return [w, h];
}

function validateClip(clip: [number, number] | undefined): [number, number] | undefined {
  if (clip === undefined) return undefined;
  if (!Array.isArray(clip) || clip.length !== 2 || !Number.isFinite(clip[0]) || !Number.isFinite(clip[1])) {
    throw new Error("clip must be [z0, z1] layer bounds");
  }
  if (clip[0] >= clip[1]) throw new Error(`clip range is empty: [${clip[0]}, ${clip[1]})`);
  return clip;
}

function aabbCorners(b: AABB): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [b.min[0], b.max[0]]) {
    for (const y of [b.min[1], b.max[1]]) {
      for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
    }
  }
  return out;
}

/** Slab test; returns [tEnter, tExit] clipped to t >= 0, or null. */
function intersectAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  min: [number, number, number],
  max: [number, number, number],
): [number, number] | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  // x
  if (Math.abs(dx) < 1e-12) {
    if (ox < min[0] || ox > max[0]) return null;
  } else {
    let t1 = (min[0] - ox) / dx;
    let t2 = (max[0] - ox) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  // y
  if (Math.abs(dy) < 1e-12) {
    if (oy < min[1] || oy > max[1]) return null;
  } else {
    let t1 = (min[1] - oy) / dy;
    let t2 = (max[1] - oy) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  // z
  if (Math.abs(dz) < 1e-12) {
    if (oz < min[2] || oz > max[2]) return null;
  } else {
    let t1 = (min[2] - oz) / dz;
    let t2 = (max[2] - oz) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  return [Math.max(tmin, 0), tmax];
}

interface VoxelHit {
  color: number;
  t: number;
  cx: number;
  cy: number;
  cz: number;
}

/** DDA through the local voxel grid; returns the first opaque voxel hit. */
function firstOpaque(
  obj: ObjectVersion,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  tEnter: number,
  tExit: number,
  zOrigin: number,
  zScale: number,
  clip: [number, number] | undefined,
  limitT: number,
  emits?: Emitter,
): VoxelHit | null {
  const w = obj.w;
  const d = obj.d;
  const h = obj.h;
  // t is measured in world units; local ray direction has magnitude 1 / zScale,
  // so a 1e-6-local-voxel nudge is 1e-6 * zScale in t.
  const eps = 1e-6 * zScale;
  let t = tEnter + eps;
  if (t >= tExit || t >= limitT) return null;

  const px = ox + dx * t;
  const py = oy + dy * t;
  const pz = oz + dz * t;
  let cx = Math.min(w - 1, Math.max(0, Math.floor(px)));
  let cy = Math.min(d - 1, Math.max(0, Math.floor(py)));
  let cz = Math.min(h - 1, Math.max(0, Math.floor(pz)));

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  let tMaxX = Infinity;
  let tDeltaX = Infinity;
  if (dx !== 0) {
    tDeltaX = Math.abs(1 / dx);
    tMaxX = t + ((stepX > 0 ? cx + 1 : cx) - px) / dx;
  }
  let tMaxY = Infinity;
  let tDeltaY = Infinity;
  if (dy !== 0) {
    tDeltaY = Math.abs(1 / dy);
    tMaxY = t + ((stepY > 0 ? cy + 1 : cy) - py) / dy;
  }
  let tMaxZ = Infinity;
  let tDeltaZ = Infinity;
  if (dz !== 0) {
    tDeltaZ = Math.abs(1 / dz);
    tMaxZ = t + ((stepZ > 0 ? cz + 1 : cz) - pz) / dz;
  }

  const voxels = obj.voxels;
  const maxSteps = w + d + h + 8;
  for (let step = 0; step < maxSteps; step++) {
    if (t > tExit + eps || t >= limitT) return null;
    if (cx < 0 || cx >= w || cy < 0 || cy >= d || cz < 0 || cz >= h) return null;
    const wz = zOrigin + zScale * cz;
    if (clip === undefined || (wz >= clip[0] && wz < clip[1])) {
      const c = voxels[cx + w * (cy + d * cz)];
      if (c !== 0 && !emits?.(cx,cy,cz)) return { color: c, t, cx, cy, cz };
    }
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      if (stepX === 0) return null;
      t = tMaxX;
      cx += stepX;
      tMaxX += tDeltaX;
    } else if (tMaxY <= tMaxZ) {
      if (stepY === 0) return null;
      t = tMaxY;
      cy += stepY;
      tMaxY += tDeltaY;
    } else {
      if (stepZ === 0) return null;
      t = tMaxZ;
      cz += stepZ;
      tMaxZ += tDeltaZ;
    }
  }
  return null;
}

interface ScreenBox { x0: number; x1: number; y0: number; y1: number }

// Conservative screen bins. Insertion order preserves the original winner for
// equal-depth hits. Bound index memory for dense scenes and very large picks.
function screenTiles(boxes: ScreenBox[], w: number, h: number) {
  let side = 16;
  while (side < Math.max(w, h) && Math.ceil(w / side) * Math.ceil(h / side) * boxes.length > 4_000_000) side *= 2;
  const cols = Math.ceil(w / side);
  const bins: number[][] = Array.from({ length: cols * Math.ceil(h / side) }, () => []);
  boxes.forEach(({ x0, x1, y0, y1 }, i) => {
    const right = Math.min(cols - 1, Math.floor(x1 / side));
    const bottom = Math.min(Math.ceil(h / side) - 1, Math.floor(y1 / side));
    for (let y = Math.max(0, Math.floor(y0 / side)); y <= bottom; y++) {
      for (let x = Math.max(0, Math.floor(x0 / side)); x <= right; x++) bins[y * cols + x].push(i);
    }
  });
  return (x: number, y: number) => bins[Math.floor(y / side) * cols + Math.floor(x / side)];
}

function orthoTiles(items: { aabb: AABB }[], w: number, h: number, target: Vec3, scale: number, r: Vec3, u: Vec3) {
  return screenTiles(items.map(({ aabb }) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of aabbCorners(aabb)) {
      const dx = c[0] - target[0], dy = c[1] - target[1], dz = c[2] - target[2];
      const x = w / 2 + scale * (dx * r[0] + dy * r[1] + dz * r[2]);
      const y = h / 2 - scale * (dx * u[0] + dy * u[1] + dz * u[2]);
      x0 = Math.min(x0, x - 1);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y - 1);
      y1 = Math.max(y1, y + 1);
    }
    return { x0, x1, y0, y1 };
  }), w, h);
}

function perspectiveBox(a: AABB, eye: Vec3, basis: ReturnType<typeof perspectiveBasis>,
  tanHalf: number, near: number, W: number, H: number): ScreenBox | null {
  const { forward: f, right: r, up: u } = basis;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  // Test in homogeneous coordinates. A box straddling the eye plane
  // used to enter every tile, even when entirely outside a side plane.
  let front = false, crosses = false;
  let left=false,right=false,above=false,below=false;
  for (const c of aabbCorners(a)) {
    const dx = c[0] - eye[0], dy = c[1] - eye[1], dz = c[2] - eye[2];
    const depth = dx * f[0] + dy * f[1] + dz * f[2];
    const horizontal=dx*r[0]+dy*r[1]+dz*r[2];
    const vertical=dx*u[0]+dy*u[1]+dz*u[2];
    const halfY=depth*tanHalf,halfX=halfY*W/H;
    if(horizontal>=-halfX-1e-8)left=true;
    if(horizontal<=halfX+1e-8)right=true;
    if(vertical>=-halfY-1e-8)below=true;
    if(vertical<=halfY+1e-8)above=true;
    if (depth <= near) crosses = true;
    if (depth <= 0) continue;
    front = true;
    const k = H / (2 * depth * tanHalf);
    const x = W / 2 + k * horizontal;
    const y = H / 2 - k * vertical;
    x0 = Math.min(x0, x - 1);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y - 1);
    y1 = Math.max(y1, y + 1);
  }
  if (!front || !left || !right || !above || !below) return null;
  if (crosses) return { x0: 0, x1: W - 1, y0: 0, y1: H - 1 };
  if (x1 < 0 || x0 >= W || y1 < 0 || y0 >= H) return null;
  return { x0, x1, y0, y1 };
}

// The light sees a different set of blockers than the eye. Bin the whole
// scene on a plane perpendicular to the sun, including off-screen roofs.
function shadowTest(items: RenderItem[], bounds: AABB, options: RenderOptions,
    metres: number): Blocked {
  const {right:r,up:u} = cameraBasis(options.lighting!.azimuth,options.lighting!.elevation);
  const center = bounds.min.map((v,i) => (v+bounds.max[i])/2) as Vec3;
  const scale = 1020 / Math.hypot(...bounds.max.map((v,i) => v-bounds.min[i]));
  const bins = orthoTiles(items,1024,1024,center,scale,r,u);
  const blockers = new Map<Source,number[]>();
  function nearby(source: Source) {
    let list = blockers.get(source);
    if (!list) {
      list = [];
      const radius = LAMP_RADIUS_M*source.reach/metres;
      for (const [i,{aabb}] of items.entries()) {
        if (source.center.every((v,k) => v>=aabb.min[k]-radius && v<=aabb.max[k]+radius)) list.push(i);
      }
      blockers.set(source,list);
    }
    return list;
  }
  return ([x,y,z],[dx,dy,dz],limit,source) => {
    const a = x-center[0], b = y-center[1], c = z-center[2];
    const candidates = source ? nearby(source) : bins(512+scale*(a*r[0]+b*r[1]+c*r[2]),512-scale*(a*u[0]+b*u[1]+c*u[2]));
    for (const i of candidates) {
      const item = items[i];
      const {object,origin,yaw,scale:s,aabb} = item;
      const t = intersectAABB(x,y,z,dx,dy,dz,aabb.min,aabb.max);
      if (!t || t[0]>=limit) continue;
      const [lx,ly] = worldToLocalPoint((x-origin[0])/s,(y-origin[1])/s,object.w,object.d,yaw);
      const [vx,vy] = worldToLocalVector(dx,dy,yaw);
      if (firstOpaque(object,lx,ly,(z-origin[2])/s,vx/s,vy/s,dz/s,t[0],t[1],origin[2],s,
          options.clip,limit,item === source?.item ? source.transparent : undefined)) return true;
    }
    return false;
  };
}

// A small deterministic sample of solid angle. Count directions reaching
// clear air beyond the emitter, including a separate straight-down test.
// This measures obstruction near a source, independently of lamp power.
export function lightEscape(source:Source, blocked:Blocked, metres:number) {
  const count = 64;
  const free = (dir:Vec3)=>!blocked(source.center,dir,.5/metres,source);
  let lower=0, upper=0;
  for (let i=0;i<count;i++) {
    const z = (i+.5)/count;
    const r = Math.sqrt(1-z*z), a = i*2.39996323;
    const x = r*Math.cos(a), y = r*Math.sin(a);
    if (free([x,y,-z])) lower++;
    if (free([x,y,z])) upper++;
  }
  return {down:free([0,0,-1]),lower:lower/count,upper:upper/count};
}

export function inspectFixture(world:World, light:Lighting, instanceId:string) {
  const items = renderItems(world);
  const {sources} = resolveLamps(items,light);
  const metres = world.metersPerUnit ?? 1;
  const blocked = shadowTest(items,unionAABB(items.map(it=>it.aabb))!,{lighting:light},metres);
  return sources.filter(s=>s.item.id===instanceId).slice(0,8).map(s=>({
    centerMetres:s.center.map(x=>Number((x*metres).toFixed(6))), ...lightEscape(s,blocked,metres),
  }));
}

type Shader = ReturnType<typeof makeShader>;

function renderPerspectiveItems(items: RenderItem[], bounds: AABB, options: RenderOptions, sample: Sample, shader?: Shader): RenderResult {
  const [W, H] = validateSize(options.size);
  const clip = validateClip(options.clip);
  const cam = resolvePerspectiveCamera(options.perspective!);
  const basis = perspectiveBasis(cam.yaw, cam.pitch);
  const { forward: f, right: r, up: u } = basis;
  const eye = cam.eye;
  const ex = eye[0], ey = eye[1], ez = eye[2];
  const aspect = W / H;
  const tanHalf = Math.tan(((cam.fov * Math.PI) / 180) / 2);

  const visible: (ScreenBox & { item: RenderItem })[] = [];
  for (const item of items) {
    const {min,max}=item.aabb;
    const dx=Math.max(0,min[0]-ex,ex-max[0]),dy=Math.max(0,min[1]-ey,ey-max[1]),dz=Math.max(0,min[2]-ez,ez-max[2]);
    if(dx*dx+dy*dy+dz*dz>cam.far*cam.far+1e-8)continue;
    const box = perspectiveBox(item.aabb, eye, basis, tanHalf, cam.near, W, H);
    if (box) visible.push({ item, ...box });
  }

  const image = makeImage(W, H, 0);
  const pixels = image.pixels;
  if (visible.length === 0) {
    return {
      width: W,
      height: H,
      pixels,
      meta: {
        projection: "perspective",
        yaw: cam.yaw,
        elevation: 0,
        scale: 0,
        target: eye,
        bounds,
        size: [W, H],
        opaquePixels: 0,
        perspective: { eye, yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov, near: cam.near, far: cam.far },
      },
    };
  }
  const n = visible.length;
  const hitIndex = new Int32Array(n);
  const hitEnter = new Float64Array(n);
  const hitExit = new Float64Array(n);
  let opaquePixels = 0;
  const near = cam.near;
  const far = cam.far;

  const candidates = screenTiles(visible, W, H);
  for (let py = 0; py < H; py++) {
    const ndcY = 1 - (2 * (py + sample.y)) / H;
    for (let px = 0; px < W; px++) {
      if (sample.mask && !sample.mask[py * W + px]) continue;
      const ndcX = (2 * (px + sample.x)) / W - 1;
      const dir = perspectiveRayDirection(basis, cam.fov, aspect, ndcX, ndcY);
      const ddx = dir[0], ddy = dir[1], ddz = dir[2];
      const invX = ddx !== 0 ? 1 / ddx : 0;
      const invY = ddy !== 0 ? 1 / ddy : 0;
      const invZ = ddz !== 0 ? 1 / ddz : 0;

      let count = 0;
      const bin = candidates(px, py);
      for (let j = 0; j < bin.length; j++) {
        const i = bin[j];
        const vi = visible[i];
        if (px < vi.x0 || px > vi.x1 || py < vi.y0 || py > vi.y1) continue;
        const a = vi.item.aabb;
        let tmin = -Infinity;
        let tmax = Infinity;
        if (ddx === 0) {
          if (ex < a.min[0] || ex > a.max[0]) continue;
        } else {
          let t1 = (a.min[0] - ex) * invX;
          let t2 = (a.max[0] - ex) * invX;
          if (t1 > t2) {
            const tt = t1;
            t1 = t2;
            t2 = tt;
          }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }
        if (ddy === 0) {
          if (ey < a.min[1] || ey > a.max[1]) continue;
        } else {
          let t1 = (a.min[1] - ey) * invY;
          let t2 = (a.max[1] - ey) * invY;
          if (t1 > t2) {
            const tt = t1;
            t1 = t2;
            t2 = tt;
          }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }
        if (ddz === 0) {
          if (ez < a.min[2] || ez > a.max[2]) continue;
        } else {
          let t1 = (a.min[2] - ez) * invZ;
          let t2 = (a.max[2] - ez) * invZ;
          if (t1 > t2) {
            const tt = t1;
            t1 = t2;
            t2 = tt;
          }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }
        if (tmax < near || tmin > far) continue;
        const te = tmin > 0 ? tmin : 0;
        const teN = te > near ? te : near;
        const tx = tmax < far ? tmax : far;
        if (teN >= tx) continue;
        let k = count;
        while (k > 0 && hitEnter[k - 1] > teN) {
          hitIndex[k] = hitIndex[k - 1];
          hitEnter[k] = hitEnter[k - 1];
          hitExit[k] = hitExit[k - 1];
          k--;
        }
        hitIndex[k] = i;
        hitEnter[k] = teN;
        hitExit[k] = tx;
        count++;
      }
      if (count === 0) continue;

      let winner: RenderItem | undefined;
      let hit: VoxelHit | undefined;
      let bestT = far;
      for (let k = 0; k < count; k++) {
        const te = hitEnter[k];
        if (te >= bestT) break;
        const item = visible[hitIndex[k]].item;
        const obj = item.object;
        const s = item.scale;
        const rx = (ex - item.origin[0]) / s;
        const ry = (ey - item.origin[1]) / s;
        const rz = (ez - item.origin[2]) / s;
        const [lx, ly] = worldToLocalPoint(rx, ry, obj.w, obj.d, item.yaw);
        const [ldx0, ldy0] = worldToLocalVector(ddx, ddy, item.yaw);
        const found = firstOpaque(
          obj,
          lx,
          ly,
          rz,
          ldx0 / s,
          ldy0 / s,
          ddz / s,
          te,
          hitExit[k],
          item.origin[2],
          s,
          clip,
          bestT,
        );
        if (found !== null && found.t < bestT) {
          bestT = found.t;
          winner = item;
          hit = found;
        }
      }
      if (hit && winner) {
        const index = py * W + px;
        pixels[index] = shader ? shader(index,winner,hit,ex,ey,ez,ddx,ddy,ddz,0,sample.geometry) : hit.color;
        opaquePixels++;
      }
    }
  }

  return {
    width: W,
    height: H,
    pixels,
    meta: {
      projection: "perspective",
      yaw: cam.yaw,
      elevation: 0,
      scale: 0,
      target: eye,
      bounds,
      size: [W, H],
      opaquePixels,
      perspective: { eye, yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov, near: cam.near, far: cam.far },
    },
  };
}

// A worker owns an immutable snapshot. Hold only its most recent lighting
// setup. Camera, resolution and sampling changes can reuse the same faces.
function rendererForItems(items: RenderItem[], metres: number, worldView=false, albedo?: (color:number)=>number) {
  const bounds = unionAABB(items.map(it => it.aabb));
  if (!bounds) throw new Error("nothing to render");
  let previous: string | undefined;
  let shade: Shader | undefined;
  let activeLamps = 0;
  let rooms: ReturnType<typeof findRooms> | undefined;
  let indoors: ReturnType<typeof roomLighting> | undefined;
  return (options: RenderOptions = {}): RenderResult => {
    const [w,h] = validateSize(options.size);
    const geometry=options.surfaces;
    if (geometry) {
      if (options.quality) throw Error("Surface capture requires single-sample rendering.");
      if (geometry.incident && !options.lighting) throw Error("Incident light requires lighting.");
      for (const plane of [geometry.instance,geometry.cell,geometry.face,geometry.depth,geometry.incident]) {
        if (!plane) continue;
        if (plane.length!==w*h) throw Error("Surface buffer size must match render size.");
        plane.fill(0);
      }
    }
    // Background-only edits (e.g. cloud cover) can reuse cached face lighting.
    const env = options.lighting?.environment;
    const surface = env ? {...options.lighting,environment:{hour:env.hour,horizon:env.horizon,zenith:env.zenith}} : options.lighting;
    const key = surface ? JSON.stringify([surface,options.clip,!!geometry?.incident]) :
      options.quality === "edges" || geometry ? "geometry" : undefined;
    if (key !== previous) {
      const lamps = resolveLamps(items,options.lighting,options.clip);
      const blocked = options.lighting?.shadows ? shadowTest(items,bounds,options,metres) : undefined;
      indoors = undefined;
      const light = options.lighting;
      if (worldView && light && (light.ceilings || light.bounce && lamps.count)) {
        rooms ??= findRooms(items,metres);
        if (rooms.length) indoors = roomLighting(rooms,lamps.sources,light,metres,source=>{
          if (!blocked) return 1;
          const {lower,upper} = lightEscape(source,blocked,metres);
          // A downward-facing open shade can still light a room well.
          return Math.min(1,1.25*(lower+upper));
        });
      }
      shade = key ? makeShader(items,metres,light,lamps.sources,blocked,indoors?.bounce,albedo,!!geometry?.incident) : undefined;
      activeLamps = lamps.count;
      previous = key;
    }
    const render = (sample: Sample) => {
      const shader = options.lighting || sample.geometry ? shade : undefined;
      return options.perspective ? renderPerspectiveItems(items,bounds,options,sample,shader)
        : renderOrthoItems(items,bounds,options,sample,shader);
    };
    const result = options.quality ? multisample(w,h,options.quality,render) : render({x:.5,y:.5,geometry});
    if (options.lighting?.lamp || options.lighting?.lamps) {
      result.meta.lampActive = activeLamps>0;
      result.meta.activeLamps = activeLamps;
    }
    if (worldView) {
      const cam = result.meta.perspective;
      const ceiling = cam && !options.clip ? indoors?.ceiling(cam.eye,cam.near,cam.far) : undefined;
      compositeSky(result,result.meta,options.lighting,ceiling);
    }
    return result;
  };
}

function renderOrthoItems(items: RenderItem[], bounds: AABB, options: RenderOptions, sample: Sample, shader?: Shader): RenderResult {
  const [W, H] = validateSize(options.size);
  const clip = validateClip(options.clip);
  const cam = resolveCamera(options.camera);
  const basis = cameraBasis(cam.yaw, cam.elevation);
  const { forward: f, right: r, up: u } = basis;

  const center: Vec3 = [
    (bounds.min[0] + bounds.max[0]) / 2,
    (bounds.min[1] + bounds.max[1]) / 2,
    (bounds.min[2] + bounds.max[2]) / 2,
  ];
  const target: Vec3 = cam.spec.target ?? center;

  // Fit using each item's own box corners, not just the union box, so one
  // tall object does not create phantom extremes at another object's corner.
  const corners = items.flatMap((it) => aabbCorners(it.aabb));
  let minSx = Infinity;
  let maxSx = -Infinity;
  let minSy = Infinity;
  let maxSy = -Infinity;
  for (const c of corners) {
    const px = c[0] - center[0];
    const py = c[1] - center[1];
    const pz = c[2] - center[2];
    const sx = px * r[0] + py * r[1] + pz * r[2];
    const sy = px * u[0] + py * u[1] + pz * u[2];
    if (sx < minSx) minSx = sx;
    if (sx > maxSx) maxSx = sx;
    if (sy < minSy) minSy = sy;
    if (sy > maxSy) maxSy = sy;
  }
  const spanX = Math.max(1e-6, maxSx - minSx);
  const spanY = Math.max(1e-6, maxSy - minSy);
  const margin = Math.min(1, Math.max(0.1, options.margin ?? 0.9));
  let scale = cam.spec.scale;
  if (scale === undefined) {
    const fit = Math.min((W * margin) / spanX, (H * margin) / spanY);
    scale = options.exactFit === true ? fit : fit >= 1 ? Math.max(1, Math.floor(fit)) : fit;
  } else if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(`camera scale must be > 0 (got ${scale})`);
  }

  // Distance to place ray origins behind all geometry.
  let backDist = 8, frontDist = -Infinity;
  for (const c of corners) {
    const px = c[0] - target[0];
    const py = c[1] - target[1];
    const pz = c[2] - target[2];
    const along = -(px * f[0] + py * f[1] + pz * f[2]);
    frontDist = Math.max(frontDist,along);
    if (along + 4 > backDist) backDist = along + 4;
  }

  const image = makeImage(W, H, 0);
  const pixels = image.pixels;
  const n = items.length;
  const hitIndex = new Int32Array(n);
  const hitEnter = new Float64Array(n);
  const hitExit = new Float64Array(n);
  let opaquePixels = 0;

  const halfW = W / 2;
  const halfH = H / 2;
  const candidates = orthoTiles(items, W, H, target, scale, r, u);
  // All rays in this pass have the same direction. Pack the entering
  // and exiting faces in traversal order once, avoiding allocations for
  // the slab intervals of every pixel and every overlapping instance.
  const faces=new Float64Array(6*n);
  for(let i=0;i<n;i++) {
    const {min,max}=items[i].aabb;
    for(let k=0;k<3;k++){
      const reverse=f[k]<=-1e-12;
      faces[6*i+k]=reverse?max[k]:min[k];
      faces[6*i+k+3]=reverse?min[k]:max[k];
    }
  }
  const dx=f[0],dy=f[1],dz=f[2];
  const flatX=Math.abs(dx)<1e-12,flatY=Math.abs(dy)<1e-12,flatZ=Math.abs(dz)<1e-12;
  for (let py = 0; py < H; py++) {
    const v = (halfH - (py + sample.y)) / scale;
    for (let px = 0; px < W; px++) {
      if (sample.mask && !sample.mask[py * W + px]) continue;
      const uu = ((px + sample.x) - halfW) / scale;
      // Point on the focal plane through target, then step back along -forward.
      const ox = target[0] + r[0] * uu + u[0] * v - f[0] * backDist;
      const oy = target[1] + r[1] * uu + u[1] * v - f[1] * backDist;
      const oz = target[2] + r[2] * uu + u[2] * v - f[2] * backDist;

      let count = 0;
      const bin = candidates(px, py);
      for (let j = 0; j < bin.length; j++) {
        const i = bin[j];
        const j0=i*6;
        let enter=0,exit=Infinity;
        if(flatX) {
          if(ox<faces[j0] || ox>faces[j0+3])continue;
        } else {
          enter=Math.max(0,(faces[j0]-ox)/dx);
          exit=(faces[j0+3]-ox)/dx;
          if(exit<enter)continue;
        }
        if(flatY) {
          if(oy<faces[j0+1] || oy>faces[j0+4])continue;
        } else {
          enter=Math.max(enter,(faces[j0+1]-oy)/dy);
          exit=Math.min(exit,(faces[j0+4]-oy)/dy);
          if(exit<enter)continue;
        }
        if(flatZ) {
          if(oz<faces[j0+2] || oz>faces[j0+5])continue;
        } else {
          enter=Math.max(enter,(faces[j0+2]-oz)/dz);
          exit=Math.min(exit,(faces[j0+5]-oz)/dz);
          if(exit<enter)continue;
        }
        let k = count;
        while (k > 0 && hitEnter[k - 1] > enter) {
          hitIndex[k] = hitIndex[k - 1];
          hitEnter[k] = hitEnter[k - 1];
          hitExit[k] = hitExit[k - 1];
          k--;
        }
        hitIndex[k] = i;
        hitEnter[k] = enter;
        hitExit[k] = exit;
        count++;
      }
      if (count === 0) continue;

      let winner: RenderItem | undefined;
      let hit: VoxelHit | undefined;
      let bestT = Infinity;
      for (let k = 0; k < count; k++) {
        const te = hitEnter[k];
        if (te >= bestT) break;
        const item = items[hitIndex[k]];
        const obj = item.object;
        const s = item.scale;
        const rx = (ox - item.origin[0]) / s;
        const ry = (oy - item.origin[1]) / s;
        const rz = (oz - item.origin[2]) / s;
        const [lx, ly] = worldToLocalPoint(rx, ry, obj.w, obj.d, item.yaw);
        const [ldx0, ldy0] = worldToLocalVector(f[0], f[1], item.yaw);
        const found = firstOpaque(
          obj,
          lx,
          ly,
          rz,
          ldx0 / s,
          ldy0 / s,
          f[2] / s,
          te,
          hitExit[k],
          item.origin[2],
          s,
          clip,
          bestT,
        );
        if (found !== null && found.t < bestT) {
          bestT = found.t;
          winner = item;
          hit = found;
        }
      }
      if (hit && winner) {
        const index = py * W + px;
        pixels[index] = shader ? shader(index,winner,hit,ox,oy,oz,f[0],f[1],f[2],backDist-frontDist,sample.geometry) : hit.color;
        opaquePixels++;
      }
    }
  }

  return {
    width: W,
    height: H,
    pixels,
    meta: {
      yaw: cam.yaw,
      elevation: cam.elevation,
      scale,
      target,
      bounds,
      size: [W, H],
      opaquePixels,
    },
  };
}

export function renderObject(object: ObjectVersion, options: RenderOptions = {}): RenderResult {
  const aabb: AABB = { min: [0, 0, 0], max: [object.w, object.d, object.h] };
  return rendererForItems(
    [{ object, origin: [0, 0, 0], yaw: 0, scale: 1, aabb, order: 0 }],
    1/object.density,
  )(options);
}

export function renderWorld(world: World, options: RenderOptions = {}): RenderResult {
  return rendererForSnapshot(world)(options);
}

/** For repeated views of one immutable scene. Discard on any world edit. */
export function rendererForSnapshot(world: World, albedo?: (color:number)=>number) {
  if (world.instances.length === 0) throw new Error("world has no placed instances");
  return rendererForItems(renderItems(world), world.metersPerUnit ?? 1,true,albedo);
}

function renderItems(world:World): RenderItem[] {
  return world.instances.map((inst: Instance, i: number) => {
    const object = world.objects[inst.objectId];
    if (!object) throw new Error(`instance "${inst.id}" references unknown object "${inst.objectId}"`);
    const scale = instanceScale(object, world);
    return {
      object,
      id: inst.id,
      origin: inst.origin,
      yaw: inst.yaw,
      scale,
      aabb: instanceAABB(object, inst, scale),
      order: i,
    };
  });
}

// --- picking -----------------------------------------------------------------

export interface PickCamera {
  yaw: number;
  elevation: number;
  /** Look-at point in world units. */
  target: Vec3;
  /** Output pixels per world unit. */
  scale: number;
  width: number;
  height: number;
}

export interface VoxelPick {
  instanceId: string;
  objectId: string;
  /** Local voxel coordinates of the hit cell. */
  local: [number, number, number];
  /** Centre of the hit voxel cell in world units. */
  world: [number, number, number];
  color: number;
}

export interface PickOptions {
  /** World z range [z0, z1) in world units; voxels outside are ignored. */
  zRange?: [number, number];
  /** Pixel sampling step; default 1, automatically coarsened for big areas. */
  step?: number;
  /** Cap on sampled pixels for area picks (default 25000). */
  maxSamples?: number;
}

/**
 * Cast the same orthographic rays the renderer uses and return the unique
 * visible voxels for every sampled pixel in `pixelRect` (inclusive pixel
 * coordinates; defaults to the whole image).
 */
export function pickRegion(
  world: World,
  camera: PickCamera,
  pixelRect?: [number, number, number, number],
  options: PickOptions = {},
): VoxelPick[] {
  if (world.instances.length === 0) return [];
  const { yaw, elevation, target, scale, width: W, height: H } = camera;
  if (!Number.isFinite(yaw) || !Number.isFinite(elevation)) throw new Error("invalid pick camera angles");
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("pick camera scale must be > 0");
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < 1 || H < 1 || W > 8192 || H > 8192) {
    throw new Error("pick camera size must be positive integers within 8192");
  }
  if (!Array.isArray(target) || target.length !== 3 || !target.every((n) => Number.isFinite(n))) {
    throw new Error("pick camera target must be [x, y, z] numbers");
  }

  interface PickItem {
    object: ObjectVersion;
    origin: [number, number, number];
    yaw: Yaw;
    scale: number;
    aabb: AABB;
    instanceId: string;
    objectId: string;
  }
  const items: PickItem[] = world.instances.map((inst) => {
    const object = world.objects[inst.objectId];
    if (!object) throw new Error(`instance "${inst.id}" references unknown object "${inst.objectId}"`);
    const scaleItem = instanceScale(object, world);
    return {
      object,
      origin: inst.origin,
      yaw: inst.yaw,
      scale: scaleItem,
      aabb: instanceAABB(object, inst, scaleItem),
      instanceId: inst.id,
      objectId: inst.objectId,
    };
  });

  let rect = pixelRect ?? [0, 0, W - 1, H - 1];
  let x0 = Math.max(0, Math.round(Math.min(rect[0], rect[2])));
  let y0 = Math.max(0, Math.round(Math.min(rect[1], rect[3])));
  let x1 = Math.min(W - 1, Math.round(Math.max(rect[0], rect[2])));
  let y1 = Math.min(H - 1, Math.round(Math.max(rect[1], rect[3])));
  if (x0 > x1 || y0 > y1) return [];

  const sampleCount = (x1 - x0 + 1) * (y1 - y0 + 1);
  const maxSamples = Math.max(1, options.maxSamples ?? 25000);
  let step = options.step ?? 1;
  if (!Number.isInteger(step) || step < 1) throw new Error("pick step must be a positive integer");
  if (options.step === undefined && sampleCount > maxSamples) {
    step = Math.max(1, Math.ceil(Math.sqrt(sampleCount / maxSamples)));
  }

  let clip: [number, number] | undefined;
  if (options.zRange !== undefined) {
    const [z0, z1] = options.zRange;
    if (!Number.isFinite(z0) || !Number.isFinite(z1) || z0 >= z1) throw new Error("pick zRange must be [z0, z1] with z0 < z1");
    clip = [z0, z1];
  }

  const basis = cameraBasis(yaw, elevation);
  const { forward: f, right: r, up: u } = basis;
  let backDist = 8;
  for (const item of items) {
    for (const c of aabbCorners(item.aabb)) {
      const px = c[0] - target[0];
      const py = c[1] - target[1];
      const pz = c[2] - target[2];
      const along = -(px * f[0] + py * f[1] + pz * f[2]);
      if (along + 4 > backDist) backDist = along + 4;
    }
  }

  const n = items.length;
  const hitIndex = new Int32Array(n);
  const hitEnter = new Float64Array(n);
  const hitExit = new Float64Array(n);
  const seen = new Set<string>();
  const picks: VoxelPick[] = [];
  const halfW = W / 2;
  const halfH = H / 2;

  const candidates = orthoTiles(items, W, H, target, scale, r, u);
  for (let py = y0; py <= y1; py += step) {
    const v = (halfH - (py + 0.5)) / scale;
    for (let px = x0; px <= x1; px += step) {
      const uu = (px + 0.5 - halfW) / scale;
      const ox = target[0] + r[0] * uu + u[0] * v - f[0] * backDist;
      const oy = target[1] + r[1] * uu + u[1] * v - f[1] * backDist;
      const oz = target[2] + r[2] * uu + u[2] * v - f[2] * backDist;

      let count = 0;
      const bin = candidates(px, py);
      for (let j = 0; j < bin.length; j++) {
        const i = bin[j];
        const aabb = items[i].aabb;
        const hit = intersectAABB(ox, oy, oz, f[0], f[1], f[2], aabb.min, aabb.max);
        if (hit === null) continue;
        let k = count;
        while (k > 0 && hitEnter[k - 1] > hit[0]) {
          hitIndex[k] = hitIndex[k - 1];
          hitEnter[k] = hitEnter[k - 1];
          hitExit[k] = hitExit[k - 1];
          k--;
        }
        hitIndex[k] = i;
        hitEnter[k] = hit[0];
        hitExit[k] = hit[1];
        count++;
      }
      if (count === 0) continue;

      let bestT = Infinity;
      let foundColor = 0;
      let foundCell: [number, number, number] | null = null;
      let foundItem: PickItem | null = null;
      for (let k = 0; k < count; k++) {
        const te = hitEnter[k];
        if (te >= bestT) break;
        const item = items[hitIndex[k]];
        const obj = item.object;
        const s = item.scale;
        const rx = (ox - item.origin[0]) / s;
        const ry = (oy - item.origin[1]) / s;
        const rz = (oz - item.origin[2]) / s;
        const [lx, ly] = worldToLocalPoint(rx, ry, obj.w, obj.d, item.yaw);
        const [ldx0, ldy0] = worldToLocalVector(f[0], f[1], item.yaw);
        const found = firstOpaque(obj, lx, ly, rz, ldx0 / s, ldy0 / s, f[2] / s, te, hitExit[k], item.origin[2], s, clip, bestT);
        if (found !== null && found.t < bestT) {
          bestT = found.t;
          foundColor = found.color;
          foundCell = [found.cx, found.cy, found.cz];
          foundItem = item;
        }
      }
      if (foundItem && foundCell) {
        const key = `${foundItem.instanceId}:${foundCell[0]},${foundCell[1]},${foundCell[2]}`;
        if (!seen.has(key)) {
          seen.add(key);
          const s = foundItem.scale;
          picks.push({
            instanceId: foundItem.instanceId,
            objectId: foundItem.objectId,
            local: foundCell,
            world: [
              foundItem.origin[0] + s * (foundCell[0] + 0.5),
              foundItem.origin[1] + s * (foundCell[1] + 0.5),
              foundItem.origin[2] + s * (foundCell[2] + 0.5),
            ],
            color: foundColor,
          });
        }
      }
    }
  }
  return picks;
}

export interface PerspectivePickCamera {
  eye: Vec3;
  yaw: number;
  pitch?: number;
  fov?: number;
  near?: number;
  far?: number;
  width: number;
  height: number;
}

/**
 * Perspective counterpart of pickRegion: cast pinhole rays from the walkthrough
 * camera and return the unique visible voxels for sampled pixels (inclusive
 * pixel coordinates in the width × height image).
 */
export function pickPerspective(
  world: World,
  camera: PerspectivePickCamera,
  pixelRect?: [number, number, number, number],
  options: PickOptions = {},
): VoxelPick[] {
  if (world.instances.length === 0) return [];
  const { width: W, height: H } = camera;
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < 1 || H < 1 || W > 8192 || H > 8192) {
    throw new Error("pick camera size must be positive integers within 8192");
  }
  const cam = resolvePerspectiveCamera({ eye: camera.eye, yaw: camera.yaw, pitch: camera.pitch, fov: camera.fov, near: camera.near, far: camera.far });
  const basis = perspectiveBasis(cam.yaw, cam.pitch);
  const { forward: f, right: r, up: u } = basis;
  const eye = cam.eye;
  const tanHalf = Math.tan(((cam.fov * Math.PI) / 180) / 2);
  const aspect = W / H;

  interface PickItem {
    object: ObjectVersion;
    origin: [number, number, number];
    yaw: Yaw;
    scale: number;
    aabb: AABB;
    instanceId: string;
    objectId: string;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
  }
  const items: PickItem[] = [];
  for (const inst of world.instances) {
    const object = world.objects[inst.objectId];
    if (!object) throw new Error(`instance "${inst.id}" references unknown object "${inst.objectId}"`);
    const scale = instanceScale(object, world);
    const aabb = instanceAABB(object, inst, scale);
    const box = perspectiveBox(aabb, eye, basis, tanHalf, cam.near, W, H);
    if (!box) continue;
    items.push({
      object,
      origin: inst.origin,
      yaw: inst.yaw,
      scale,
      aabb,
      instanceId: inst.id,
      objectId: inst.objectId,
      ...box,
    });
  }

  let rect = pixelRect ?? [0, 0, W - 1, H - 1];
  const x0 = Math.max(0, Math.round(Math.min(rect[0], rect[2])));
  const y0 = Math.max(0, Math.round(Math.min(rect[1], rect[3])));
  const x1 = Math.min(W - 1, Math.round(Math.max(rect[0], rect[2])));
  const y1 = Math.min(H - 1, Math.round(Math.max(rect[1], rect[3])));
  if (x0 > x1 || y0 > y1) return [];

  const sampleCount = (x1 - x0 + 1) * (y1 - y0 + 1);
  const maxSamples = Math.max(1, options.maxSamples ?? 25000);
  let step = options.step ?? 1;
  if (!Number.isInteger(step) || step < 1) throw new Error("pick step must be a positive integer");
  if (options.step === undefined && sampleCount > maxSamples) {
    step = Math.max(1, Math.ceil(Math.sqrt(sampleCount / maxSamples)));
  }
  let clip: [number, number] | undefined;
  if (options.zRange !== undefined) {
    const [z0, z1] = options.zRange;
    if (!Number.isFinite(z0) || !Number.isFinite(z1) || z0 >= z1) throw new Error("pick zRange must be [z0, z1] with z0 < z1");
    clip = [z0, z1];
  }

  const n = items.length;
  const hitIndex = new Int32Array(n);
  const hitEnter = new Float64Array(n);
  const hitExit = new Float64Array(n);
  const seen = new Set<string>();
  const picks: VoxelPick[] = [];
  const near = cam.near;
  const far = cam.far;
  const ex = eye[0], ey = eye[1], ez = eye[2];

  const candidates = screenTiles(items, W, H);
  for (let py = y0; py <= y1; py += step) {
    const ndcY = 1 - (2 * (py + 0.5)) / H;
    for (let px = x0; px <= x1; px += step) {
      const ndcX = (2 * (px + 0.5)) / W - 1;
      const dir = perspectiveRayDirection(basis, cam.fov, aspect, ndcX, ndcY);
      const ddx = dir[0], ddy = dir[1], ddz = dir[2];
      const invX = ddx !== 0 ? 1 / ddx : 0;
      const invY = ddy !== 0 ? 1 / ddy : 0;
      const invZ = ddz !== 0 ? 1 / ddz : 0;

      let count = 0;
      const bin = candidates(px, py);
      for (let j = 0; j < bin.length; j++) {
        const i = bin[j];
        const item = items[i];
        if (px < item.x0 || px > item.x1 || py < item.y0 || py > item.y1) continue;
        const a = item.aabb;
        let tmin = -Infinity;
        let tmax = Infinity;
        if (ddx === 0) {
          if (ex < a.min[0] || ex > a.max[0]) continue;
        } else {
          let t1 = (a.min[0] - ex) * invX;
          let t2 = (a.max[0] - ex) * invX;
          if (t1 > t2) [t1, t2] = [t2, t1];
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }
        if (ddy === 0) {
          if (ey < a.min[1] || ey > a.max[1]) continue;
        } else {
          let t1 = (a.min[1] - ey) * invY;
          let t2 = (a.max[1] - ey) * invY;
          if (t1 > t2) [t1, t2] = [t2, t1];
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }
        if (ddz === 0) {
          if (ez < a.min[2] || ez > a.max[2]) continue;
        } else {
          let t1 = (a.min[2] - ez) * invZ;
          let t2 = (a.max[2] - ez) * invZ;
          if (t1 > t2) [t1, t2] = [t2, t1];
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }
        if (tmax < near || tmin > far) continue;
        const te = Math.max(tmin, 0, near);
        const tx = Math.min(tmax, far);
        if (te >= tx) continue;
        let k = count;
        while (k > 0 && hitEnter[k - 1] > te) {
          hitIndex[k] = hitIndex[k - 1];
          hitEnter[k] = hitEnter[k - 1];
          hitExit[k] = hitExit[k - 1];
          k--;
        }
        hitIndex[k] = i;
        hitEnter[k] = te;
        hitExit[k] = tx;
        count++;
      }
      if (count === 0) continue;

      let bestT = far;
      let foundColor = 0;
      let foundCell: [number, number, number] | null = null;
      let foundItem: PickItem | null = null;
      for (let k = 0; k < count; k++) {
        const te = hitEnter[k];
        if (te >= bestT) break;
        const item = items[hitIndex[k]];
        const obj = item.object;
        const s = item.scale;
        const rx = (ex - item.origin[0]) / s;
        const ry = (ey - item.origin[1]) / s;
        const rz = (ez - item.origin[2]) / s;
        const [lx, ly] = worldToLocalPoint(rx, ry, obj.w, obj.d, item.yaw);
        const [ldx0, ldy0] = worldToLocalVector(ddx, ddy, item.yaw);
        const found = firstOpaque(obj, lx, ly, rz, ldx0 / s, ldy0 / s, ddz / s, te, hitExit[k], item.origin[2], s, clip, bestT);
        if (found !== null && found.t < bestT) {
          bestT = found.t;
          foundColor = found.color;
          foundCell = [found.cx, found.cy, found.cz];
          foundItem = item;
        }
      }
      if (foundItem && foundCell) {
        const key = `${foundItem.instanceId}:${foundCell[0]},${foundCell[1]},${foundCell[2]}`;
        if (!seen.has(key)) {
          seen.add(key);
          const s = foundItem.scale;
          picks.push({
            instanceId: foundItem.instanceId,
            objectId: foundItem.objectId,
            local: foundCell,
            world: [
              foundItem.origin[0] + s * (foundCell[0] + 0.5),
              foundItem.origin[1] + s * (foundCell[1] + 0.5),
              foundItem.origin[2] + s * (foundCell[2] + 0.5),
            ],
            color: foundColor,
          });
        }
      }
    }
  }
  return picks;
}
