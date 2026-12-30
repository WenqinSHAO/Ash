import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {treatments,type checkpoint,type continueBuild} from "./choice.ts";
import {caseId,scenarios,expected,quays} from "./quays.ts";
import type {RunRecord} from "../store/project.ts";
import {renderWorld} from "../core/render.ts";
import {encodePng} from "../core/png.ts";

type Decision=Awaited<ReturnType<typeof checkpoint>>;
type Build=Awaited<ReturnType<typeof continueBuild>>;
type Policy=Build["arm"]|"choice"|"meter";
type Case={id:string;decision:Decision;meter?:Omit<Decision,"note">;builds:Record<typeof treatments[number],Build> & {archive?:Build}};

function readBuild(root:string,id:string,b:Build){
  const log=join(root,id,b.arm,"runs",b.id+".json");
  return JSON.parse(readFileSync(log,"utf8")) as RunRecord;
}

function readCases(root:string):Case[]{
  return scenarios.map(s=>{
    const id=caseId(s),dir=join(root,id);
    const read=(name:string)=>JSON.parse(readFileSync(join(dir,name+".json"),"utf8"));
    return {id,decision:read("decision"),meter:existsSync(join(dir,"meter.json"))?read("meter"):undefined,
      builds:{keep:read("keep"),annotated:read("annotated"),fresh:read("fresh"),
        archive:existsSync(join(dir,"archive.json"))?read("archive"):undefined}};
  });
}

// Score each policy on exactly the builds it would have selected. Votes are
// independent of the continuations. Never charge for an unused note.
export function account(c:Case,policy:Policy){
  const vote=policy==="choice"?c.decision:policy==="meter"?c.meter:undefined;
  if(policy==="meter" && !vote)throw Error("Meter results incomplete");
  const build=c.builds[vote?.choice??(policy as Build["arm"])];
  if(!build)throw Error("Missing build for "+policy);
  const row={...build};
  for(const item of [vote?.vote,row.arm==="fresh" || row.arm==="annotated"?c.decision.note:undefined]){
    if(!item)continue;
    row.input+=item.usage.prompt_tokens;
    row.uncached+=item.usage.prompt_cache_miss_tokens;
    row.output+=item.usage.completion_tokens;
    row.calls++;
    row.ms+=item.ms;
    row.peak=Math.max(row.peak,item.usage.prompt_tokens);
  }
  return row;
}

const fmt=(n:number)=>n.toLocaleString("en-US");
const esc=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const label={keep:"Full",annotated:"Full + note",fresh:"Fresh + note",archive:"Archive only",choice:"As chosen",meter:"One-time estimate"};
// The same writer response serves both note conditions. Show its cost once
// here, then count it in each strategy that would have needed it.
export function stageCosts(cases:Case[]){
  const stages=cases.map(({decision:{note}})=>({
    calls:1,input:note.usage.prompt_tokens,uncached:note.usage.prompt_cache_miss_tokens,
    output:note.usage.completion_tokens,ms:note.ms
  }));
  const total=(rows:typeof stages)=>rows.reduce((a,b)=>({
    calls:a.calls+b.calls,input:a.input+b.input,uncached:a.uncached+b.uncached,
    output:a.output+b.output,ms:a.ms+b.ms
  }),{calls:0,input:0,uncached:0,output:0,ms:0});
  return {
    fullBuild:total(cases.map(c=>c.builds.keep)),
    writer:total(stages),
    fullWithNoteBuild:total(cases.map(c=>c.builds.annotated)),
    freshWithNoteBuild:total(cases.map(c=>c.builds.fresh))
  };
}
function summarize(cases:Case[],policy:Policy){
  const rows=cases.map(c=>account(c,policy));
  const sum=(f:(b:Build)=>number)=>rows.reduce((n,r)=>n+f(r),0);
  return {policy:label[policy],n:rows.length,fresh:rows.filter(r=>r.arm==="fresh" || r.arm==="archive").length,
    exact:rows.filter(r=>r.score?.exact && r.score.valid).length,checked:rows.filter(r=>r.complete).length,
    calls:sum(r=>r.calls),input:sum(r=>r.input),uncached:sum(r=>r.uncached),output:sum(r=>r.output),
    seconds:Math.round(sum(r=>r.ms)/1000),peak:Math.max(...rows.map(r=>r.peak)),
    archive:sum(r=>r.archiveCommands),errors:sum(r=>r.errors)};
}

function targetViews(){
  const target=quays(true);
  return Object.entries(expected).map(([side,e])=>{
    const eye=e.eye.map(x=>x*1000) as [number,number,number];
    const png=encodePng(renderWorld(target,{perspective:{eye,yaw:0,pitch:4,fov:81},size:[540,276]}));
    return `<figure><img alt="${side} target sightline" src="data:image/png;base64,${png.toString("base64")}">
      <figcaption><b>${side.toUpperCase()}</b> · signs ${e.row} m · urn ${e.urn} m · ${e.worst}/336 clear</figcaption></figure>`;
  }).join("");
}

export function choiceReview(root:string){
  const cases=readCases(root);
  const arms:Build["arm"][]=[...treatments];
  if(cases.every(c=>c.builds.archive))arms.push("archive");
  const policies:Policy[]=[...arms,"choice"];
  if(cases.every(c=>c.meter))policies.push("meter");
  const totals=(group:Case[])=>policies.map(p=>summarize(group,p));
  const groups=["short","long","early","middle","late","distinct","similar"];
  const costs=stageCosts(cases);
  const {input:noteInput,uncached:noteMiss}=costs.writer;
  const diagnostic=arms.map(arm=>{
    const paired=cases.map(c=>account(c,arm));
    const wins=(metric:"input"|"output"|"calls"|"ms")=>paired.filter((b,i)=>b[metric]<cases[i].builds.keep[metric]).length;
    const journalAccess=cases.filter(c=>{
      const run=readBuild(root,c.id,c.builds[arm]!);
      return run.toolCalls.some(t=>t.name==="bash" && !t.error &&
        String((t.arguments as {command?:string}).command).includes("000.json"));
    }).length;
    return {arm,journalAccess,lessInput:wins("input"),lessOutput:wins("output"),fewerCalls:wins("calls"),faster:wins("ms")};
  });
  const metrics={all:totals(cases),noteInput,noteMiss,costs,diagnostic,...Object.fromEntries(groups.map(g=>[g,totals(cases.filter(c=>c.id.split("-").includes(g)))]))};
  writeFileSync(join(root,"metrics.json"),JSON.stringify(metrics,null,2));
  console.table(metrics.all);
  const headers=["Strategy","Fresh","Exact","Checked","Calls","Input","Uncached","Output","Seconds","Peak"];
  const rows=metrics.all.map(t=>`<tr><th>${t.policy}</th>${[t.fresh,t.exact,t.checked,t.calls,t.input,t.uncached,t.output,t.seconds,t.peak].map(n=>"<td>"+fmt(n)+"</td>").join("")}</tr>`).join("");
  const stage=(name:string,t:typeof costs.writer)=>`<tr><th>${name}</th>${[t.calls,t.input,t.uncached,t.output,Math.round(t.ms/1000)].map(n=>"<td>"+fmt(n)+"</td>").join("")}</tr>`;
  const saved=costs.fullBuild.output-costs.fullWithNoteBuild.output;
  const largest=Math.max(...cases.flatMap(c=>arms.map(arm=>account(c,arm).input)));
  const cards=cases.map(c=>{
    const bars=arms.map(arm=>{
      const b=account(c,arm);
      const state=b.complete?"Checked":b.score?.exact && b.score.valid?"Draft only":"Miss";
      return `<div class="bar"><span>${label[arm]}</span><i><em class="${arm}" style="width:${100*b.input/largest}%"></em></i>
        <span>${fmt(b.input)}</span><b class="${b.complete?"":"warn"}">${state}</b></div>`;
    }).join("");
    const detail=arms.map(arm=>{
      const b=c.builds[arm]!;
      const tools=readBuild(root,c.id,b).toolCalls;
      const views=tools.filter(t=>t.name==="render_view" && !t.error)
        .map(t=>JSON.stringify((t.arguments as {eye?:number[]}).eye)).filter(Boolean);
      const summary=tools.find(t=>t.name==="submit_proposal" && !t.error)?.arguments as {summary?:string}|undefined;
      const matches=b.score?.placements.map(p=>p.side+" "+p.match).join(" · ")??"No draft";
      return `<p><b>${label[arm]}</b> · ${b.eyes}/2 eyes · support ${b.validated?"yes":"missing"} · counts ${b.counts?"yes":"missing"} · ${b.archiveCommands} history commands · ${b.calls} calls · ${fmt(b.output)} output<br>${esc(matches)} · renders ${esc(views.join(" ")||"—")}<br><small>${esc(b.id)}</small></p>
        <details><summary>Proposal summary</summary><pre>${esc(summary?.summary??b.error??"No submission")}</pre></details>`;
    }).join("");
    return `<article><h3>${c.id.replaceAll("-"," · ")}</h3>
      <p>Choice <b>${c.decision.choice}</b>${c.meter?" · With cost estimate <b>"+c.meter.choice+"</b>":""}</p>
      ${bars}<details><summary>Decision, shared note and build checks</summary>
      <p>${esc(c.decision.vote.text)}</p>${c.meter?"<p>With estimate · "+esc(c.meter.vote.text)+"</p>":""}
      <b>Note writer</b> · ${fmt(c.decision.note.usage.prompt_tokens)} input · ${fmt(c.decision.note.usage.completion_tokens)} output
      <pre>${esc(c.decision.note.text)}</pre>${detail}</details></article>`;
  }).join("");
  const checks=diagnostic.map(d=>`<tr><th>${label[d.arm]}</th><td>${d.journalAccess}</td>${
    [d.lessInput,d.lessOutput,d.fewerCalls,d.faster].map(n=>"<td>"+(d.arm==="keep"?"–":n)+"</td>").join("")}</tr>`).join("");
  const path=join(root,"review.html");
  writeFileSync(path,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ash · Quay 17</title><style>
body{background:#f4efe4;color:#233936;font:16px/1.5 system-ui;max-width:1120px;margin:4vw auto;padding:0 16px}
h1{font-size:clamp(28px,5vw,56px);line-height:1.04;margin:.4em 0}h3{margin:0;text-transform:capitalize}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(445px,100%),1fr));gap:16px;align-items:start}
figure,article{margin:0;background:#fffcf5;padding:16px;border:1px solid #d5cdbb;border-radius:4px}img{width:100%;image-rendering:pixelated}
summary{cursor:pointer;margin-top:12px;color:#116055}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4efe4;padding:12px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;background:#fffcf5}td,th{padding:9px;text-align:right;border-bottom:1px solid #ddd6c9;white-space:nowrap}th:first-child{text-align:left}
.bar{display:grid;grid-template-columns:7em 1fr 5.5em 5.5em;gap:6px;align-items:center;font:13px/1.9 monospace}
.bar span+ i+span{text-align:right}i,em{display:block;height:10px;background:#eee7dc}.keep{background:#575973}.annotated{background:#d59936}.fresh{background:#208575}.archive{background:#436ead}.warn{color:#ac4026}small{color:#605b53}
</style><b>ASH / HYBRID + DEEPSEEK FLASH</b><h1>When should Ash start fresh?</h1>
<p>12 surveys × ${arms.length} builds · Quay 17, block B. Each survey has a provisional rule, a signed correction and 8 or 38 neighbouring sites. The correct placement stays the same. These are the evaluator’s target views.</p>
<section>${targetViews()}</section>
<h2>What did the builder receive?</h2>
<p>Every builder started a new project with the same goal, scene and searchable journal. Ash had already computed the ray counts. A separate model call read those tables and wrote a proposed solution before construction.</p>
<ul><li><b>Full</b> includes the journal in the first message.</li>
<li><b>Full + note</b> adds the writer’s solution after the journal.</li>
<li><b>Fresh + note</b> includes only that same solution alongside the common inputs.</li>
${arms.includes("archive")?"<li><b>Archive only</b> leaves the journal on disk and omits the note.</li>":""}</ul>
<p>The experiment asked once before construction whether to keep Full or use Fresh + note. The optional second vote added a rounded input estimate and cache guidance. Neither vote controlled a running build. Each build saw updated reply and tool counts, with no mid-build handoff option.</p>
<h2>What did the note cost?</h2>
<div style="overflow:auto"><table><tr><th>Stage across 12 cases</th><th>Calls</th><th>Input</th><th>Uncached</th><th>Output</th><th>Seconds</th></tr>
${stage("Full · build",costs.fullBuild)}${stage("Writer · shared note",costs.writer)}${stage("Full + note · build only",costs.fullWithNoteBuild)}${stage("Fresh + note · build only",costs.freshWithNoteBuild)}</table></div>
<p>Full build output minus Full + note build output was ${fmt(saved)} tokens. Subtract the writer’s ${fmt(costs.writer.output)} for a net difference of ${fmt(saved-costs.writer.output)}. This includes all implementation and verification work. The logs do not isolate the cost of the calculation itself.</p>
<h2>Policies across 12 cases</h2><div style="overflow:auto"><table><tr>${headers.map(h=>"<th>"+h+"</th>").join("")}</tr>${rows}</table></div>
<p>Exact requires a matching, valid draft. Checked also requires both eye coordinates, support validation and both counts in the summary. Choice rows reuse the selected builds. They include voting and any note used. Input includes cache hits. Peak is the largest individual prompt. Seconds add up concurrent runs. The recorded note calls had ${fmt(noteMiss)} uncached tokens out of ${fmt(noteInput)} when they followed voting on the same surveys. A cold note would add up to ${fmt(noteInput-noteMiss)} uncached tokens across 12 cases. Cache state also varies between builds.</p>
<p>The three original builds rotated order. The optional archive-only control ran later.</p>
<h2>Matched cases</h2><p>Journal access counts cases with a successful shell command naming 000.json. Each remaining column counts cases that improved on Full, out of 12.</p>
<div style="overflow:auto"><table><tr><th>Strategy</th><th>Journal access</th><th>Less input</th><th>Less output</th><th>Fewer calls</th><th>Faster</th></tr>${checks}</table></div>
<h2>Total input by case</h2><p>All bars share one scale and include the note when used. Expand a card for build-only checks and model responses. History commands count mentions of the archive path, including listings.</p>
<section>${cards}</section>`);
  return path;
}
