// The selected illustration treatment. It consumes visible cells from the
// existing rays. Geometry, picking, and the original frame remain untouched.
import {aerial,groupDetail} from "./aerial.ts";
import {contourPrint,type Stroke} from "./contours.ts";
import {relief} from "./illustration.ts";
import type {Lighting,Surfaces} from "./lighting.ts";
import {linework} from "./linework.ts";
import type {World} from "./model.ts";
import type {RenderResult} from "./render.ts";

export function printFrame(raw:RenderResult,g:Surfaces,world:World,light:Lighting):RenderResult {
  const {width:w,height:h,meta}=raw;
  const creases=new Float32Array(w*h);
  const form=relief(raw,g,world,"shape",creases,false);
  const strokes:Stroke[]=[];
  const base=linework(form,meta,g,world,creases,"print",Math.min(1,light.sun*4),undefined,
    (i,fill,ink,weight,crease)=>{
      if(!crease) strokes.push({i,fill,ink,weight,crease});
    });
  const pixel=meta.perspective?undefined:(world.metersPerUnit??1)/meta.scale;
  const drawing=contourPrint(base,strokes,g,world,light.sky,"both",pixel);
  if(!meta.perspective)return {...drawing,meta};
  const grouped=g.depth.some(z=>z>72)?groupDetail(drawing,g):drawing;
  return {...aerial(grouped,g,meta,light),meta};
}
