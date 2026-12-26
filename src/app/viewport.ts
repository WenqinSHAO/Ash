// One persistent worker per app. Camera-only updates reuse the last scene;
// all other messages include a complete snapshot in FIFO order.
import { parentPort, Worker, workerData } from "node:worker_threads";
import type { World } from "../core/model.ts";
import { encodePng } from "../core/png.ts";
import { renderWorld, type RenderMeta, type RenderOptions } from "../core/render.ts";

interface Job {
  id: number;
  world?: World;
  options: RenderOptions;
}
interface Frame {
  width: number;
  height: number;
  meta: RenderMeta;
  png: Uint8Array;
}

const port = parentPort;
if (port && workerData?.ashViewport) {
  let scene: World | undefined;
  port.on("message", ({ id, world, options }: Job) => {
    try {
      if (world) scene = world;
      if (!scene) throw new Error("Missing viewport snapshot");
      const image = renderWorld(scene, options);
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

  async render(key: string, world: World, options: RenderOptions): Promise<Frame> {
    if (this.jobs.size >= 8) throw new Error("Viewport queue full. Retry in a moment.");
    const worker = this.worker ?? this.start();
    const id = this.nextId++;
    // Never transfer the store's original voxel buffers. The store, agent
    // and picker retain ownership of them while this job is rendering.
    worker.postMessage({ id, world: key === this.sceneKey ? undefined : world, options } satisfies Job);
    this.sceneKey = key;
    return new Promise((resolve, reject) => this.jobs.set(id, { resolve, reject }));
  }

  async close() {
    await this.worker?.terminate();
  }
}
