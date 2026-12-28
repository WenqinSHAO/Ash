import { CAMERA_PRESETS, cameraBasis } from "../core/camera.ts";
import { rendererForSnapshot } from "../core/render.ts";
import type { AABB, World } from "../core/model.ts";

type Angle={yaw:number;elevation:number};

// Score a few small unlit before/after pairs once at submission. A tight
// bounding box alone can't tell a visible facade from the wall behind it.
export function reviewCamera(before:World,after:World,bounds:AABB,inspected:Angle[]) {
  const size:[number,number]=[64,48];
  const m=after.metersPerUnit ?? 1;
  const target=bounds.min.map((v,i)=>(v+bounds.max[i])/(2*m)) as [number,number,number];
  const spans=bounds.min.map((v,i)=>(bounds.max[i]-v)/m);
  const a=before.instances.length ? rendererForSnapshot(before) : undefined;
  const b=after.instances.length ? rendererForSnapshot(after) : undefined;
  const angles=[...inspected.slice(-3).reverse(),CAMERA_PRESETS.iso,...[0,90,180,270].map(yaw=>({yaw,elevation:16})),CAMERA_PRESETS.top];
  let best=0,choice:Angle|undefined;
  const seen=new Set<string>();
  for(const angle of angles) {
    const key=angle.yaw+"/"+angle.elevation;
    if(seen.has(key))continue;
    seen.add(key);
    const {right,up}=cameraBasis(angle.yaw,angle.elevation);
    const extent=(axis:number[])=>Math.max(.1/m,axis.reduce((s,n,i)=>s+Math.abs(n)*spans[i],0));
    const scale=.78*Math.min(size[0]/extent(right),size[1]/extent(up));
    const options={size,camera:{...angle,target,scale}};
    const old=a?.(options).pixels,next=b?.(options).pixels;
    let score=0;
    for(let i=0;i<size[0]*size[1];i++)if((old?.[i]??0)!==(next?.[i]??0))score++;
    // Favour a camera actually inspected when visibility is comparable.
    if(inspected.includes(angle))score*=1.15;
    if(score>best){best=score;choice=angle}
  }
  // Metadata-only steps can finish with an inspected verification view.
  return choice ?? inspected.at(-1);
}
