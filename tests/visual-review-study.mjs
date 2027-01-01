// Offline design study. No mutation of Studio, model calls or execution of
// recorded code. Input is a local, hand-authored list of review questions.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {ProjectStore} from "../src/store/project.ts";
import {buildPreviewWorld} from "../src/agent/changes.ts";
import {reviewGroups} from "../src/agent/review-items.ts";
import {rendererForSnapshot} from "../src/core/render.ts";
import {perspectiveBasis,perspectiveRayDirection} from "../src/core/camera.ts";
import {encodePng,readPlanPixels} from "../src/core/png.ts";
import {workspacePreview} from "../src/agent/coding-workspace.ts";
import assert from "node:assert/strict";

const [root,manifest]=process.argv.slice(2);
if(!root || !manifest)throw Error("Supply project directory and study JSON. See docs/EXPERIMENTS.md");
const store=ProjectStore.readOnly(root);
const {title,run:runId,views}=JSON.parse(readFileSync(manifest,"utf8"));
assert(/^run-[a-zA-Z0-9-]+$/.test(runId));
const run=store.getRun(runId);
const proposal=store.getProposal(run.proposalId);
assert.equal(proposal.runId,runId);
const revision=proposal.baseRevision;
assert(run.baseSnapshot && run.baseSnapshot===store.getRevision(revision).snapshotId,"Original snapshot unavailable");
const before=store.loadWorldAtRevision(revision),unit=before.metersPerUnit??1;
// Reconstruct the original submission, regardless of later decisions.
const restore=changes=>buildPreviewWorld(before,{changes:changes.map(c=>({...c,status:"pending"}))},
  m=>store.loadObjectVersion(m),true);
const changes=proposal.changes.map(c=>({...c,status:"pending"}));
const groups=reviewGroups({changes});
const base=rendererForSnapshot(before),full=rendererForSnapshot(restore(changes));
const png=bytes=>"data:image/png;base64,"+bytes.toString("base64");
const cards=[];
assert(Array.isArray(views) && views.length>0 && views.length<=9);
for(const {tool,change,crop,ref,title,finding,question,example} of views){
  assert([crop,ref,title,finding,question,example].every(v=>typeof v==="string" && v.trim()),"Missing study field");
  const t=run.toolCalls.find(t=>t.index===tool);
  assert(t?.name==="render_view" && !t.error,"Expected a successful Studio render");
  const {eye,yaw,pitch,fov,width,height,saved,of,appearance}=JSON.parse(t.resultText);
  assert(of==="draft" && eye && appearance==="authored" && t.renders?.includes(saved),"Choose an authored perspective draft");
  assert(saved.startsWith("renders/"+runId+"/") && /^render-\d+\.png$/.test(saved.slice(("renders/"+runId+"/").length)));
  const camera={projection:"perspective",eyeMetres:eye,yaw,pitch,fov,width,height};
  const frame=(render,c)=>render({size:[width,height],perspective:{
    eye:eye.map(v=>v/unit),yaw:c.yaw,pitch:c.pitch,fov:c.fov,near:.03/unit,far:300/unit}});
  const recorded=readPlanPixels(readFileSync(join(root,saved)));
  const original=frame(full,camera);
  assert(recorded.width===width && recorded.height===height &&
    Buffer.from(recorded.data).equals(Buffer.from(original.pixels.buffer)),"Draft differs from saved view "+tool);
  const scope=groups.find(g=>g.some(c=>c.id===change));
  assert(scope,"Unknown change "+change);
  const single=rendererForSnapshot(restore(scope));
  function show(c,all){
    const old=frame(base,c),one=frame(single,c);
    let left=width,right=0,top=height,bottom=0,pixels=0;
    for(let i=0;i<old.pixels.length;i++)if(old.pixels[i]!==one.pixels[i]){
      const x=i%width,y=Math.floor(i/width);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);pixels++;
    }
    assert(pixels,"No visible change for "+change);
    return {camera:c,box:{left,right,top,bottom},pixels,
      before:png(encodePng(old)),only:png(encodePng(one)),all:png(encodePng(all))};
  }
  const scene=show(camera,original);
  const {left,right,top,bottom}=scene.box;
  // Keep the eye fixed. Aim a narrower lens at the pixels that actually changed.
  const [dx,dy,dz]=perspectiveRayDirection(perspectiveBasis(yaw,pitch),fov,width/height,
    (left+right+1)/width-1,1-(top+bottom+1)/height);
  const fraction=Math.max((right-left+1)/width,(bottom-top+1)/height);
  const detail={...camera,yaw:Math.atan2(-dx,-dy)*180/Math.PI,pitch:Math.asin(dz)*180/Math.PI,
    fov:Math.min(fov,Math.max(10,360/Math.PI*Math.atan(Math.tan(fov*Math.PI/360)*fraction*1.35)))};
  cards.push({title,tool,ref,crop,finding,question,example,
    scope:scope.map(c=>({id:c.id,target:c.lock})),
    reference:png(await workspacePreview(root,crop)),
    scene,detail:show(detail,frame(full,detail))});
  console.log(title,scope.map(c=>c.id),scene.pixels,"changed pixels");
}
const data={title,revision,snapshot:run.baseSnapshot,proposal:proposal.id,runId,cards};
const template=readFileSync(new URL("./visual-review-study.html",import.meta.url),"utf8");
mkdirSync("out/visual-review",{recursive:true});
const output="out/visual-review/"+runId+".html";
writeFileSync(output,template.replace("/*DATA*/",()=>JSON.stringify(data).replaceAll("<","\\u003c")));
console.log(output);
