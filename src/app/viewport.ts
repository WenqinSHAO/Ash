// One persistent worker per app. Camera-only updates reuse the last scene;
// all other messages include a complete snapshot in FIFO order.
import { parentPort, Worker, workerData } from "node:worker_threads";
import type { World } from "../core/model.ts";
import { rgba, red, green, blue } from "../core/color.ts";
import { encodePng } from "../core/png.ts";
import { materialPigment } from "../core/illustration.ts";
import { surfaceBuffer } from "../core/lighting.ts";
import { printFrame } from "../core/print.ts";
import { rendererForSnapshot, renderWorld, validateSize, type RenderMeta, type RenderOptions } from "../core/render.ts";

type StudioOptions = RenderOptions & { transparent?: boolean };

// Keep one face cache per snapshot. Switching pigments invalidates it, but
// camera and resolution changes (including a PNG capture) reuse it.
export function rendererForStudio(world: World) {
  let illustrated = false;
  let render = rendererForSnapshot(world);
  return (options: StudioOptions = {}) => {
    const light = options.lighting;
    if (illustrated !== !!light?.illustrated) {
      illustrated = !!light?.illustrated;
      render = rendererForSnapshot(world, illustrated ? materialPigment : undefined);
    }
    if (!light?.illustrated) return render(options);
    const [w,h] = validateSize(options.size);
    const surfaces = {...surfaceBuffer(w,h),incident:new Uint8Array(w*h)};
    // Perspective prints apply air once, after the ink and pigment passes.
    const lighting = options.perspective && light.haze ? {...light,haze:0} : light;
    const raw = render({...options,lighting,quality:undefined,surfaces});
    const frame = printFrame(raw,surfaces,world,light);
    // Remove the backdrop last. Distant subjects keep their sky tint.
    if (options.transparent) {
      for (let i=0;i<w*h;i++) if (!surfaces.instance[i]) frame.pixels[i]=0;
    }
    return frame;
  };
}

interface Job {
  id: number;
  world?: World;
  before?: World;
  options: StudioOptions;
}
interface Frame {
  width: number;
  height: number;
  meta: RenderMeta;
  png: Uint8Array;
}

// Compare visible pixels at exactly the same camera and clip. An occlusion
// change is a changed pixel, not proof that the underlying voxel was deleted.
export function renderComparison(after: World, before: World, options: RenderOptions) {
  // A shadow or a fractional coverage sample must never create a change.
  options = { ...options, lighting:undefined, quality:undefined };
  const image = renderWorld(after.instances.length ? after : before, options);
  const { target, scale, yaw, elevation } = image.meta;
  // Perspective already has an explicit eye and lens. Only auto-fitted
  // orthographic views need to inherit the resolved target and scale.
  const matched = options.perspective ? options : { ...options, camera: { target, scale, yaw, elevation } };
  const old = !after.instances.length ? image.pixels.slice() : before.instances.length
    ? renderWorld(before, matched).pixels
    : new Uint32Array(image.pixels.length);
  if (!after.instances.length) image.pixels.fill(0);
  let opaque = 0;
  for (let i = 0; i < old.length; i++) {
    const a = old[i], b = image.pixels[i];
    if (!a && !b) continue;
    opaque++;
    if (a === b) {
      image.pixels[i] = rgba(red(b) >> 1, green(b) >> 1, blue(b) >> 1);
    } else {
      const tint = !a ? [93, 235, 182] : !b ? [255, 115, 123] : [255, 192, 87];
      const c = b || a;
      image.pixels[i] = rgba((red(c)+tint[0]*2)/3, (green(c)+tint[1]*2)/3, (blue(c)+tint[2]*2)/3);
    }
  }
  image.meta.opaquePixels = opaque;
  return image;
}

const port = parentPort;
if (port && workerData?.ashViewport) {
  let render: ReturnType<typeof rendererForStudio> | undefined;
  port.on("message", ({ id, world, options, before }: Job) => {
    try {
      if (world) {
        render = undefined;
        render = before ? (opts = {}) => renderComparison(world,before,opts) : rendererForStudio(world);
      }
      if (!render) throw new Error("Missing viewport snapshot");
      const image = render(options);
      const { width, height, meta } = image;
      port.postMessage({ id, frame: { width, height, meta, png: encodePng(image) } });
    } catch (e) {
      port.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
    }
  });
}

export class ViewportRenderer {
  private worker?: Worker;
  private sceneKey?: string;
  private nextId = 0;
  private jobs = new Map<number, { resolve(frame: Frame): void; reject(error: Error): void }>();

  private start() {
    const worker = new Worker(new URL("./viewport.ts", import.meta.url), { workerData: { ashViewport: true } });
    this.worker = worker;
    const fail = (error: Error) => {
      if (worker !== this.worker) return;
      this.worker = undefined;
      this.sceneKey = undefined;
      for (const job of this.jobs.values()) job.reject(error);
      this.jobs.clear();
    };
    worker.on("error", fail);
    worker.on("exit", () => fail(new Error("Viewport worker stopped")));
    worker.on("message", ({ id, frame, error }) => {
      const job = this.jobs.get(id);
      this.jobs.delete(id);
      if (error) job?.reject(new Error(error));
      else job?.resolve(frame);
    });
    return worker;
  }

  async render(key: string, world: World, options: StudioOptions, before?: World): Promise<Frame> {
    if (this.jobs.size >= 8) throw new Error("Viewport queue full. Retry in a moment.");
    if (before) key += "|diff";
    const worker = this.worker ?? this.start();
    const id = this.nextId++;
    // Never transfer the store's original voxel buffers. The store, agent
    // and picker retain ownership of them while this job is rendering.
    worker.postMessage({ id, world: key === this.sceneKey ? undefined : world, before: key === this.sceneKey ? undefined : before, options } satisfies Job);
    this.sceneKey = key;
    return new Promise((resolve, reject) => this.jobs.set(id, { resolve, reject }));
  }

  async close() {
    await this.worker?.terminate();
  }
}
