import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {buildPreviewWorld,type ProposalRecord} from "../agent/changes.ts";
import type {World} from "../core/model.ts";
import {encodePng} from "../core/png.ts";
import {renderWorld,type RenderOptions} from "../core/render.ts";
import {ProjectStore} from "../store/project.ts";
import {plaza,type playPlaza} from "./plaza.ts";

type Row=Awaited<ReturnType<typeof playPlaza>>;
const cameras:Record<string,RenderOptions>={
  Plaza:{camera:{target:[-1100,0,2900],yaw:18,elevation:15,scale:0.020}},
  Street:{perspective:{eye:[0,6000,1600],yaw:0,pitch:4,fov:92}},
  Bell:{camera:{target:[-9500,0,5000],yaw:0,elevation:0,scale:0.11}},
  Urn:{camera:{target:[8000,1300,725],yaw:0,elevation:0,scale:0.18}},
  Oblique:{camera:{target:[8000,1300,725],yaw:30,elevation:32,scale:0.16}},
};

function views(w:World){
  return Object.entries(cameras).map(([name,options])=>{
    const bytes=encodePng(renderWorld(w,{...options,size:[480,320]}));
    return `<img alt="${name}" data-view="${name}" ${name==="Plaza"?"":"hidden"} src="data:image/png;base64,${bytes.toString("base64")}">`;
  }).join("");
}
const fmt=(n:number)=>n.toLocaleString("en-US");
const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

export function plazaReview(root:string,retest?:string){
  const trials=["reference","recovery","handoff"].map(mode=>({source:root,mode,title:mode}));
  if(retest)trials.push({source:retest,mode:"handoff",title:"Handoff retest"});
  const cases=trials.map(({source,mode,title})=>{
    const row:Row=JSON.parse(readFileSync(join(source,mode+".json"),"utf8"));
    const store=ProjectStore.readOnly(join(source,mode));
    const run=store.getRun(row.id)!;
    const proposal=row.proposal?store.getProposal(row.proposal) as unknown as ProposalRecord:undefined;
    const draft=proposal && buildPreviewWorld(store.loadWorldAtRevision(proposal.baseRevision),
      {changes:proposal.changes.map(c=>({...c,status:"pending"}))},m=>store.loadObjectVersion(m),true);
    const tools=run.toolCalls;
    const history=tools.filter(t=>t.name==="bash" && String((t.arguments as {command?:string})?.command).includes("/scene/history")).length;
    const renders=tools.filter(t=>t.name==="render_view" && !t.error).length;
    const builds=tools.filter(t=>t.name==="build_object" && !t.error).length;
    return {mode:title,row,draft,history,renders,builds,usage:(run.modelCalls??[]).map(c=>c.usage?.prompt_tokens??0)};
  });
  const peak=Math.max(36000,...cases.map(c=>c.row.peak));
  const longest=Math.max(1,...cases.map(c=>c.usage.length));
  const cards=cases.map(({mode,row,draft,history,renders,builds,usage})=>{
    const bars=usage.map((tokens,i)=>{
      const renewal=row.events.find(e=>e.afterCall===i);
      return `<i style="height:${100*tokens/peak}%" class="${renewal?"renew":""}" title="Call ${i+1} · ${fmt(tokens)} tokens${renewal?" · "+escape(renewal.reason):""}"></i>`;
    }).join("");
    const notes=row.events.map(e=>`<details><summary>After call ${e.afterCall} · ${escape(e.reason)} · ${e.draft?"draft":"before edits"}</summary><p>${escape(e.note??"Fresh context. No continuation note.")}</p></details>`).join("");
    return `<article><h2>${mode}</h2>${draft?views(draft):`<div class="missing">No submitted draft</div>`}
    <b>${row.score?.pass?"Passed all geometry checks":"Incomplete or mismatched"}</b>
    <p>${row.score?row.score.counts.join(" / ")+" clear rays per pane":"—"}</p>
    <div class="chart" style="grid-template-columns:repeat(${longest},1fr)"><span style="bottom:${3200000/peak}%"></span>${bars}</div>
    <p>${row.calls} calls · ${row.events.length+1} sessions · ${row.seconds}s</p>
    <dl>${[["Peak prompt",row.peak],["Uncached input",row.uncached],["Output",row.output],["Tool errors",row.errors],["Archive commands",history],["Object builds",builds],["Renders",renders]].map(([k,n])=>`<dt>${k}</dt><dd>${fmt(Number(n))}</dd>`).join("")}</dl>${notes}</article>`;
  }).join("");
  const path=join(root,"review.html");
  writeFileSync(path,`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ash · Market square</title><style>
*{box-sizing:border-box}body{max-width:1350px;margin:auto;padding:36px 4vw;background:#f7f3e9;color:#173b35;font:16px/1.45 system-ui}
small{font:600 13px monospace;letter-spacing:1px}h1,h2{letter-spacing:-.04em;margin:12px 0 8px}h2{text-transform:capitalize}
p{max-width:80ch;margin:6px 0 14px}main{display:grid;grid-template-columns:repeat(${trials.length},minmax(0,1fr));gap:14px}
.missing{aspect-ratio:3/2;display:grid;place-items:center;background:#f0eee6;margin-bottom:14px}article{background:#fffef9;padding:14px;border:1px solid #d5d4c6}img{background:#e6ebe3;width:100%;image-rendering:pixelated;margin-bottom:8px}
button{color:inherit;border:1px solid #879e95;background:transparent;padding:10px 16px;font:inherit;cursor:pointer;margin:4px 0 14px}
button[aria-pressed=true]{background:#173b35;color:white}
.chart{height:110px;display:grid;align-items:end;position:relative;background:#f0eee6;gap:1px}
.chart i{background:#327b70}.chart .renew{background:#c75624}.chart span{position:absolute;width:100%;border-top:1px dashed #9f5928}
dl{display:grid;grid-template-columns:1fr auto;font-variant-numeric:tabular-nums}dd{text-align:right}
details{border-top:1px solid #d5d4c6;padding:8px 0;overflow-wrap:anywhere;font-size:14px}summary{cursor:pointer}
details p{white-space:pre-wrap}@media(max-width:1100px){main{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:610px){main{grid-template-columns:1fr}}</style>
<small>ASH / SESSION STUDY</small><h1>One square, three ways to manage context</h1>
<p>Compare the submitted drafts from the same camera. Each bar is one model input, on a shared scale. Orange starts a fresh session. The dashed line marks 32,000 tokens. Expand a boundary to read the outgoing note.</p>
${retest?"<p>The original handoff run rejected two long notes. The separate retest passed concise notes directly and kept longer notes recoverable in the archive.</p>":""}
<nav>${Object.keys(cameras).map(name=>`<button aria-pressed="${name==="Plaza"}">${name}</button>`).join("")}</nav>
<main>${cards}</main><details><summary>Compare the starting scene and the evaluator’s target</summary><main><article>Start${views(plaza())}</article><article>Target${views(plaza(true))}</article></main></details>
<p>Passing requires the protected layout, optimal sign row, aligned urn, all 49 solid circular layers in the requested colours and no validation issues. Both radius conventions count. The target shows one convention. Archive commands mention /scene/history and can include directory listings. Renders count successful render_view calls. Inspecting the right views is a separate review question.</p>
<script>for(const b of document.querySelectorAll("button"))b.onclick=()=>{for(const t of document.querySelectorAll("button"))t.setAttribute("aria-pressed",String(t===b));for(const img of document.images)img.hidden=img.dataset.view!==b.textContent}</script></html>`);
  return path;
}
