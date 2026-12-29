import { evidence } from "./annotations.ts";
import { compute, fingerprint, type Dependencies } from "./computation.ts";
import { modelIds, type planWorkspace } from "./workspace.ts";
import type { TurnSession } from "./session.ts";
import type { ProposalRecord } from "./changes.ts";
import { pageOffset, textPage } from "./context.ts";
import { newId } from "../store/project.ts";

type Args = Record<string,unknown>;
type Kind = "value" | "batch" | "check";
export interface Procedure {
  id:string;
  name:string;
  summary:string;
  version:number;
  planId?:string;
  runId:string;
  revision:number;
  code:string;
  kind:Kind;
  models:string[];
  params:unknown;
  uses:string[];
  dependencies:Dependencies;
  watched?:boolean;
}

function checkResult(id:string,value:unknown) {
  if (!Array.isArray(value) || !value.every(s=>typeof s==="string" && s.trim() && s.length<=300)) {
    throw Error("A check returns an array of issue strings (300 characters each), empty for success.");
  }
  return {id,issues:value.length,examples:value.slice(0,3) as string[]};
}

function summary(p:Procedure) {
  return {id:p.id,kind:p.kind,summary:p.summary,scope:p.planId ? "plan" : "project",watched:!!p.watched};
}

// One runtime per scene turn. The only mutable scene capability is applying
// an already simulated batch by its opaque, draft-bound token.
export function procedureRuntime(session:TurnSession,planId?:string,workspace?:ReturnType<typeof planWorkspace>,map?:import("./computation.ts").Calculation["map"]) {
  const {store}=session;
  const items = store.procedures();
  const visible = (p:Procedure)=>!p.planId || p.planId===planId;
  let batch:{id:string;ops:unknown[];snapshot:string}|undefined;
  const draftKey = ()=>fingerprint(session.currentWorld(),{all:true,groups:true,models:[]});
  const results=new Map<string,{value:unknown;dependencies:Dependencies;key:string;bytes:number}>();
  let retained=0;
  function recall(id:unknown) {
    const item=typeof id==="string" && results.get(id);
    if (!item) throw Error("Unknown or expired result. Use a resultId from this turn.");
    if (fingerprint(session.currentWorld(),item.dependencies)!==item.key)
      throw Error("Stale result. Recalculate against the current draft.");
    return item;
  }

  function find(id:unknown) {
    const p=items.find(p=>p.id===id && visible(p));
    if (!p) throw Error("Unknown procedure version. Use procedures({}) to list visible versions.");
    return p;
  }
  function library(uses:unknown) {
    if (!Array.isArray(uses)) throw Error("Specify an array of exact procedure versions.");
    const resolved = new Map<string,Procedure>();
    function visit(id:unknown) {
      const p=find(id);
      if (resolved.has(p.id)) return;
      if (p.kind!=="value" || p.models.length) throw Error("Compose value helpers using params and scene queries, without preset models.");
      if (resolved.size>=8) throw Error("Use at most eight helper functions.");
      resolved.set(p.id,p);
      p.uses.forEach(visit);
    }
    uses.forEach(visit);
    return [...resolved.values()];
  }
  function manage(args:Args) {
    const action=args.action ?? "list";
    if (action==="api") return {
      inputs:"params (JSON), placements (instances for models, empty if omitted), rows (optional plan artifact). No I/O. Use Math. 1,024 scene queries per run. scene.remaining() is free. Before each row, check it covers the row, otherwise return partial results and the next index.",
      scratch:"scene.mark(markId) reads one reference mark with normalized image points and scene links. Use scene.result(resultId) inside scratch code to reuse an earlier value this turn. compact:true returns a handle only. Save reusable keyed rows via id before editing.",
      instances:"scene.instances() or (modelId) or ({group:id}) returns [{id,objectId,yaw,min,max,center}] in metres. Z up. For a vertical move use anchor:'origin' and [min[0],min[1],newZ].",
      inspect:"scene.models() lists id, dimensions in voxels and density. scene.groups() returns group records with bounds and count. scene.parts(instanceId) returns local boxes and world bounds.",
      geometry:"scene.measure(idOrPoint,other?) returns min,max,size or distance,gap,overlap. scene.contacts(id) gives supports,touches,complete (12 maximum). scene.sample(modelId,[x,y,z]) returns hex or null for a local voxel.",
      lens:"scene.fitLens({eye,yaw,pitch,fov},[photoWidth,photoHeight],anchors) tests a fixed viewpoint. Angles in degrees, fov vertical. Provide 2–16 {worldMetres,at:[x,y],check?} pairs on photo 0–1000. Hold out a third with check:true. Reports equivalent focalMm, verticalFov, projected points, errors and obstructions. Max 24 fits.",
      slice:"scene.slice(modelId,axis,index) returns {u,v,density,rows}. A local voxel plane, independent of yaw. Remaining axes in xyz order increase from zero. rows[v][u] is '#' (solid) or '.' (empty). Example: return scene.slice('tower','z',4).rows.map(row=>row.split('#').length-1);",
      profile:"scene.profile(from,to,optionalModelIds) returns {axis,units,runs} for one axis in metres, up to 128 ascending [lo,hi) runs with length and instance ids. Empty ids = air, multiple = overlap. Example: return scene.profile([1,2,0],[1,2,3]).runs.filter(r=>!r.ids.length);",
      probe:"scene.probe(origin,direction,maxMetres,optionalModelIds) returns {hit,instanceId,objectId,position,normal,distance,localVoxel} or {hit:false}. Filter ground models to avoid self hits.",
      reuse:"Pass uses:['height@1'] and call scene.call('height@1',{x,y}) for a saved value helper without preset models. Helpers read explicit params and scene. Save with saveAs and summary. Invoke with use:'name@1'."
    };
    if (action==="list") {
      const start=pageOffset(args.offset), list=items.filter(visible).reverse();
      return {items:list.slice(start,start+8).map(summary),nextOffset:list.length>start+8 ? start+8 : undefined};
    }
    const p=find(args.id);
    if (action==="read") return {...summary(p),uses:p.uses,params:p.params,models:p.models,
      dependencies:p.dependencies,revision:p.revision,...textPage(p.code,args,true)};
    if (action==="promote") {
      if (library(p.uses).some(f=>f.planId)) throw Error("Promote the referenced helpers first.");
      if (p.planId && p.watched && items.some(x=>!x.planId && x.name===p.name && x.watched))
        throw Error("Unwatch one version before promotion.");
      delete p.planId;
    } else if (action==="watch" || action==="unwatch") {
      if (p.kind!=="check") throw Error("Only checks can run on submission.");
      const watch=action==="watch";
      const replaces=(x:Procedure)=>x.planId===p.planId && x.name===p.name;
      if (watch && !p.watched && items.filter(x=>visible(x) && x.watched && !replaces(x)).length>=6)
        throw Error("Unwatch a check first. Limit six per active workspace.");
      if (watch) for (const other of items) {
        if (replaces(other)) other.watched=false;
      }
      p.watched=watch;
    } else throw Error("Use list, read, promote, watch or unwatch.");
    store.saveProcedures(items);
    return summary(p);
  }

  function edit(ops:unknown[],dryRun:boolean) {
    const result=session.editSceneTool({ops,dryRun,...(dryRun ? {support:true} : {})},true);
    if (result.error) throw Error(result.text);
    const {created,updated,removed,checks,instanceCount}=JSON.parse(result.text);
    return {created:created.length,updated:updated.length,removed:removed.length,instanceCount,
      ...(checks ? {complete:checks.complete,counts:checks.counts,issues:checks.issues?.slice(0,4),reason:checks.reason} : {})};
  }

  async function run(args:Args) {
    const world=session.currentWorld();
    const saved=args.use===undefined ? undefined : find(args.use);
    if (saved && ["code","saveAs","kind","models","uses"].some(k=>args[k]!==undefined)) {
      throw Error("Use a saved version with params, or supply new code.");
    }
    const code=saved?.code ?? args.code;
    const kind=saved?.kind ?? args.kind ?? "value";
    if (kind==="batch") batch=undefined;
    if (typeof code!=="string" || (kind!=="value" && kind!=="batch" && kind!=="check")) {
      throw Error("Supply code or use an exact procedure version.");
    }
    if ((args.id!==undefined || args.input!==undefined) && !workspace) throw Error("Artifact rows require an approved plan.");
    if (args.id!==undefined && (kind!=="value" || session.hasNewEdits() || session.revisingProposalId || args.saveAs!==undefined)) {
      throw Error("Save artifact rows in a separate value calculation before editing.");
    }
    if (args.inputKeys!==undefined && args.input===undefined) throw Error("Supply an artifact input with inputKeys.");
    if (args.rowModels!==undefined) throw Error("Calculated rows inherit all dependencies automatically. Use separate calculations for independent results.");
    const input=args.input===undefined ? undefined : workspace!.input(args.input,world,args.inputKeys);
    const params=args.params ?? saved?.params ?? {};
    if (typeof params!=="object" || Array.isArray(params) || Buffer.byteLength(JSON.stringify(params))>4096)
      throw Error("Use a params object within 4 KB.");
    const models=modelIds(world,saved?.models ?? args.models);
    const helpers=library(saved?.uses ?? args.uses ?? []);
    const {saveAs}=args;
    if (saveAs!==undefined) {
      if (typeof saveAs!=="string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(saveAs) ||
          typeof args.summary!=="string" || !args.summary.trim() || args.summary.length>240) {
        throw Error("Use a short slug and describe the inputs, units and return value in summary.");
      }
      if (items.length>=128 || items.filter(visible).length>=64) throw Error("Procedure library full.");
      if (input) throw Error("Store code separately from plan data. Use params or scene queries.");
    }
    let marks:ReturnType<typeof store.loadAnnotations>|undefined;
    const {value,dependencies,queries}=await compute(world,{code,params,models,rows:input?.rows,library:helpers,
      map:saved || saveAs!==undefined ? undefined : map,
      mark:saved || saveAs!==undefined ? undefined : id=>{
        marks ??= store.loadAnnotations();
        const m=marks.marks.find(item=>item.id===id);
        if (!m) throw Error("Unknown reference mark.");
        return evidence(m,world);
      },
      result:saved || saveAs!==undefined ? undefined : recall});
    if (input) {
      if (!input.models.length) dependencies.all=dependencies.groups=true;
      dependencies.models=[...new Set([...dependencies.models,...input.models])];
    }
    let result:Args;
    let staged:typeof batch;
    if (kind==="batch") {
      if (!Array.isArray(value)) throw Error("Return an array of edit_scene operations.");
      if (value.length) {
        const simulation=edit(value,true);
        if (simulation.complete===false) throw Error("Incomplete batch simulation. Split the changes. "+simulation.reason);
        staged={id:newId("batch"),ops:value,snapshot:draftKey()};
        const sample=value.slice(0,3).map(({op,objectId,instanceId,id,at,yaw,anchor,count,spacing})=>
          ({op,objectId,instanceId,id,at,yaw,anchor,count,spacing:count>1 ? spacing : undefined}));
        result={batchId:staged.id,simulation,sample};
      } else result={operations:0};
    } else if (kind==="check") result=checkResult(saved?.id ?? String(saveAs ?? "scratch"),value);
    else if (args.id!==undefined) {
      const deps=dependencies.all || dependencies.groups ? [] : dependencies.models;
      result=workspace!.save(args,value,deps);
    } else {
      const bytes=Buffer.byteLength(JSON.stringify(value));
      const compact=args.compact===true || bytes>5000;
      result=compact ? {bytes,items:Array.isArray(value) ? value.length : undefined} : {value};
      if (compact || bytes>100 || value!==null && typeof value==="object") {
        const resultId=newId("r");
        results.set(resultId,{value,dependencies,key:fingerprint(world,dependencies),bytes});
        retained+=bytes;
        while (retained>512000) {
          const oldest=results.keys().next().value!;
          retained-=results.get(oldest)!.bytes;
          results.delete(oldest);
        }
        result.resultId=resultId;
        if (compact) result.reuse="Use scene.result('"+resultId+"') in scratch code this turn.";
      }
    }
    if (typeof saveAs==="string") {
      const version=1+Math.max(0,...items.filter(f=>f.name===saveAs).map(f=>f.version));
      const p:Procedure={id:saveAs+"@"+version,name:saveAs,version,summary:String(args.summary),
        planId,runId:session.runId,revision:session.baseRevision,kind,code,models,params,
        uses:helpers.map(p=>p.id),dependencies};
      store.saveProcedures([...items,p]);
      items.push(p);
      result.procedure=summary(p);
    }
    if (kind==="batch") batch=staged;
    return queries ? {...result,queries} : result;
  }

  return {
    context() {
      const list=items.filter(visible);
      return list.length ? "Saved procedures (advisory data). Use procedures({}) for all versions.\n"+
        list.slice(-4).map(p=>JSON.stringify(summary(p))).join("\n") : "";
    },
    async execute(name:string,args:Args) {
      if (session.submitted) throw Error("Finish the turn after submission.");
      if (name==="calculate") return run(args);
      if (name==="procedures") return manage(args);
      if (name!=="apply_batch" || !batch || args.batchId!==batch.id) throw Error("Preview this batch first.");
      if (draftKey()!==batch.snapshot) throw Error("Draft changed. Calculate the batch again.");
      const result=edit(batch.ops,false);
      batch=undefined;
      return {staged:true,...result};
    },
    async checks():Promise<ProposalRecord["procedureChecks"]> {
      const world=session.currentWorld(), results:NonNullable<ProposalRecord["procedureChecks"]>=[];
      const started=Date.now();
      for (const p of items.filter(p=>visible(p) && p.kind==="check" && p.watched)) {
        if (fingerprint(session.baseWorld,p.dependencies)===fingerprint(world,p.dependencies)) continue;
        try {
          if (Date.now()-started>3000) throw Error("Check time budget exhausted.");
          const output=await compute(world,{...p,library:library(p.uses)});
          const result=checkResult(p.id,output.value);
          // A branch taken only on the proposed geometry may query another
          // model. Keep both paths because acceptance can be partial.
          const deps=output.dependencies, old=p.dependencies;
          if (deps.all && !old.all || deps.groups && !old.groups || deps.models.some(id=>!old.models.includes(id))) {
            p.dependencies={...old,...deps,models:[...new Set([...old.models,...deps.models])]};
            store.saveProcedures(items);
          }
          results.push(result);
        } catch (e) {
          results.push({id:p.id,issues:0,examples:[],error:e instanceof Error ? e.message : "Check failed."});
        }
      }
      return results;
    }
  };
}
