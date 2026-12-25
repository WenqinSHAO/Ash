// M0 headless spike: run the sample object scripts through the sandbox,
// render each object from several angles, compose contact sheets, and build
// one small scene of placed instances.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAMERA_PRESET_NAMES, type CameraPreset } from "../core/camera.ts";
import type { ObjectVersion } from "../core/model.ts";
import { composeSheet, encodePng, type Image } from "../core/png.ts";
import { renderObject, renderWorld } from "../core/render.ts";
import { runScript, ScriptError } from "../dsl/sandbox.ts";
import { SAMPLES, buildSampleScene, type Sample } from "../samples.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const OUT_DIR = path.join(ROOT, "out");

interface Args {
  only: string[] | null;
  size: [number, number];
  views: CameraPreset[];
  scene: boolean;
  sheetCols: number;
}

function parseSize(text: string): [number, number] {
  const m = /^(\d+)x(\d+)$/.exec(text);
  if (!m) throw new Error(`--size must look like 400x300 (got "${text}")`);
  return [Number(m[1]), Number(m[2])];
}

function parseArgs(argv: string[]): Args {
  const args: Args = { only: null, size: [400, 300], views: ["iso", "front"], scene: true, sheetCols: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--only") {
      args.only = (argv[++i] ?? "").split(",").filter(Boolean);
    } else if (a === "--size") {
      args.size = parseSize(argv[++i] ?? "");
    } else if (a === "--views") {
      const views = (argv[++i] ?? "").split(",").filter(Boolean) as CameraPreset[];
      for (const v of views) {
        if (!CAMERA_PRESET_NAMES.includes(v)) {
          throw new Error(`unknown view "${v}" — use ${CAMERA_PRESET_NAMES.join(", ")}`);
        }
      }
      args.views = views;
    } else if (a === "--no-scene") {
      args.scene = false;
    } else if (a === "--scene") {
      args.scene = true;
    } else if (a === "--sheet-cols") {
      args.sheetCols = Math.max(1, Number(argv[++i] ?? "3"));
    } else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: npm run m0 -- [--only name[,name]] [--size WxH] [--views iso,front] [--no-scene] [--sheet-cols N]",
      );
      process.exit(0);
    } else {
      throw new Error(`unknown argument "${a}" (try --help)`);
    }
  }
  return args;
}

function writePng(file: string, image: Image): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(image));
}

function loadScript(sample: Sample): string {
  return fs.readFileSync(path.join(SCRIPTS_DIR, sample.file), "utf8");
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const selected = args.only ? SAMPLES.filter((s) => args.only!.includes(s.name)) : SAMPLES;
  if (selected.length === 0) {
    console.error(`no samples matched --only ${args.only?.join(",")}`);
    process.exit(1);
  }

  const report: Record<string, unknown> = {
    date: new Date().toISOString(),
    size: args.size,
    views: args.views,
    objects: {},
    errors: [],
  };
  const objects: Record<string, ObjectVersion> = {};
  const tiles: Image[] = [];
  const tileLabels: string[] = [];
  let failed = 0;

  for (const sample of selected) {
    const source = loadScript(sample);
    try {
      const t0 = performance.now();
      const obj = runScript(source, { name: sample.name, id: sample.name, seed: sample.seed });
      const scriptMs = performance.now() - t0;
      objects[sample.name] = obj;
      console.log(
        `built ${sample.name.padEnd(14)} ${String(obj.w).padStart(3)}×${String(obj.d).padStart(3)}×${String(obj.h).padStart(3)}  ` +
          `${obj.stats.voxels} voxels, ${obj.stats.colors} colours  ${Math.round(scriptMs)} ms  ${obj.hash}`,
      );

      const renders: Record<string, { opaquePixels: number; scale: number; ms: number }> = {};
      for (const view of args.views) {
        const t1 = performance.now();
        const img = renderObject(obj, { camera: view, size: args.size });
        const ms = performance.now() - t1;
        writePng(path.join(OUT_DIR, "objects", `${sample.name}-${view}.png`), img);
        renders[view] = { opaquePixels: img.meta.opaquePixels, scale: Number(img.meta.scale.toFixed(3)), ms: Math.round(ms) };
        tiles.push(img);
        tileLabels.push(`${sample.name}:${view}`);
      }
      (report.objects as Record<string, unknown>)[sample.name] = {
        w: obj.w,
        d: obj.d,
        h: obj.h,
        stats: obj.stats,
        hash: obj.hash,
        dslVersion: obj.dslVersion,
        seed: obj.seed,
        scriptMs: Math.round(scriptMs),
        renders,
      };
    } catch (err) {
      failed++;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`FAILED ${sample.name}: ${message}`);
      if (err instanceof ScriptError) {
        console.error(`  at ${err.sourceName}${err.line !== null ? `:${err.line}` : ""}`);
      }
      (report.errors as unknown[]).push({
        sample: sample.name,
        message,
        line: err instanceof ScriptError ? err.line : null,
      });
    }
  }

  // Contact sheet of all tiles (row-major, `sheetCols` wide).
  if (tiles.length > 0) {
    const sheet = composeSheet(tiles, { columns: args.sheetCols, background: "#22252b", gap: 10, padding: 12 });
    writePng(path.join(OUT_DIR, "m0-contact-sheet.png"), sheet);
    console.log(`\ncontact sheet: out/m0-contact-sheet.png (${sheet.width}×${sheet.height})`);
    console.log("tiles (row-major):");
    for (let i = 0; i < tileLabels.length; i++) {
      const col = i % args.sheetCols;
      const row = Math.floor(i / args.sheetCols);
      console.log(`  [r${row} c${col}] ${tileLabels[i]}`);
    }
  }

  const runScene = args.scene && !args.only;
  if (runScene && failed === 0) {
    console.log("\nscene:");
    const { world, placements } = buildSampleScene(objects);
    for (const p of placements) {
      console.log(`  ${p.id.padEnd(9)} ${p.objectId.padEnd(14)} origin=${JSON.stringify(p.origin)} yaw=${p.yaw}  (${p.note})`);
    }
    const sceneViews: Array<{ name: string; yaw: number; elevation: number; size: [number, number] }> = [
      { name: "scene-iso", yaw: 45, elevation: 35.264389682754654, size: [1024, 720] },
      { name: "scene-alt", yaw: 128, elevation: 30, size: [1024, 720] },
    ];
    const sceneReport: Record<string, unknown> = { placements, renders: {} };
    for (const v of sceneViews) {
      const t0 = performance.now();
      const img = renderWorld(world, {
        camera: { yaw: v.yaw, elevation: v.elevation },
        size: v.size,
      });
      const ms = performance.now() - t0;
      writePng(path.join(OUT_DIR, `${v.name}.png`), img);
      console.log(
        `  ${v.name}.png  ${img.width}×${img.height}  scale ${img.meta.scale.toFixed(2)}  ` +
          `${img.meta.opaquePixels} opaque px  ${Math.round(ms)} ms`,
      );
      (sceneReport.renders as Record<string, unknown>)[v.name] = {
        yaw: v.yaw,
        elevation: v.elevation,
        scale: Number(img.meta.scale.toFixed(3)),
        opaquePixels: img.meta.opaquePixels,
        ms: Math.round(ms),
      };
    }
    report.scene = sceneReport;
  }

  fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2));
  console.log(`\nreport: out/report.json`);
  if (failed > 0) process.exit(1);
}

main();
