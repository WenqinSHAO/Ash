// Deterministic randomness and 2D value noise for object scripts.

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform float in [min, max). */
  float(min: number, max: number): number;
  /** Uniform integer in [min, max], inclusive. */
  int(min: number, max: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** Uniformly pick one item. */
  pick<T>(items: readonly T[]): T;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed = 0): Rng {
  if (!Number.isFinite(seed)) throw new Error("rng(seed): seed must be a finite number");
  const next = mulberry32(seed);
  return {
    next,
    float(min: number, max: number): number {
      return min + (max - min) * next();
    },
    int(min: number, max: number): number {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      if (lo > hi) return lo - 1;
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    chance(p: number): boolean {
      return next() < p;
    },
    pick<T>(items: readonly T[]): T {
      if (!items || items.length === 0) {
        throw new Error("rng.pick(): array must not be empty");
      }
      return items[Math.floor(next() * items.length)];
    },
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 2D value noise in [0, 1], continuous and repeatable for a given seed. */
export function noise2D(x: number, y: number, seed = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * ty;
}

export interface FbmOptions {
  seed?: number;
  /** How many noise cells per input unit (default 1). */
  frequency?: number;
  /** Number of layers (default 4). */
  octaves?: number;
  /** Amplitude multiplier per layer (default 0.5). */
  gain?: number;
  /** Frequency multiplier per layer (default 2). */
  lacunarity?: number;
}

/** Fractal Brownian motion over value noise, normalized to roughly [0, 1]. */
export function fbm2D(x: number, y: number, opts: FbmOptions = {}): number {
  const seed = opts.seed ?? 0;
  const frequency = opts.frequency ?? 1;
  const octaves = Math.max(1, Math.floor(opts.octaves ?? 4));
  const gain = opts.gain ?? 0.5;
  const lacunarity = opts.lacunarity ?? 2;
  let amp = 1;
  let freq = frequency;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2D(x * freq, y * freq, seed + o * 1013);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}
