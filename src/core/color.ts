// Packed voxel colours. 0 means empty; opaque colours are 0xAABBGGRR so the
// little-endian bytes in memory are R, G, B, A in order.

export type PackedColor = number;

export const EMPTY: PackedColor = 0;

export function rgba(r: number, g: number, b: number, a = 255): PackedColor {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function red(c: PackedColor): number {
  return c & 0xff;
}
export function green(c: PackedColor): number {
  return (c >>> 8) & 0xff;
}
export function blue(c: PackedColor): number {
  return (c >>> 16) & 0xff;
}
export function alpha(c: PackedColor): number {
  return (c >>> 24) & 0xff;
}

function toHexByte(n: number): string {
  return n.toString(16).padStart(2, "0");
}

export function toHex(c: PackedColor): string {
  return `#${toHexByte(red(c))}${toHexByte(green(c))}${toHexByte(blue(c))}`;
}

const parseCache = new Map<string, PackedColor>();

/** Parse "#rgb", "#rrggbb" or "#rrggbbaa"; null/undefined/"transparent" -> empty. */
export function parseColor(input: string | number | null | undefined): PackedColor {
  if (input === null || input === undefined) return EMPTY;
  if (typeof input === "number") {
    if (!Number.isInteger(input) || input < 0 || input > 0xffffffff) {
      throw new Error(`invalid colour value: ${input}`);
    }
    return input >>> 0;
  }
  if (typeof input !== "string") {
    throw new Error(`colour must be a hex string like "#rrggbb" (got ${typeof input})`);
  }
  const text = input.trim();
  if (text === "transparent" || text === "none") return EMPTY;
  const cached = parseCache.get(text);
  if (cached !== undefined) return cached;

  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(text);
  if (!m) {
    throw new Error(
      `invalid colour "${input}" — use hex like "#3d8c3f" (3, 6 or 8 hex digits)`,
    );
  }
  const h = m[1];
  let r: number;
  let g: number;
  let b: number;
  let a = 255;
  if (h.length === 3) {
    r = parseInt(h[0] + h[0], 16);
    g = parseInt(h[1] + h[1], 16);
    b = parseInt(h[2] + h[2], 16);
  } else {
    r = parseInt(h.slice(0, 2), 16);
    g = parseInt(h.slice(2, 4), 16);
    b = parseInt(h.slice(4, 6), 16);
    if (h.length === 8) a = parseInt(h.slice(6, 8), 16);
  }
  if (a === 0) {
    parseCache.set(text, EMPTY);
    return EMPTY;
  }
  if (a !== 255) {
    throw new Error(
      `semi-transparent colour "${input}" is not supported in v0 — alpha must be opaque or fully transparent`,
    );
  }
  const packed = rgba(r, g, b, 255);
  parseCache.set(text, packed);
  return packed;
}

/** Interpolate two colours; t is clamped to [0, 1]. Returns a hex string. */
export function mix(a: string | number, b: string | number, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  const k = Math.min(1, Math.max(0, t));
  const r = Math.round(red(ca) + (red(cb) - red(ca)) * k);
  const g = Math.round(green(ca) + (green(cb) - green(ca)) * k);
  const bl = Math.round(blue(ca) + (blue(cb) - blue(ca)) * k);
  return toHex(rgba(r, g, bl));
}

/** Lighten (amount > 0, toward white) or darken (amount < 0, toward black). */
export function shade(color: string | number, amount: number): string {
  const k = Math.min(1, Math.max(-1, amount));
  if (k >= 0) return mix(color, "#ffffff", k);
  return mix(color, "#000000", -k);
}

/** Sample an evenly spaced colour ramp at t in [0, 1]. Returns a hex string. */
export function ramp(colors: Array<string | number>, t: number): string {
  if (!Array.isArray(colors) || colors.length === 0) {
    throw new Error("ramp(colors, t): colors must be a non-empty array of hex colours");
  }
  if (colors.length === 1) return toHex(parseColor(colors[0]));
  const k = Math.min(1, Math.max(0, t));
  const pos = k * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(pos));
  return mix(colors[i], colors[i + 1], pos - i);
}
