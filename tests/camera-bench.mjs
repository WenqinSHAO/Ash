// Read-only comparison of consecutive revisions from a repeatable camera path.
// Usage: node tests/camera-bench.mjs projects/<name> [revision] [eyeX,eyeY,eyeZ,yaw,pitch] [raw|day|lamp]
import { ProjectStore } from "../src/store/project.ts";
import { ViewportRenderer } from "../src/app/viewport.ts";
import { instanceBoundsMetres, probe } from "../src/core/spatial.ts";
import { unionAABB } from "../src/core/model.ts";

const [, , root, number, pose, mode] = process.argv;
if (mode && !["raw","day","lamp"].includes(mode)) throw Error("Choose raw, day or lamp.");
const day = {sky:.78,sun:.52,azimuth:310,elevation:40,haze:.24,shadows:true};
const lighting = mode === "day" ? day : mode === "lamp" ? {...day,sky:.53,haze:0,
  lamp:{instanceId:"kitchen-pendant-black#1",partId:"pendant:bulb",on:true,power:1.6}} : undefined;
const store = ProjectStore.readOnly(root);
const revision = Number(number || store.info().currentRevision);
if (revision < 2) throw Error("Choose revision 2 or later for comparison.");
const after = store.loadWorldAtRevision(revision);
const before = store.loadWorldAtRevision(revision-1);
const bounds = unionAABB(after.instances.map(i => instanceBoundsMetres(after.objects[i.objectId],i,after)));
if (!bounds || !after.metersPerUnit) throw Error("Choose a populated metric world.");
const center = bounds.min.map((n,i) => (n+bounds.max[i])/2);
const height = Math.min(140,Math.max(...bounds.max.map((n,i) => n-bounds.min[i]))*0.4);
const camera = pose ? pose.split(",").map(Number) : [center[0],center[1]+height,center[2]+height,0,-45];
if (camera.length !== 5 || !camera.every(Number.isFinite)) throw Error("Use eyeX,eyeY,eyeZ,yaw,pitch in metres and degrees.");
const mpu = after.metersPerUnit;
const eye = camera.slice(0,3);
const worker = new ViewportRenderer();
console.log({mode,revision,models:Object.keys(after.objects).length,placements:after.instances.length,camera});
try {
  const passes = [["moving",200,150],["settled",480,360]];
  if (!mode) passes.push(["diff",480,360]);
  for (const [label,w,h] of passes) {
    const samples = [];
    let visible = 0;
    for (let i=-2; i<20; i++) {
      const t = performance.now();
      const image = await worker.render("after",after,{lighting, size:[w,h], perspective:{
        eye:eye.map(n => n/mpu), yaw:camera[3]+(i-10)*1.5, pitch:camera[4], fov:70, near:0.03/mpu, far:300/mpu,
      }},label === "diff" ? before : undefined);
      if (mode === "lamp" && !image.meta.lampActive) throw Error("Missing kitchen pendant fixture");
      probe(after, eye, [1,0,0], 0.000001);
      if (i>=0) {
        samples.push(performance.now()-t);
        if (image.meta.opaquePixels) visible++;
      }
    }
    samples.sort((a,b)=>a-b);
    console.log({label,visible,frames:samples.length,medianMs:+((samples[9]+samples[10])/2).toFixed(1),p95Ms:+samples[18].toFixed(1)});
  }
} finally { await worker.close(); }
