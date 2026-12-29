// Estimate one centred rectilinear focal scale at a fixed camera pose.
// The reference uses independent 0..1000 image axes. Fit and score in
// units of image height so horizontal and vertical errors have equal weight.
import {equivalentLens,perspectiveBasis,resolvePerspectiveCamera,type PerspectiveCameraSpec,type Vec3} from "./camera.ts";
import type {World} from "./model.ts";
import {probe} from "./spatial.ts";

export function fitLens(world:World,camera:PerspectiveCameraSpec,size:unknown,anchors:unknown) {
  const {eye,yaw,pitch,fov}=resolvePerspectiveCamera(camera);
  if(!Array.isArray(size) || size.length!==2 || !size.every(v=>Number.isSafeInteger(v) && v>0))
    throw Error("Provide the displayed photo [width,height].");
  if(!Array.isArray(anchors) || anchors.length<2 || anchors.length>16)
    throw Error("Use 2–16 photo landmarks. Reserve an independent check where possible.");
  const aspect=size[0]/size[1];
  const basis=perspectiveBasis(yaw,pitch);
  const round=(v:number)=>Number(v.toFixed(3));
  const rows=anchors.map((a,i)=>{
    if(!Array.isArray(a?.at) || a.at.length!==2 || !a.at.every((v:number)=>Number.isFinite(v) && v>=0 && v<=1000) ||
       !Array.isArray(a.worldMetres) || a.worldMetres.length!==3 || !a.worldMetres.every(Number.isFinite) ||
       (a.check!==undefined && typeof a.check!=="boolean"))
      throw Error("Use at:[x,y] in 0–1000 and worldMetres:[x,y,z] for each landmark.");
    const d=eye.map((v,k)=>a.worldMetres[k]-v) as Vec3;
    const dot=(b:Vec3)=>d[0]*b[0]+d[1]*b[1]+d[2]*b[2];
    const z=dot(basis.forward);
    if(!(z>.001))throw Error("Landmark "+(i+1)+" is behind or too close to the camera. Check the viewpoint.");
    const distance=Math.hypot(...d);
    const hit=probe(world,eye,d,distance);
    const first=hit.hit && hit.distance<distance-.001 ?
      {id:hit.instanceId,beforePointM:round(distance-hit.distance)} : undefined;
    return {x:dot(basis.right)/z,y:-dot(basis.up)/z,u:(a.at[0]-500)*aspect,v:a.at[1]-500,
      check:a.check===true,first};
  });
  const fit=rows.filter(r=>!r.check);
  if(fit.length<2 || !fit.some(r=>Math.hypot(r.x-fit[0].x,r.y-fit[0].y)>.01))
    throw Error("Use at least two separated fitting landmarks. Hold out a third with check:true.");
  const f=fit.reduce((s,r)=>s+r.x*r.u+r.y*r.v,0)/fit.reduce((s,r)=>s+r.x*r.x+r.y*r.y,0);
  const vertical=360/Math.PI*Math.atan(500/f);
  if(!(vertical>=10 && vertical<=150))throw Error("No supported lens fit. Check pose, aspect ratio and landmark identities.");
  const before=500/Math.tan(fov*Math.PI/360);
  const points=rows.map(({x,y,u,v,check,first})=>({
    check,first,projected:[round(500+x*f/aspect),round(500+y*f)],
    before:round(Math.hypot(x*before-u,y*before-v)),after:round(Math.hypot(x*f-u,y*f-v))
  }));
  const held=points.filter(p=>p.check);
  return {verticalFov:round(vertical),focalMm:round(equivalentLens(vertical,aspect)),previousFov:fov,points,
    maxCheckError:held.length?Math.max(...held.map(p=>p.after)):null,
    units:"Errors per 1000 image height. first = geometry before target. Inspect occlusion, hidden points and independent checks. Centred lens only, crop and distortion unknown."};
}
