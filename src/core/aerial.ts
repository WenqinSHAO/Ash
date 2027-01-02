// Illustrate distant planes without baking atmospheric colour into the ink.
import {alpha,blue,green,red,rgba} from "./color.ts";
import {makeImage,type Image} from "./png.ts";
import {atmosphere,compositeSky} from "./sky.ts";
import type {RenderMeta} from "./render.ts";
import type {Lighting,Surfaces} from "./lighting.ts";

const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const byte=(n:number)=>Math.round(Math.max(0,Math.min(255,n)));
function smooth(t:number) {
  t=clamp(t);
  return t*t*(3-2*t);
}

// Taper the smallest marks before distant roofs lose contrast. The local
// depth test keeps the far side of the street out of the near roof colour.
export function groupDetail(image:Image,g:Surfaces) {
  const {width:w,height:h,pixels}=image;
  const out=makeImage(w,h);
  for(let i=0;i<pixels.length;i++) {
    const z=g.depth[i];
    if(!g.instance[i] || z<=72){out.pixels[i]=pixels[i];continue}
    const x=i%w,y=Math.floor(i/w),slab=1+z*.019;
    const radius=2;
    let r=0,b=0,greenSum=0,sum=0;
    for(let dy=-radius;dy<=radius;dy++) {
      if(y+dy<0 || y+dy>=h)continue;
      for(let dx=-radius;dx<=radius;dx++) {
        if(x+dx<0 || x+dx>=w)continue;
        const j=i+dy*w+dx;
        const delta=Math.abs(g.depth[j]-z);
        if(!g.instance[j] || delta>=slab)continue;
        // Group marks on a plane without softening its junction with
        // another surface. Suppress high-frequency detail gradually.
        const alignment=g.face[i]===g.face[j]?1:.24;
        const weight=alignment*(1-delta/slab)/(1+dx*dx+dy*dy);
        r+=red(pixels[j])*weight;greenSum+=green(pixels[j])*weight;b+=blue(pixels[j])*weight;
        sum+=weight;
      }
    }
    const f=smooth((z-72)/275)*.86;
    const c=pixels[i];
    out.pixels[i]=rgba(byte(red(c)*(1-f)+r*f/sum),byte(green(c)*(1-f)+greenSum*f/sum),
      byte(blue(c)*(1-f)+b*f/sum),alpha(c));
  }
  return out;
}

// Use only the broad gradient. Solar discs, stars and cloud silhouettes
// must not shine through opaque geometry, even on a transparent export.
function distantSky(g:Surfaces,meta:RenderMeta,light:Lighting) {
  if(!light.environment || !g.depth.some(z=>z>280))return;
  const sky=makeImage(...meta.size);
  for(let i=0;i<g.depth.length;i++)if(g.depth[i]<=280)sky.pixels[i]=0xff000000;
  compositeSky(sky,meta,{...light,environment:{...light.environment,visible:true}},undefined,true);
  return sky;
}

// The illustrated look exaggerates the optical path on distant planes.
// Extend the path gradually, reaching 2.6× at 330 m.
// Keep the original metric path up close and use the same air as Lit.
export function aerial(image:Image,g:Surfaces,meta:RenderMeta,light:Lighting,gradient?:Image) {
  if(!light.haze)return image;
  // A custom sky must supply its matching gradient without discs or clouds.
  if(gradient && (gradient.width!==image.width || gradient.height!==image.height))
    throw Error("Sky gradient must match the frame");
  const air=atmosphere(light),sky=gradient??distantSky(g,meta,light);
  const out=makeImage(image.width,image.height);
  for(let i=0;i<image.pixels.length;i++) {
    const c=image.pixels[i],z=g.depth[i];
    if(!g.instance[i]){out.pixels[i]=c;continue}
    const path=z<=42?z:z*(1+1.6*smooth((z-42)/86)*Math.sqrt(z/330));
    const fade=sky?smooth((z-280)/820):0;
    out.pixels[i]=air(c,path,sky?.pixels[i],fade);
  }
  return out;
}
