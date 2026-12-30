// Two comparisons with different treatments. Only the evaluator sees target geometry.
import {cpSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,renameSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {addObject,placeInstance,type World} from "../core/model.ts";
import {encodePng} from "../core/png.ts";
import {probe} from "../core/spatial.ts";
import {runScript} from "../dsl/sandbox.ts";
import {ProjectStore,worldSnapshot} from "../store/project.ts";
import {frame,layerWidths,projectReport,trials,widthError,type Trial} from "./coding.ts";

function protectedScene(w:World,base:World,allowed:string) {
  const rest=(world:World)=>{
    const snapshot=worldSnapshot(world);
    if(allowed==="signs")snapshot.instances=snapshot.instances.map(i=>
      i.objectId==="sign"?{...i,origin:[0,0,i.origin[2]]}:i);
    else delete snapshot.objects[allowed];
    return snapshot;
  };
  return isDeepStrictEqual(rest(w),rest(base));
}

// Aim at the centres of the 14 × 24 pane voxels. Count only sign obstruction,
// so self-occlusion on the edge of a sill doesn't change the requirement.
export function streetVisibility(w:World) {
  return [-3.6,-1.2,1.2,3.6].map(cx=>{
    let clear=0;
    for(let i=0;i<14;i++)for(let j=0;j<24;j++) {
      const ray:[number,number,number]=[cx+(i-6.5)/10,-5.45,(j-7.5)/10];
      const hit=probe(w,[0,6,1.6],ray,Math.hypot(...ray)+0.01);
      if(hit.hit && hit.objectId==="arcade")clear++;
    }
    return clear;
  });
}

// Keep the hidden answer separate from the prompt. Verify its optimality in tests.
export const street:Trial={
  ...trials.arcade,name:"Street · signs from eye level",
  prompts:[trials.arcade.prompts[0],
    "From eye [0,6,1.6] m the outer windows still look blocked. Slide the whole sign row toward the wall just enough to clear at least 75% of each blue window. Choose the largest common ground-centre Y on the 0.1 m grid from 0.9 to 2.0 m that passes. Count rays from that eye to the centre of every blue window voxel (14 × 24 per pane) that reach the building before a sign. Keep X, Z, yaw, identities and all models fixed. Tell me the worst window's result and why the next grid position fails. Show the street view. One proposal, no plan."],
  followup:{ref:"",center:trials.arcade.center,scale:trials.arcade.scale,perspective:{eye:[0,6000,1600],yaw:0,pitch:4,fov:92}},
  world(round){
    const w=trials.arcade.world(round===2?1:round);
    if(round===2)for(const i of w.instances)if(i.objectId==="sign")i.origin[1]=1200;
    return w;
  },
  evaluate(w,round,base){
    const worst=Math.min(...streetVisibility(w));
    const signs=w.instances.filter(i=>i.objectId==="sign");
    const row=new Set(signs.map(i=>i.origin[1]+100));
    const rowMm=row.size===1?[...row][0]:undefined;
    const fixed=protectedScene(w,base,"signs") && (round===1 || signs.every(i=>
      base.instances.find(b=>b.id===i.id)?.origin[0]===i.origin[0]));
    return {worstClear:worst+"/336",rowMm,fixed,
      ...(round===2?{optimal:fixed && signs.length===4 && worst>=252 && rowMm===1300}:{})};
  },
};

export const shapes:Trial={
  ...trials.dome,name:"Shapes · tower and garden urn",
  prompts:[trials.dome.prompts[0],
    "Now replace just the orange box called urn with the garden ornament in ref-0002. Match its stepped outline, including the foot, curved belly, narrow neck and flared rim. Make it solid with circular horizontal sections, 25 × 25 × 29 voxels, density 20. Keep its colour and placement. Leave the tower and its cap untouched. Check the front and an oblique angle. One proposal, no plan."],
  followup:{ref:"ref-0002",center:[8000,0,725],scale:0.19},
  world(round){
    const w=trials.dome.world(round===2?1:round);
    const body=round===2?
      `const radii=[8,8,6,5,5,6,8,9,10,11,11,12,12,12,12,11,10,9,7,6,5,4,4,4,5,6,7,8,8];
for(let z=0;z<radii.length;z++)s.cylinder([12,12],{z0:z,z1:z,r:radii[z],color:"#c56c3c"});`:
      's.box([0,0,0],[24,24,18],"#c56c3c");';
    addObject(w,runScript("const s=stack();\n"+body+"\nreturn s;",{id:"urn",name:"urn",density:20}));
    placeInstance(w,{id:"urn-1",objectId:"urn",at:[8000,0,0],anchor:"ground-center"});
    return w;
  },
  evaluate(w,round,base){
    const id=round===1?"cap":"urn",a=w.objects[id],target=shapes.world(round),b=target.objects[id];
    const grid=!!a && a.w===b.w && a.d===b.d && a.h===b.h && a.density===b.density;
    return {fixed:protectedScene(w,base,id),grid,
      profileErrorVox:grid?widthError(layerWidths(a),layerWidths(b)):undefined};
  },
};

export const studyCases:Record<string,Trial>={street,tea:trials.tea,shapes};
const marker="ash-paired-v1";
export function checkStudy(root:string) {
  if(!existsSync(join(root,"study.txt")) || readFileSync(join(root,"study.txt"),"utf8")!==marker)
    throw Error("Choose the study folder or a new ASH_TRIAL_ROOT. Existing projects are preserved.");
}

function reference(t:Trial,round:1|2) {
  return {bytes:encodePng(frame(t,t.world(round),false,round)),mime:"image/png",kind:"upload" as const,
    title:(round===2?"Garden urn":t.name)+" · "+t.camera};
}
export function prepareStudy(root:string) {
  if(existsSync(root))return checkStudy(root);
  mkdirSync(root,{recursive:true});
  for(const arm of ["workspace","hybrid"])for(const [id,t] of Object.entries(studyCases)) {
    if(id==="shapes" && arm==="workspace")continue;
    const dir=join(root,arm,id);
    const store=ProjectStore.open(dir,{createIfMissing:true,name:t.name});
    store.addRevision(t.world(0),{reason:"Matched starter assets"});
    store.addReference(reference(t,1));
  }
  writeFileSync(join(root,"study.txt"),marker);
}

// Called between launches. Preserve the actual accepted shape and the same Ash
// history on both sides. Never traverse the agent-controlled checkout on host.
export function forkStudy(root:string) {
  checkStudy(root);
  const warm=resolve(root,"hybrid/shapes"),cold=resolve(root,"cold/shapes");
  const source=ProjectStore.open(warm);
  if(existsSync(cold)) {
    const other=ProjectStore.readOnly(cold);
    if(other.getRevision(3).snapshotId!==source.getRevision(3).snapshotId)
      throw Error("The two shape projects do not share the same accepted starting scene.");
    return;
  }
  const rows=projectReport(warm,"hybrid","shapes",shapes);
  const info=source.info();
  const accepted=rows.filter(r=>r.review==="accepted");
  if(info.currentRevision!==3 || info.maxRevision!==3 || accepted.length!==1 ||
      accepted[0].round!==1 || !accepted[0].ref || accepted[0].mode!=="hybrid" ||
      rows.some(r=>r.review==="pending" || r.review==="partial" || r.round===2))
    throw Error("First run Shapes in Hybrid and accept the complete cap proposal. No copy was made.");
  if(source.listReferences().length===1)source.addReference(reference(shapes,2));
  if(source.listReferences().length!==2 || !source.readReferenceBytes(source.listReferences()[1]).equals(reference(shapes,2).bytes))
    throw Error("Unexpected references in Shapes. Use an unmodified trial.");
  mkdirSync(join(root,"cold"),{recursive:true});
  const tmp=mkdtempSync(resolve(root,"cold/.fork-"));
  cpSync(warm,tmp,{recursive:true,filter:path=>{
    if(path===join(warm,"coding"))return false;
    const stat=lstatSync(path);
    if(!stat.isDirectory() && !stat.isFile())throw Error("Unexpected file in study data.");
    return true;
  }});
  const inherited=readdirSync(join(tmp,"runs")).filter(p=>p.endsWith(".json")).map(p=>p.slice(0,-5));
  writeFileSync(join(tmp,"inherited.json"),JSON.stringify(inherited));
  renameSync(tmp,cold);
}

export function studyReport(root:string,images?:Map<string,string[]>) {
  checkStudy(root);
  return (["workspace","hybrid","cold"] as const).flatMap(arm=>Object.entries(studyCases).flatMap(([id,t])=>{
    const dir=join(root,arm,id);
    if(!existsSync(join(dir,"project.json")))return [];
    const skipRuns=arm==="cold" ? new Set<string>(JSON.parse(readFileSync(join(dir,"inherited.json"),"utf8"))) : undefined;
    return projectReport(dir,arm,id,t,{skipRuns,onDraft:(draft,round,turn)=>{
      if(images)images.set([arm,id,turn].join("/"),[false,true].map(oblique=>
        encodePng(frame(t,draft,oblique,round)).toString("base64")));
    }});
  }));
}
