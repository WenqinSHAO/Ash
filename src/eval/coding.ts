// Small reproducible scenes. The target worlds exist only in the evaluator.
// All arms receive identical starter assets, descriptions and one image.
import {existsSync, mkdirSync, readdirSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {addObject, createWorld, placeInstance, type World} from "../core/model.ts";
import {encodePng} from "../core/png.ts";
import {renderWorld} from "../core/render.ts";
import {validateScene} from "../core/validation.ts";
import {toHex} from "../core/color.ts";
import {probe} from "../core/spatial.ts";
import type {Vec3,PerspectiveCameraSpec} from "../core/camera.ts";
import {runScript} from "../dsl/sandbox.ts";
import {ProjectStore} from "../store/project.ts";
import {buildPreviewWorld, type ProposalRecord} from "../agent/changes.ts";

export const arms=["baseline","workspace","sdk"] as const;
export type Round=0|1|2;
export type Trial={
  name:string;
  prompts:[string,string];
  camera:"front"|"top";
  center:Vec3;
  scale:number;
  world:(round:Round)=>World;
  followup?:{ref:string;center:Vec3;scale:number;perspective?:PerspectiveCameraSpec};
  evaluate?:(world:World,round:1|2,base:World)=>{
    fixed:boolean;grid?:boolean;profileErrorVox?:number;worstClear?:string;rowMm?:number;optimal?:boolean;
  };
};

function model(world:World,name:string,density:number,body:string) {
  addObject(world,runScript("const s=stack();\n"+body+"\nreturn s;\n",{name,id:name,density}));
}

function at(world:World,objectId:string,id:string,xyz:Vec3,yaw:0|90=0) {
  placeInstance(world,{id,objectId,at:xyz,yaw,anchor:"ground-center"});
}

const bays=[-3600,-1200,1200,3600];
export const trials:Record<string,Trial>={
  arcade:{
    name:"Arcade · sightlines",
    camera:"front",center:[0,1200,2000],scale:0.035,
    prompts:[
      "Match ref-0001. The four market signs hide the four blue windows. Move each existing sign to the pier immediately east of its window, centred between windows or 1.2 m east for the last one. Keep Y, height and identity. Verify the four window centres are visible looking north from the street. Submit one proposal, no plan.",
      "Now move each sign to the corresponding west pier instead, with the same offset from its original window centre. Keep their order. Recheck all four sightlines and show me the result in one proposal, no plan."
    ],
    world(round){
      const w=createWorld({metersPerUnit:0.001});
      model(w,"arcade",10,`s.box([0,0,0],[119,5,39],"#e9c6a0");
for(let i=24;i<120;i+=24) {
  s.box([i-7,5,8],[i+6,5,31],"#395989");
  s.box([i-7,5,7],[i+6,6,7],"#784743");
}
s.box([0,0,38],[119,6,39],"#994738");`);
      model(w,"sign",10,`s.box([3,0,0],[4,1,25],"#534435");
s.box([0,0,11],[7,1,26],"#288473");
s.box([1,1,15],[6,1,22],"#f3bf4b");`);
      at(w,"arcade","hall",[0,350,0]);
      bays.forEach((x,i)=>at(w,"sign","sign-"+(i+1),[x+[0,1200,-1200][round],2000,0]));
      return w;
    }
  },
  tea:{
    name:"Tea table · contact and rotation",
    camera:"top",center:[0,0,450],scale:0.145,
    prompts:[
      "Set the four existing cups on the table as in ref-0001. Centre one row along the long axis, centres at the midpoints of four equal sections. Keep cup IDs in ascending order toward +X. Keep yaw unchanged. Verify exact support and no intersections. Submit one proposal, no plan.",
      "Turn the table 90 degrees about its centre. Refit those cups in a centred row along the new long axis with equal 10 cm clear gaps between their bounding boxes, IDs increasing toward +Y. Preserve cup yaw, keep all bases in contact and verify. One proposal, no plan."
    ],
    world(round){
      const w=createWorld({metersPerUnit:0.001});
      model(w,"table",20,`s.box([0,0,14],[39,19,15],"#c49060");
for(const x of [1,37]) for(const y of [1,17]) s.box([x,y,0],[x+1,y+1,13],"#684536");`);
      model(w,"cup",40,`s.cylinder([3,3],{z0:0,z1:6,r:3,color:"#2490ac"});
s.cylinder([3,3],{z0:1,z1:6,r:2,color:null});
s.cylinder([3,3],{z0:1,z1:4,r:2,color:"#813b22"});
s.box([6,3,2],[8,3,5],"#2490ac");
s.box([7,3,3],[7,3,4],null);`);
      at(w,"table","table-1",[0,0,0],round===2?90:0);
      for(let i=0;i<4;i++) {
        const x=(i-1.5)*500;
        at(w,"cup","cup-"+(i+1),round===2?[0,Math.floor((i-1.5)*275),800]:[x,round?0:850,round?800:0]);
      }
      return w;
    }
  },
  dome:{
    name:"Bell tower · silhouette",
    camera:"front",center:[0,0,3000],scale:0.043,
    prompts:[
      "Replace just the boxy copper cap with the smooth stepped bell silhouette in ref-0001. Keep the 31 × 31 footprint, density 10, colour and placement. Make it circular in horizontal section, 20 layers tall, solid and editable. Inspect the front and an oblique angle. One proposal, no plan.",
      "Keep the same bell profile and base diameter but stretch the cap to 25 layers. Preserve its circular cross-sections, colour, density, placement and tower. Check two angles and submit one proposal, no plan."
    ],
    world(round){
      const w=createWorld({metersPerUnit:0.001});
      model(w,"tower",10,`s.box([1,1,0],[29,29,37],"#e0c599");
s.box([0,0,38],[30,30,39],"#c39876");
for(const x of [5,13,21]) s.box([x,29,18],[x+3,29,33],"#543949");`);
      const n=round===1?20:25;
      model(w,"cap",10,round===0?'s.box([0,0,0],[30,30,15],"#387f7a");':
        'const layers='+n+';\n'+`for(let z=0;z<layers;z++){
  const t=z/(layers-1);
  const r=Math.round(1+10*Math.sqrt(1-t*t)+4*(1-t)**9);
  s.cylinder([15,15],{z0:z,z1:z,r,color:"#387f7a"});
}`);
      at(w,"tower","tower-1",[0,0,0]);
      at(w,"cap","cap-1",[0,0,4000]);
      return w;
    }
  },
};

export function frame(t:Trial,w:World,oblique=false,round:1|2=1) {
  if(round===2 && !oblique && t.followup?.perspective)
    return renderWorld(w,{size:[480,360],perspective:t.followup.perspective});
  const {center,scale}=round===2 && t.followup ? t.followup : t;
  return renderWorld(w,{size:[480,360],camera:{...(oblique?{yaw:32,elevation:32}:{preset:t.camera}),
    scale,target:center}});
}

export function prepareTrials(root:string) {
  if(existsSync(root))throw Error("Trial directory already exists. Use a fresh directory to preserve previous runs.");
  mkdirSync(root,{recursive:true});
  for(const [id,t] of Object.entries(trials)) {
    const seed=t.world(0);
    const bytes=encodePng(frame(t,t.world(1)));
    for(const arm of arms) {
      const dir=join(root,arm,id);
      const store=ProjectStore.open(dir,{createIfMissing:true,name:t.name});
      store.addRevision(seed,{reason:"Matched starter assets"});
      store.addReference({bytes,mime:"image/png",kind:"upload",title:t.name+" · target",caption:"Round one, "+t.camera+" view"});
      writeFileSync(join(dir,"prompts.txt"),t.prompts.join("\n\n")+"\n");
    }
  }
}

// Only count pixels that differ from the seed in either result. Background
// and unchanged scenery cannot award free points. Use a held-out angle too.
export function scoreTrial(t:Trial,w:World,round:1|2,base?:World) {
  const seed=t.world(round===1?0:1), target=t.world(round);
  const score=(other:boolean)=>{
    if(!w.instances.length)return 0;
    const start=frame(t,seed,other,round).pixels, want=frame(t,target,other,round).pixels, got=frame(t,w,other,round).pixels;
    let match=0, union=0;
    for(let i=0;i<start.length;i++) {
      if(want[i]===start[i] && got[i]===start[i])continue;
      union++;
      if(want[i]===got[i])match++;
    }
    return Math.round(100*match/Math.max(1,union));
  };
  const validation=validateScene(seed,w,{scope:"scene",support:true});
  const preserved=seed.instances.filter(i=>w.instances.some(j=>j.id===i.id && j.objectId===i.objectId)).length;
  return {view:score(false),oblique:score(true),identities:preserved+"/"+seed.instances.length,
    issues:validation.complete ? validation.counts.existing+validation.counts.introduced : "incomplete",
    ...(t.evaluate?.(w,round,base??seed)??{}),
    ...(t===trials.dome ? capScore(w,target) : {}),
    ...(t===trials.arcade ? {visible:bays.filter(x=>{
      const hit=probe(w,[x/1000,6,2],[0,-1,0],10);
      if(!hit.hit || hit.instanceId!=="hall")return false;
      const obj=w.objects[hit.objectId], [u,v,z]=hit.localVoxel;
      return toHex(obj.voxels[u+obj.w*(v+obj.d*z)])==="#395989";
    }).length} : {})};
}

// Measure the instruction "stretch the profile I accepted" independently
// of the withheld ideal. Width spans the occupied X projection of each layer.
function capModel(world:World) {
  const instance=world.instances.find(i=>i.id==="cap-1");
  return instance && world.objects[instance.objectId];
}

// Local occupancy intersection over union answers a different question from
// matching one silhouette. Compare only like grids, ignoring material and pose.
function capScore(world:World,target:World):{idealWidthVox?:number;capIoUPct?:number} {
  const actual=capModel(world),goal=capModel(target)!;
  const idealWidthVox=widthError(capWidths(world),capWidths(target));
  if(!actual || actual.w!==goal.w || actual.d!==goal.d || actual.h!==goal.h || actual.density!==goal.density)
    return {idealWidthVox,capIoUPct:undefined};
  let intersection=0,union=0;
  for(let i=0;i<goal.voxels.length;i++) {
    if(actual.voxels[i] && goal.voxels[i])intersection++;
    if(actual.voxels[i] || goal.voxels[i])union++;
  }
  return {idealWidthVox,capIoUPct:Math.round(1000*intersection/union)/10};
}

export function capWidths(world:World) {
  const cap=capModel(world);
  return cap ? layerWidths(cap).map(n=>n*10/cap.density) : []; // original 10 cm voxels
}

export function layerWidths(cap:World["objects"][string]) {
  return Array.from({length:cap.h},(_,z)=>{
    let min=Infinity,max=-Infinity;
    for(let y=0;y<cap.d;y++)for(let x=0;x<cap.w;x++)if(cap.voxels[x+cap.w*(y+cap.d*z)]){
      min=Math.min(min,x);max=Math.max(max,x);
    }
    return Math.max(0,max-min+1);
  });
}

export function stretchWidths(profile:number[],layers:number) {
  if(!profile.length || layers<2)return [];
  return Array.from({length:layers},(_,i)=>{
    const x=i*(profile.length-1)/(layers-1);
    const lo=Math.floor(x);
    return profile[lo]+(x-lo)*(profile[Math.ceil(x)]-profile[lo]);
  });
}

export function widthError(actual:number[],goal:number[]) {
  if(!actual.length || actual.length!==goal.length)return undefined;
  return Number((actual.reduce((n,w,i)=>n+Math.abs(w-goal[i]),0)/actual.length).toFixed(2));
}

export interface DomeExample {
  arm:typeof arms[number];turn:number;round:number;previous:number[];actual:number[];
}
export function trialReport(root:string,examples?:DomeExample[]) {
  // Older roots contain the original two arms only.
  return arms.filter(arm=>arm!=="sdk" || existsSync(join(root,arm))).flatMap(arm=>
    Object.entries(trials).flatMap(([id,t])=>projectReport(join(root,arm,id),arm,id,t,{examples})));
}

export function projectReport(dir:string,arm:typeof arms[number]|"hybrid"|"cold"|"combined"|"split",id:string,t:Trial,
  options:{examples?:DomeExample[];onDraft?:(draft:World,round:1|2,turn:number)=>void;skipRuns?:Set<string>}={}) {
    if(!existsSync(join(dir,"project.json")))throw Error("Missing trial "+dir);
    const store=ProjectStore.readOnly(dir);
    const runs=readdirSync(join(dir,"runs")).filter(f=>f.endsWith(".json")).map(f=>store.getRun(f.slice(0,-5))!)
      .sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    return runs.filter(r=>!options.skipRuns?.has(r.id)).map((r,i)=>{
      const calls=r.toolCalls, models=r.modelCalls??[];
      const proposal=r.proposalId && store.getProposal(r.proposalId) as unknown as ProposalRecord;
      const round=t.prompts.findIndex(p=>p===r.request.text)+1;
      const ref=r.request.referenceIds.join(",")===(round===1?"ref-0001":t.followup?.ref??"");
      // Reconstruct from the original base even after later edits or rejection.
      const intact=proposal && proposal.baseRevision<=store.info().maxRevision &&
        store.getRevision(proposal.baseRevision).snapshotId===r.baseSnapshot;
      const base=proposal && intact && round ? store.loadWorldAtRevision(proposal.baseRevision):undefined;
      const draft=proposal && base ? buildPreviewWorld(base,
        {changes:proposal.changes.map(c=>({...c,status:"pending"}))},
        meta=>store.loadObjectVersion(meta),true) : undefined;
      const scores:Partial<ReturnType<typeof scoreTrial>>=draft ? scoreTrial(t,draft,round as 1|2,base) : {};
      if(draft)options.onDraft?.(draft,round as 1|2,i+1);
      let widthErrorVox:number|undefined;
      if(id==="dome" && draft && base) {
        const previous=capWidths(base),actual=capWidths(draft);
        if(arm==="baseline" || arm==="workspace" || arm==="sdk")options.examples?.push({arm,turn:i+1,round,previous,actual});
        if(round===2)widthErrorVox=widthError(actual,stretchWidths(previous,25));
      }
      const usage=(key:string)=>models.some(m=>m.usage?.[key]!==undefined)
        ? models.reduce((n,m)=>n+(m.usage?.[key]??0),0):undefined;
      const input=usage("prompt_tokens"),cached=usage("prompt_cache_hit_tokens");
      return {arm,id,runId:r.id,turn:i+1,round:round||"custom",ref,mode:r.codingWorkspace===true?"workspace":r.codingWorkspace||"baseline",
        backend:r.backend,model:r.model,effort:r.effort,status:r.status,review:proposal?proposal.status+(intact?"":" (base lost)"):"none",
        modelSeconds:Math.round(models.reduce((n,m)=>n+m.ms,0)/1000),
        seconds:Math.round((Date.parse(r.finishedAt??r.createdAt)-Date.parse(r.createdAt))/1000),
        git:r.codingWorkspace ? [r.gitBefore,r.gitAfter].map(h=>h?.slice(0,7)??"-").join("→"):undefined,
        modelCalls:r.modelCalls?.length,tools:calls.length,errors:calls.filter(c=>c.error).length,
        tokens:usage("total_tokens"),cached,uncached:input!==undefined && cached!==undefined ? input-cached:undefined,
        output:usage("completion_tokens"),widthErrorVox,
        ...scores,
        trajectory:calls.map(c=>{
          const args=c.arguments as Record<string,unknown>|null;
          const detail=c.name==="bash" ? String(args?.command??"").split("\n")[0].slice(0,70) :
            c.name==="build_object"?args?.file:c.name==="calculate"?args?.use??args?.saveAs:c.name==="render_view"?args?.view:undefined;
          return c.name+(detail?"("+String(detail).replace(/[\x00-\x1f\x7f-\x9f]/g," ")+")":"")+(c.error?"!":"");
        }).join(" → ")};
    });
}
