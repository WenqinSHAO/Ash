import {cases,type score} from "./intent.ts";
import type {Hints} from "../agent/observer.ts";

type Row=ReturnType<typeof score>&{arm:string;id:string;hints:Hints;failed:boolean;rejected:number};
type Counts={matched:number;extra:number;missed:number};
type Summary={arm:string;calls:number;failed:number;missingUsage:number;input:number;output:number;rules?:Counts;photos:Counts};
const esc=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const number=(n:number)=>n.toLocaleString("en-US");
function cell(c?:Counts){
  return c?`<td><b>${c.matched} / ${c.matched+c.missed}</b>${c.extra?`<small>+${c.extra} extra</small>`:""}</td>`:"<td>—</td>";
}
function result(r:Row){
  const values=[
    ...r.hints.rules.map(h=>[h.scope+(h.replaceId?" replaces "+h.replaceId:""),h.quote]),
    ...r.hints.references.map(h=>[h.ref+" · "+h.kind,h.quote])
  ];
  return `<section><b>${esc(r.arm)}</b>${values.map(([id,q])=>`<p><em>${esc(id)}</em>${esc(q)}</p>`).join("")||"<p>—</p>"}
${r.failed?"<small>Call failed</small>":""}${r.rejected?`<small>${r.rejected} discarded by checks</small>`:""}
${r.extra.length?"<small>Extra · "+esc(r.extra.join(", "))+"</small>":""}
${r.missed.length?"<small>Missed · "+esc(r.missed.join(", "))+"</small>":""}</section>`;
}
export function intentReview(rows:Row[],summaries:Summary[]){
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ash · What should carry forward?</title>
<style>
*{box-sizing:border-box}body{max-width:980px;margin:auto;padding:5vw 4vw;background:#f6f3eb;color:#173c36;font:16px/1.5 system-ui}
h1{font-size:clamp(28px,5vw,52px);line-height:1.04;letter-spacing:-.04em}p{max-width:75ch}table{width:100%;border-collapse:collapse;text-align:right}
td,th{padding:10px 6px;border-bottom:1px solid #ccc9ba}td:first-child,th:first-child{text-align:left}
small,em{display:block;color:#9c441a;font:13px/1.5 monospace}em{color:#387365}details{background:#fffdf7;margin:8px 0;padding:16px}
summary{cursor:pointer;font-weight:600}.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:18px}
section{overflow-wrap:anywhere;border-top:2px solid #89ab91;padding-top:8px}section p{font-size:14px}
@media(max-width:640px){.cols{grid-template-columns:1fr}table{font-size:13px}}
</style><main><em>ASH / DEEPSEEK FLASH / SYNTHETIC REPLAY</em><h1>What should carry forward?</h1>
<p>One player message at a time. Can Ash distinguish a standing rule from a temporary edit, and attach each observation to the right photo?</p>
<div style="overflow:auto"><table><tr><th>Method</th><th>Rules</th><th>Photo facts</th><th>Calls</th><th>Input</th><th>Output</th></tr>
${summaries.map(s=>`<tr><td>${esc(s.arm)}${s.failed||s.missingUsage?`<small>${s.failed} failed · ${s.missingUsage} missing usage</small>`:""}</td>${cell(s.rules)}${cell(s.photos)}<td>${s.calls}</td><td>${number(s.input)}</td><td>${number(s.output)}</td></tr>`).join("\n")}</table></div>
<p><b>Deterministic</b> uses structured fields from Ash’s photo parser. <b>Native</b> adds one isolated decision with the existing instruction tool. <b>Observer</b> quotes evidence for both tasks without tools. No scene was built or changed.</p>
<p><b>Photo supplement</b> replays a subset of observer calls after the experiment. Keep the parser’s fields and fill only gaps on messages with references. This row counts reused tokens and excludes all rule decisions.</p>
<h2>Inspect the evidence</h2><p>Each match requires a target, a field or replacement ID, and a key phrase. Existing project rule “Always use warm lighting.” Available scopes are the project, kitchen and market groups and the chair model. The parser also has three test pins. Expand a message to inspect the surviving quotes.</p>
${cases.map(c=>`<details><summary>${esc(c.input.text)}</summary>
<em>Expected · ${esc(c.expected.map(t=>t.key+" "+t.contains).join(" · ")||"no new entry")}</em>
<div class="cols">${rows.filter(r=>r.id===c.input.source).map(result).join("")}</div></details>`).join("\n")}
</main></html>\n`;
}
