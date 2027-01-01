export function studyCamera(shot,index,unit,frames) {
  const {eye,target,fov,travel}=shot;
  const [x,y,z]=target.map((v,k)=>v-eye[k]);
  const span=Math.hypot(x,y);
  const u=(index/(frames-1)-.5)*travel/span;
  // Parallel track, fixed lens and orientation. Target sets heading at midpoint.
  return {eye:[eye[0]-u*y,eye[1]+u*x,eye[2]].map(n=>n/unit),
    yaw:Math.atan2(-x,-y)*180/Math.PI,pitch:Math.atan2(z,span)*180/Math.PI,
    fov,near:.03/unit,far:500/unit};
}
