// Local interactive viewer server: serves the viewer page and renders the
// sample objects / placed scene on demand with the canonical CPU renderer.
//
//   GET /                     viewer page
//   GET /api/targets          [{ id, label, w, d, h, clipMax }, ...]
//   GET /api/render?id=house&w=800&h=600&yaw=45&elevation=35.264
//       optional: center=x,y,z  scale=px-per-voxel  clip=z0,z1
//       -> PNG; response header X-Ash-Meta carries the resolved camera + timing.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CameraSpec, Vec3 } from "../core/camera.ts";
import { instanceAABB, instanceScale, unionAABB, type ObjectVersion, type World } from "../core/model.ts";
import { encodePng } from "../core/png.ts";
import { renderObject, renderWorld } from "../core/render.ts";
import { runScript } from "../dsl/sandbox.ts";
import { SAMPLES, SCENE_OBJECTS, buildSampleScene } from "../samples.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODULE_ROOT = path.resolve(HERE, "../..");
const INDEX_HTML = path.join(HERE, "index.html");

const MIN_SIZE = 64;
const MAX_SIZE = 1024;
const DEFAULT_SIZE: [number, number] = [800, 600];

export interface ViewerOptions {
  /** 0 asks the OS for a free port (useful in tests). Default 4321. */
  port?: number;
  host?: string;
  /** Folder containing scripts/. Defaults to the repository root. */
  root?: string;
}

export interface ViewerHandle {
  server: http.Server;
  port: number;
  url: string;
  close(): Promise<void>;
}

export interface TargetInfo {
  id: string;
  label: string;
  w: number;
  d: number;
  h: number;
  clipMax: number;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface RenderMeta {
  id: string;
  width: number;
  height: number;
  yaw: number;
  elevation: number;
  scale: number;
  center: Vec3;
  opaquePixels: number;
  ms: number;
}

function floatParam(url: URL, key: string): number | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new HttpError(400, `invalid ${key}: "${raw}"`);
  return n;
}

function intParam(url: URL, key: string, fallback: number): number {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new HttpError(400, `invalid ${key}: "${raw}"`);
  return n;
}

function tripleParam(url: URL, key: string): Vec3 | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new HttpError(400, `${key} must look like x,y,z (got "${raw}")`);
  }
  return [parts[0], parts[1], parts[2]];
}

function clipParam(url: URL, key: string): [number, number] | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
    throw new HttpError(400, `${key} must look like z0,z1 (got "${raw}")`);
  }
  if (parts[0] >= parts[1]) throw new HttpError(400, `clip range is empty: [${parts[0]}, ${parts[1]})`);
  return [parts[0], parts[1]];
}

export async function startViewerServer(options: ViewerOptions = {}): Promise<ViewerHandle> {
  const host = options.host ?? "127.0.0.1";
  const portWanted = options.port ?? 4321;
  if (!Number.isInteger(portWanted) || portWanted < 0 || portWanted > 65535) {
    throw new Error(`invalid port ${portWanted}`);
  }
  const root = options.root ?? MODULE_ROOT;
  const scriptsDir = path.join(root, "scripts");
  const indexHtml = fs.readFileSync(INDEX_HTML, "utf8");

  const objectCache = new Map<string, ObjectVersion>();
  interface SceneData {
    world: World;
    clipMax: number;
    w: number;
    d: number;
    h: number;
  }
  let sceneCache: SceneData | null = null;

  function objectFor(name: string): ObjectVersion {
    const sample = SAMPLES.find((s) => s.name === name);
    if (!sample) throw new Error(`unknown object "${name}"`);
    const cached = objectCache.get(name);
    if (cached) return cached;
    const source = fs.readFileSync(path.join(scriptsDir, sample.file), "utf8");
    const obj = runScript(source, { name, id: name, seed: sample.seed });
    objectCache.set(name, obj);
    return obj;
  }

  function sceneData(): SceneData {
    if (sceneCache) return sceneCache;
    const objects: Record<string, ObjectVersion> = {};
    for (const name of SCENE_OBJECTS) objects[name] = objectFor(name);
    const { world } = buildSampleScene(objects);
    let clipMax = 0;
    const boxes = world.instances.map((inst) => {
      const obj = world.objects[inst.objectId];
      const scale = instanceScale(obj, world);
      clipMax = Math.max(clipMax, inst.origin[2] + obj.h * scale);
      return instanceAABB(obj, inst, scale);
    });
    const bounds = unionAABB(boxes);
    if (!bounds) throw new Error("scene is empty");
    sceneCache = {
      world,
      clipMax,
      w: bounds.max[0] - bounds.min[0],
      d: bounds.max[1] - bounds.min[1],
      h: clipMax,
    };
    return sceneCache;
  }

  function targets(): TargetInfo[] {
    const list: TargetInfo[] = [];
    for (const sample of SAMPLES) {
      try {
        const obj = objectFor(sample.name);
        list.push({
          id: sample.name,
          label: sample.name,
          w: obj.w,
          d: obj.d,
          h: obj.h,
          clipMax: obj.h,
        });
      } catch {
        // A broken sample script is left out of the switcher rather than
        // taking the whole viewer down.
      }
    }
    try {
      const scene = sceneData();
      list.push({
        id: "scene",
        label: "scene · terrain yard",
        w: scene.w,
        d: scene.d,
        h: scene.h,
        clipMax: scene.clipMax,
      });
    } catch {
      // Same for the scene.
    }
    return list;
  }

  function renderRequest(url: URL): { png: Buffer; meta: RenderMeta } {
    const id = url.searchParams.get("id") ?? "house";
    if (id !== "scene" && !SAMPLES.some((s) => s.name === id)) {
      throw new HttpError(400, `unknown target "${id}"`);
    }
    const w = intParam(url, "w", DEFAULT_SIZE[0]);
    const h = intParam(url, "h", DEFAULT_SIZE[1]);
    if (w < MIN_SIZE || w > MAX_SIZE || h < MIN_SIZE || h > MAX_SIZE) {
      throw new HttpError(400, `size must be ${MIN_SIZE}..${MAX_SIZE} per side (got ${w}×${h})`);
    }
    const camera: CameraSpec = {};
    const yaw = floatParam(url, "yaw");
    const elevation = floatParam(url, "elevation");
    const center = tripleParam(url, "center");
    const scale = floatParam(url, "scale");
    const clip = clipParam(url, "clip");
    if (yaw !== undefined) camera.yaw = yaw;
    if (elevation !== undefined) camera.elevation = elevation;
    if (center !== undefined) camera.target = center;
    if (scale !== undefined) {
      if (scale <= 0) throw new HttpError(400, "scale must be > 0");
      camera.scale = scale;
    }

    let img;
    const t0 = performance.now();
    try {
      if (id === "scene") {
        const scene = sceneData();
        img = renderWorld(scene.world, { camera, size: [w, h], clip, exactFit: true });
      } else {
        const obj = objectFor(id);
        img = renderObject(obj, { camera, size: [w, h], clip, exactFit: true });
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      // Camera/clip validation errors are the caller's fault; unknown object
      // build errors (shouldn't happen for known ids) are reported the same way
      // because the viewer is a local, single-user tool.
      throw new HttpError(400, message);
    }
    const ms = performance.now() - t0;
    const png = encodePng(img);
    const meta: RenderMeta = {
      id,
      width: img.width,
      height: img.height,
      yaw: img.meta.yaw,
      elevation: img.meta.elevation,
      scale: img.meta.scale,
      center: img.meta.target,
      opaquePixels: img.meta.opaquePixels,
      ms: Math.round(ms),
    };
    return { png, meta };
  }

  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? host}`);
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("method not allowed");
        return;
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(indexHtml);
        return;
      }
      if (url.pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === "/api/targets") {
        const body = JSON.stringify(targets());
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(body);
        return;
      }
      if (url.pathname === "/api/render") {
        const { png, meta } = renderRequest(url);
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": String(png.length),
          "Cache-Control": "no-store",
          "X-Ash-Meta": JSON.stringify(meta),
        });
        res.end(png);
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("not found");
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) {
        res.writeHead(status, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        });
      }
      res.end(message);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error): void => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = (): void => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(portWanted, host);
  });

  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : portWanted;
  const urlHost = host.includes(":") ? `[${host}]` : host;
  return {
    server,
    port,
    url: `http://${urlHost}:${port}`,
    close(): Promise<void> {
      return new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    },
  };
}
