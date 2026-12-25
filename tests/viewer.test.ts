import test from "node:test";
import assert from "node:assert/strict";
import { startViewerServer } from "../src/viewer/server.ts";

interface TargetInfo {
  id: string;
  label: string;
  w: number;
  d: number;
  h: number;
  clipMax: number;
}

interface RenderMeta {
  id: string;
  width: number;
  height: number;
  yaw: number;
  elevation: number;
  scale: number;
  center: [number, number, number];
  opaquePixels: number;
  ms: number;
}

function metaOf(res: Response): RenderMeta {
  const raw = res.headers.get("x-ash-meta");
  assert.ok(raw, "X-Ash-Meta header is present");
  return JSON.parse(raw) as RenderMeta;
}

test("viewer: page, targets, auto-fit render, explicit camera, clip, and 4xx errors", async () => {
  const viewer = await startViewerServer({ port: 0 });
  try {
    // page
    const page = await fetch(viewer.url + "/");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
    const html = await page.text();
    assert.match(html, /Ash · M0 viewer/);
    assert.match(html, /\/api\/render/);

    // targets
    const targetsRes = await fetch(viewer.url + "/api/targets");
    assert.equal(targetsRes.status, 200);
    const targets = (await targetsRes.json()) as TargetInfo[];
    const ids = targets.map((t) => t.id);
    for (const id of ["pine-tree", "bench", "house", "room", "terrain-patch", "mountain", "scene"]) {
      assert.ok(ids.includes(id), `target list includes ${id}`);
    }
    const bench = targets.find((t) => t.id === "bench")!;
    assert.deepEqual([bench.w, bench.d, bench.h, bench.clipMax], [13, 6, 7, 7]);

    // auto-fit frame of a single object (no center/scale given)
    const r1 = await fetch(viewer.url + "/api/render?id=bench&yaw=45&elevation=35.264&w=320&h=240");
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get("content-type"), "image/png");
    const m1 = metaOf(r1);
    assert.equal(m1.id, "bench");
    assert.equal(m1.width, 320);
    assert.equal(m1.height, 240);
    assert.ok(m1.opaquePixels > 100);
    assert.ok(m1.scale > 0);
    assert.equal(m1.center.length, 3);
    const png = Buffer.from(await r1.arrayBuffer());
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.ok(png.includes(Buffer.from("IEND")));

    // identical response for the same request (deterministic)
    const r1b = await fetch(viewer.url + "/api/render?id=bench&yaw=45&elevation=35.264&w=320&h=240");
    assert.deepEqual(Buffer.from(await r1b.arrayBuffer()), png);

    // fast (400×300) and full (800×600) auto-framed renders share framing:
    // the scale doubles with the width and the centre is identical, so the
    // object covers the same fraction of the canvas at both resolutions.
    const fastFrame = metaOf(
      await fetch(viewer.url + "/api/render?id=house&yaw=45&elevation=35.264&w=400&h=300"),
    );
    const fullFrame = metaOf(
      await fetch(viewer.url + "/api/render?id=house&yaw=45&elevation=35.264&w=800&h=600"),
    );
    assert.ok(Math.abs(fullFrame.scale / fastFrame.scale - 2) < 1e-6, "auto-fit scale scales with width");
    assert.deepEqual(fullFrame.center, fastFrame.center);
    // explicit camera: half width + half scale keeps the same coverage
    const halfExplicit = metaOf(
      await fetch(viewer.url + "/api/render?id=house&yaw=45&elevation=35.264&center=14,11,14.5&scale=6.25&w=400&h=300"),
    );
    const fullExplicit = metaOf(
      await fetch(viewer.url + "/api/render?id=house&yaw=45&elevation=35.264&center=14,11,14.5&scale=12.5&w=800&h=600"),
    );
    const coverHalf = halfExplicit.opaquePixels / (400 * 300);
    const coverFull = fullExplicit.opaquePixels / (800 * 600);
    assert.ok(Math.abs(coverHalf - coverFull) < 0.01, "explicit framing covers the same fraction");

    // explicit camera + clip on the placed scene
    const r2 = await fetch(
      viewer.url +
        "/api/render?id=scene&yaw=45&elevation=35.264&center=32,32,10&scale=4&clip=0,24&w=320&h=240",
    );
    assert.equal(r2.status, 200);
    const m2 = metaOf(r2);
    assert.equal(m2.id, "scene");
    assert.deepEqual(m2.center, [32, 32, 10]);
    assert.equal(m2.scale, 4);
    assert.ok(m2.opaquePixels > 100);

    // clipping the top reduces the visible opaque pixels without hiding everything
    const full = await fetch(viewer.url + "/api/render?id=pine-tree&yaw=0&elevation=0&scale=4&w=200&h=300");
    const cut = await fetch(viewer.url + "/api/render?id=pine-tree&yaw=0&elevation=0&scale=4&clip=0,20&w=200&h=300");
    assert.equal(full.status, 200);
    assert.equal(cut.status, 200);
    const mFull = metaOf(full);
    const mCut = metaOf(cut);
    assert.ok(mCut.opaquePixels < mFull.opaquePixels);
    assert.ok(mCut.opaquePixels > 0);

    // invalid requests fail cleanly
    assert.equal((await fetch(viewer.url + "/api/render?id=nope&w=200&h=150")).status, 400);
    assert.equal((await fetch(viewer.url + "/api/render?id=bench&clip=5,5&w=200&h=150")).status, 400);
    assert.equal((await fetch(viewer.url + "/api/render?id=bench&clip=abc&w=200&h=150")).status, 400);
    assert.equal((await fetch(viewer.url + "/api/render?id=bench&w=9999&h=150")).status, 400);
    assert.equal((await fetch(viewer.url + "/api/render?id=bench&elevation=120&w=200&h=150")).status, 400);
    assert.equal((await fetch(viewer.url + "/api/render?id=bench&scale=-2&w=200&h=150")).status, 400);
    assert.equal((await fetch(viewer.url + "/nope")).status, 404);
  } finally {
    await viewer.close();
  }
});
