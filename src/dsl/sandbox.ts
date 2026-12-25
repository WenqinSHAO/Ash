// Run an object script in a fresh, deterministic JS realm.
//
// The script body executes as a function body and must return the StackBuilder
// it built. No filesystem, network, timers, process, dynamic import, eval or
// WebAssembly; Math.random() throws and Date is undefined. All randomness comes
// from seeded helpers (rng, noise2D, fbm2D default to the run's seed).
//
// M0 note: node:vm isolates globals and bounds run time, but it is not a hard
// security boundary against hostile code. Scripts here are trusted tool calls;
// M1 should move execution to a worker/isolated runtime before untrusted use.

import vm from "node:vm";
import { mix, ramp, shade } from "../core/color.ts";
import { DEFAULT_DENSITY, makeObjectVersion, type ObjectVersion } from "../core/model.ts";
import { createRng, fbm2D, noise2D, type FbmOptions } from "../core/noise.ts";
import { LIMITS, StackBuilder, type StackHint } from "../core/stack.ts";

export const DSL_VERSION = "0.1.0";

export interface RunScriptOptions {
  /** Object name; also used as the default id and in error messages. */
  name?: string;
  /** Explicit object id (defaults to name). */
  id?: string;
  /** Seed available to the script as SEED and as the default for rng/noise. */
  seed?: number;
  /** Art-grid density in voxels per metre (default 20); exposed as DENSITY. */
  density?: number;
  timeoutMs?: number;
}

export class ScriptError extends Error {
  sourceName: string;
  line: number | null;
  column: number | null;

  constructor(
    message: string,
    info: { sourceName: string; line?: number | null; column?: number | null; cause?: unknown },
  ) {
    super(message, info.cause !== undefined ? { cause: info.cause } : undefined);
    this.name = "ScriptError";
    this.sourceName = info.sourceName;
    this.line = info.line ?? null;
    this.column = info.column ?? null;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function classifyError(
  err: unknown,
  filename: string,
  timeoutMs: number,
): ScriptError {
  // Errors thrown inside a vm context are cross-realm objects, so duck-type.
  const isObj = err !== null && typeof err === "object";
  const message =
    isObj && "message" in err && typeof (err as { message?: unknown }).message === "string"
      ? (err as { message: string }).message
      : String(err);
  if (
    isObj &&
    "code" in err &&
    (err as { code?: unknown }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT"
  ) {
    return new ScriptError(`script exceeded the ${timeoutMs} ms time limit`, {
      sourceName: filename,
      cause: err,
    });
  }
  const stack =
    isObj && "stack" in err && typeof (err as { stack?: unknown }).stack === "string"
      ? (err as { stack: string }).stack
      : "";
  const re = new RegExp(`${escapeRegExp(filename)}:(\\d+)(?::(\\d+))?`);
  const match = re.exec(stack) ?? re.exec(message);
  let line: number | null = null;
  let column: number | null = null;
  if (match) {
    // The wrapper adds one line before the script source.
    const adjusted = Number(match[1]) - 1;
    if (adjusted >= 1) line = adjusted;
    if (match[2] !== undefined) column = Number(match[2]);
  }
  const where = line !== null ? `line ${line}${column !== null ? `:${column}` : ""}: ` : "";
  return new ScriptError(`${where}${message}`, {
    sourceName: filename,
    line,
    column,
    cause: err,
  });
}

const DISABLE_AMBIENT_NONDETERMINISM = `(() => {
  Math.random = () => {
    throw new Error("Math.random() is disabled — use rng(seed) for deterministic randomness");
  };
  globalThis.Date = undefined;
})();`;

export function runScript(source: string, opts: RunScriptOptions = {}): ObjectVersion {
  if (typeof source !== "string" || source.trim().length === 0) {
    throw new ScriptError("script source is empty", { sourceName: opts.name ?? "script" });
  }
  const bytes = Buffer.byteLength(source, "utf8");
  if (bytes > LIMITS.maxScriptBytes) {
    throw new ScriptError(
      `script is ${bytes} bytes — the limit is ${LIMITS.maxScriptBytes} bytes`,
      { sourceName: opts.name ?? "script" },
    );
  }
  const name = opts.name ?? "object";
  const seed = opts.seed ?? 0;
  if (!Number.isFinite(seed)) {
    throw new ScriptError("seed must be a finite number", { sourceName: name });
  }
  const density = opts.density ?? DEFAULT_DENSITY;
  if (!Number.isFinite(density) || density <= 0) {
    throw new ScriptError(`density must be > 0 voxels per metre (got ${String(opts.density)})`, {
      sourceName: name,
    });
  }
  const timeoutMs = opts.timeoutMs ?? LIMITS.scriptMs;
  const filename = `${name}.js`;

  const sandbox: Record<string, unknown> = {
    SEED: seed,
    DENSITY: density,
    stack: (hint?: unknown) => new StackBuilder(hint as StackHint | undefined),
    rng: (s?: number) => createRng(s ?? seed),
    noise2D: (x: number, y: number, s?: number) => noise2D(x, y, s ?? seed),
    fbm2D: (x: number, y: number, o?: FbmOptions) => fbm2D(x, y, { ...(o ?? {}), seed: o?.seed ?? seed }),
    mix,
    shade,
    ramp,
  };
  const context = vm.createContext(sandbox, {
    name,
    codeGeneration: { strings: false, wasm: false },
  });
  new vm.Script(DISABLE_AMBIENT_NONDETERMINISM, { filename: "ash-bootstrap.js" }).runInContext(context);

  const wrapped = `(function () {\n${source}\n})()`;
  let result: unknown;
  try {
    const script = new vm.Script(wrapped, { filename });
    result = script.runInContext(context, { timeout: timeoutMs });
  } catch (err) {
    throw classifyError(err, filename, timeoutMs);
  }

  if (!(result instanceof StackBuilder)) {
    const what = result === undefined ? "undefined" : typeof result;
    throw new ScriptError(
      `script must \`return\` the stack builder (got ${what}) — e.g. const s = stack({ w, d, h }); ...; return s;`,
      { sourceName: filename },
    );
  }

  let finished;
  try {
    finished = result.finalize();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new ScriptError(message, { sourceName: filename, cause: err });
  }

  return makeObjectVersion({
    id: opts.id ?? name,
    name,
    w: finished.w,
    d: finished.d,
    h: finished.h,
    voxels: finished.voxels,
    density,
    script: source,
    seed,
    dslVersion: DSL_VERSION,
  });
}
