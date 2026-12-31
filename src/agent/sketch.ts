import { rgba, parseColor } from "../core/color.ts";
import { encodePng, makeImage, readPlanPixels } from "../core/png.ts";

type Point = [number, number];
export interface Sketch {
  strokes: Point[][];
  sceneKey: string;
  view: "accepted" | "proposal";
  path: string;
  // Coordinates describe this saved frame, independent of the current view.
  sourceCamera?:import("./selection.ts").SelectionCameraMetres;
  sourceSnapshot?:string;
  proposalId?:string;
  reviewChangeIds?:string[];
}

// The client supplies only the clean viewport, without overlays. Burn the validated
// coordinates into that frame so the model and chat see the same saved drawing.
export function prepareSketch(input: unknown, camera: {width:number; height:number}, sceneKey: string,
  view: Sketch["view"]): Omit<Sketch,"path"> & {png:Buffer} {
  const {strokes, frame} = (input ?? {}) as {strokes?: unknown; frame?:unknown};
  if (!Array.isArray(strokes) || !strokes.length || strokes.length > 4 ||
      !strokes.every(line => Array.isArray(line) && line.length >= 2 && line.length <= 48 &&
        line.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && n >= 0 && n <= 1000)))) {
    throw Error("Sketch needs 1–4 strokes with 2–48 points each in the 0–1000 frame.");
  }
  if (typeof frame !== "string" || frame.length > 420000) throw Error("Invalid sketch frame.");
  const bytes = Buffer.from(frame,"base64");
  const scale = Math.min(1, Math.sqrt(76800 / (camera.width * camera.height)));
  const w = Math.max(1,Math.floor(camera.width * scale)), h = Math.max(1,Math.floor(camera.height * scale));
  if (bytes.length < 33 || bytes.readUInt32BE(16) !== w || bytes.readUInt32BE(20) !== h)
    throw Error("Sketch dimensions do not match this view.");
  const {data} = readPlanPixels(bytes);
  const image = makeImage(w,h,0);
  for (let i=0; i<data.length; i+=4) image.pixels[i/4] = rgba(data[i],data[i+1],data[i+2]);
  for (const radius of [2,1]) {
    const color = parseColor(radius === 2 ? "#20190f" : "#ff962e");
    for (const line of strokes as Point[][]) {
      for (let i=1; i<line.length; i++) {
        const [x,y] = line[i-1], dx = line[i][0]-x, dy = line[i][1]-y;
        const steps = Math.max(1,Math.ceil(Math.hypot(dx*w,dy*h)/1000));
        for (let j=0; j<=steps; j++) {
          const u = Math.round((x+dx*j/steps)*(w-1)/1000), v = Math.round((y+dy*j/steps)*(h-1)/1000);
          for (let b=-radius; b<=radius; b++) for (let a=-radius; a<=radius; a++) {
            if (a*a+b*b<=radius*radius && u+a>=0 && u+a<w && v+b>=0 && v+b<h)
              image.pixels[(v+b)*w+u+a] = color;
          }
        }
      }
    }
  }
  return {strokes,sceneKey,view,png:encodePng(image)};
}
