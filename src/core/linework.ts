// Display-only linework. Stroke ownership is on the visible foreground
// surface. Never expand into the sky or paint through another placement.
import {cameraBasis,perspectiveBasis} from "./camera.ts";
import {alpha,blue,green,red,rgba} from "./color.ts";
import type {Surfaces} from "./lighting.ts";
import type {World} from "./model.ts";
import type {RenderMeta} from "./render.ts";
import {makeImage,type Image} from "./png.ts";

const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const byte=(n:number)=>Math.round(Math.max(0,Math.min(255,n)));
const brightness=(c:number)=>red(c)*.27+green(c)*.59+blue(c)*.14;
function blend(c:number,p:number,f:number) {
  return rgba(byte(red(c)+(red(p)-red(c))*f),byte(green(c)+(green(p)-green(c))*f),
    byte(blue(c)+(blue(p)-blue(c))*f),alpha(c));
}
function ink(c:number) {
  // Indigo for cool surfaces, aubergine for warm ones, deep pine for foliage.
  const r=red(c),b=blue(c),g=green(c);
  if(brightness(c)<75)return rgba(8,9,29);
  if(g>r+6 && g>b-6)return rgba(14,39,49);
  return r>b+8?rgba(48,22,51):rgba(16,16,42);
}

// Estimate contact shade from nearby visible surfaces. Recover the coordinate
// perpendicular to each receiving plane in metres relative to the camera.
// An occluder must be above the plane AND close in 3D. A shadow cast onto
// the floor from an unrelated distant silhouette would look like a halo.
export function contactShade(g:Surfaces,meta:RenderMeta,metresPerUnit=1) {
  const [w,h]=meta.size,cam=meta.perspective;
  const {forward,right,up}=cam?perspectiveBasis(cam.yaw,cam.pitch):cameraBasis(meta.yaw,meta.elevation);
  const focal=cam?h/(2*Math.tan(cam.fov*Math.PI/360)):0;
  const {depth,instance,face}=g;
  const pos=[new Float32Array(w*h),new Float32Array(w*h),new Float32Array(w*h)];
  const shade=new Float32Array(w*h);
  for(let i=0;i<w*h;i++) {
    if(!instance[i])continue;
    // Orthographic depths start at the front plane of the scene bounds.
    // Rays are parallel and the screen footprint is constant across the view.
    if(!cam) {
      const dx=(i%w+.5-w/2)*metresPerUnit/meta.scale,dy=(h/2-Math.floor(i/w)-.5)*metresPerUnit/meta.scale;
      for(let k=0;k<3;k++)pos[k][i]=depth[i]*forward[k]+right[k]*dx+up[k]*dy;
      continue;
    }
    const dx=(i%w+.5-w/2)/focal,dy=(h/2-Math.floor(i/w)-.5)/focal;
    const d=depth[i]/Math.sqrt(1+dx*dx+dy*dy);
    for(let k=0;k<3;k++)pos[k][i]=d*(forward[k]+right[k]*dx+up[k]*dy);
  }
  for(let i=0;i<w*h;i++) {
    if(!instance[i])continue;
    const p=pos[Math.abs(face[i])-1],s=Math.sign(face[i]);
    const pixel=cam?depth[i]/focal:metresPerUnit/meta.scale,x=i%w;
    const reach=Math.min(.38,Math.max(.09,10*pixel));
    if(pixel>reach)continue;
    let sum=0;
    for(let step=1;step<=8;step*=2) {
      for(let dir=0;dir<4;dir++) {
        if((dir===0 && x<step) || (dir===1 && x+step>=w))continue;
        const j=i+step*(dir===0?-1:dir===1?1:dir===2?-w:w);
        if(!instance[j] || instance[i]===instance[j])continue;
        const above=(p[j]-p[i])*s;
        if(above<=pixel*.12)continue;
        const dz=depth[j]-depth[i],dist=Math.sqrt(dz*dz+(step*pixel)**2);
        if(dist<reach)sum+=clamp(above/dist)*(1-dist/reach);
      }
    }
    shade[i]=clamp(sum*.34);
  }
  return shade;
}

// Compress midtones on broad planes. Keep gradients in lamplight continuous
// and use the colour of the underlying material to carry the shadow.
function print(c:number,exposure:number,contact:number,day:number) {
  const y=brightness(c),lit=clamp(exposure/110)*clamp((y-52)/88);
  const band=(Math.round(y/47)*47-y)*.4*day;
  const mid=4*y/255*(1-y/255);
  const lift=band+(y-130)*.07;
  const color=rgba(byte(red(c)+lift+mid*(lit*29+2)),byte(green(c)+lift+mid*(lit*19-3)),
    byte(blue(c)+lift+mid*(9-lit*32)),alpha(c));
  return blend(color,rgba(35,21,59),contact*.68);
}

// Optional separation of the print and its strokes for recolouring studies.
// Each index is recorded once, after the competing lines have been resolved.
export type StrokeRecorder=(i:number,fill:number,ink:number,weight:number,crease:boolean)=>void;
export type LineStyle="silhouette"|"hierarchy"|"print";
export function linework(base:Image,meta:RenderMeta,g:Surfaces,world:World,creases:Float32Array,
    style:LineStyle,day:boolean|number,plate?:Image,record?:StrokeRecorder):Image {
  const {width:w,height:h,pixels}=base;
  const cam=meta.perspective;
  if(!g.incident || g.incident.length!==pixels.length || creases.length!==pixels.length ||
      meta.size[0]!==w || meta.size[1]!==h || (plate && (plate.width!==w || plate.height!==h)))throw Error("Expected matching frame, light and creases");
  const out=makeImage(w,h),stroke=new Float32Array(pixels.length);
  const {instance,depth,incident}=g,focal=cam?h/(2*Math.tan(cam.fov*Math.PI/360)):0;
  const orthoPixel=cam?0:(world.metersPerUnit??1)/meta.scale;
  const bold=style==="silhouette";
  const contact=style==="print"?contactShade(g,meta,world.metersPerUnit):undefined;
  const materials=world.instances.map(i=>world.objects[i.objectId].voxels);
  const paper=rgba(255,244,218);
  plate?.pixels.fill(paper);
  for(let i=0;i<pixels.length;i++) {
    const id=instance[i];
    if(!id)continue;
    const z=depth[i],footprint=cam?z/focal:orthoPixel,x=i%w;
    let weight=0;
    for(let k=0;k<4;k++) {
      if((!k && !x) || (k===1 && x===w-1))continue;
      const j=i+(k===0?-1:k===1?1:k===2?-w:w);
      if(j<0 || j>=pixels.length)continue;
      if(!instance[j]){weight=1;break}
      const separate=instance[j]!==id;
      const gap=(depth[j]-z)/Math.max(.0001,footprint);
      // A joint in a flat facade or two abutting tiles needs no line.
      if(!bold && separate && g.face[j]===3 && Math.abs(g.face[i])!==3 && Math.abs(gap)<3) {
        // The upright side owns the contact line at the base, even where
        // the floor ray and the wall ray are nearly the same length.
        weight=Math.max(weight,.47);
      } else if(separate && gap>1.5) {
        weight=Math.max(weight,bold?1:.48+.50*clamp((gap-1.5)/12));
      } else if(!bold && !separate && gap>5 && g.face[i]!==g.face[j]) {
        weight=Math.max(weight,.48*clamp((gap-5)/10));
      }
    }
    // Distant masses converge to the horizon colour. Avoid outlining every
    // rooftop or losing the rail to a bright stroke when the sun moves.
    stroke[i]=cam?weight*(1-clamp((z-38)/150)*.94):weight;
  }
  for(let i=0;i<pixels.length;i++) {
    const id=instance[i];
    if(!id){out.pixels[i]=pixels[i];continue}
    const distance=cam?depth[i]:0;
    let c=pixels[i];
    if(contact) {
      // Gather light on short steps before reducing the number of tones.
      // Never cross an inked turn, another object or a change of pigment.
      const material=materials[id-1],source=material[g.cell[i]];
      let r=0,b=0,greenSum=0,light=0,count=0,turns=0;
      const x=i%w;
      const n=g.face[i];
      const flat=g.face[i-1]===n && g.face[i+1]===n && g.face[i+w]===n && g.face[i-w]===n &&
        g.face[i-2]===n && g.face[i+2]===n && g.face[i+2*w]===n && g.face[i-2*w]===n;
      if(!flat && creases[i]<.46 && stroke[i]<.4)for(let dy=-2;dy<=2;dy++) {
        for(let dx=-2;dx<=2;dx++) {
          const j=i+dy*w+dx;
          if(x+dx<0 || x+dx>=w || instance[j]!==id || source!==material[g.cell[j]] ||
              creases[j]>.46 || Math.abs(depth[i]-depth[j])>(cam?5*depth[i]/focal:5*orthoPixel))continue;
          if(g.face[j]!==g.face[i])turns++;
          count++;
          r+=red(pixels[j]);greenSum+=green(pixels[j]);b+=blue(pixels[j]);
          light+=incident[j];
        }
      }
      const mix=turns?clamp(count/10)*.83:0;
      if(mix)c=blend(c,rgba(byte(r/count),byte(greenSum/count),byte(b/count)),mix);
      const direct=mix?incident[i]*(1-mix)+light/count*mix:incident[i];
      const haze=clamp((distance-42)/128);
      c=blend(print(c,direct,contact[i],Number(day)),c,haze);
    }
    let weight=stroke[i];
    const x=i%w,glint=clamp(incident[i]/100);
    // Lay a second, lighter stroke just inside the contour. Taper it on
    // the sunlit side. A one-pixel railing still owns only its centre.
    if(!weight) {
      let inner=0;
      for(let k=0;k<4;k++) {
        if((!k && !x) || (k===1 && x===w-1))continue;
        const j=i+(k===0?-1:k===1?1:k===2?-w:w);
        if(instance[j]===id && Math.abs(depth[i]-depth[j])<(cam?depth[i]*3/focal:3*orthoPixel))
          inner=Math.max(inner,stroke[j]);
      }
      weight=inner*(bold ? .68 : .36-.30*glint)*clamp((60-distance)/40);
    }
    let colour=ink(c),fold=false;
    if(!bold) {
      weight*=.98-.19*glint;
      const crease=creases[i]*clamp((95-distance)/65)*.59;
      if(crease>weight) {
        fold=true;
        weight=crease;
        colour=blend(colour,rgba(255,222,152),glint);
      }
    }
    if(weight && record)record(i,c,colour,weight,fold);
    out.pixels[i]=blend(c,colour,weight);
    if(plate)plate.pixels[i]=blend(paper,ink(pixels[i]),weight);
  }
  return out;
}
