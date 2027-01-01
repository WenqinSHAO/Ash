// Adapt Print's existing strokes. No semantic labels or camera-specific masks.
import {alpha,blue,green,red,rgba} from "./color.ts";
import {materialPigment} from "./illustration.ts";
import type {Surfaces} from "./lighting.ts";
import type {ObjectVersion,World} from "./model.ts";
import type {Image} from "./png.ts";

const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const byte=(v:number)=>Math.min(255,Math.max(0,Math.round(v)));
function mix(c:number,d:number,t:number) {
  return rgba(byte(red(c)+(red(d)-red(c))*t),byte(green(c)+(green(d)-green(c))*t),
    byte(blue(c)+(blue(d)-blue(c))*t),alpha(c));
}

// Unlike an interior fold, a silhouette has no visible second face.
// Look for *two* extended, exposed planes meeting at this cell. A step
// along a rounded surface generally has at most one. Test both sides of
// each local axis, so the estimate follows the object through rotation.
export function cornerSupport(obj:ObjectVersion,cell:number) {
  const {w,d,h,voxels}=obj;
  const strides=[1,w,w*d],dims=[w,d,h],xyz=[cell%w,Math.floor(cell/w)%d,Math.floor(cell/(w*d))];
  let first=0,second=0;
  for(let n=0;n<3;n++) {
    let best=0;
    for(let sign=-1;sign<=1;sign+=2) {
      const border=sign<0?xyz[n]===0:xyz[n]===dims[n]-1;
      const step=sign*strides[n];
      if(!border && voxels[cell+step])continue;
      let plane=1;
      for(let t=0;t<3;t++) {
        if(t===n)continue;
        let span=0;
        for(let dir=-1;dir<=1;dir+=2) {
          const limit=Math.min(5,dir<0?xyz[t]:dims[t]-1-xyz[t]);
          for(let k=1;k<=limit;k++) {
            const j=cell+k*strides[t]*dir;
            if(!voxels[j] || (!border && voxels[j+step]))break;
            span++;
          }
        }
        plane*=clamp(span/5);
      }
      best=Math.max(best,plane);
    }
    second=Math.max(second,Math.min(first,best));
    first=Math.max(first,best);
  }
  // A centre ray can land just inside the rim. Retain some structure
  // on a large single plane as well, even if its side is hidden.
  return Math.max(second,first*.5);
}

// Sparse bars can project several pixels wide up close. Count real
// neighbours as well, so zooming in cannot turn a wire into a soft mass.
export function volumeSupport(obj:ObjectVersion,cell:number) {
  const {w,d,h,voxels}=obj,x=cell%w,y=Math.floor(cell/w)%d,z=Math.floor(cell/(w*d));
  let count=0;
  for(let dz=z? -1:0;dz<=(z+1<h?1:0);dz++)
    for(let dy=y? -1:0;dy<=(y+1<d?1:0);dy++)
      for(let dx=x? -1:0;dx<=(x+1<w?1:0);dx++)
        if(voxels[cell+dx+w*(dy+d*dz)])count++;
  return clamp((count-5)/6);
}

export type Stroke={i:number;fill:number;ink:number;weight:number;crease:boolean};
export type ContourMode="pigment"|"weight"|"both";

// Estimate the colour on a sheltered side from the authored pigment and
// sky fill. Retain a little local colour for lamps and reflected light.
// This is an illustration swatch, independent of the visible background.
export function shadowInk(source:number,fill:number,sky:number,sun:number) {
  const pigment=materialPigment(source);
  const energy=Math.min(.91,.18+.66*sky+.13*sun);
  const channel=(p:number,c:number,tint:number)=>byte(energy*(.62*p+.38*c)+tint);
  return rgba(channel(red(pigment),red(fill),0),channel(green(pigment),green(fill),2),
    channel(blue(pigment),blue(fill),7));
}

export function contourPrint(base:Image,strokes:Stroke[],g:Surfaces,world:World,sky:number,mode:ContourMode,orthoPixel?:number):Image {
  const {width:w,pixels}=base;
  if(!g.incident || g.incident.length!==pixels.length)throw Error("Contour study needs face lighting");
  const {instance,cell,incident}=g;
  const out=pixels.slice(),objects=world.instances.map(p=>world.objects[p.objectId]);
  for(const {i,fill,ink,weight,crease} of strokes) {
    // Keep the existing highlight or shaded stroke on a deliberate crease.
    if(crease)continue;
    const id=instance[i],obj=objects[id-1],x=i%w;
    // Count how much foreground backs up this line. Use a relative depth
    // tolerance so crossing rails on the same placement do not form a slab.
    let support=0,separation=1;
    const z=g.depth[i], tolerance=orthoPixel?5*orthoPixel:z*.08;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++) {
      if(x+dx<0 || x+dx>=w)continue;
      const j=i+dy*w+dx;
      if(!instance[j])continue;
      if(instance[j]===id && Math.abs(z-g.depth[j])<tolerance) {
        support++;
      } else if(g.depth[j]>z && Math.abs(dx)+Math.abs(dy)===1) {
        // Neighbouring crowns in shadow still need a separating accent.
        const other=pixels[j];
        const diff=Math.abs(red(fill)-red(other))+Math.abs(green(fill)-green(other))+Math.abs(blue(fill)-blue(other));
        separation=Math.min(separation,.32+.68*clamp(diff/150));
      }
    }
    const soft=clamp((support-10)/5)*separation*volumeSupport(obj,cell[i])*(1-cornerSupport(obj,cell[i]));
    if(!soft)continue;
    const sun=clamp(incident[i]/100);
    const color=mode==="weight"?ink:mix(ink,shadowInk(obj.voxels[cell[i]],fill,sky,sun),soft*(.72+.18*sun));
    const opacity=mode==="pigment"?weight:weight*(1-soft*(.27+.20*sun));
    out[i]=mix(fill,color,opacity);
  }
  return {...base,pixels:out};
}
