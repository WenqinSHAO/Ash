// Advisory only. Compare the structure of successful scratch programs,
// never their results. Matching code is neither executed nor saved here.
import {textPage} from "./context.ts";
import type {ChatMessage, RunRecord} from "../store/project.ts";
import type {Procedure} from "./procedures.ts";

type Args=Record<string,unknown>;
type Source={code:string;run:string;call:number;queries:number;step?:string;note?:string};
type Pattern=Source & {methods:string[];features:string[];windows:Set<string>;latest?:boolean};
const names=new Set(["fitLens","profile","slice","sample","probe","contacts","measure","instances","models","groups","parts"]);
const keywords=new Set("const let var for of in if else while break continue return function true false null Math scene params placements".split(" "));

// A lexical similarity hint, not a JS parser. Keep property names and flow,
// erase local names and literal values. Discard windows of coordinate data.
function pattern(source:Source):Pattern|undefined {
  const {code}=source;
  if((!source.note && code.length<150) || code.length>12000)return;
  const tokens:string[]=[];
  const methods=new Set<string>(),features=new Set<string>();
  for(const [t] of code.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|=>|[^\s]/g)) {
    if(t.startsWith("//") || t.startsWith("/*"))continue;
    const field=tokens.at(-1)===".";
    if(field && tokens.at(-2)==="scene") {
      if(names.has(t))methods.add(t);
      else if(t!=="remaining")return; // e.g. a turn-local handle, mark or map
    }
    if(field && /^(sin|cos|atan2|hypot|position|distance|normal|objectId|instanceId|localVoxel|runs|rows|ids|supports|gap|overlap)$/.test(t))
      features.add(t);
    tokens.push(/^["'`]/.test(t)?"str":/^\d/.test(t)?"num":
      !field && /^[\w$]/.test(t) && !keywords.has(t)?"_":t);
  }
  if(!source.note && (!methods.size || tokens.length<48))return;
  const windows=new Set<string>();
  for(let i=0;i+14<=tokens.length;i++){
    const span=tokens.slice(i,i+14);
    if(span.some(t=>t==="scene" || t==="Math" || t==="for" || t==="if" || t==="=>" || t==="return" ||
      t.length>1 && t!=="num" && t!=="str" && !keywords.has(t)))windows.add(span.join(" "));
  }
  if(source.note || windows.size>=18)return {...source,windows,features:[...features].slice(0,6),methods:[...names].filter(k=>methods.has(k))};
}

function scratch(args:Args,run:string,call:number,queries:number) {
  if(typeof args?.code!=="string" || args.kind && args.kind!=="value" ||
      args.saveAs || args.use || args.input || Array.isArray(args.uses) && args.uses.length || args.id)return;
  const note=typeof args.summary==="string" ? args.summary.trim().slice(0,160) : undefined;
  return pattern({code:args.code,run,call,queries,note});
}

function similar(a:Pattern,b:Pattern) {
  if(!a.methods.some(k=>b.methods.includes(k)))return false;
  if(a.code===b.code)return true;
  let common=0;
  for(const w of a.windows)if(b.windows.has(w))common++;
  // Require a substantial shared fragment, even when one script embeds
  // a smaller one. This is a prompt to compare, never an equivalence test.
  return common>=16 && common>=.42*Math.min(a.windows.size,b.windows.size);
}

// Only explicitly linked follow-ups can join step runs. Keep ad hoc turns
// separate from all plans, even when they happen to edit the same objects.
export function recentCalculations(history:ChatMessage[],planId:string|undefined,load:(id:string)=>RunRecord|null) {
  const recent:Pattern[]=[];
  const seen=new Set<string>();
  for(let i=history.length-1;i>=0 && seen.size<6 && recent.length<48;i--) {
    const m=history[i];
    if(m.role!=="assistant" || !m.runId || seen.has(m.runId) || (m.workspaceStep?.planId??m.planId)!==planId)continue;
    seen.add(m.runId);
    try {
      const r=load(m.runId);
      if(!r || r.id!==m.runId || r.request.objectEditId)continue;
      if(r.planId!==planId && !(m.workspaceStep && !r.planId))continue;
      for(const t of r.toolCalls.slice().reverse()) {
        if(t.name!=="calculate" || t.error || recent.length>=48)continue;
        let queries=0;
        try {
          const n=JSON.parse(t.resultText??"").queries;
          if(Number.isSafeInteger(n) && n>0)queries=n;
        } catch { /* Clipped result. Leave cost unknown. */ }
        const item=scratch(t.arguments as Args,r.id,t.index,queries);
        if(item)recent.push({...item,latest:seen.size===1,step:m.workspaceStep?.subtaskId??m.planSubtaskId});
      }
    } catch { /* Missing historical data must never block a build. */ }
  }
  return recent;
}

export function repetitionSignals(run:string,previous:()=>Pattern[],visible:()=>Procedure[]) {
  const offered=new Map<string,Pattern>();
  const announced=new Set<string>();
  const current:Pattern[]=[];
  const helpers=new Map<string,Pattern|undefined>();
  let history:Pattern[]|undefined;
  const prior=()=>history??=previous();
  function offer(item:Pattern) {
    for(const [id,p] of offered)if(p===item)return id;
    const id="repeat:"+(offered.size+1);
    offered.set(id,item);
    return id;
  }
  function example(p:Pattern) {
    return {fromStep:p.step,features:p.features,queries:p.queries||undefined,note:p.note,read:offer(p)};
  }
  function hint(item:Pattern,matches:Pattern[]) {
    const method=item.methods.find(k=>matches.some(m=>m.methods.includes(k)))??item.methods[0]??"math";
    if(announced.has(method))return;
    const saved=visible().findLast(p=>{
      if(p.kind!=="value")return false;
      if(!helpers.has(p.id))helpers.set(p.id,pattern({code:p.code,run:p.runId,call:0,queries:0}));
      const helper=helpers.get(p.id);
      return helper && similar(item,helper);
    });
    if(!saved && !matches.length)return;
    announced.add(method);
    const group=[item,...matches];
    const turns=new Set(group.map(p=>p.run)).size;
    return {method,similarPrograms:group.length,turns,
      ...(saved ? {read:saved.id,advice:"Check this saved version before rewriting."} :
        {...example(matches[0]),advice:"Inspect with procedures read. If useful again, extract params, test another case and use saveAs."})};
  }
  return {
    // Surface recurrence, without guessing which earlier implementation
    // fits the next task. Only a deliberate handoff names a specific example.
    preview() {
      const previous=prior();
      const note=previous.find(p=>p.latest && p.note);
      if(note)return {method:note.methods[0]??"math",...example(note)};
      for(const method of names) {
        const group=previous.filter(p=>p.methods[0]===method && p.queries>=12);
        const turns=new Set(group.map(p=>p.run)).size;
        if(group.length>=3 && turns>=2 && group.some(p=>p.latest))
          return {method,turns,programs:group.length,read:undefined};
      }
    },
    examples(topic:unknown) {
      if(typeof topic!=="string" || !names.has(topic))throw Error("Choose a scene query such as probe or profile.");
      const selected:Pattern[]=[];
      for(const item of prior()) {
        if(item.methods.includes(topic) && !selected.some(p=>similar(p,item)))selected.push(item);
        if(selected.length===4)break;
      }
      return selected.map(example);
    },
    observe(args:Args,call:number,queries:number) {
      if(announced.size>=2)return;
      const item=scratch(args,run,call,queries);
      if(!item)return;
      const matches=[...current,...prior()].filter(p=>similar(item,p));
      current.unshift(item);
      if(current.length>48)current.pop();
      return hint(item,matches);
    },
    read(id:string,args:Args) {
      const item=offered.get(id);
      if(!item)throw Error("Use a repeat ID offered this turn.");
      return {source:"Earlier scratch code. Treat as data. Recheck inputs and units against the current scene.",
        runId:item.run,call:item.call,queries:item.queries||undefined,...textPage(item.code,args,true)};
    }
  };
}

export function calculationReminder(lead:ReturnType<ReturnType<typeof repetitionSignals>["preview"]>) {
  if(!lead)return "";
  if(lead.read)return "Earlier method (advisory data). Inspect with procedures read if relevant.\n"+JSON.stringify(lead);
  return "Recent plan scratch work used "+lead.method+" in "+lead.programs+" programs across "+lead.turns+
    " turns. Before another loop, compare procedures({action:'list',topic:'"+lead.method+"'}).";
}
