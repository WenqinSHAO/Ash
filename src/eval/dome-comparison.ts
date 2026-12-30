import {capWidths,stretchWidths,trials,widthError,type DomeExample} from "./coding.ts";

// No pasted script, chat text or other untrusted project HTML in a report.
// The display uses the projection of actual voxels, never the source program.
export function domeComparison(examples:DomeExample[]) {
  const ideal=[[],capWidths(trials.dome.world(1)),capWidths(trials.dome.world(2))];
  const extent=Math.max(36,...examples.flatMap(e=>e.actual),...examples.flatMap(e=>e.previous));
  const height=Math.max(27,...examples.map(e=>e.actual.length+2));
  function panel(example:DomeExample,goal:number[]) {
    const {arm,turn,actual}=example;
    const err=widthError(actual,goal);
    const rows=Array.from({length:Math.max(actual.length,goal.length)},(_,z)=>{
      const a=actual[z]??0,b=goal[z]??0;
      const rect=(width:number,color:string)=>`<rect x="${-width/2}" y="${-z-1}" width="${width}" height="1" fill="${color}"/>`;
      return `<g><title>Layer ${z+1} · built ${+a.toFixed(2)} · goal ${+b.toFixed(2)}</title>${rect(Math.max(a,b),a>b?"#d85537":"#e7b243")}${rect(Math.min(a,b),"#14665e")}</g>`;
    }).join("");
    return `<article><header><b>${arm==="baseline"?"Native":arm==="sdk"?"SDK-first":"Workspace"}</b> <small>TURN ${turn}</small></header>
      <svg viewBox="${-extent/2} ${-height} ${extent} ${height+1}" aria-label="Centred front widths by layer">
        ${rows}<path stroke="#fefff6" stroke-width=".08" stroke-dasharray=".35 .4" d="M0 0 V-${height}"/>
      </svg><footer><strong>${err===undefined?"Height mismatch":err.toFixed(2)+" vox"}</strong> ${err===undefined?"":"average width error"} · ${actual.length} layers</footer></article>`;
  }
  const views=["Stretch the accepted shape","Match the ideal dome","Check the first build"];
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ash · Dome review</title>
<style>
*{box-sizing:border-box}body{background:#f5f2e8;color:#183c36;margin:0 auto;padding:4vw;max-width:1080px;font:16px/1.45 system-ui}
h1{font-size:clamp(28px,4vw,48px);line-height:1.04;letter-spacing:-.04em;margin:10px 0 24px}
small,header{font:600 13px monospace;letter-spacing:.06em}header{display:flex;align-items:center;justify-content:space-between}
input{position:absolute;opacity:0}label{cursor:pointer;display:inline-block;padding:10px 14px;border:1px solid #18594d;margin:0 6px 6px 0;font-weight:600}
input:checked+label{background:#183c36;color:white}input:focus-visible+label{outline:3px solid #d85537}
section{display:none}#v0:checked~.v0,#v1:checked~.v1,#v2:checked~.v2{display:block}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px}
article{background:#fffef8;padding:18px;border:1px solid #ccc9ba}b{font:700 19px system-ui}
svg{display:block;width:100%;margin:12px auto;background:#eef0e5}strong{font-size:20px}
i{display:inline-block;width:13px;height:13px;margin-right:6px}aside,footer{font-size:14px}
aside{margin:15px 0;display:flex;gap:20px;flex-wrap:wrap}p{max-width:78ch;margin:16px 0}
</style>
<small>ASH &nbsp; / &nbsp; BELL TOWER &nbsp; / &nbsp; FRONT PROFILE</small>
<h1>Did the dome keep its shape?</h1>
${views.map((v,i)=>`<input type="radio" name="view" id="v${i}" ${i===0?"checked":""}><label for="v${i}">${v}</label>`).join("")}
<aside><span><i style="background:#14665e"></i>Overlap</span><span><i style="background:#d85537"></i>Extra width</span><span><i style="background:#e7b243"></i>Missing width</span></aside>
${views.map((_,i)=>{
    const rows=examples.filter(e=>e.round===(i===2?1:2));
    return `<section class="v${i}"><p>${[
      "Each second proposal is compared with its own accepted profile stretched to 25 layers. Small steps can change when a curve is sampled again.",
      "The same proposals are compared with the hidden 25-layer target. This includes differences inherited from the first build.",
      "Each first proposal is compared with the 20-layer geometry behind the reference photo."
    ][i]}</p><main>${rows.map(e=>panel(e,i===0?stretchWidths(e.previous,25):ideal[e.round])).join("")||"No proposal for this round."}</main></section>`;
  }).join("")}
<p>Hover over a layer for its width. Each unit represents 10 cm. Profiles are centred to isolate shape. This check ignores placement, colour, depth and internal gaps.</p></html>`;
}
