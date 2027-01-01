// The selected illustration treatment. It consumes visible cells from the
// existing rays. Geometry, picking, and the original frame remain untouched.
import {aerial,groupDetail} from "./aerial.ts";
import {contourPrint,type Stroke} from "./contours.ts";
import {poster,relief} from "./illustration.ts";
import type {Lighting,Surfaces} from "./lighting.ts";
import {linework} from "./linework.ts";
import type {World} from "./model.ts";
import {makeImage} from "./png.ts";
import type {RenderResult} from "./render.ts";
import {compositeSky} from "./sky.ts";

export function printFrame(raw:RenderResult,g:Surfaces,world:World,light:Lighting):RenderResult {
  const {width:w,height:h,meta}=raw;
  const layers=!!(meta.perspective && light.sun && light.environment?.visible);
  const creases=new Float32Array(w*h);
  const form=relief(raw,g,world,"shape",creases,!layers);
  const strokes:Stroke[]=[];
  const base=linework(form,meta,g,world,creases,"print",!!light.sun,undefined,
    (i,fill,ink,weight,crease)=>{
      if(!crease) strokes.push({i,fill,ink,weight,crease});
    });
  const pixel=meta.perspective?undefined:(world.metersPerUnit??1)/meta.scale;
  const drawing=contourPrint(base,strokes,g,world,light.sky,"both",pixel);
  if(!layers || !g.depth.some(z=>z>42))return {...drawing,meta};

  // The blend to the actual sky only starts at 280 m. Mask nearer rays
  // so we never evaluate their clouds a second time.
  const sky=makeImage(w,h);
  let group=false,fade=false;
  for(let i=0;i<g.depth.length;i++) {
    if(g.depth[i]>72)group=true;
    if(g.depth[i]>280)fade=true;
    else sky.pixels[i]=0xff000000;
  }
  if(fade)compositeSky(sky,meta,light);
  const image=aerial(group?groupDetail(drawing,g):drawing,g,fade?poster(sky):sky,true);
  return {...image,meta};
}
