import { blue, green, red, rgba } from "./color.ts";
import { geometryBuffer, type Geometry } from "./lighting.ts";
import type { RenderResult } from "./render.ts";

export interface Sample {
  x: number;
  y: number;
  geometry?: Geometry;
  mask?: Uint8Array;
}

// Mark both sides of a silhouette, occlusion or crease. Use relative depth
// for perspective and a small physical threshold close to the camera.
function edges(g: Geometry, width: number) {
  const {depth,face,instance} = g;
  const mask = new Uint8Array(depth.length);
  function compare(a: number, b: number) {
    if (face[a] !== face[b] || instance[a] !== instance[b] ||
        Math.abs(depth[a]-depth[b]) > Math.max(.02,.04*Math.min(depth[a],depth[b]))) {
      mask[a] = mask[b] = 1;
    }
  }
  for (let i=0; i<depth.length; i++) {
    if (i%width) compare(i,i-1);
    if (i>=width) compare(i,i-width);
  }
  return mask;
}

// Keep the camera and world-to-screen transform fixed even for integer-fit
// object previews. Average covered samples only, with coverage as alpha.
export function multisample(w: number, h: number, quality: "edges" | "full",
    render: (sample: Sample) => RenderResult) {
  const geometry = quality === "edges" ? geometryBuffer(w*h) : undefined;
  // A centre-only mask loses thin legs whenever no centre ray hits them.
  // Start with a diagonal pair, refining disagreements and geometry edges.
  const out = render({x:.25,y:.25,geometry});
  const d = render({x:.75,y:.75}).pixels;
  const mask = geometry && edges(geometry,w);
  if (mask) {
    for (let i=0; i<w*h; i++) {
      if (out.pixels[i] !== d[i]) mask[i] = 1;
    }
  }
  const b = render({x:.75,y:.25,mask}).pixels;
  const c = render({x:.25,y:.75,mask}).pixels;
  let visible = 0;
  for (let i=0; i<w*h; i++) {
    if (!mask || mask[i]) {
      const x = out.pixels[i], y = b[i], z = c[i], t = d[i];
      const n = +!!x + +!!y + +!!z + +!!t;
      out.pixels[i] = n ? rgba(
        Math.round((red(x)+red(y)+red(z)+red(t))/n),
        Math.round((green(x)+green(y)+green(z)+green(t))/n),
        Math.round((blue(x)+blue(y)+blue(z)+blue(t))/n),Math.round(255*n/4)) : 0;
    }
    if (out.pixels[i]) visible++;
  }
  out.meta.opaquePixels = visible;
  return out;
}
