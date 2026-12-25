// StackBuilder — the object-construction API handed to DSL scripts.
// A stack is a dense integer voxel grid that grows on demand and is trimmed to
// the bounding box of its opaque voxels when finalized.

import { EMPTY, parseColor, toHex, type PackedColor } from "./color.ts";

export const LIMITS = {
  maxW: 256,
  maxD: 256,
  maxH: 128,
  maxScriptBytes: 65536,
  scriptMs: 5000,
} as const;

export interface StackHint {
  w?: number;
  d?: number;
  h?: number;
}

export interface FinishedStack {
  w: number;
  d: number;
  h: number;
  voxels: Uint32Array;
}

type ColorInput = string | number | null | undefined;
type Triple = [number, number, number];
type Pair = [number, number];

export interface BoxOptions {
  /** Only the outer faces of the box. */
  hollow?: boolean;
}

export interface EllipsoidOptions {
  /** Only the outer surface of the shape. */
  shell?: boolean;
}

export interface CylinderOptions {
  z0: number;
  z1: number;
  r: number;
  ry?: number;
  color: ColorInput;
  shell?: boolean;
}

export interface ConeOptions {
  z0: number;
  z1: number;
  r0: number;
  r1: number;
  color: ColorInput;
  shell?: boolean;
}

function asFinite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number (got ${JSON.stringify(value)})`);
  }
  return value;
}

function asInt(value: unknown, label: string): number {
  const n = asFinite(value, label);
  if (!Number.isInteger(n)) throw new Error(`${label} must be an integer (got ${n})`);
  return n;
}

function asTriple(value: unknown, label: string): Triple {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error(`${label} must be [x, y, z]`);
  }
  return [
    asFinite(value[0], `${label}[0]`),
    asFinite(value[1], `${label}[1]`),
    asFinite(value[2], `${label}[2]`),
  ];
}

function asTripleInt(value: unknown, label: string): Triple {
  const t = asTriple(value, label);
  return [
    asInt(t[0], `${label}[0]`),
    asInt(t[1], `${label}[1]`),
    asInt(t[2], `${label}[2]`),
  ];
}

function asPair(value: unknown, label: string): Pair {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error(`${label} must be [x, y]`);
  }
  return [asFinite(value[0], `${label}[0]`), asFinite(value[1], `${label}[1]`)];
}

function growTo(current: number, need: number, cap: number): number {
  if (need <= current) return current;
  const doubled = Math.max(current * 2, 16);
  return Math.min(cap, Math.max(need, Math.min(cap, doubled)));
}

function dedent(lines: string[]): string[] {
  let min = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const m = /^[ \t]*/.exec(line);
    if (m) min = Math.min(min, m[0].length);
  }
  if (!Number.isFinite(min) || min === 0) return lines;
  return lines.map((line) => (line.trim().length === 0 ? "" : line.slice(min)));
}

function insideRect(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
): boolean {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const dz = (z - cz) / rz;
  return dx * dx + dy * dy + dz * dz <= 1 + 1e-9;
}

export class StackBuilder {
  w: number;
  d: number;
  h: number;
  private data: Uint32Array;

  constructor(hint?: StackHint) {
    if (hint !== undefined && (typeof hint !== "object" || hint === null)) {
      throw new Error("stack(hint): hint must be an object like { w, d, h }");
    }
    const w = hint?.w === undefined ? 16 : asInt(hint.w, "stack({ w })");
    const d = hint?.d === undefined ? 16 : asInt(hint.d, "stack({ d })");
    const h = hint?.h === undefined ? 16 : asInt(hint.h, "stack({ h })");
    if (w < 1 || d < 1 || h < 1) throw new Error("stack dimensions must be positive");
    if (w > LIMITS.maxW || d > LIMITS.maxD || h > LIMITS.maxH) {
      throw new Error(
        `stack dimensions exceed the limit ${LIMITS.maxW}×${LIMITS.maxD}×${LIMITS.maxH} (got ${w}×${d}×${h})`,
      );
    }
    this.w = w;
    this.d = d;
    this.h = h;
    this.data = new Uint32Array(w * d * h);
  }

  private ensureCell(x: number, y: number, z: number): number {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) {
      throw new Error(`voxel coordinates must be integers (got ${x}, ${y}, ${z})`);
    }
    if (x < 0 || y < 0 || z < 0) {
      throw new Error(`voxel coordinates must be >= 0 (got ${x}, ${y}, ${z})`);
    }
    if (x >= LIMITS.maxW || y >= LIMITS.maxD || z >= LIMITS.maxH) {
      throw new Error(
        `voxel (${x}, ${y}, ${z}) exceeds the stack limit ${LIMITS.maxW}×${LIMITS.maxD}×${LIMITS.maxH} (w×d×h)`,
      );
    }
    if (x >= this.w || y >= this.d || z >= this.h) {
      const nw = x < this.w ? this.w : growTo(this.w, x + 1, LIMITS.maxW);
      const nd = y < this.d ? this.d : growTo(this.d, y + 1, LIMITS.maxD);
      const nh = z < this.h ? this.h : growTo(this.h, z + 1, LIMITS.maxH);
      const next = new Uint32Array(nw * nd * nh);
      for (let zz = 0; zz < this.h; zz++) {
        for (let yy = 0; yy < this.d; yy++) {
          const src = this.w * (yy + this.d * zz);
          next.set(this.data.subarray(src, src + this.w), nw * (yy + nd * zz));
        }
      }
      this.w = nw;
      this.d = nd;
      this.h = nh;
      this.data = next;
    }
    return x + this.w * (y + this.d * z);
  }

  private opaqueBounds(): { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number } | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let z0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    let z1 = -1;
    for (let z = 0; z < this.h; z++) {
      for (let y = 0; y < this.d; y++) {
        const row = this.w * (y + this.d * z);
        for (let x = 0; x < this.w; x++) {
          if (this.data[row + x] !== 0) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
            if (z < z0) z0 = z;
            if (z > z1) z1 = z;
          }
        }
      }
    }
    if (x1 < 0) return null;
    return { x0, x1, y0, y1, z0, z1 };
  }

  private fillShape(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    inside: (x: number, y: number, z: number) => boolean,
    color: PackedColor,
    shell: boolean,
  ): this {
    const ax0 = Math.max(0, Math.floor(x0));
    const ax1 = Math.min(LIMITS.maxW - 1, Math.ceil(x1));
    const ay0 = Math.max(0, Math.floor(y0));
    const ay1 = Math.min(LIMITS.maxD - 1, Math.ceil(y1));
    const az0 = Math.max(0, Math.floor(z0));
    const az1 = Math.min(LIMITS.maxH - 1, Math.ceil(z1));
    for (let z = az0; z <= az1; z++) {
      for (let y = ay0; y <= ay1; y++) {
        for (let x = ax0; x <= ax1; x++) {
          if (!inside(x, y, z)) continue;
          if (shell) {
            const onSurface =
              !inside(x - 1, y, z) ||
              !inside(x + 1, y, z) ||
              !inside(x, y - 1, z) ||
              !inside(x, y + 1, z) ||
              !inside(x, y, z - 1) ||
              !inside(x, y, z + 1);
            if (!onSurface) continue;
          }
          const idx = this.ensureCell(x, y, z);
          this.data[idx] = color;
        }
      }
    }
    return this;
  }

  // --- direct voxel access -------------------------------------------------

  set(x: number, y: number, z: number, color: ColorInput): this {
    const packed = parseColor(color);
    const idx = this.ensureCell(x, y, z);
    this.data[idx] = packed;
    return this;
  }

  clear(x: number, y: number, z: number): this {
    const idx = this.ensureCell(x, y, z);
    this.data[idx] = EMPTY;
    return this;
  }

  get(x: number, y: number, z: number): string | null {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(z) ||
      x < 0 ||
      y < 0 ||
      z < 0 ||
      x >= this.w ||
      y >= this.d ||
      z >= this.h
    ) {
      return null;
    }
    const c = this.data[x + this.w * (y + this.d * z)];
    return c === 0 ? null : toHex(c);
  }

  fillLayer(z: number, color: ColorInput): this {
    const zz = asInt(z, "fillLayer(z)");
    if (zz < 0 || zz >= LIMITS.maxH) throw new Error(`fillLayer: z=${zz} is outside 0..${LIMITS.maxH - 1}`);
    const packed = parseColor(color);
    this.ensureCell(this.w - 1, this.d - 1, zz);
    const w = this.w;
    const d = this.d;
    for (let y = 0; y < d; y++) {
      const row = w * (y + d * zz);
      this.data.fill(packed, row, row + w);
    }
    return this;
  }

  // --- 3D primitives -------------------------------------------------------

  box(a: Triple, b: Triple, color: ColorInput, opts: BoxOptions = {}): this {
    const pa = asTripleInt(a, "box(a)");
    const pb = asTripleInt(b, "box(b)");
    const x0 = Math.min(pa[0], pb[0]);
    const x1 = Math.max(pa[0], pb[0]);
    const y0 = Math.min(pa[1], pb[1]);
    const y1 = Math.max(pa[1], pb[1]);
    const z0 = Math.min(pa[2], pb[2]);
    const z1 = Math.max(pa[2], pb[2]);
    if (x0 < 0 || y0 < 0 || z0 < 0) {
      throw new Error(`box: coordinates must be >= 0 (got ${JSON.stringify(a)} .. ${JSON.stringify(b)})`);
    }
    const packed = parseColor(color);
    this.ensureCell(x1, y1, z1);
    const w = this.w;
    const d = this.d;
    const hollow = opts?.hollow === true;
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (hollow && x !== x0 && x !== x1 && y !== y0 && y !== y1 && z !== z0 && z !== z1) continue;
          this.data[x + w * (y + d * z)] = packed;
        }
      }
    }
    return this;
  }

  ellipsoid(center: Triple, radii: Triple, color: ColorInput, opts: EllipsoidOptions = {}): this {
    const [cx, cy, cz] = asTriple(center, "ellipsoid(center)");
    const [rx, ry, rz] = asTriple(radii, "ellipsoid(radii)");
    if (rx <= 0 || ry <= 0 || rz <= 0) throw new Error("ellipsoid: radii must all be > 0");
    const packed = parseColor(color);
    return this.fillShape(
      cx - rx,
      cx + rx,
      cy - ry,
      cy + ry,
      cz - rz,
      cz + rz,
      (x, y, z) => insideRect(x, y, z, cx, cy, cz, rx, ry, rz),
      packed,
      opts?.shell === true,
    );
  }

  sphere(center: Triple, r: number, color: ColorInput, opts: EllipsoidOptions = {}): this {
    const radius = asFinite(r, "sphere(r)");
    if (radius <= 0) throw new Error("sphere: radius must be > 0");
    return this.ellipsoid(center, [radius, radius, radius], color, opts);
  }

  cylinder(center: Pair, opts: CylinderOptions): this {
    const [cx, cy] = asPair(center, "cylinder(center)");
    if (!opts || typeof opts !== "object") throw new Error("cylinder(center, opts): opts object is required");
    const r = asFinite(opts.r, "cylinder r");
    const ry = opts.ry === undefined ? r : asFinite(opts.ry, "cylinder ry");
    if (r <= 0 || ry <= 0) throw new Error("cylinder: radii must be > 0");
    let z0 = asInt(opts.z0, "cylinder z0");
    let z1 = asInt(opts.z1, "cylinder z1");
    if (z0 > z1) [z0, z1] = [z1, z0];
    if (z0 < 0 || z1 >= LIMITS.maxH) {
      throw new Error(`cylinder: z range ${z0}..${z1} is outside 0..${LIMITS.maxH - 1}`);
    }
    const packed = parseColor(opts.color);
    const inside = (x: number, y: number, _z: number): boolean => {
      const dx = (x - cx) / r;
      const dy = (y - cy) / ry;
      return dx * dx + dy * dy <= 1 + 1e-9;
    };
    return this.fillShape(cx - r, cx + r, cy - ry, cy + ry, z0, z1, inside, packed, opts.shell === true);
  }

  cone(center: Pair, opts: ConeOptions): this {
    const [cx, cy] = asPair(center, "cone(center)");
    if (!opts || typeof opts !== "object") throw new Error("cone(center, opts): opts object is required");
    let z0 = asInt(opts.z0, "cone z0");
    let z1 = asInt(opts.z1, "cone z1");
    if (z0 > z1) [z0, z1] = [z1, z0];
    if (z0 < 0 || z1 >= LIMITS.maxH) {
      throw new Error(`cone: z range ${z0}..${z1} is outside 0..${LIMITS.maxH - 1}`);
    }
    const r0 = asFinite(opts.r0, "cone r0");
    const r1 = asFinite(opts.r1, "cone r1");
    if (r0 < 0 || r1 < 0) throw new Error("cone: radii must be >= 0");
    const packed = parseColor(opts.color);
    const maxR = Math.max(r0, r1);
    const inside = (x: number, y: number, z: number): boolean => {
      const t = z1 === z0 ? 0 : (z - z0) / (z1 - z0);
      const r = r0 + (r1 - r0) * t;
      if (r <= 0) return x === cx && y === cy;
      const dx = x - cx;
      const dy = y - cy;
      return dx * dx + dy * dy <= r * r + 1e-9;
    };
    return this.fillShape(cx - maxR, cx + maxR, cy - maxR, cy + maxR, z0, z1, inside, packed, opts.shell === true);
  }

  // --- 2D layer shapes -----------------------------------------------------

  rect(x0: number, y0: number, x1: number, y1: number, z: number, color: ColorInput): this {
    const ax0 = asInt(x0, "rect x0");
    const ay0 = asInt(y0, "rect y0");
    const ax1 = asInt(x1, "rect x1");
    const ay1 = asInt(y1, "rect y1");
    const zz = asInt(z, "rect z");
    if (Math.min(ax0, ax1) < 0 || Math.min(ay0, ay1) < 0) {
      throw new Error("rect: coordinates must be >= 0");
    }
    if (zz < 0 || zz >= LIMITS.maxH) throw new Error(`rect: z=${zz} is outside 0..${LIMITS.maxH - 1}`);
    return this.box(
      [Math.min(ax0, ax1), Math.min(ay0, ay1), zz],
      [Math.max(ax0, ax1), Math.max(ay0, ay1), zz],
      color,
    );
  }

  circle(cx: number, cy: number, r: number, z: number, color: ColorInput): this {
    const [x, y] = asPair([cx, cy], "circle(center)");
    const radius = asFinite(r, "circle(r)");
    if (radius < 0) throw new Error("circle: radius must be >= 0");
    return this.ellipse(x, y, radius, radius, z, color);
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, z: number, color: ColorInput): this {
    const [x, y] = asPair([cx, cy], "ellipse(center)");
    const rxA = asFinite(rx, "ellipse rx");
    const ryA = asFinite(ry, "ellipse ry");
    const zz = asInt(z, "ellipse z");
    if (rxA <= 0 || ryA <= 0) throw new Error("ellipse: radii must be > 0");
    if (zz < 0 || zz >= LIMITS.maxH) throw new Error(`ellipse: z=${zz} is outside 0..${LIMITS.maxH - 1}`);
    const packed = parseColor(color);
    return this.fillShape(
      x - rxA,
      x + rxA,
      y - ryA,
      y + ryA,
      zz,
      zz,
      (px, py, pz) => pz === zz && insideRect(px, py, 0, x, y, 0, rxA, ryA, 1),
      packed,
      false,
    );
  }

  line(x0: number, y0: number, x1: number, y1: number, z: number, color: ColorInput): this {
    let ax = asInt(x0, "line x0");
    let ay = asInt(y0, "line y0");
    const bx = asInt(x1, "line x1");
    const by = asInt(y1, "line y1");
    const zz = asInt(z, "line z");
    if (ax < 0 || ay < 0 || bx < 0 || by < 0) throw new Error("line: coordinates must be >= 0");
    if (zz < 0 || zz >= LIMITS.maxH) throw new Error(`line: z=${zz} is outside 0..${LIMITS.maxH - 1}`);
    const packed = parseColor(color);
    const dx = Math.abs(bx - ax);
    const dy = -Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1;
    const sy = ay < by ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 10000; guard++) {
      this.set(ax, ay, zz, packed);
      if (ax === bx && ay === by) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ax += sx;
      }
      if (e2 <= dx) {
        err += dx;
        ay += sy;
      }
    }
    return this;
  }

  polygon(points: Array<[number, number]>, z: number, color: ColorInput): this {
    if (!Array.isArray(points) || points.length < 3) {
      throw new Error("polygon(points, z, color): points must be an array of at least 3 [x, y] pairs");
    }
    const pts = points.map((p, i) => asPair(p, `polygon points[${i}]`));
    const zz = asInt(z, "polygon z");
    if (zz < 0 || zz >= LIMITS.maxH) throw new Error(`polygon: z=${zz} is outside 0..${LIMITS.maxH - 1}`);
    const packed = parseColor(color);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [px, py] of pts) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const inside = (x: number, y: number): boolean => {
      let hit = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    for (let y = Math.max(0, Math.ceil(minY)); y <= Math.min(LIMITS.maxD - 1, Math.floor(maxY)); y++) {
      for (let x = Math.max(0, Math.ceil(minX)); x <= Math.min(LIMITS.maxW - 1, Math.floor(maxX)); x++) {
        if (inside(x, y)) this.set(x, y, zz, packed);
      }
    }
    return this;
  }

  // --- pixel-art string stamps --------------------------------------------

  stamp(
    x: number,
    y: number,
    z: number,
    rows: string[] | string,
    key: Record<string, string | number | null>,
  ): this {
    const sx = asInt(x, "stamp x");
    const sy = asInt(y, "stamp y");
    const sz = asInt(z, "stamp z");
    if (!key || typeof key !== "object") {
      throw new Error("stamp(x, y, z, rows, key): key must map characters to colours, e.g. { '#': '#5b3a1e' }");
    }
    let lines: string[];
    if (typeof rows === "string") {
      const split = rows.replace(/^\r?\n/, "").split(/\r?\n/);
      lines = dedent(split);
    } else if (Array.isArray(rows)) {
      lines = rows.map((r) => String(r));
    } else {
      throw new Error("stamp(x, y, z, rows, key): rows must be an array of strings or a template string");
    }
    for (let ry = 0; ry < lines.length; ry++) {
      const row = lines[ry];
      for (let rx = 0; rx < row.length; rx++) {
        const ch = row[rx];
        if (ch === "." || ch === " ") continue;
        if (!Object.prototype.hasOwnProperty.call(key, ch)) {
          throw new Error(
            `stamp: no colour for character "${ch}" at row ${ry}, column ${rx} — add it to the key`,
          );
        }
        const value = key[ch];
        if (value === null || value === undefined) continue;
        this.set(sx + rx, sy + ry, sz, value);
      }
    }
    return this;
  }

  // --- whole-stack transforms ---------------------------------------------

  // Mirrors add reflected copies into empty cells; existing voxels are never
  // overwritten. Draw one side of a shape, then mirror, to get symmetry.

  mirrorX(): this {
    const b = this.opaqueBounds();
    if (!b) return this;
    const snapshot = this.data.slice();
    const w = this.w;
    const d = this.d;
    for (let z = b.z0; z <= b.z1; z++) {
      for (let y = b.y0; y <= b.y1; y++) {
        for (let x = b.x0; x <= b.x1; x++) {
          const c = snapshot[x + w * (y + d * z)];
          const tx = b.x0 + b.x1 - x;
          if (c !== 0 && snapshot[tx + w * (y + d * z)] === 0) this.set(tx, y, z, c);
        }
      }
    }
    return this;
  }

  mirrorY(): this {
    const b = this.opaqueBounds();
    if (!b) return this;
    const snapshot = this.data.slice();
    const w = this.w;
    const d = this.d;
    for (let z = b.z0; z <= b.z1; z++) {
      for (let y = b.y0; y <= b.y1; y++) {
        for (let x = b.x0; x <= b.x1; x++) {
          const c = snapshot[x + w * (y + d * z)];
          const ty = b.y0 + b.y1 - y;
          if (c !== 0 && snapshot[x + w * (ty + d * z)] === 0) this.set(x, ty, z, c);
        }
      }
    }
    return this;
  }

  mirrorZ(): this {
    const b = this.opaqueBounds();
    if (!b) return this;
    const snapshot = this.data.slice();
    const w = this.w;
    const d = this.d;
    for (let z = b.z0; z <= b.z1; z++) {
      for (let y = b.y0; y <= b.y1; y++) {
        for (let x = b.x0; x <= b.x1; x++) {
          const c = snapshot[x + w * (y + d * z)];
          const tz = b.z0 + b.z1 - z;
          if (c !== 0 && snapshot[x + w * (y + d * tz)] === 0) this.set(x, y, tz, c);
        }
      }
    }
    return this;
  }

  // --- finalize ------------------------------------------------------------

  /** Trim to the opaque bounding box and return the finished dense stack. */
  finalize(): FinishedStack {
    const b = this.opaqueBounds();
    if (!b) throw new Error("the stack is empty — draw something before returning it");
    const w = b.x1 - b.x0 + 1;
    const d = b.y1 - b.y0 + 1;
    const h = b.z1 - b.z0 + 1;
    const voxels = new Uint32Array(w * d * h);
    for (let z = 0; z < h; z++) {
      for (let y = 0; y < d; y++) {
        const src = this.w * (b.y0 + y + this.d * (b.z0 + z)) + b.x0;
        const dst = w * (y + d * z);
        voxels.set(this.data.subarray(src, src + w), dst);
      }
    }
    return { w, d, h, voxels };
  }
}
