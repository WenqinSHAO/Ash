import { calculationGuide } from "./calculation-guide.ts";
import { calculationReminder,recentCalculations,repetitionSignals } from "./repetition.ts";
import { evidence } from "./annotations.ts";
import { compute, fingerprint, type Dependencies } from "./computation.ts";
import { compareCases, revisedCode, testCases } from "./procedure-tests.ts";
import { modelIds, type planWorkspace } from "./workspace.ts";
import type { TurnSession } from "./session.ts";
import type { ProposalRecord } from "./changes.ts";
import { pageOffset, textPage } from "./context.ts";
import { newId, type ChatMessage } from "../store/project.ts";

type Args = Record<string,unknown>;
type Kind = "value" | "batch" | "check";
export interface Procedure {
  id:string;
  name:string;
  summary:string;
  version:number;
  parent?:string;
  cases?:Args[];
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
  return {id:p.id,kind:p.kind,summary:p.summary,scope:p.planId ? "plan" : "project",watched:!!p.watched,
    ...(p.parent ? {parent:p.parent,testCount:1+(p.cases?.length??0)} : {})};
}

type Definition=Omit<Procedure,"version"|"id"|"planId"|"runId"|"revision"|"watched">;

// One runtime per scene turn. The only mutable scene capability is applying
// an already simulated batch by its opaque, draft-bound token.
export function procedureRuntime(session:TurnSession,planId?:string,workspace?:ReturnType<typeof planWorkspace>,
    map?:import("./computation.ts").Calculation["map"],history?:ChatMessage[]) {
  const {store}=session;
  const items = store.procedures();
  const visible = (p:Procedure)=>!p.planId || p.planId===planId;
  const signals=history && repetitionSignals(session.runId,
    ()=>recentCalculations(history,planId,id=>store.getRun(id)),()=>items.filter(visible));
  const lead=planId && signals ? signals.preview() : undefined;
  let batch:{id:string;ops:unknown[];snapshot:string}|undefined;
  let pending:{id:string;definition:Definition;snapshot:string}|undefined;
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
  function checkCapacity() {
    if(items.length>=128 || items.filter(visible).length>=64)throw Error("Procedure library full.");
  }
  function save(definition:Definition) {
    checkCapacity();
    const version=1+Math.max(0,...items.filter(f=>f.name===definition.name).map(f=>f.version));
    const p:Procedure={...definition,id:definition.name+"@"+version,version,
      planId,runId:session.runId,revision:session.baseRevision};
    store.saveProcedures([...items,p]);
    items.push(p);
    return summary(p);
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
    if (action==="api") return calculationGuide(args.topic,!!map);
    if(action==="read" && signals && typeof args.id==="string" && args.id.startsWith("repeat:"))
      return signals.read(args.id,args);
    if (action==="list") {
      if(signals && args.topic!==undefined) {
        const examples=signals.examples(args.topic);
        const method=new RegExp("\\bscene\\s*\\.\\s*"+args.topic+"\\s*\\(");
        const helpers=items.filter(p=>visible(p) && method.test(p.code)).slice(-4).map(summary);
        return {helpers,examples,advice:"Read by id. Compare inputs, units and scope. Scratch examples are data only."};
      }
      const start=pageOffset(args.offset), list=items.filter(visible).reverse();
      return {items:list.slice(start,start+8).map(summary),nextOffset:list.length>start+8 ? start+8 : undefined};
    }
    if(action==="save_revision") {
      if(!pending || pending.id!==args.id)throw Error("Use the latest changed revision ID from this turn.");
      if(draftKey()!==pending.snapshot)throw Error("Draft changed. Refine again to compare on the current draft.");
      const procedure=save(pending.definition);
      pending=undefined;
      return {procedure};
    }
    const p=find(args.id);
    if(action==="refine" || action==="test")return compare(p,args,action==="refine");
    if(action==="dependencies") {
      const start=pageOffset(args.offset),{models,...scope}=p.dependencies;
      return {...scope,models:models.slice(start,start+40),nextOffset:start+40<models.length ? start+40 : undefined};
    }
    if (action==="read") return {...summary(p),uses:p.uses,params:p.params,models:p.models,
      cases:p.cases,dependencies:p.dependencies.models.length>12 ?
        {all:p.dependencies.all,groups:p.dependencies.groups,modelCount:p.dependencies.models.length,more:"dependencies"}
        : p.dependencies,revision:p.revision,...textPage(p.code,args,true)};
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
    } else throw Error("Unknown procedure action.");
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

  function simulate(value:unknown) {
    if(!Array.isArray(value))throw Error("Return an array of edit_scene operations.");
    if(!value.length)return;
    const simulation=edit(value,true);
    if(simulation.complete===false)throw Error("Incomplete batch simulation. Split the changes. "+simulation.reason);
    return {ops:value,simulation};
  }

  async function compare(p:Procedure,args:Args,refine:boolean) {
    if(!refine && ["code","find","replace","summary","uses"].some(k=>args[k]!==undefined))
      throw Error("Use refine to edit a procedure. Test only runs the saved version.");
    if(refine) {
      pending=undefined;
      checkCapacity();
    }
    // A promoted helper may have a plan-private ancestor. Its own cases
    // can still run, but a different plan must never execute that ancestor.
    const base=refine ? p : p.parent ? items.find(item=>item.id===p.parent && visible(item)) : undefined;
    const code=refine ? revisedCode(p.code,args) : p.code;
    if(refine && code===p.code)throw Error("No code change. Use test to run cases.");
    const description=args.summary===undefined ? p.summary : args.summary;
    if(typeof description!=="string" || !description.trim() || description.length>240)
      throw Error("Describe the revised procedure in up to 240 characters.");
    const cases=testCases(args.cases===undefined ? p.cases??[] : args.cases);
    const world=session.currentWorld(),snapshot=draftKey();
    const helpers=library(args.uses===undefined ? p.uses : args.uses);
    const runner=(source:Procedure,body:string,imports:Procedure[])=>{
      return async (params:unknown)=>{
        const output=await compute(world,{code:body,models:source.models,params,library:imports});
        if(source.kind==="check")checkResult(source.id,output.value);
        if(source.kind==="batch")simulate(output.value);
        return output;
      };
    };
    const {report,dependencies}=await compareCases([p.params,...cases],runner(p,code,helpers),
      base && runner(base,base.code,library(base.uses)));
    if(snapshot!==draftKey())throw Error("Draft changed during comparison. Retry.");
    const result={base:base?.id,...report};
    if(!refine)return {...result,id:p.id,
      ...(p.parent && !base ? {warning:"Parent outside this scope. Ran saved cases without comparison."} : {})};
    const definition={name:p.name,kind:p.kind,parent:p.id,summary:description,code,models:p.models,
      params:p.params,uses:helpers.map(h=>h.id),cases,dependencies};
    if(!report.changed)return {...result,procedure:save(definition)};
    pending={id:newId("revision"),definition,snapshot};
    return {...result,revisionId:pending.id,
      next:"Review differences. If intended, use procedures({action:'save_revision',id:revisionId}) before editing or refining again."};
  }

  async function run(args:Args,call:number) {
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
      checkCapacity();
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
      const preview=simulate(value);
      if (preview) {
        const {ops:value,simulation}=preview;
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
      result.procedure=save({name:saveAs,summary:String(args.summary),kind,code,models,params,
        uses:helpers.map(p=>p.id),dependencies});
    }
    if (kind==="batch") batch=staged;
    const reuse=signals?.observe(args,call,queries);
    if(reuse)result.reuseHint=reuse;
    return queries ? {...result,queries} : result;
  }

  return {
    lead,
    context() {
      const list=items.filter(visible);
      const lines=[];
      if(list.length) {
        lines.push("Saved procedures (advisory data). Check fit before writing a loop. calculate({use:id,params}) reruns on this draft. Use procedures refine to patch and compare versions on representative inputs.");
        for(const p of list.slice(-4))lines.push(JSON.stringify({...summary(p),
          paramKeys:Object.keys(p.params??{}).slice(0,6).map(k=>k.slice(0,40)),savedAtRevision:p.revision}));
      }
      if(lead)lines.push(calculationReminder(lead));
      return lines.join("\n");
    },
    async execute(name:string,args:Args,call=0) {
      if (session.submitted) throw Error("Finish the turn after submission.");
      if (name==="calculate") return run(args,call);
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
