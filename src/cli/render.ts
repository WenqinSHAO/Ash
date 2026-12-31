// Render one object script with a chosen camera and save a PNG.
//
//   npm run render -- house --view iso --size 800x600
//   npm run render -- house --yaw 30 --elevation 25 --target 14,11,14 --scale 12
//   npm run render -- scripts/room.js --view top --clip 2,12 --out out/room-cut.png
//
// <script> is either a sample name (scripts/<name>.js) or a path to a .js file.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAMERA_PRESET_NAMES, type CameraPreset, type CameraSpec, type Vec3 } from "../core/camera.ts";
import { parseColor } from "../core/color.ts";
import { encodePng } from "../core/png.ts";
import { renderObject } from "../core/render.ts";
import { runScript, ScriptError } from "../dsl/sandbox.ts";
import { SAMPLES } from "../samples.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const OUT_DIR = path.join(ROOT, "out");

interface Options {
  script: string;
  view: CameraPreset;
  yaw?: number;
  elevation?: number;
  target?: Vec3;
  scale?: number;
  clip?: [number, number];
  size: [number, number];
  seed?: number;
  out?: string;
  backdrop?: string;
}

function parseTriple(text: string, label: string): Vec3 {
  const parts = text.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`${label} must look like x,y,z (got "${text}")`);
  }
  return [parts[0], parts[1], parts[2]];
}

function parseSize(text: string): [number, number] {
  const m = /^(\d+)x(\d+)$/.exec(text);
  if (!m) throw new Error(`--size must look like 800x600 (got "${text}")`);
  return [Number(m[1]), Number(m[2])];
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { script: "", view: "iso", size: [800, 600] };
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--help" || a === "-h") {
      console.log(
        [
          "Usage: npm run render -- <script-name-or-path> [options]",
          "",
          "  --view <name>        iso (default), front, back, left, right, top, bottom",
          "  --yaw <deg>          override camera yaw (0 = front, grows toward east)",
          "  --elevation <deg>    override camera elevation (-90 bottom .. 0 level .. 90 top)",
          "  --target x,y,z       look-at point in object coordinates",
          "  --scale <n>          output pixels per voxel (default: auto-fit)",
          "  --clip z0,z1         only show voxels with layer z in [z0, z1)",
          "  --size WxH           output size (default 800x600, max 1024x1024)",
          "  --seed <n>           script seed (default: the sample's M0 seed, else 0)",
          "  --backdrop <#hex>    fill transparent background with a colour",
          "  --out <file.png>     output path (default out/renders/<name>-<view>.png)",
        ].join("\n"),
      );
      process.exit(0);
    } else if (a === "--view") {
      const v = next() as CameraPreset;
      if (!CAMERA_PRESET_NAMES.includes(v)) {
        throw new Error(`unknown view "${v}" — use ${CAMERA_PRESET_NAMES.join(", ")}`);
      }
      opts.view = v;
    } else if (a === "--yaw") {
      opts.yaw = Number(next());
    } else if (a === "--elevation") {
      opts.elevation = Number(next());
    } else if (a === "--target") {
      opts.target = parseTriple(next(), "--target");
    } else if (a === "--scale") {
      opts.scale = Number(next());
    } else if (a === "--clip") {
      const parts = next().split(",").map((p) => Number(p.trim()));
      if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error('--clip must look like z0,z1 (e.g. 0,12)');
      }
      opts.clip = [parts[0], parts[1]];
    } else if (a === "--size") {
      opts.size = parseSize(next());
    } else if (a === "--seed") {
      opts.seed = Number(next());
    } else if (a === "--out") {
      opts.out = next();
    } else if (a === "--backdrop") {
      opts.backdrop = next();
    } else if (a.startsWith("--")) {
      throw new Error(`unknown option "${a}" (try --help)`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length !== 1) {
    throw new Error("give exactly one script name or path (try --help)");
  }
  opts.script = positional[0];
  return opts;
}

function main(): void {
  let opts: Options;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  // Resolve the script file: a sample name, a path in scripts/, or any path.
  const sample = SAMPLES.find((s) => s.name === opts.script || s.file === opts.script);
  let file: string;
  if (sample) {
    file = path.join(SCRIPTS_DIR, sample.file);
  } else if (fs.existsSync(opts.script)) {
    file = path.resolve(opts.script);
  } else if (fs.existsSync(path.join(SCRIPTS_DIR, opts.script))) {
    file = path.join(SCRIPTS_DIR, opts.script);
  } else if (fs.existsSync(path.join(SCRIPTS_DIR, `${opts.script}.js`))) {
    file = path.join(SCRIPTS_DIR, `${opts.script}.js`);
  } else {
    console.error(`script not found: "${opts.script}" (not a sample name and not a file path)`);
    process.exit(1);
  }
  const name = path.basename(file).replace(/\.js$/, "");
  const source = fs.readFileSync(file, "utf8");
  const seed = opts.seed ?? sample?.seed ?? 0;

  let obj;
  try {
    const t0 = performance.now();
    obj = runScript(source, { name, id: name, seed });
    console.log(
      `built ${name}  ${obj.w}×${obj.d}×${obj.h}  ${obj.stats.voxels} voxels, ${obj.stats.colors} colours  ` +
        `${Math.round(performance.now() - t0)} ms  ${obj.hash}`,
    );
  } catch (err) {
    console.error(`FAILED ${name}: ${err instanceof Error ? err.message : String(err)}`);
    if (err instanceof ScriptError && err.line !== null) console.error(`  at ${err.sourceName}:${err.line}`);
    process.exit(1);
  }

  const camera: CameraSpec = { preset: opts.view };
  if (opts.yaw !== undefined) camera.yaw = opts.yaw;
  if (opts.elevation !== undefined) camera.elevation = opts.elevation;
  if (opts.target !== undefined) camera.target = opts.target;
  if (opts.scale !== undefined) camera.scale = opts.scale;

  const t1 = performance.now();
  const img = renderObject(obj, { camera, size: opts.size, clip: opts.clip });
  const ms = performance.now() - t1;

  const backdrop = opts.backdrop !== undefined ? parseColor(opts.backdrop) : undefined;
  const png = encodePng(img, backdrop);
  const outFile = opts.out
    ? path.resolve(opts.out)
    : path.join(OUT_DIR, "renders", `${name}-${opts.view}.png`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, png);
  console.log(
    `rendered ${img.width}×${img.height}  yaw ${img.meta.yaw.toFixed(1)}°  elevation ${img.meta.elevation.toFixed(1)}°  ` +
      `scale ${img.meta.scale.toFixed(2)}  opaque ${img.meta.opaquePixels} px  ${Math.round(ms)} ms`,
  );
  console.log(`wrote ${path.relative(ROOT, outFile) || outFile}`);
}

main();
