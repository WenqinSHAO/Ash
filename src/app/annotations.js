import { fitColour, rotateBox } from "/reference-geometry.js";
// The image and SVG share one fitted rectangle. Persist normalized coordinates
// only, so zoom, image dimensions and screen density never affect saved marks.
const tools={whole:"Note",point:"Point",line:"Line",arrow:"Arrow",box:"Box",polygon:"Polygon"};
const hints={
  whole:"Describe how to use the whole image.",
  point:"Click a landmark or detail.",
  line:"Draw between two points. Add a measurement in the note.",
  arrow:"Draw from the origin towards the subject.",
  box:"Draw across opposite corners.",
  polygon:"Click each corner, then finish the outline.",
};
const sources={user:"You",confirmed:"Confirmed",suggested:"Ash · review"};
const style=`
#markEditor{width:min(1480px,97vw);height:94dvh;max-height:97dvh;max-width:98vw;background:var(--panel);color:var(--text);border:1px solid #625a4e;padding:0}
#markEditor::backdrop{background:#080807d9}
#markEditor[open]{display:grid;grid-template-rows:auto 1fr}
#markEditor .bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:9px 12px;border-bottom:1px solid var(--line)}
#markEditor .bar b,#markEditor small{font:11px/1.5 var(--mono);letter-spacing:.04em}
#markEditor .bar b{color:var(--accent);max-width:38ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#markEditor .spacer{flex:1}
#markEditor .work{display:grid;grid-template-columns:1fr minmax(290px,26%);min-height:0}
#markEditor .surface{display:grid;grid-template-rows:auto 1fr auto;min-width:0;min-height:0}
#markVisuals{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);min-height:0}
#markVisuals.split{grid-template-columns:repeat(2,minmax(0,1fr))}
#markSide{position:relative;background:#151513;border-left:2px solid var(--line)}
#markScene,#markTraces{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;image-rendering:pixelated}
#markEditor .review [data-shape]{display:none}
#markEditor .review:before{content:"REFERENCE";font:11px var(--mono);letter-spacing:.08em;color:var(--accent)}
#markMatch{pointer-events:none;image-rendering:pixelated}
#markResults .check{margin:10px 0;border-top:1px solid var(--line);padding-top:10px;overflow-wrap:anywhere}
#markResults .check p{margin:7px 0}
#markEditor input[type=range]{accent-color:var(--accent);padding:0}
#markStage{overflow:auto;background-color:#121211;background-image:radial-gradient(#393936 1px,transparent 1px);background-size:16px 16px;display:grid;place-items:safe center;min-height:0}
#markFrame{position:relative;user-select:none;touch-action:none}
#markFrame img,#markOverlay{position:absolute;inset:0;width:100%;height:100%;display:block}
#markOverlay{overflow:visible}
#markEditor .guide{padding:9px 12px;color:var(--muted);border-top:1px solid var(--line);font-size:12px}
#markEditor .panel{border-left:1px solid var(--line);overflow:auto;padding:14px;min-width:0}
#markEditor label,#markEditor small{display:block;color:var(--muted)}
#markEditor label{font-size:12px;margin:9px 0}
#markEditor input:not([type=checkbox]),#markEditor textarea,#markEditor select{font:13px/1.4 system-ui;width:100%;padding:6px 8px;background:var(--bg);border:1px solid var(--line);display:block;margin-top:3px;color:var(--text)}
#markEditor textarea{resize:vertical;min-height:56px}
#markEditor .actions{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}
#markEditor .entry{width:100%;text-align:left;padding:9px;margin:0 0 5px;overflow-wrap:anywhere;white-space:normal}
#markEditor .entry[aria-current=true]{border-color:var(--accent);background:#423329}
#markEditor .entry small{font-size:10px}
#markEditor .suggested small{color:var(--amber)}
#markEditor .confirmed small{color:var(--green)}
#markEditor .warning{color:var(--red);overflow-wrap:anywhere}
#markEditor hr{border:0;border-top:1px solid var(--line);margin:14px 0}
#markEditor output{overflow-wrap:anywhere;display:block;margin-bottom:8px}
#markEditor .subtle{font-size:12px;color:var(--muted)}
#markEditor .title{display:flex;align-items:center;justify-content:space-between;gap:4px}
#markEditor .title strong{font:600 12px var(--mono);letter-spacing:.09em;text-transform:uppercase}
@media(max-width:760px){#markEditor .work{grid-template-columns:1fr;grid-template-rows:55% 45%}#markEditor .panel{border-top:1px solid var(--line)}#markEditor .bar{padding:6px;gap:3px}#markEditor button{padding:4px 6px}}
`;

function selectionTarget({raw,pin,hits}) {
  if(pin) return {instanceIds:[pin.instanceId],worldMetres:pin.worldMetres};
  if(raw.kind==="group") return {groupId:raw.groupId};
  if(raw.kind==="part") return {objectId:raw.objectId,partId:raw.partId,...(raw.instanceId?{instanceIds:[raw.instanceId]}:{})};
  if(raw.kind==="object" && raw.objectIds.length===1) return {objectId:raw.objectIds[0]};
  const ids=raw.instanceIds ?? hits?.map(h=>h.instanceId);
  if(ids?.length && ids.length<=32) return {instanceIds:ids};
}

function describe(t) {
  return [t.groupId,t.objectId,t.partId,t.instanceIds?.join(", "),t.worldMetres?.map(n=>Number(n.toFixed(3))).join(", ")].filter(Boolean).join(" · ");
}

export function createAnnotations({state,fetchJson,refreshState,toast,attach,compare}) {
  const dialog=document.createElement("dialog");
  dialog.id="markEditor";
  dialog.setAttribute("aria-label","Reference annotations");
  dialog.innerHTML=`<style>${style}</style>
    <div class="bar"><b id="markRef"></b><span class="spacer"></span>
      <button id="markCompare">Compare scene</button><button id="markAsk">Ask Ash to annotate</button><button id="markAttach">Attach image</button>
      <button id="markClose" aria-label="Close reference">✕</button></div>
    <div class="work">
      <div class="surface">
        <div class="bar" id="markTools"><span class="spacer"></span>
          <button id="markVisibility">Hide marks</button>
          <button id="markOut" aria-label="Zoom out">−</button><button id="markFit">Fit</button><button id="markIn" aria-label="Zoom in">+</button>
        </div>
        <div id="markVisuals">
          <div id="markStage"><div id="markFrame"><img draggable="false" alt=""><img id="markMatch" draggable="false" alt="Registered scene" hidden><svg id="markOverlay"></svg></div></div>
          <div id="markSide" hidden><img id="markScene" alt="Current scene seen from above"><svg id="markTraces"></svg></div>
        </div>
        <div class="guide" id="markHint"></div>
      </div>
      <div class="panel">
        <output id="markError" class="warning" role="alert"></output>
        <div id="markInspection" hidden>
          <div class="title"><strong id="markStatus"></strong><button class="primary" id="markAudit">Ask Ash to compare</button></div>
          <p class="subtle" id="markRegistration"></p>
          <label id="markBlend" hidden>Reference ↔ Scene<input id="markMix" type="range" min="0" max="100" value="50"></label>
          <div id="markResults"></div>
        </div>
        <div id="markForm" hidden>
          <div class="title"><strong id="markKind"></strong><small id="markSource"></small></div>
          <div id="markDraw" class="actions"><button id="markUndo">Undo corner</button><button id="markFinish">Finish polygon</button></div>
          <label id="markRotation" hidden>Clockwise · <span id="markAngleRead"></span><input type="range" id="markAngle" min="-90" max="90" step=".5"></label>
          <div id="markFitting" hidden><button id="markSample">Fit colour</button><small id="markFitInfo"></small></div>
          <label>What is this?<input id="markLabel" maxlength="80" placeholder="e.g. Walnut cabinet"></label>
          <label>How should Ash use it?<select id="markIntent">
            <option value="observe">Observation</option><option value="match">Match closely</option>
            <option value="layout">Preserve layout</option><option value="appearance">Appearance only</option>
            <option value="inspire">Inspiration</option><option value="invent">Free to invent</option>
          </select></label>
          <label>Note for Ash<textarea id="markNote" rows="3" maxlength="480" placeholder="Keep the proportions. Invent the details."></textarea></label>
          <label>Scene link<select id="markTarget"></select></label>
          <label id="markXYZBox" hidden>World X, Y, Z in metres<input id="markXYZ" placeholder="1.25, 2, 0"></label>
          <label id="markAnchorBox" hidden><input type="checkbox" id="markAnchor"> Use for top-down plan alignment</label>
          <div id="markStale" class="warning"></div>
          <label id="markRelinkBox" hidden><input type="checkbox" id="markRelink"> I checked the changed target</label>
          <label>Comparison decision<select id="markDecision">
            <option value="">No decision</option><option value="track">Track a gap</option><option value="intentional">Keep an intentional difference</option>
          </select></label>
          <label>Related mark<select id="markPeer"></select></label>
          <div id="markRelated" class="actions"></div>
          <div class="actions">
            <button id="markSave" class="primary">Save</button><button id="markUse" title="Cite this mark and attach its image">Use in chat</button>
            <button id="markCite" title="Insert the mark ID alone, without attaching an image">Cite only</button>
            <button id="markRemove" class="reject">Delete</button><button id="markCancel">Cancel</button>
          </div><hr>
        </div>
        <div class="title"><strong id="markCount">Marks</strong></div>
        <p class="subtle" id="markIntro">Add a note for the whole image or draw around a detail. Select something in the scene before opening a reference to link it here.</p>
        <div id="markList"></div>
      </div>
    </div>`;
  document.body.append(dialog);
  const el=id=>dialog.querySelector("#mark"+id);
  const stage=el("Stage"),frame=el("Frame"),img=frame.querySelector("img"),svg=el("Overlay");
  const panel=dialog.querySelector(".panel");
  let ref,book,draft,dirty=false,saving=false,epoch=0,zoom=1,drawing=false,drag;
  const buttons={};
  for(const [key,title] of Object.entries(tools)) {
    const b=buttons[key]=document.createElement("button");
    b.textContent=title;
    b.dataset.shape=key;
    b.title=hints[key];
    b.onclick=()=>{if(canLeave()) edit({shape:key,points:[],intent:"observe",label:"",note:""})};
    el("Tools").insertBefore(b,el("Tools").querySelector(".spacer"));
  }

  // Comparison never writes a mark. A candidate only pre-fills the existing
  // editor where the user can check it against the image before saving.
  let comparing=false,sequence=0;
  function stopCompare() {
    comparing=false;
    sequence++;
    el("Compare").textContent="Compare scene";
    el("Inspection").hidden=true;
    el("Tools").classList.remove("review");
    el("Visuals").classList.remove("split");
    el("Side").hidden=el("Blend").hidden=el("Match").hidden=true;
    el("Ask").hidden=false;
    el("List").hidden=el("Count").hidden=false;
  }
  function comparisonRows(report,selected) {
    const {rows,calibration,frame:scene,revision}=report;
    el("Status").textContent="Accepted · r"+revision;
    el("Registration").textContent=calibration.reason+(calibration.heldOutMaxM!=null?
      " Worst held-out error "+calibration.heldOutMaxM+" m.":"");
    const blend=!!scene?.aligned;
    el("Visuals").classList.toggle("split",!!scene && !blend);
    el("Side").hidden=!scene || blend;
    el("Blend").hidden=el("Match").hidden=!blend;
    if(scene) {
      el(blend?"Match":"Scene").src=scene.url;
      el("Match").style.opacity=Number(el("Mix").value)/100;
    }
    const traces=el("Traces");
    traces.replaceChildren();
    const row=rows.find(m=>m.id===selected);
    const outlines=[];
    if(!blend && row && scene?.pixelsPerM && scene.centerM) {
      // Draw in the renderer's pixel frame, letterboxed exactly like the PNG.
      const [w,h]=scene.size, [cx,cy]=scene.centerM, k=scene.pixelsPerM;
      traces.setAttribute("viewBox","0 0 "+w+" "+h);
      const boxes=row.linked?[row.linked]:row.candidates.slice(0,row.warning?2:1).map(c=>c.xy);
      for(const [[x,y],[u,v]] of boxes) {
        const color=outlines.length?"#7cf2ff":"#ffb579";
        outlines.push(color);
        for(const [stroke,width] of [["#151618",6],[color,3]]) {
          const rect=document.createElementNS(svg.namespaceURI,"rect");
          for(const [key,val] of Object.entries({x:w/2+(x-cx)*k,y:h/2+(y-cy)*k,width:(u-x)*k,height:(v-y)*k,
            fill:"none",stroke,"stroke-width":width,"stroke-dasharray":row.linked?"none":"10 5"}))rect.setAttribute(key,val);
          traces.append(rect);
        }
      }
    }
    const list=el("Results");
    list.replaceChildren();
    function line(parent,tag,text,cls="") {
      const node=document.createElement(tag);
      node.className=cls;node.textContent=text;parent.append(node);
      return node;
    }
    if(!rows.length) line(list,"p","No marks yet. Ask Ash for a visual comparison, or add marks to look up scene features.");
    const priority=r=>r.id===selected?0:r.warning?1:2;
    const prioritized=rows.slice().sort((a,b)=>priority(a)-priority(b));
    for(const row of prioritized) {
      const card=line(list,"div","","check");
      const b=line(card,"button",row.id+" · "+row.label,"entry");
      b.setAttribute("aria-current",String(row.id===selected));
      b.onclick=()=>inspect(row.id);
      line(card,"small",[row.status,row.intent].join(" · "));
      if(row.warning)line(card,"p",row.warning,"warning");
      if(row.linked) {
        const linked=line(card,"div","Linked bounds "+row.linked.map(p=>p.join(", ")).join(" → ")+" m","subtle");
        if(row.id===selected && outlines.length)linked.style.color=outlines[0];
      }
      if(row.offsetXYM) line(card,"p","Scene centre minus mark centre (X, Y) "+row.offsetXYM.join(", ")+" m");
      if(row.id===selected) {
        const item=book.marks.find(m=>m.id===selected);
        if(item.note)line(card,"p",item.note);
        const change=(candidate)=>{
          stopCompare();edit(item);
          if(!candidate)return;
          const sel=el("Target"),value=JSON.stringify(candidate.target);
          if(![...sel.options].some(o=>o.value===value))sel.add(new Option(describe(candidate.target),value));
          sel.value=value;
          sel.dispatchEvent(new Event("input",{bubbles:true}));
          sel.focus();
        };
        line(card,"button","Edit / record decision").onclick=()=>change();
        if(row.candidates.length)line(card,"p","Possible matches · select to review");
        for(const [i,candidate] of row.candidates.entries()) {
          const btn=line(card,"button",candidate.label,"entry");
          line(btn,"small",describe(candidate.target)+" · "+candidate.xy.map(p=>p.join(", ")).join(" → ")+" m");
          if(!row.linked && outlines[i])btn.style.borderLeft="4px solid "+outlines[i];
          btn.onclick=()=>change(candidate);
        }
      }
    }
    el("Hint").textContent=scene ? (blend?"Plan overlay · use the slider to compare the two layers.":
      "Reference on the left · independent scene top view on the right. Scale and orientation may differ."):"No placements in the scene yet.";
    resize();
  }
  async function inspect(selected) {
    const seq=++sequence;
    const params=new URLSearchParams({projectId:book.projectId,ref:ref.id,snapshot:book.snapshot,version:book.version});
    if(selected)params.set("mark",selected);
    el("Compare").textContent="Loading…";
    try {
      const report=await fetchJson("/api/annotations/compare?"+params);
      if(seq!==sequence || !dialog.open)return;
      if(dirty) {el("Compare").textContent="Compare scene";return;}
      comparing=true;
      const item=book.marks.find(m=>m.id===selected);
      edit(item);
      el("Compare").textContent="Back to marks";
      el("Tools").classList.add("review");
      for(const field of ["Form","List","Count","Intro","Ask"])el(field).hidden=true;
      el("Inspection").hidden=false;
      comparisonRows(report,selected);
      const current=el("Results").querySelector('[aria-current=true]');
      if(current)current.scrollIntoView({block:"nearest"});
    } catch(e) {
      if(seq!==sequence)return;
      el("Compare").textContent=comparing?"Back to marks":"Compare scene";
      el("Error").textContent=e.message;
      panel.scrollTop=0;
    }
  }
  el("Compare").onclick=()=>{
    if(saving || dirty){el("Error").textContent="Save or cancel this mark first.";panel.scrollTop=0;return;}
    if(comparing) {
      stopCompare();
      edit(book.marks.find(m=>m.id===draft?.id));
    } else inspect(draft?.id);
  };
  el("Mix").oninput=()=>{el("Match").style.opacity=Number(el("Mix").value)/100};
  el("Audit").onclick=()=>{
    if(compare(ref,draft?.id)) {
      reset();
      document.getElementById("chatInput").focus();
    } else el("Error").textContent="Open from an empty Scene composer without a review target or other images.";
  };

  let rotateFrom,seeds;
  function geometryReset() {
    rotateFrom=null;
    seeds=null;
    el("Angle").value=0;
    el("AngleRead").textContent="0°";
    el("Sample").textContent="Fit colour";
    el("FitInfo").textContent="";
  }
  el("Angle").oninput=()=>{
    rotateFrom??=structuredClone(draft.points);
    const angle=Number(el("Angle").value);
    el("AngleRead").textContent=angle+"°";
    try {
      const points=rotateBox([img.naturalWidth,img.naturalHeight],rotateFrom,angle);
      draft.shape=angle?"polygon":"box";
      draft.points=angle?points:rotateFrom;
      el("FitInfo").textContent="Saves rotated boxes as editable polygons.";
      paint();
    } catch(e) {
      el("FitInfo").textContent=e.message;
      el("Angle").value=0;el("AngleRead").textContent="0°";
      draft.points=rotateFrom;draft.shape="box";paint();
    }
  };
  el("Sample").onclick=()=>{
    seeds=seeds?null:[];
    el("Sample").textContent=seeds?"Finish sampling":"Fit colour";
    el("FitInfo").textContent=seeds?"Click inside a flat colour. Add up to six points to include separated pieces.":"";
  };
  function sample(point) {
    if(!seeds || seeds.length>=6)return;
    const w=img.naturalWidth,h=img.naturalHeight;
    try {
      if(!w || w*h>8000000 || w>8192 || h>8192)throw Error("Choose an image up to 8 megapixels and 8192 px per side.");
      const canvas=document.createElement("canvas");
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(img,0,0);
      const result=fitColour(ctx.getImageData(0,0,w,h),[...seeds,point]);
      seeds.push(point);
      rotateFrom=null;
      draft.shape="polygon";
      draft.points=result.points;
      drawing=false;dirty=true;
      el("FitInfo").textContent=seeds.length+" samples · "+result.angle+"° · "+Math.round(result.fillFraction*100)+"% colour coverage. Check the edges before saving.";
      if(seeds.length===6) {seeds=null;el("Sample").textContent="Fit colour";}
      sync();paint();
    } catch(e) {el("FitInfo").textContent=e.message;}
  }

  function canLeave() {return !saving && (!dirty || confirm("Discard unsaved changes to this mark?"))}
  function reset() {stopCompare();epoch++;dialog.close();book=ref=draft=drag=null;dirty=saving=false;img.removeAttribute("src")}
  dialog.oncancel=e=>{e.preventDefault();if(canLeave())reset()};
  dialog.onkeydown=e=>e.stopPropagation();
  el("Close").onclick=()=>{if(canLeave())reset()};
  function use(text,withImage=true) {
    if(!canLeave()) return;
    const image=ref;
    reset();
    attach(withImage ? image : null,text);
  }
  el("Attach").onclick=()=>use("");
  el("Ask").onclick=()=>use("Suggest reference marks on "+ref.id+" for the important features and relationships. Flag uncertain matches for review. Leave the scene unchanged.");
  el("Use").onclick=()=>use(draft.id);
  el("Cite").onclick=()=>use(draft.id,false);
  el("Visibility").onclick=()=>{
    svg.hidden=!svg.hidden;
    svg.style.display=svg.hidden?"none":"block";
    el("Visibility").textContent=svg.hidden?"Show marks":"Hide marks";
  };

  function resize() {
    if(!dialog.open || !img.naturalWidth) return;
    const ratio=Math.min((stage.clientWidth-24)/img.naturalWidth,(stage.clientHeight-24)/img.naturalHeight)*zoom;
    frame.style.width=Math.max(1,ratio*img.naturalWidth)+"px";
    frame.style.height=Math.max(1,ratio*img.naturalHeight)+"px";
    el("Fit").textContent=zoom===1?"Fit":Math.round(zoom*100)+"%";
    paint();
  }
  function magnify(factor,x=stage.clientWidth/2,y=stage.clientHeight/2) {
    const b=stage.getBoundingClientRect(),old=frame.getBoundingClientRect();
    const left=(b.left+x-old.left)/old.width,top=(b.top+y-old.top)/old.height;
    zoom=Math.min(8,Math.max(1,factor));
    resize();
    const next=frame.getBoundingClientRect();
    stage.scrollBy(next.left+left*next.width-b.left-x,next.top+top*next.height-b.top-y);
  }
  el("Fit").onclick=()=>magnify(1);
  el("In").onclick=()=>magnify(zoom*1.5);
  el("Out").onclick=()=>magnify(zoom/1.5);
  stage.onwheel=e=>{
    e.preventDefault();
    const box=stage.getBoundingClientRect();
    magnify(zoom*(e.deltaY<0?1.2:1/1.2),e.clientX-box.left,e.clientY-box.top);
  };
  new ResizeObserver(resize).observe(stage);
  img.onload=resize;
  img.onerror=()=>{if(dialog.open) el("Error").textContent="Image unavailable."};

  async function open(image,id) {
    const token=++epoch;
    try {
      const result=await fetchJson("/api/annotations?ref="+encodeURIComponent(image.id));
      if(token!==epoch) return;
      if(result.projectId!==state.data.project.id || result.snapshot!==state.data.revision.snapshotId) {
        throw Error("Scene changed. Refresh the project before opening marks.");
      }
      book=result;
      const changed=ref?.id!==image.id;
      ref=image;
      el("Ref").textContent=[ref.id,ref.title].filter(Boolean).join(" · ");
      if(changed) {
        zoom=1;
        img.alt=ref.title || ref.id;
        img.src=ref.url;
      }
      state.walkKeys.clear();
      if(!dialog.open) dialog.showModal();
      edit(book.marks.find(m=>m.id===id));
      resize();
      if(changed) stage.scrollTo(0,0);
    } catch(e) {
      if(token!==epoch)return;
      if(dialog.open) el("Error").textContent=e.message;
      else toast(e.message,true);
    }
  }

  function populateLinks(m) {
    const select=el("Target");
    select.replaceChildren(new Option("No scene link",""));
    const choices=new Set();
    function add(label,target) {
      const value=JSON.stringify(target);
      if(!choices.has(value)) select.add(new Option(label,value));
      choices.add(value);
    }
    if(m.target) add(describe(m.target),m.target);
    for(const g of state.selections) {
      if(g.proposalId || g.sceneKey!==book.snapshot) continue;
      const t=selectionTarget(g);
      if(t) add("Selection · "+describe(t),t);
    }
    select.add(new Option("XYZ coordinates…","xyz"));
    for(const g of state.data.brief.groups) add("Group · "+g.label,{groupId:g.id});
    for(const o of state.data.world.objects) add("Model · "+o.id,{objectId:o.id});
    for(const i of state.data.world.instances) add("Instance · "+i.id,{instanceIds:[i.id]});
    select.value=m.target?JSON.stringify(m.target):"";
    el("XYZ").value=m.target?.worldMetres?.join(", ") || "";
    el("Relink").checked=false;
    const peer=el("Peer");
    peer.replaceChildren(new Option("No link to another image",""));
    el("Related").replaceChildren();
    for(const p of book.peers) {
      peer.add(new Option(p.ref+" · "+p.label+" · "+sources[p.source],p.id));
      if(!m.id || (p.peer!==m.id && p.id!==m.peer)) continue;
      const b=document.createElement("button");
      b.textContent="↗ "+p.ref+" · "+p.label;
      b.onclick=()=>{if(canLeave())open(state.data.references.find(r=>r.id===p.ref),p.id)};
      el("Related").append(b);
    }
    peer.value=m.peer||"";
  }

  function edit(m) {
    geometryReset();
    draft=m && structuredClone(m);
    dirty=false;
    drag=null;
    drawing=!!m && !m.id && m.shape!=="whole";
    el("Error").textContent="";
    el("Form").hidden=!m;
    el("Intro").hidden=!!m;
    if(m) {
      if(svg.hidden)el("Visibility").click();
      el("Kind").textContent=tools[m.shape]+" · "+(m.id||"New");
      el("Source").textContent=sources[m.source]||"";
      el("Label").value=m.label;
      el("Note").value=m.note;
      el("Intent").value=m.intent;
      el("Decision").value=m.decision||"";
      el("Anchor").checked=!!m.planSize;
      el("Remove").hidden=!m.id;
      el("Remove").textContent=m.source==="suggested"?"Dismiss":"Delete";
      el("Cite").hidden=el("Use").hidden=!m.id;
      populateLinks(m);
    }
    for(const [key,b] of Object.entries(buttons)) b.classList.toggle("active",m?.shape===key);
    el("Count").textContent="Marks · "+book.marks.length;
    el("List").replaceChildren();
    for(const item of book.marks) {
      const b=document.createElement("button"),small=document.createElement("small");
      b.className="entry "+item.source;
      b.setAttribute("aria-current",String(item.id===m?.id));
      small.textContent=[item.id,sources[item.source],item.link && item.link!=="current"?item.link:item.planSize?"anchor":item.decision||item.intent].join(" · ");
      b.append(item.label,small);
      b.onclick=()=>{if(canLeave())edit(item)};
      el("List").append(b);
    }
    panel.scrollTop=0;
    sync();
    paint();
    if(m?.shape==="whole" && !m.id)el("Label").focus();
    if(zoom>1 && m?.id && m.points.length) {
      const [[x,y]]=m.points;
      const box=frame.getBoundingClientRect(),windowBox=stage.getBoundingClientRect();
      stage.scrollBy(box.left+x*box.width/1000-windowBox.left-stage.clientWidth/2,
        box.top+y*box.height/1000-windowBox.top-stage.clientHeight/2);
    }
  }

  function sync() {
    const fresh=draft?.source==="suggested" && !dirty;
    el("Cancel").textContent=dirty || !draft?.id ? "Cancel" : "Done";
    const linked=draft?.target && JSON.stringify(draft.target)===el("Target").value;
    const stale=linked && draft.link!=="current";
    const target=el("Target").value;
    el("XYZBox").hidden=target!=="xyz";
    el("AnchorBox").hidden=draft?.shape!=="point" || (target!=="xyz" && !(target && JSON.parse(target).worldMetres));
    el("Rotation").hidden=drawing || !(draft?.shape==="box" || rotateFrom);
    el("Fitting").hidden=!["box","polygon"].includes(draft?.shape);
    if(draft)el("Kind").textContent=tools[draft.shape]+" · "+(draft.id||"New");
    el("Stale").textContent=!stale?"":draft.link==="missing"?"Target missing. Replace or remove the link.":"Target changed since this mark was saved.";
    el("RelinkBox").hidden=!stale || draft.link!=="changed";
    el("Save").textContent=fresh?"Confirm":draft?.id?"Save changes":"Save mark";
    el("Save").disabled=saving || drawing || !el("Label").value.trim() || (!!draft?.id && !fresh && !dirty) ||
      (stale && (draft.link==="missing" || !el("Relink").checked));
    el("Cite").disabled=el("Use").disabled=dirty;
    el("Remove").disabled=saving;
    el("Draw").hidden=!(drawing && draft.shape==="polygon");
    el("Finish").disabled=(draft?.points.length||0)<3;
    el("Undo").disabled=!draft?.points.length;
    el("Hint").textContent=drawing?hints[draft.shape]:draft && draft.shape!=="whole"?
      "Drag a handle to correct the shape. Scroll to zoom.":"Choose a tool or select a mark. Scroll to zoom and drag to pan.";
    svg.style.cursor=drawing?"crosshair":zoom>1?"grab":"default";
  }
  el("Form").oninput=()=>{dirty=true;sync()};
  el("Cancel").onclick=()=>edit();
  el("Undo").onclick=()=>{draft.points.pop();paint();sync()};
  el("Finish").onclick=()=>{drawing=false;sync();paint();el("Label").focus()};

  async function mutate(action) {
    if(saving || !draft) return;
    const token=epoch;
    const {projectId,snapshot,version,ref:refId}=book;
    const data={action,projectId,snapshot,version,ref:refId,id:draft.id};
    saving=true;
    sync();
    el("Form").inert=true;
    try {
      if(action==="save") {
        const value=el("Target").value;
        const xyz=el("XYZ").value.trim().split(/[,\s]+/).filter(Boolean).map(Number);
        const target=value==="xyz"?{worldMetres:xyz}:value?JSON.parse(value):undefined;
        Object.assign(data,{shape:draft.shape,points:draft.points,label:el("Label").value,
          note:el("Note").value,intent:el("Intent").value,peer:el("Peer").value||undefined,
          target,relink:el("Relink").checked,decision:el("Decision").value||undefined,
          planSize:!el("AnchorBox").hidden && el("Anchor").checked ? [img.naturalWidth,img.naturalHeight] : undefined});
      }
      const result=await fetchJson("/api/annotations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      await refreshState();
      if(token!==epoch) return;
      saving=false;
      await open(ref,result.ids[0]);
    } catch(e) {
      if(token!==epoch) return;
      saving=false;
      el("Error").textContent=e.message;
      panel.scrollTop=0;
      sync();
    } finally { el("Form").inert=false; }
  }
  el("Save").onclick=()=>mutate(draft.source==="suggested" && !dirty?"confirm":"save");
  el("Remove").onclick=()=>{
    if(draft.source==="suggested" || confirm("Delete this mark and its reference links?")) mutate("remove");
  };

  function paint() {
    if(!book || !frame.clientWidth) return;
    const w=frame.clientWidth,h=frame.clientHeight;
    svg.replaceChildren();
    function draw(tag,attrs,parent=svg) {
      const node=document.createElementNS(svg.namespaceURI,tag);
      for(const [name,value] of Object.entries(attrs)) node.setAttribute(name,value);
      parent.append(node);
      return node;
    }
    function render(m,active) {
      if(!m.points.length) return;
      const pts=m.points.map(([x,y])=>[x*w/1000,y*h/1000]);
      const [x,y]=pts[0];
      const color=active?"#ffb579":m.source==="suggested"?"#ffe182":"#99f7cd";
      const group=draw("g",{"data-id":m.id||"",cursor:drawing?"crosshair":"pointer"});
      let d="M"+pts.join(" L");
      if(m.shape==="box" && pts.length===2) d="M"+x+","+y+" H"+pts[1][0]+" V"+pts[1][1]+" H"+x+" Z";
      if(m.shape==="polygon" && !(active && drawing)) d+=" Z";
      if(m.shape==="arrow" && pts.length===2) {
        const [u,v]=pts[1],a=Math.atan2(v-y,u-x);
        for(const angle of [a-.48,a+.48]) d+=" M"+u+","+v+" L"+(u-14*Math.cos(angle))+","+(v-14*Math.sin(angle));
      }
      if(pts.length>1) for(const [stroke,width] of [["#151618",5],[color,2.5]]) {
        draw("path",{d,stroke,"stroke-width":width,fill:d.endsWith("Z")?color+"18":"none",
          "stroke-dasharray":m.source==="suggested"?"8 5":"none"},group);
      }
      if(m.id) {
        const text=m.id.slice(5)+(active || book.marks.length<=6?" · "+m.label.slice(0,22):"");
        const length=text.length*7+12,tx=Math.max(0,Math.min(w-length,x+9)),ty=y<26?y+10:y-25;
        draw("rect",{x:tx,y:ty,width:length,height:19,fill:"#181818ec",stroke:color},group);
        draw("text",{x:tx+6,y:ty+13,fill:color,"font-family":"monospace","font-size":11},group).textContent=text;
      }
      pts.forEach(([cx,cy],i)=>draw("circle",{cx,cy,r:active?6:4,stroke:"#171713","stroke-width":2,
        fill:color,...(active && !drawing && !comparing?{"data-handle":i,cursor:"move"}:{})},group));
    }
    if(!comparing || !draft?.id) for(const m of book.marks) if(m.id!==draft?.id)render(m,false);
    if(draft)render(draft,true);
  }

  function xy(e) {
    const b=frame.getBoundingClientRect();
    const scale=v=>Math.max(0,Math.min(1000,Math.round(v*10000)/10));
    return [scale((e.clientX-b.left)/b.width),scale((e.clientY-b.top)/b.height)];
  }
  frame.onpointerdown=e=>{
    if(saving || drag || (e.button!==0 && e.button!==1)) return;
    const p=xy(e),id=e.target.closest("[data-id]")?.dataset.id;
    if(comparing && id && e.button===0) {inspect(id);return;}
    if(comparing || e.button===1 || svg.hidden) drag={pan:true};
    else if(seeds) {sample(p);return;}
    else if(drawing) {
      dirty=true;
      if(draft.shape==="polygon") {
        if(draft.points.length<24) draft.points.push(p);
        if(draft.points.length===24)drawing=false;
      } else if(draft.shape==="point") {
        draft.points=[p];
        drawing=false;
      } else {
        const first=draft.points[0]||p;
        draft.points=[first,p];
        drag={handle:1,creating:true};
      }
      paint();sync();
    } else if(e.target.hasAttribute("data-handle")) drag={handle:Number(e.target.dataset.handle)};
    else if(id) {
      if(id!==draft?.id && canLeave()) edit(book.marks.find(m=>m.id===id));
    } else drag={pan:true};
    if(drag) {
      Object.assign(drag,{id:e.pointerId,x:e.clientX+stage.scrollLeft,y:e.clientY+stage.scrollTop});
      frame.setPointerCapture(e.pointerId);
    }
  };
  frame.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return;
    if(drag.pan) {
      stage.scrollTo(drag.x-e.clientX,drag.y-e.clientY);
      return;
    }
    if(rotateFrom)geometryReset();
    draft.points[drag.handle]=xy(e);
    dirty=true;paint();sync();
  };
  frame.onpointerup=frame.onpointercancel=e=>{
    if(drag?.id!==e.pointerId)return;
    if(drag.creating) {
      const [a,b]=draft.points;
      if(a.join()===b.join() || (draft.shape==="box" && (a[0]===b[0] || a[1]===b[1]))) draft.points.pop();
      else drawing=false;
      paint();sync();
    }
    drag=null;
  };
  function searchBox() {
    const wrap=document.createElement("div"),input=document.createElement("input"),results=document.createElement("div");
    input.type="search";
    input.placeholder="Find marks by label, note or link";
    input.setAttribute("aria-label",input.placeholder);
    input.maxLength=120;
    input.style.cssText="width:100%;padding:7px;background:var(--bg);border:1px solid var(--line);margin-bottom:7px";
    results.style.cssText="display:grid;gap:4px;margin-bottom:8px";
    let timer,seq=0;
    async function find(q,version,offset=0) {
      try {
        const page=await fetchJson("/api/annotations/search?q="+encodeURIComponent(q)+"&offset="+offset);
        if(seq!==version || !wrap.isConnected) return;
        results.querySelector(".more")?.remove();
        if(!page.total) results.textContent="No matching marks";
        for(const m of page.marks) {
          const b=document.createElement("button");
          b.textContent=m.ref+" · "+m.label;
          b.style.cssText="overflow-wrap:anywhere;text-align:left";
          b.onclick=()=>open(state.data.references.find(r=>r.id===m.ref),m.id);
          results.append(b);
        }
        if(page.nextOffset) {
          const b=document.createElement("button");
          b.textContent="More marks";
          b.className="more";
          b.onclick=()=>{b.disabled=true;find(q,version,page.nextOffset)};
          results.append(b);
        }
      } catch(e) { if(seq===version)results.textContent=e.message; }
    }
    input.oninput=()=>{
      clearTimeout(timer);
      const q=input.value.trim(),version=++seq;
      results.replaceChildren();
      if(q) timer=setTimeout(()=>find(q,version),150);
    };
    wrap.append(input,results);
    return wrap;
  }
  async function locate(id) {
    const project=state.data.project.id;
    try {
      const result=await fetchJson("/api/annotations/search?q="+encodeURIComponent(id));
      if(project!==state.data.project.id)return;
      const match=result.marks.find(m=>m.id===id);
      if(!match) return toast("This reference mark is no longer available.",true);
      await open(state.data.references.find(r=>r.id===match.ref),id);
    } catch(e) { toast(e.message,true); }
  }
  return {open,reset,searchBox,locate};
}
