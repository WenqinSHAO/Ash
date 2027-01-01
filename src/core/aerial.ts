// Daylight illustration study. Preserve the underlying renderer's lighting
// and replace the short-range colour wash in Form with receding planes.
import {alpha,blue,green,red,rgba} from "./color.ts";
import {makeImage,type Image} from "./png.ts";
import type {Surfaces} from "./lighting.ts";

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

export function aerial(image:Image,g:Surfaces,sky:Image,printed=false) {
  const out=makeImage(image.width,image.height);
  for(let i=0;i<image.pixels.length;i++) {
    const c=image.pixels[i],z=g.depth[i];
    if(!g.instance[i] || (printed && z<=42)){out.pixels[i]=c;continue}
    const horizon=sky.pixels[i];
    // Warm highlights recede into periwinkle, then into the actual
    // backdrop on the same ray before the 1.6 km draw limit.
    const value=red(c)*.27+green(c)*.59+blue(c)*.14;
    const warm=(1-smooth(z/165))*(.4+.6*clamp((g.incident?.[i]??0)/105))*clamp((value-64)/80);
    const air=1-Math.exp(-Math.pow(z/330,1.55));
    const fade=smooth((z-280)/820);
    const form=(value-150)*.18;
    const band=smooth((z-130)/340);
    // Print already warms near subjects. Crossfade as its grade recedes.
    const amount=printed?smooth((z-42)/86):1;
    const paint=(v:number,light:number,cool:number,skyTone:number)=>{
      const near=v+light*warm+(v-138)*.10*(1-band);
      const far=cool+form*(1-band);
      const colour=(near+(far-near)*air)*(1-fade)+skyTone*fade;
      return byte(v+(colour-v)*amount);
    };
    out.pixels[i]=rgba(paint(red(c),22,125,red(horizon)),paint(green(c),7,154,green(horizon)),
      paint(blue(c),-19,201,blue(horizon)),alpha(c));
  }
  return out;
}
