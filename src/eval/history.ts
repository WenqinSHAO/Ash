// Aggregate recorded dispatches, including failures. Do not replay saved code,
// rebuild worlds, or infer historical tool availability from today's schemas.
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {basename, join} from "node:path";
import {buildObjectEditToolSchemas, buildToolSchemas, correctionTool,
  geographicTools, planTools, procedureTools} from "../agent/tools.ts";
import type {RunRecord} from "../store/project.ts";
import type {Procedure} from "../agent/procedures.ts";
import type {ProposalRecord} from "../agent/changes.ts";
import type {StackBuilder} from "../core/stack.ts";

const stackMethods = ["set","get","clear","fillLayer","box","sphere","ellipsoid","cylinder",
  "cone","stamp","rect","circle","ellipse","line","polygon","mirrorX","mirrorY","mirrorZ"] satisfies (keyof StackBuilder)[];

const emptyCount=()=>({calls:0,errors:0,runs:0,runsWithError:0,runsWithLaterSuccess:0});
type Run = Pick<RunRecord,"id"|"backend"|"model"|"status"|"createdAt"|"toolCalls"|"sceneContext">;
type Saved = Pick<Procedure,"id"|"planId"|"runId"|"watched"|"kind"|"parent"|"cases">;
type Project = {name:string; runs:Run[]; procedures:Saved[]; proposals:Pick<ProposalRecord,"status"|"supersededBy">[]};

function read(dir:string,file:string) {
  return JSON.parse(readFileSync(join(dir,file),"utf8"));
}
function records(dir:string) {
  return existsSync(dir) ? readdirSync(dir).filter(f=>f.endsWith(".json")).sort().map(f=>read(dir,f)) : [];
}

export function readProjects(root:string):Project[] {
  const dirs=existsSync(join(root,"project.json")) ? [root] :
    readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>join(root,d.name))
      .filter(dir=>existsSync(join(dir,"project.json"))).sort();
  if (!dirs.length) throw Error("Choose an Ash project or a directory containing projects.");
  return dirs.map(dir=>{
    const workspace=join(dir,"workspace");
    return {name:basename(dir),runs:records(join(dir,"runs")),proposals:records(join(dir,"proposals")),
      procedures:existsSync(join(workspace,"procedures.json")) ? read(workspace,"procedures.json") : []};
  });
}

function summary(runs:Run[]) {
  const calls=runs.flatMap(r=>r.toolCalls);
  return {runs:runs.length,runErrors:runs.filter(r=>r.status==="error").length,
    calls:calls.length,toolErrors:calls.filter(t=>t.error).length};
}

// Compare the next calculation within each run. A repeated error category
// is observable even when we cannot tell if the next question was the same.
function calculatorHistory(runs:Run[]) {
  const counts=()=>({errors:0,withNext:0,nextSameCategory:0});
  const categories={missingField:counts(),nonFinite:counts(),queryLimit:counts(),legacyAmbiguous:counts()};
  const help={index:0,example:0,failed:0,followingCalculations:0,followingErrors:0};
  const reuse={starts:0,readAtStart:0,readLater:0,scratchReads:0,saves:0,savesAfterRead:0};
  const refinement={patches:0,rewrites:0,tests:0,errors:0,matchingSaves:0,changedPreviews:0,explicitSaves:0};
  let calls=0,errors=0;
  for(const run of runs) {
    const lead=run.sceneContext?.calculationLead;
    if(lead)reuse.starts++;
    let readLead=false,readScratch=false,calculated=false;
    let previous:ReturnType<typeof counts>|undefined, pendingHelp=false;
    for(const t of run.toolCalls) {
      const args=t.arguments as {action?:unknown;topic?:unknown;id?:unknown;saveAs?:unknown;code?:unknown}|null;
      if(t.name==="procedures" && args && (args.action==="refine" || args.action==="test" || args.action==="save_revision")) {
        if(args.action==="test")refinement.tests++;
        if(args.action==="refine") {
          if(args.code===undefined)refinement.patches++;
          else refinement.rewrites++;
        }
        if(t.error)refinement.errors++;
        else if(args.action==="save_revision")refinement.explicitSaves++;
        else if(args.action==="refine") {
          try {
            const result=JSON.parse(t.resultText??"");
            if(result.procedure?.id)refinement.matchingSaves++;
            else if(result.revisionId)refinement.changedPreviews++;
          } catch { /* Clipped result. Do not infer the decision. */ }
        }
      }
      if(t.name==="procedures" && !t.error && args) {
        if(lead && !readLead && (args.action==="read" && args.id===lead || args.action==="list" && args.topic===lead)) {
          if(calculated)reuse.readLater++;
          else reuse.readAtStart++;
          readLead=true;
        }
        if(args.action==="read" && typeof args.id==="string" && args.id.startsWith("repeat:") && !readScratch) {
          reuse.scratchReads++;
          readScratch=true;
        }
      }
      if(t.name==="procedures" && args?.action==="api") {
        if(t.error)help.failed++;
        else {
          if(args.topic===undefined)help.index++;
          else help.example++;
          pendingHelp=true;
        }
      }
      if(t.name!=="calculate")continue;
      calculated=true;
      if(!t.error && args?.saveAs) {
        reuse.saves++;
        if(readScratch)reuse.savesAfterRead++;
      }
      calls++;
      if(t.error)errors++;
      if(pendingHelp) {
        help.followingCalculations++;
        if(t.error)help.followingErrors++;
        pendingHelp=false;
      }
      const error=t.error??"";
      const category=/Undefined field|Cannot read properties of undefined/.test(error) ? categories.missingField :
        error.includes("Non-finite number") ? categories.nonFinite :
        error.includes("1,024 scene query limit exceeded") ? categories.queryLimit :
        error.includes("Invalid query or 1,024 query limit exceeded") ? categories.legacyAmbiguous : undefined;
      if(previous) {
        previous.withNext++;
        if(previous===category)previous.nextSameCategory++;
      }
      if(category)category.errors++;
      previous=category;
    }
  }
  return {calls,errors,help,categories,reuse,refinement};
}

export function auditHistory(projects:Project[]) {
  const runs=projects.flatMap(p=>p.runs);
  const times=runs.map(r=>r.createdAt).sort();
  const schemas=[...buildToolSchemas(true), ...buildObjectEditToolSchemas(true),
    ...geographicTools(true), ...planTools(true), ...procedureTools(true), correctionTool()];
  const tools=new Map<string,ReturnType<typeof emptyCount>>();
  for (const t of schemas) tools.set(t.function.name,emptyCount());
  const methods=new Map<string,number>();
  const scriptMethods=new Map<string,number>(stackMethods.map(name=>[name,0]));
  const artifactReads={fresh:0,partial:0,stale:0,provisional:0,unclassified:0};
  const calculationInputs={attempts:0,successes:0,selectedAttempts:0,selectedSuccesses:0};
  let successfulScriptsWithSource=0;
  for(const r of runs) {
    const seen=new Set<string>(), failed=new Set<string>(), followed=new Set<string>();
    for(const t of r.toolCalls) {
      const row=tools.get(t.name) ?? emptyCount();
      row.calls++;
      if(t.error) {
        row.errors++;
        if(!failed.has(t.name))row.runsWithError++;
        failed.add(t.name);
      } else if(failed.has(t.name) && !followed.has(t.name)) {
        // A later success may address a different target or subproblem.
        row.runsWithLaterSuccess++;
        followed.add(t.name);
      }
      if(!seen.has(t.name))row.runs++;
      seen.add(t.name);
      tools.set(t.name,row);
      const args=t.arguments as {id?:unknown; input?:unknown; inputKeys?:unknown; code?:unknown}|null;
      if(t.name==="read_artifact" && !t.error && typeof args?.id==="string" && args.id) {
        // Historical results may have been clipped. Never guess freshness.
        let page;
        try {page=JSON.parse(t.resultText ?? "")} catch {page=null}
        if(page?.provisional===true)artifactReads.provisional++;
        else if(page?.stale===true && page.freshCount>0)artifactReads.partial++;
        else if(page?.stale===true)artifactReads.stale++;
        else if(page?.stale===false)artifactReads.fresh++;
        else artifactReads.unclassified++;
      }
      if(t.name==="calculate" && typeof args?.input==="string") {
        calculationInputs.attempts++;
        if(!t.error)calculationInputs.successes++;
        if(Array.isArray(args.inputKeys)) {
          calculationInputs.selectedAttempts++;
          if(!t.error)calculationInputs.selectedSuccesses++;
        }
      }
      // A lexical mention once per submitted program. Loops, comments and
      // unreachable branches make actual invocation counts unknowable here.
      const code=args?.code;
      if(typeof code!=="string")continue;
      if(t.name==="run_script" && !t.error) {
        successfulScriptsWithSource++;
        // The builder can have any variable name. Identically named methods
        // on other receivers (e.g. Map.set) may also match.
        const names=new Set([...code.matchAll(/\.\s*(\w+)\s*\(/g)].map(m=>m[1]));
        for(const name of names)if(scriptMethods.has(name))scriptMethods.set(name,scriptMethods.get(name)!+1);
      }
      if(t.name!=="calculate")continue;
      const names=new Set([...code.matchAll(/\bscene\s*\.\s*(\w+)\s*\(/g)].map(m=>m[1]));
      for(const name of names)methods.set(name,(methods.get(name)??0)+1);
    }
  }
  const procedures=projects.flatMap(p=>p.procedures.map(proc=>{
    const uses=p.runs.flatMap(r=>r.toolCalls.filter(t=>{
      if(t.name!=="calculate" || t.error)return false;
      const a=t.arguments as {use?:string;uses?:string[]}|null;
      return a?.use===proc.id || (Array.isArray(a?.uses) && a.uses.includes(proc.id));
    }).map(()=>r.id));
    return {project:p.name,id:proc.id,kind:proc.kind,scope:proc.planId?"plan":"project",watched:!!proc.watched,
      ...(proc.parent ? {parent:proc.parent,testCount:1+(proc.cases?.length??0)} : {}),
      successfulReferences:uses.length,otherRuns:new Set(uses.filter(id=>id!==proc.runId)).size};
  }));
  const proposals=projects.flatMap(p=>p.proposals);
  const outcomes=new Map<string,number>();
  for(const p of proposals) {
    const key=p.supersededBy?"superseded":p.status;
    outcomes.set(key,(outcomes.get(key)??0)+1);
  }
  const models=new Map<string,Run[]>();
  for (const r of runs) {
    const key=r.backend+" / "+r.model;
    if(!models.has(key))models.set(key,[]);
    models.get(key)!.push(r);
  }
  return {first:times.at(0),last:times.at(-1),...summary(runs),
    projects:projects.map(p=>({project:p.name,...summary(p.runs)})),
    models:[...models].map(([model,group])=>({model,...summary(group)})),
    proposalRecords:proposals.length,outcomes:Object.fromEntries(outcomes),
    tools:[...tools].map(([name,row])=>({name,...row})).sort((a,b)=>b.calls-a.calls || a.name.localeCompare(b.name)),
    calculationSourcesMentioning:Object.fromEntries([...methods].sort((a,b)=>b[1]-a[1])),
    successfulScriptsWithSource,scriptSourcesMentioning:Object.fromEntries(scriptMethods),
    artifactReads,calculationInputs,calculator:calculatorHistory(runs),procedures};
}
