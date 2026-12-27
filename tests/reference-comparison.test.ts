import test from "node:test";
import assert from "node:assert/strict";
import {registerPlan,compareMarks,comparisonPage,comparisonImage} from "../src/agent/comparison.ts";
import {sceneFocus} from "../src/agent/scene-focus.ts";
import {changeMarks,type Mark} from "../src/agent/annotations.ts";
import {encodePng, makeImage, readPlanPixels} from "../src/core/png.ts";
import {fitColour,rotateBox} from "../src/core/reference-geometry.ts";
import {addObject,placeInstance} from "../src/core/model.ts";
import {runScript} from "../src/dsl/sandbox.ts";
import {ProjectStore} from "../src/store/project.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function setup() {
  const store=ProjectStore.open(fs.mkdtempSync(path.join(os.tmpdir(),"ash-compare-")),{createIfMissing:true});
  const ref=store.addReference({bytes:encodePng(makeImage(200,100)),mime:"image/png",kind:"upload"}).id;
  return {store,ref,world:store.loadCurrentWorld()};
}

test("nonsquare, rotated plan projects into world metres, with independent checks and explicit control points",()=>{
  const {store,ref,world}=setup();
  const anchor=(x:number,y:number)=>({ref,action:"save",label:"Survey",shape:"point",points:[[x,y]],planSize:[200,100],
    target:{worldMetres:[3+y/100,25-x/50,1]}});
  const fit=()=>registerPlan(store.loadAnnotations().marks,world);
  changeMarks(store,world,anchor(200,100));
  assert.equal("project" in fit(),false);
  changeMarks(store,world,anchor(800,100));
  const two=fit();
  assert("project" in two && two.heldOutMaxM===null);
  const third=anchor(500,800);
  changeMarks(store,world,{ref,marks:[third]},"ash-run");
  assert.equal(fit().count,2,"a model cannot authorize calibration");
  changeMarks(store,world,{...third,id:"mark-3"});
  const checked=fit();
  assert("project" in checked);
  assert.equal(checked.heldOutMaxM,0);
  assert.equal(checked.yaw,90);
  assert.deepEqual(checked.project([100,50]).map(Math.round),[8,15]);
  const marks=store.loadAnnotations().marks;
  const duplicate=structuredClone(marks);
  duplicate[2].points=duplicate[0].points;
  assert.match(registerPlan(duplicate,world).reason,/Duplicate/);
  const inline=structuredClone(marks);
  inline[2].points=[[500,100]];
  assert.match(registerPlan(inline,world).reason,/line/);
  world.metersPerUnit=.01;
  addObject(world,runScript('const s=stack({w:2,d:2,h:1});s.box([0,0,0],[1,1,0],"#ff0000");return s;',{name:"marker",density:1}));
  placeInstance(world,{id:"marker",objectId:"marker",at:[900,1900,0]});
  const image=comparisonImage(world,compareMarks(world,marks),new Set());
  assert(image?.aligned);
  const {data,width,height}=readPlanPixels(Buffer.from(image.url.split(",")[1],"base64"));
  const red=(x:number,y:number)=>{
    const i=4*(Math.floor(y*height)*width+Math.floor(x*width));
    return data[i]>150 && data[i+1]<50;
  };
  // World centre (10,20) maps back to (250,700) in the original plan.
  assert(red(.25,.7));
  assert(!red(.75,.3));
  changeMarks(store,world,{...anchor(500,500),target:{worldMetres:[60,51,5]}});
  assert.match(fit().reason,/Conflicting/);
  assert.throws(()=>changeMarks(store,world,{...anchor(500,400),target:undefined}));
});

test("registration only measures reviewed spatial marks and flags drift rather than interpreting it as an edit",()=>{
  const {store,world,ref}=setup();
  world.groups=[{id:"room",kind:"region",label:"Studio",bounds:{min:[8,2,0],max:[14,6,3]}}];
  for(const [x,y] of [[100,100],[900,100],[500,900]]) {
    changeMarks(store,world,{action:"save",ref,label:"Corner",shape:"point",planSize:[200,100],
      points:[[x,y]],target:{worldMetres:[x/50,y/100,0]}});
  }
  changeMarks(store,world,{action:"save",ref,label:"Room",shape:"box",points:[[400,300],[600,700]],intent:"layout",target:{groupId:"room"}});
  const marks=store.loadAnnotations().marks;
  const item=(m=marks)=>compareMarks(world,m).rows[3];
  assert.deepEqual(item().offsetXYM,[1,-1]);
  marks[3].source="suggested";
  assert.equal(item().offsetXYM,undefined);
  marks[3].source="confirmed";
  marks[3].intent="appearance";
  assert.equal(item().offsetXYM,undefined);
  marks[3].intent="match";
  world.groups[0].label="Moved";
  assert.equal(item().status,"changed");
  assert.equal(item().offsetXYM,undefined);
  const report=compareMarks(world,marks);
  assert.equal(comparisonPage(report).rows[0].id,"mark-4");
  assert.throws(()=>comparisonPage(report,-1));
});

test("box rotation accounts for aspect ratio and flat-region fit is bounded",()=>{
  const img=makeImage(160,80,0xffaaaaaa);
  for(let y=0;y<80;y++)for(let x=0;x<160;x++) {
    const a=25*Math.PI/180,u=x-80,v=y-40;
    if(Math.abs(Math.cos(a)*u+Math.sin(a)*v)<30 && Math.abs(Math.cos(a)*v-Math.sin(a)*u)<12)
      img.pixels[y*160+x]=0xff333333;
  }
  const bytes=encodePng(img),pixels=readPlanPixels(bytes);
  const fit=fitColour(pixels,[[500,500]]);
  assert(Math.abs(fit.angle-25)<1);
  assert(fit.fillFraction>.87);
  assert.equal(fit.points.length,4);
  assert.throws(()=>fitColour(pixels,[[10,10]]),/spreads/);
  assert.throws(()=>fitColour(pixels,[[1010,0]]));
  assert.throws(()=>fitColour(pixels,[[500,500]],50));
  assert.throws(()=>readPlanPixels(bytes.subarray(0,40)));
  assert.deepEqual(rotateBox([160,80],[[375,250],[625,750]],90)[0],[625,250]);
  assert.throws(()=>rotateBox([160,80],[[0,0],[1000,1000]],70));
});

test("distinctive names retrieve nearby placements without broad or substring matches",()=>{
  const {world}=setup();
  for(const name of ["chapel-nave","chapel-apse","bedroom","lamp"]) {
    addObject(world,runScript("const s=stack({w:4,d:4,h:4});s.box([0,0,0],[3,3,3],'#cccccc');return s;",{name}));
    for(let i=0;i<(name==="lamp"?48:1);i++)placeInstance(world,{id:name+"#"+i,objectId:name,at:[i*1000,0,0]});
  }
  const focus=(text:string)=>sceneFocus(world,[],undefined,[],text).placements;
  assert.equal(focus("Recheck the chapel area").size,2);
  assert.equal(focus("A bed and a lampshade").size,0);
  assert.equal(focus("All lamp positions").size,0);
  const marks:Mark[]=[{ref:"ref-0001",id:"mark-1",source:"user",points:[],intent:"observe",shape:"whole",label:"Unknown feature",note:""}];
  assert.equal(compareMarks(world,marks).rows[0].status,"unresolved");
});
