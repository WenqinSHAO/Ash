// Display-only approximation of diffuse indoor bounce. A room is the union
// of its annotated boxes, never the outer bounding box of an L-shaped space.
import type { Vec3 } from "./camera.ts";
import { blue, green, red, rgba } from "./color.ts";
import type { Lighting, RenderItem, Source } from "./lighting.ts";
import { localToWorldOffset, type AABB } from "./model.ts";
import type { PartBox } from "./semantic.ts";

interface Room {
  boxes: AABB[];
  tint: Vec3;
  volume: number;
}

function worldBox({object,origin,scale,yaw}:RenderItem, [x,y,z,X,Y,Z]:PartBox): AABB {
  const a = localToWorldOffset(x,y,object.w,object.d,yaw);
  const b = localToWorldOffset(X+1,Y+1,object.w,object.d,yaw);
  return {
    min:[origin[0]+Math.min(a[0],b[0])*scale,origin[1]+Math.min(a[1],b[1])*scale,origin[2]+z*scale],
    max:[origin[0]+Math.max(a[0],b[0])*scale,origin[1]+Math.max(a[1],b[1])*scale,origin[2]+(Z+1)*scale],
  };
}

// Sample 3 × 3 patches on each wall of the shell. Probe just inside and
// outside the annotation because a box can include or exclude the wall.
function reflectance(item: RenderItem, boxes: PartBox[]): Vec3 {
  const {w,d,h,voxels} = item.object;
  let r=0, g=0, b=0, n=0;
  for (const q of boxes) {
    for (const axis of [0,1]) for (const edge of [-1,1]) {
      const along = 1-axis;
      const at = (k:number,t:number) => q[k]+Math.floor(t*(q[k+3]+1-q[k])/6);
      for (const i of [1,3,5]) for (const j of [1,3,5]) {
        const u = at(along,i), z = at(2,j);
        const border = q[edge<0 ? axis : axis+3];
        for (const delta of [0,1,2,-1]) {
          const v = border+delta*edge;
          const x = axis===0 ? v : u, y = axis===0 ? u : v;
          if (x<0 || x>=w || y<0 || y>=d || z>=h) continue;
          const c = voxels[x+w*(y+d*z)];
          if (!c) continue;
          r+=red(c); g+=green(c); b+=blue(c); n++;
          break;
        }
      }
    }
  }
  if (!n) return [.85,.85,.85];
  const mean = (r+g+b)/(3*n);
  return [r,g,b].map(v=>.12+(.65*mean+.35*v/n)/270) as Vec3;
}

export function findRooms(items:RenderItem[], metres:number) {
  const rooms: Room[] = [];
  for (const item of items) {
    if (!item.id) continue;
    for (const part of item.object.parts ?? []) {
      if (part.kind!=="room") continue;
      const boxes = part.boxes.map(q=>worldBox(item,q));
      // Small furniture interiors can also be labelled "room".
      const volume = boxes.reduce((v,{min,max})=>v+
        (max[0]-min[0])*(max[1]-min[1])*(max[2]-min[2])*metres**3,0);
      if (volume<1) continue;
      rooms.push({boxes,volume,tint:reflectance(item,part.boxes)});
    }
  }
  return rooms.sort((a,b)=>a.volume-b.volume);
}

function contains({min,max}:AABB,[x,y,z]:Vec3) {
  return x>=min[0] && x<max[0] && y>=min[1] && y<max[1] && z>=min[2] && z<max[2];
}

export function roomLighting(rooms:Room[], sources:Source[], light:Lighting, metres:number,
    transmission:(source:Source)=>number) {
  const regions = rooms.map(room=>({...room,lamps:[] as Source[]}));
  const locate = (p:Vec3)=>regions.find(r=>r.boxes.some(b=>contains(b,p)));
  const gain = light.bounce ?? 0;
  if (gain) for (const lamp of sources) {
    const room = locate(lamp.center);
    if (!room) continue;
    const power = lamp.power*transmission(lamp);
    if (power) room.lamps.push({...lamp,power});
  }
  function energy(p:Vec3, lamps:Source[]) {
    let fill=0;
    for (const {center,power} of lamps) {
      const d2 = ((center[0]-p[0])**2+(center[1]-p[1])**2+(center[2]-p[2])**2)*metres**2;
      fill += .24*power/(1+d2/14);
    }
    return Math.min(.60,Math.min(.48,fill)*gain);
  }
  function bounce(p:Vec3): Vec3 | undefined {
    const room = locate(p);
    if (!room?.lamps.length) return;
    const value = energy(p,room.lamps);
    const [r,g,b] = room.tint;
    return [value*r,value*g*.86,value*b*.64];
  }
  // Fill missing background only. A roof, beam or any other authored voxel
  // always wins. The implied ceiling has no picks, shadows or collision.
  function ceiling(eye:Vec3,near:number,far:number) {
    if (!light.ceilings) return;
    const room = locate(eye);
    if (!room) return;
    const top = Math.max(...room.boxes.map(b=>b.max[2]));
    const ambient = .7*light.sky;
    return ([x,y,z]:Vec3) => {
      if (z<=0) return 0;
      const t = (top-eye[2])/z;
      if (t<near || t>far) return 0;
      const p: Vec3 = [eye[0]+t*x,eye[1]+t*y,top];
      if (!room.boxes.some(({min,max})=>max[2]===top && p[0]>=min[0] && p[0]<=max[0] &&
          p[1]>=min[1] && p[1]<=max[1])) return 0;
      const fill = energy(p,room.lamps);
      const byte = (v:number)=>Math.min(255,Math.round(v*240));
      return rgba(byte(ambient+fill),byte(ambient+fill*.86),byte(ambient*1.08+fill*.64));
    };
  }
  return {bounce:gain && sources.length ? bounce : undefined,ceiling};
}
