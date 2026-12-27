// Optional local replay. No project writes, model requests or current annotations.
// The hand-picked colour and seeds are evaluation inputs, not inferred labels.
import assert from "node:assert/strict";
import fs from "node:fs";
import {ProjectStore} from "../src/store/project.ts";
import {readPlanPixels} from "../src/core/png.ts";
import {fitColour,rotateBox,imagePoint} from "../src/core/reference-geometry.ts";
import {sceneFocus} from "../src/agent/scene-focus.ts";
import {compareMarks,comparisonPage} from "../src/agent/comparison.ts";

const root="projects/saint-louis",id="run-my67fsi1-8161",ref="ref-0042";
if(!fs.existsSync(root+"/runs/"+id+".json")) {
  console.log("Skipped local replay. Missing archived Saint-Louis run.");
  process.exit(0);
}
const store=ProjectStore.readOnly(root),world=store.loadWorldAtRevision(39),run=store.getRun(id);
const marks=run.toolCalls.flatMap(t=>t.arguments?.marks??[]).map((m,i)=>
  ({...m,id:"mark-"+(i+1),ref,note:m.note??"",intent:m.intent??"observe",source:"suggested"}));
assert.equal(marks.length,16);
const focus=sceneFocus(world,[],undefined,[],run.request.text);
assert.equal(focus.placements.size,6);
for(const placements of [new Set(),focus.placements]) {
  const start=performance.now();
  const report=compareMarks(world,marks,placements);
  const page=comparisonPage(report);
  const row=page.rows.find(r=>r.id==="mark-9");
  console.log({placements:placements.size,comparisonMs:Math.round(performance.now()-start),
    pageBytes:Buffer.byteLength(JSON.stringify(page)),warning:row?.warning});
  assert.match(row?.warning??"",/26\.32 m/);
  assert(!report.rows.some(m=>m.offsetXYM),"No metric claims about unregistered map");
}
const img=readPlanPixels(fs.readFileSync(root+"/references/"+ref+".png"));
const {width:w,height:h,data}=img,size=[w,h];
// Independently label the connected pale green pixels with a narrower
// tolerance. Score pixel-centre inclusion in a convex clockwise polygon.
function scoreMask(seeds) {
  const mask=new Uint8Array(w*h),pixels=[];
  function add(i) {
    if(!mask[i] && Math.abs(data[4*i]-211)<5 && Math.abs(data[4*i+1]-247)<5 && Math.abs(data[4*i+2]-225)<5) {
      mask[i]=1;pixels.push(i);
    }
  }
  for(const [x,y] of seeds)add(x+y*w);
  for(const i of pixels) {
    if(i%w)add(i-1);
    if(i%w!==w-1)add(i+1);
    if(i>=w)add(i-w);
    if(i<w*(h-1))add(i+w);
  }
  assert(pixels.length);
  return polygon=>{
    const corners=polygon.map(p=>imagePoint(p,size));
    const edges=corners.map(([x,y],i)=>{
      const [a,b]=corners[(i+1)%4];
      return [a-x,b-y,x,y];
    });
    let count=0,hits=0;
    for(let i=0;i<mask.length;i++) {
      const x=i%w+.5,y=Math.floor(i/w)+.5;
      if(edges.every(([dx,dy,a,b])=>dx*(y-b)>=dy*(x-a))) {
        count++;hits+=mask[i];
      }
    }
    return Number((hits/(pixels.length+count-hits)).toFixed(3));
  };
}
for(const [n,seeds] of [[2,[[950,350],[1050,350]]],[3,[[1100,650]]]]) {
  const fit=fitColour(img,seeds.map(([x,y])=>[1000*x/w,1000*y/h]));
  const score=scoreMask(seeds),box=marks[n-1].points;
  const raw=score(rotateBox(size,box,0)),rotated=score(rotateBox(size,box,fit.angle)),fitted=score(fit.points);
  console.log({mark:n,degrees:fit.angle,raw,rotated,fitted});
  assert(fitted>.8 && fitted>raw && fitted>rotated);
}
