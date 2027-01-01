// Display-only experiment. Shared pigment ramps with additional
// passes for depth cues and the local surfaces hit by the centre rays.
import {alpha,blue,green,parseColor,red,rgba} from "./color.ts";
import {worldToLocalVector,type ObjectVersion,type World} from "./model.ts";
import {makeImage,type Image} from "./png.ts";
import type {RenderResult} from "./render.ts";
import type {Surfaces} from "./lighting.ts";
import {partContainsVoxel,partVolume} from "./semantic.ts";

const ramp=(s:string)=>s.split(" ").map(hex=>parseColor("#"+hex));
const stone=ramp("191932 262441 373251 484563 645e75 80737b a08c87 bfa591 dfc197 f9dca8 ffeabc fff6d9");
const honey=ramp("191932 33223c 4d3247 664255 855861 a46d66 c1876f dfa171 f1ba76 ffda8a ffea9e fff6d9");
const rust=ramp("191932 30203a 4b2c45 6c3848 8f4746 b65b42 d87845 eb9554 feb760 ffce7a ffe399 fff6d9");
const leaf=ramp("141b30 192c3b 203e43 2d544d 406c54 5e8757 88a864 afc774 cdda81 e7e895 f8eeac fff6d9");
const glass=ramp("141b30 1b2840 243b50 315164 436c7b 568992 73a5a9 91bfba b4daca d1efdb e5f6df fff6d9");
const slate=ramp("11162e 1b2445 28355a 3a4b70 53638b 6c80a2 899cbb a7b6cd c4cfe0 dadee7 eae8e6 fff6d9");
const sky=ramp("11162e 1b2445 28355a 364c7f 4265a7 467eb9 609aca 80b7da a1d4e5 c9e8ed edf1ea fff6d9");
const plum=ramp("191932 262441 373251 514363 715779 90728a b08d9c cda6a5 ecc5ac f8dba6 ffeabc fff6d9");
// Mix two intermediate sets of inks for distance. Jumping straight to
// slate split a continuous sunlit facade into two unrelated colours.
const ramps=[stone,honey,rust,leaf,glass,slate,sky,plum];
const distanceInks=new Map(ramps.map(colors=>[colors,[colors,...[.33,.67].map(t=>colors.map((c,i)=>{
  const mix=(channel:(c:number)=>number)=>Math.round(channel(c)*(1-t)+channel(slate[i])*t);
  return rgba(mix(red),mix(green),mix(blue));
})),slate]]));
export const pigments=[...new Set([...distanceInks.values()].flat(2))];

function pigment(r:number,g:number,b:number) {
  if(g>r+10 && g>b+12)return leaf;
  if(g>r+11 && b<g+11)return glass;
  if(b>r+32 && b>g+15 && b>110)return sky;
  if(b>r+3)return slate;
  if(r>b+65 && r>g+32)return rust;
  if(r>b+42 || (r>g+24 && r>b+15))return honey;
  return b>=g && r>g+2?plum:stone;
}
const lightness=(c:number)=>red(c)*.27+green(c)*.59+blue(c)*.14;
function paint(c:number,value:number,haze=0) {
  if(!alpha(c))return 0;
  const colors=pigment(red(c),green(c),blue(c));
  const index=Math.max(0,Math.min(11,Math.floor((value+9)/23)));
  const band=haze ? distanceInks.get(colors)![Math.round(haze*3)] : colors;
  return (band[index]&0xffffff | c&0xff000000)>>>0;
}
export function poster(image:Image):Image {
  const out=makeImage(image.width,image.height);
  for(let i=0;i<image.pixels.length;i++) {
    const c=image.pixels[i];
    out.pixels[i]=paint(c,lightness(c));
  }
  return out;
}

// Local coordinates are stable under both instance and camera motion.
// A sparse broken stroke spans two adjacent voxels on a horizontal run.
export function fleck(x:number,y:number,z:number) {
  let n=Math.imul(x>>1,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791);
  n=Math.imul(n^(n>>>16),0x45d9f3b);
  const k=(n^(n>>>16))&63;
  return k<2?1:k<3?-1:0;
}

// Four neighbours in the layer just outside the face. A recess darkens
// where a ledge overhangs it. Never peek across the edge of a model.
export function recess(obj:ObjectVersion,x:number,y:number,z:number,face:number) {
  const axis=Math.abs(face),s=Math.sign(face);
  if(axis===1)x+=s;
  if(axis===2)y+=s;
  if(axis===3)z+=s;
  const {w,d,h,voxels}=obj;
  if(x<0 || y<0 || z<0 || x>=w || y>=d || z>=h)return 0;
  const i=x+w*(y+d*z);
  let count=0;
  if(axis!==1) {
    if(x && voxels[i-1])count++;
    if(x+1<w && voxels[i+1])count++;
  }
  if(axis!==2) {
    if(y && voxels[i-w])count++;
    if(y+1<d && voxels[i+w])count++;
  }
  if(axis!==3) {
    if(z && voxels[i-w*d])count++;
    if(z+1<h && voxels[i+w*d])count++;
  }
  return count;
}

type Surface={part:number; fleck:number; recess:number};
function materialLookup(world:World) {
  // A placement may occur many times. Only classify the faces actually seen.
  const materials=new Map<string,(cell:number,face:number)=>Surface>();
  return world.instances.map(({objectId,yaw})=>{
    const obj=world.objects[objectId];
    if(!materials.has(objectId)) {
      const parts=[...obj.parts??[]].sort((a,b)=>partVolume(a)-partVolume(b));
      const cache=new Map<number,Surface>();
      materials.set(objectId,(cell,face)=>{
        const key=cell*7+face;
        const cached=cache.get(key);
        if(cached)return cached;
        const x=cell%obj.w,y=Math.floor(cell/obj.w)%obj.d,z=Math.floor(cell/(obj.w*obj.d));
        const part=parts.findIndex(p=>partContainsVoxel(p,[x,y,z]))+1;
        const surface={part,fleck:fleck(x,y,z),recess:recess(obj,x,y,z,face)};
        cache.set(key,surface);
        return surface;
      });
    }
    const get=materials.get(objectId)!;
    const [xx,xy]=worldToLocalVector(1,0,yaw),[yx,yy]=worldToLocalVector(0,1,yaw);
    const fx=xx+2*xy,fy=yx+2*yy;
    const faces=[-3,-fy,-fx,0,fx,fy,3];
    return (cell:number,face:number)=>get(cell,faces[3+face]);
  });
}

const clamp=(x:number)=>Math.min(1,Math.max(0,x));
export function illustrate(image:RenderResult,g:Surfaces,world:World,style:"contours"|"voxel"="voxel"):Image {
  const {width:w,height:h,pixels,meta}=image;
  if(g.instance.length!==pixels.length)throw Error("Surface buffer size must match image");
  const out=makeImage(w,h);
  const sizesByInstance=world.instances.map(i=>world.metersPerUnit===undefined?1:1/world.objects[i.objectId].density);
  const models=style==="voxel"?materialLookup(world):undefined;
  const cam=meta.perspective;
  const focal=cam?h/(2*Math.tan(cam.fov*Math.PI/360)):0;
  const ortho=meta.scale/(world.metersPerUnit??1);
  const parts=new Uint32Array(pixels.length);
  const sizes=new Float32Array(pixels.length);
  const marks=new Int8Array(pixels.length);
  const corners=new Uint8Array(pixels.length);
  const tone=new Float32Array(pixels.length);
  for(let i=0;i<pixels.length;i++) {
    tone[i]=lightness(pixels[i]);
    const id=g.instance[i];
    if(!id)continue;
    sizes[i]=sizesByInstance[id-1]*(cam?focal/Math.max(.001,g.depth[i]):ortho);
    if(!models || sizes[i]<.7)continue;
    const surface=models[id-1](g.cell[i],g.face[i]);
    corners[i]=surface.recess;
    parts[i]=surface.part;
    marks[i]=surface.fleck;
  }
  for(let i=0;i<pixels.length;i++) {
    const c=pixels[i],id=g.instance[i];
    if(!id) {out.pixels[i]=paint(c,tone[i]);continue}
    const size=sizes[i],z=g.depth[i];
    const footprint=cam?z/focal:1/ortho;
    const detail=clamp((size-.4)/1.8);
    let sum=0,count=0,ink=0,rim=0;
    const gap=Math.max(footprint*2.8,sizesByInstance[id-1]*.8);
    for(let k=0;k<4;k++) {
      if((k===0 && !(i%w)) || (k===1 && i%w===w-1))continue;
      const j=i+(k===0?-1:k===1?1:k===2?-w:w);
      if(j<0 || j>=pixels.length)continue;
      const other=g.instance[j];
      if(!other) {ink=Math.max(ink,38);continue}
      const dz=g.depth[j]-z;
      const same=id===other;
      if(same && Math.abs(dz)<gap) {sum+=tone[j];count++}
      // Only ink the nearer side of a depth break. Part boundaries
      // need contrast. Coplanar tile joints alone don't deserve a stroke.
      if(dz>gap && (!same || dz>gap*2))ink=Math.max(ink,same?13:36);
      else if(same && parts[i]!==parts[j] && tone[j]-tone[i]>12) ink=Math.max(ink,20);
      else if(g.face[i]===3 && g.face[j]!==3 && tone[i]>tone[j]+12)rim=20;
    }
    let value=tone[i];
    if(count && size<1.6)value+=(sum/count-value)*.56*(1-detail);
    const haze=cam?clamp((z-45)/210):0;
    value+=(174-value)*haze*.68;
    value-=Math.min(28,corners[i]*11)*detail;
    value+=marks[i]*15*clamp((size-.9)/1.6)*clamp((12-size)/6);
    value+=(ink?-ink:rim)*(.38+.62*detail)*(1-.8*haze);
    out.pixels[i]=paint(c,value,haze);
  }
  return out;
}
