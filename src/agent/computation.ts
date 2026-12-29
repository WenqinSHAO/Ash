import {fitLens} from "../core/optics.ts";
import { calculationHint } from "./calculation-guide.ts";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import type { World } from "../core/model.ts";
import type { Vec3 } from "../core/camera.ts";
import { instanceBoundsMetres, measure, probe, profile, voxelSlice } from "../core/spatial.ts";
import { boxesWorldBoundsMetres } from "../core/semantic.ts";
import { resolveGroups } from "../core/groups.ts";
import { placementContacts } from "../core/contacts.ts";
import { toHex } from "../core/color.ts";

type Args = Record<string,unknown>;
export type Dependencies = { models:string[]; all?:boolean; groups?:boolean };
export function fingerprint(world:World, deps:Dependencies) {
  const ids = deps.all ? Object.keys(world.objects).sort() : deps.models;
  const models = new Set(ids);
  return createHash("sha256").update(JSON.stringify([world.metersPerUnit,ids.map(id=>{
    const o = world.objects[id];
    return o ? [id,o.hash,o.density,o.parts] : null;
  }),world.instances.filter(i=>models.has(i.objectId)),...(deps.groups ? [world.groups] : [])])).digest("hex");
}

function point(p:unknown):Vec3 {
  if (!Array.isArray(p) || p.length!==3 || !p.every(Number.isFinite)) throw Error("Expected [x,y,z].");
  return p as Vec3;
}

// Selectors track every model read, including a model with zero placements.
// A scene-wide query can depend on the absence of an object.
function queries(world:World, models:string[]) {
  const deps:Dependencies = {models:[...models]};
  const entries = world.instances.map(i=>{
    const b = instanceBoundsMetres(world.objects[i.objectId],i,world);
    return {id:i.id,objectId:i.objectId,yaw:i.yaw,...b,center:b.min.map((x,k)=>(x+b.max[k])/2)};
  });
  const byId = new Map(world.instances.map(i=>[i.id,i]));
  let groups:ReturnType<typeof resolveGroups>|undefined;
  let contactsLeft = 12, lensesLeft = 24;
  function model(id:unknown) {
    if (typeof id!=="string" || !Object.hasOwn(world.objects,id)) throw Error("Unknown model ID.");
    if (!deps.models.includes(id)) deps.models.push(id);
    return world.objects[id];
  }
  function instance(id:unknown) {
    const item = typeof id==="string" && byId.get(id);
    if (!item) throw Error("Unknown placement ID.");
    model(item.objectId);
    return item;
  }
  function target(value:unknown) {
    return typeof value==="string" ? instance(value).id : point(value);
  }
  function groupRows() {
    deps.all = deps.groups = true;
    return groups ??= resolveGroups(world);
  }
  function select(filter:unknown) {
    if (filter===undefined) { deps.all=true; return entries; }
    if (typeof filter==="string") {
      model(filter);
      return entries.filter(i=>i.objectId===filter);
    }
    if (!filter || typeof filter!=="object" || Object.keys(filter).length!==1) throw Error("Use a model ID or {group:id}.");
    const group = groupRows().find(g=>g.group.id===(filter as Args).group);
    if (!group) throw Error("Unknown group.");
    return entries.filter(i=>group.members.has(i.id));
  }
  function call([name,a,b,c,d]:unknown[]) {
    switch (name) {
      case "instances": return select(a);
      case "models":
        deps.all=true;
        return Object.values(world.objects).map(o=>({id:o.id,dimensions:[o.w,o.d,o.h],density:o.density}));
      case "groups": return groupRows().map(({group,members,bounds})=>({...group,bounds,count:members.size}));
      case "parts": {
        const i=instance(a), o=world.objects[i.objectId];
        return (o.parts ?? []).map(p=>({...p,bounds:boxesWorldBoundsMetres(o,p.boxes,[i],world)}));
      }
      case "measure": return measure(world,target(a),b===undefined ? undefined : target(b));
      case "profile": {
        const result=profile(world,point(a),point(b),c);
        if (Array.isArray(c)) c.forEach(model);
        else deps.all=true;
        return result;
      }
      case "probe": {
        if (typeof c!=="number") throw Error("Specify a ray length in metres.");
        let view=world;
        if (d!==undefined) {
          if (!Array.isArray(d) || !d.length) throw Error("Provide model IDs for the probe filter.");
          const included = new Set(d.map(id=>model(id).id));
          view = {...world,instances:world.instances.filter(i=>included.has(i.objectId))};
        } else deps.all=true;
        return probe(view,point(a),point(b),c);
      }
      case "fitLens": {
        if(--lensesLeft<0) throw Error("Compare up to 24 fixed viewpoints per calculation.");
        deps.all=true;
        const camera=a as Args;
        if(!camera || typeof camera.yaw!=="number")throw Error("Supply {eye,yaw,pitch,fov}.");
        return fitLens(world,{eye:point(camera.eye),yaw:camera.yaw,pitch:camera.pitch as number,fov:camera.fov as number},b,c);
      }
      case "slice": return voxelSlice(model(a),b,c);
      case "sample": {
        const o=model(a), xyz=point(b);
        if (!xyz.every((v,k)=>Number.isInteger(v) && v>=0 && v<[o.w,o.d,o.h][k])) throw Error("Outside the local voxel grid.");
        const [x,y,z]=xyz, color=o.voxels[x+o.w*(y+o.d*z)];
        return color ? toHex(color) : null;
      }
      case "contacts": {
        if (--contactsLeft<0) throw Error("At most 12 contact queries. Select up to 12 placement IDs before mapping scene.contacts, then continue with the next batch.");
        deps.all=true;
        const {supports,touches,complete}=placementContacts(world,instance(a).id);
        return {supports,touches,complete};
      }
      default: throw Error("Unknown query.");
    }
  }
  const include = new Set(models.map(id=>model(id).id));
  return {call,deps,placements:entries.filter(i=>include.has(i.objectId))};
}

const queryLimit=1024;
const entry = fileURLToPath(new URL("./calculator.mjs",import.meta.url));
export interface Calculation {
  code:string;
  models:string[];
  params?:unknown;
  rows?:Args;
  library?:{id:string;code:string}[];
  map?:(id:unknown,args:unknown)=>unknown;
  mark?:(id:unknown)=>unknown;
  result?:(id:unknown)=>Pick<Computed,"value"|"dependencies">;
}
export interface Computed { value:unknown; dependencies:Dependencies; queries:number }

// The parent handles a bounded set of read-only requests against a single
// turn snapshot. Never send voxel arrays, host handles or environment data.
export function compute(world:World, task:Calculation):Promise<Computed> {
  const {code,models,params={},rows={},library=[]} = task;
  if (typeof code!=="string" || !code.trim() || Buffer.byteLength(code)>12000) throw Error("Provide calculation code up to 12 KB.");
  const api=queries(world,models);
  const input=JSON.stringify({code,queryLimit,library:library.map(({id,code})=>({id,code})),input:{placements:api.placements,params,rows}});
  if (Buffer.byteLength(input)>512000) throw Error("Use a smaller calculation input.");
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,["--permission","--allow-fs-read="+entry,"--disable-proto=throw",
      "--max-old-space-size=48","--max-semi-space-size=4","--no-addons",entry],{
      env:{},stdio:["pipe","pipe","ignore"],windowsHide:true
    });
    let count=0,bytes=0,buffer="",done=false;
    // Keep distinct recent calls only. No source scanning or scene data
    // leaves this run to construct the error hint.
    const recent:string[]=[];
    const timer=setTimeout(()=>finish("Calculation timed out."),2500);
    function finish(error?:string,value?:unknown) {
      if (done) return;
      done=true;
      clearTimeout(timer);
      child.stdin.destroy();
      child.kill("SIGKILL");
      if (error!==undefined) reject(Error(error));
      else resolve({value,dependencies:api.deps,queries:count});
    }
    child.on("error",err=>finish(err.message));
    child.on("close",()=>finish("Calculation stopped before returning a result."));
    child.stdin.on("error",err=>finish(err.message));
    child.stdout.on("error",err=>finish(err.message));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data",(chunk:string)=>{
      if (done) return;
      buffer+=chunk;
      if (buffer.length>100000) return finish("Calculation output too large.");
      if (!buffer.endsWith("\n")) return;
      try {
        const message=JSON.parse(buffer);
        buffer="";
        if (typeof message?.error==="string") return finish(calculationHint(message.error || "Calculation failed.",recent));
        if (Object.hasOwn(message,"value")) return finish(undefined,message.value);
        if (!Array.isArray(message.query)) return finish("Invalid scene query.");
        if (++count>queryLimit) {
          const hint=message.query[0]==="probe"
            ? "Start with a coarse ray grid. For multiple hits along one axis use scene.profile(from,to).runs."
            : message.query[0]==="profile"
              ? "Reuse one profile for all solids and gaps per line. Increase spacing between lines."
              : message.query[0]==="sample"
                ? "For occupancy use scene.slice(modelId,axis,index).rows. For colour cache samples and work in chunks."
                : "Cache repeated reads and narrow the selection.";
          return finish("1,024 scene query limit exceeded. "+hint+" Before each row check scene.remaining() and return partial results with the next index.");
        }
        const method=message.query[0];
        if (typeof method==="string" && method!==recent.at(-1)) {
          if (recent.length===2) recent.shift();
          recent.push(method);
        }
        let value:unknown;
        if(message.query[0]==="map") {
          if(!task.map)throw Error("Map data is available only in scratch calculations with geographic tools.");
          value=task.map(message.query[1],message.query[2]);
          api.deps.all=api.deps.groups=true;
        } else if (message.query[0]==="mark") {
          if (!task.mark) throw Error("Reference marks are available only in scratch calculations.");
          value=task.mark(message.query[1]);
          api.deps.all=api.deps.groups=true;
        } else if (message.query[0]==="result") {
          if (!task.result) throw Error("Turn results are available only in scratch calculations.");
          const prior=task.result(message.query[1]);
          // Propagate reads through chained results and into saved plan rows.
          const deps=prior.dependencies;
          if (deps.all) api.deps.all=true;
          if (deps.groups) api.deps.groups=true;
          api.deps.models=[...new Set([...api.deps.models,...deps.models])];
          value=prior.value;
        } else value=api.call(message.query);
        const answer=JSON.stringify({value});
        bytes+=Buffer.byteLength(answer);
        if (bytes>4000000) return finish("Spatial query data exceeded 4 MB.");
        child.stdin.write(answer+"\n");
      } catch (e) { finish(e instanceof Error ? e.message : "Invalid calculation response."); }
    });
    child.stdin.write(input+"\n");
  });
}
