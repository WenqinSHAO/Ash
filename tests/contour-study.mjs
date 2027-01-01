import {relief,poster} from "../src/core/illustration.ts";
import {linework} from "../src/core/linework.ts";
import {contourPrint} from "../src/core/contours.ts";
import {groupDetail,aerial} from "../src/core/aerial.ts";
import {compositeSky} from "../src/core/sky.ts";
import {makeImage} from "../src/core/png.ts";

const now=()=>performance.now();

// A two-factor comparison. Record the original D3 strokes once so the
// variants agree on exactly which visible pixels are eligible for ink.
export function contourStudy(world,size,render,g,shot,frames) {
  const creases=new Float32Array(g.depth.length);
  const modes=["original","pigment","weight","both"];
  let eligible=0,changed=0;
  function frame(opts,i) {
    let light=opts.lighting;
    if(shot.sunArc) {
      const [from,to]=shot.sunArc;
      light={...light,azimuth:(360+from+(to-from)*(frames===1 ? .5 : Math.max(0,i)/(frames-1)))%360};
    }
    const layers=!!(light.sun && light.environment?.visible);
    const start=now();
    const raw=render({...opts,lighting:light,perspective:{...opts.perspective,far:1600/world.metersPerUnit},surfaces:g});
    const baseMs=now()-start;
    const t=now();
    const form=relief(raw,g,world,"shape",creases,!layers);
    const strokes=[];
    const original=linework(form,raw.meta,g,world,creases,"print",!!light.sun,undefined,
      (i,fill,ink,weight,crease)=>strokes.push({i,fill,ink,weight,crease}));
    let horizon;
    if(layers) {
      const sky=makeImage(...size);
      compositeSky(sky,raw.meta,light);
      horizon=poster(sky);
    }
    const shared=now()-t,variants=[],filterMs=[];
    for(const k of i%2?[3,2,1,0]:[0,1,2,3]) {
      const tick=now();
      const drawing=k?contourPrint(original,strokes,g,world,light.sky,modes[k]):original;
      variants[k]=layers?aerial(groupDetail(drawing,g),g,horizon,true):drawing;
      filterMs[k]=shared+now()-tick;
    }
    if(i>=0)for(const {i:pixel} of strokes) {
      eligible++;
      if(variants[0].pixels[pixel]!==variants[3].pixels[pixel])changed++;
    }
    return {variants,timing:{baseMs,captureMs:baseMs,filterMs,totalMs:filterMs.map(ms=>ms+baseMs)}};
  }
  return {frame,metrics:()=>({inkPixels:eligible,changedInk:changed})};
}
