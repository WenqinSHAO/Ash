import type {studyReport} from "./field-study.ts";

// Standalone local review. Embed computed PNGs, never scripts or messages from a project.
export function studyReview(rows:ReturnType<typeof studyReport>,images:Map<string,string[]>) {
  const cases=[
    ["street",1,"Market signs","Straight-on view"],
    ["street",2,"Visibility from the street","Pedestrian view"],
    ["shapes",1,"The shared starting point","Tower profile"],
    ["shapes",2,"Transfer to a new shape","Urn profile"],
    ["tea",1,"Tabletop","Top view"],
    ["tea",2,"Rotated table","Top view"],
  ] as const;
  const cards=cases.map(([id,n,title,view])=>{
    const group=rows.filter(r=>r.id===id && r.round===n);
    if(!group.length)return "";
    const panels=group.map(r=>{
      const label=r.arm==="cold"?"Fresh files":r.arm==="workspace"?"Workspace":
        id==="shapes" && n===2?"Retained files":"Hybrid";
      const png=images.get([r.arm,id,r.turn].join("/"));
      const details=r.worstClear ? "Least clear window · "+r.worstClear+" rays clear" :
        r.grid===false ? "Grid mismatch" : r.profileErrorVox!==undefined ?
        "Average width error · "+r.profileErrorVox+" voxels" : "";
      const decision=["accepted","rejected","partial","pending"].includes(r.review)?r.review:"unscored";
      return `<article><header><b>${label} · turn ${r.turn}</b><span>${r.status==="ok"?decision:"error"}</span></header>
        ${png?png.map((data,i)=>`<img class="angle${i}" alt="${label} ${i?"oblique":view}" src="data:image/png;base64,${data}">`).join(""):"<p>No comparable proposal.</p>"}
        ${png?`<strong>${details}</strong><p>${view} ${r.view}% · Oblique ${r.oblique}% · Issues ${r.issues}</p>`:""}
        <footer>${r.seconds} s · ${r.modelCalls??"?"} model calls · ${r.errors} tool errors<br>${r.uncached?.toLocaleString("en-US")??"?"} uncached input tokens</footer>
        ${r.fixed===false?"<p>Changes outside the requested scope</p>":""}
        ${!r.ref?"<p>Reference selection differs from the trial</p>":""}
      </article>`;
    }).join("");
    return `<section><h2>${title}</h2><main>${panels}</main></section>`;
  }).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ash · Field study</title><style>
*{box-sizing:border-box}body{max-width:1100px;margin:auto;padding:32px 4vw;background:#f6f3eb;color:#173b35;font:16px/1.45 system-ui}
h1,h2{letter-spacing:-.04em;margin:28px 0 8px}small{font:600 13px monospace;letter-spacing:1px}p{max-width:78ch;margin:5px 0 15px}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(345px,100%),1fr));gap:15px}
article{background:#fffef9;padding:16px;border:1px solid #d5d4c6}header{display:flex;justify-content:space-between}
input{position:absolute;opacity:0}label{display:inline-block;padding:8px 14px;border:1px solid;cursor:pointer;margin-top:8px}
input:checked+label{color:#fff;background:#173b35}input:focus-visible+label{outline:3px solid #cc572d}
img{display:block;width:100%;max-width:480px;background:#e6ebe3;margin:10px auto;image-rendering:pixelated}
#primary:checked~section .angle1,#oblique:checked~section .angle0{display:none}
footer{padding-top:10px;border-top:1px solid #d5d4c6;font-size:14px;color:#425d55}
</style><small>ASH / FIELD STUDY</small><h1>Review the proposed scenes</h1>
<p>Switch both sides together. Percentages score changed pixels against the target. For the street follow-up, the primary camera is at eye level. For the urn, compare the neck, rim and foot before judging depth.</p>
<input type="radio" name="view" id="primary" checked><label for="primary">Primary view</label>
<input type="radio" name="view" id="oblique"><label for="oblique">Oblique</label>
${cards}<p>The report shows the submitted drafts before review. Custom requests appear only in the terminal report.</p></html>`;
}
