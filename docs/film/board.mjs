// Local storyboard only. Read saved worlds, never open a writeable store.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {ProjectStore} from "../../src/store/project.ts";
import {rendererForStudio} from "../../src/app/viewport.ts";
import {verticalFov, ILLUSTRATED_FAR_M} from "../../src/core/camera.ts";
import {adjustEnvironment} from "../../src/core/environment.ts";
import {daylight} from "../../src/core/fixtures.ts";
import {probe} from "../../src/core/spatial.ts";
import {encodePng,composeSheet} from "../../src/core/png.ts";
import {shots,projects,pose} from "./shots.mjs";

const dest="out/film";
fs.mkdirSync(dest,{recursive:true});
const pages=[],sheet=[],timeline=[],blocked=[];
let last;
for(const [index,shot] of shots.entries()){
  const {start,scene,poses}=shot,end=shots[index+1]?.start??720;
  assert.ok(end>start && start%15===0);
  const page={...shot,end,frames:[]};
  pages.push(page);
  if(scene==="X")continue;
  const [project]=projects[scene];
  const store=ProjectStore.readOnly(path.join("projects",project));
  const seconds=end-start;
  const picks=new Set(poses.slice(0,-1).map(p=>Math.round(seconds*p[0])));
  if(start!==360 && start!==300)picks.add(seconds-1);
  if(![0,300,360].includes(start))picks.add(seconds/2);
  if(start===420)for(const f of [22,75,105])picks.add(f);
  for(let f=0;f<seconds;f++){
    const t=f/(seconds-1);
    const p=pose(shot,t);
    if(last?.project!==project || last.rev!==p.rev){
      const world=store.loadWorldAtRevision(p.rev);
      last={project,rev:p.rev,world,render:rendererForStudio(world),light:store.loadSceneLight().lighting??daylight};
    }
    const {world,render,light}=last,mpu=world.metersPerUnit;
    const direction=p.target.map((n,k)=>n-p.eye[k]);
    if(probe(world,p.eye,direction,.03).hit)blocked.push([index+1,start+f]);
    const fov=verticalFov(p.mm,16/9);
    if(start===120)assert.ok(Math.abs(p.mm/Math.hypot(...direction)-4.5)<1e-8);
    timeline.push({frame:start+f,shot:index+1,project,...p,fov});
    if(!picks.has(f))continue;
    const lighting={...adjustEnvironment(light,{hour:p.hour}),illustrated:true};
    if(lighting.lamps) lighting.lamps=lighting.lamps.map(l=>({...l,on:p.on && l.instanceId==="floor-lamp-shade#1"}));
    const r=render({size:[384,216],lighting,perspective:{eye:p.eye.map(v=>v/mpu),yaw:p.yaw,pitch:p.pitch,fov,near:.03/mpu,far:ILLUSTRATED_FAR_M/mpu}});
    if(!r.meta.opaquePixels)throw Error("Empty frame "+(start+f));
    sheet.push(r);
    page.frames.push({...p,fov,frame:start+f,img:encodePng(r).toString("base64")});
  }
  console.log(index+1,shot.title,page.frames.map(f=>f.frame).join(" "));
}
fs.writeFileSync(dest+"/frames.png",encodePng(composeSheet(sheet,{columns:4,padding:4,gap:4})));
console.log("Camera intersections",blocked.length,blocked.slice(0,8));
assert.equal(blocked.length,0);
fs.writeFileSync(dest+"/camera.json",JSON.stringify({fps:24,range:[0,719],endCard:660,timeline},null,2));
const logo=fs.readFileSync(new URL("../../src/app/index.html",import.meta.url),"utf8").match(/class="brand">(<svg.*?<\/svg>)/)[1];
const html=fs.readFileSync(new URL("./board.html",import.meta.url),"utf8");
fs.writeFileSync(dest+"/index.html",html.replace("<!--LOGO-->",logo).replace("/*SHOTS*/",()=>JSON.stringify(pages).replaceAll("<","\\u003c")));
