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
#markEditor #markLabel,#markEditor #markNote{field-sizing:content;min-height:32px;max-height:150px;resize:vertical}
#markForm .title button{padding:3px 8px}
#markForm .actions:empty{display:none}
#markForm details{margin:10px 0;border-block:1px solid var(--line);padding:9px 0}
#markForm summary{font-size:12px;cursor:pointer;color:var(--muted)}
#markForm #markContext{font-size:12px;overflow-wrap:anywhere;color:var(--accent)}
#markEditor #markFeedback{min-height:44px}
#markAssist{padding:10px;background:#191917;border:1px solid var(--line)}
#markAssist label{margin:0 0 6px}
#markAssist p{font-size:12px;margin:6px 0;white-space:pre-wrap;overflow-wrap:anywhere}
#markChoices button,#markPicker button{white-space:normal;overflow-wrap:anywhere;text-align:left}
#markPicker{background:var(--panel);padding:14px;overflow:auto;min-width:0;overflow-wrap:anywhere;border-left:1px solid var(--line)}
#markPicker small{display:block;color:var(--accent);font:11px var(--mono);letter-spacing:.08em}
#markPicker p{font-size:13px;line-height:1.55}
#markPicker .preview{position:relative;margin:12px auto;max-height:38vh}
#markPicker .preview img,#markPicker .preview svg{position:absolute;width:100%;height:100%;inset:0;object-fit:contain}
#markPicker .preview svg{pointer-events:none}
#markPicker button{margin:4px 0}
#markPicker .choice{width:100%;padding:10px}
#markPicker .choice small{margin:4px 0}
body.linking-mark :is(section.chat,#reviewPanel,#viewModes,#fixtureTools,#lightButton,#editModeBar,.tabs button:not([data-tab=instances],[data-tab=objects])){display:none!important}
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

export function selectionTarget({raw,pin,hits}) {
  if(pin) return {instanceIds:[pin.instanceId],worldMetres:pin.worldMetres};
  if(raw.kind==="group") return {groupId:raw.groupId};
  if(raw.kind==="part") return {objectId:raw.objectId,partId:raw.partId,...(raw.instanceId?{instanceIds:[raw.instanceId]}:{})};
  if(raw.kind==="object") return raw.objectIds.length===1?{objectId:raw.objectIds[0]}:undefined;
  const ids=raw.instanceIds ?? hits?.map(h=>h.instanceId);
  if(ids?.length && ids.length<=32) return {instanceIds:ids};
}

function describe(t) {
  return [t.groupId,t.objectId,t.partId,t.instanceIds?.join(", "),t.worldMetres?.map(n=>Number(n.toFixed(3))).join(", ")].filter(Boolean).join(" · ");
}

export function createAnnotations({locate,state,fetchJson,refreshState,toast,attach,compare,pickScene}) {
  const dialog=document.createElement("dialog");
  dialog.id="markEditor";
  dialog.setAttribute("aria-label","Reference annotations");
  dialog.innerHTML=`<style>${style}</style>
    <div class="bar"><b id="markRef"></b><span class="spacer"></span>
      <button id="markLink" class="primary">Link to scene</button>
      <button id="markCompare">Compare scene</button><button id="markAttach">Attach to chat</button>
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
        <p id="markBusy" class="subtle" hidden>Ash is working. You can save links and notes now. Ask for a correction after this request.</p>
        <output id="markError" class="warning" role="alert"></output>
        <div id="markInspection" hidden>
          <div class="title"><strong id="markStatus"></strong><button class="primary" id="markAudit">Ask Ash to compare</button></div>
          <p class="subtle" id="markRegistration"></p>
          <label id="markBlend" hidden>Reference ↔ Scene<input id="markMix" type="range" min="0" max="100" value="50"></label>
          <div id="markResults"></div>
        </div>
        <div id="markForm" hidden>
          <div class="title"><strong id="markKind"></strong><small id="markSource"></small>
            <span id="markStep"><button id="markPrev" aria-label="Previous mark">‹</button> <button id="markNext" aria-label="Next mark">›</button></span></div>
          <div id="markDraw" class="actions"><button id="markUndo">Undo corner</button><button id="markFinish">Finish polygon</button></div>
          <div id="markContext"></div>
          <div class="actions"><button id="markPick">Pick in scene</button><button id="markUnlink">Unlink</button>
            <button id="markRedraw">Redraw</button></div>
          <div id="markChoices" class="actions"></div>
          <label>Label<textarea rows="1" id="markLabel" maxlength="80" placeholder="Optional with a note or scene link"></textarea></label>
          <label>Saved guidance<textarea id="markNote" rows="2" maxlength="480" placeholder="What matters here? A few words are enough."></textarea></label>
          <div id="markStale" class="warning"></div>
          <label id="markRelinkBox" hidden><input type="checkbox" id="markRelink"> I checked the changed target</label>
          <div class="actions">
            <button id="markSave" class="primary">Save</button><button id="markCancel">Cancel</button>
            <button id="markRemove" class="reject">Delete</button>
          </div>
          <div id="markAssist">
            <label>Ask Ash for a correction<textarea id="markFeedback" rows="2" maxlength="800" placeholder="e.g. Follow the green edge and leave out the road"></textarea></label>
            <button id="markRevise">Ask Ash</button>
            <button id="markRevert" hidden>Undo suggestion</button>
            <p id="markReply" role="status"></p>
          </div>
          <details id="markMore"><summary>Shape, coordinates &amp; intent</summary>
          <label id="markRotation" hidden>Clockwise · <span id="markAngleRead"></span><input type="range" id="markAngle" min="-90" max="90" step=".5"></label>
          <div id="markFitting" hidden><button id="markSample">Fit colour</button><small id="markFitInfo"></small></div>
          <label>How should Ash use it?<select id="markIntent">
            <option value="observe">Observation</option><option value="match">Match closely</option>
            <option value="layout">Preserve layout</option><option value="appearance">Appearance only</option>
            <option value="inspire">Inspiration</option><option value="invent">Free to invent</option>
          </select></label>

          <button id="markCoords">Enter XYZ</button>
          <label id="markXYZBox" hidden>World X, Y, Z in metres<input id="markXYZ" placeholder="1.25, 2, 0"></label>
          <label id="markAnchorBox" hidden><input type="checkbox" id="markAnchor"> Use for top-down plan alignment</label>
          <label>Comparison decision<select id="markDecision">
            <option value="">No decision</option><option value="track">Track a gap</option><option value="intentional">Keep an intentional difference</option>
          </select></label>
          <label>Related mark<select id="markPeer"></select></label>
          <div id="markRelated" class="actions"></div>
          </details>
          <div class="actions">
            <button id="markUse" title="Cite this mark and attach its image">Use in chat</button>
            <button id="markCite" title="Insert the mark ID alone, without attaching an image">Cite only</button>
          </div><hr>
        </div>
        <div class="title"><strong id="markCount">Marks</strong></div>
        <div id="markIntro">
          <p class="subtle">Link the whole photo to a pin, part, model or group. To link just one detail, draw a mark first.</p>
          <div class="actions"><button id="markAsk">Ask Ash to annotate</button></div>
        </div>
        <div id="markList"></div>
      </div>
    </div>`;
  document.body.append(dialog);
  const el=id=>dialog.querySelector("#mark"+id);
  const stage=el("Stage"),frame=el("Frame"),img=frame.querySelector("img"),svg=el("Overlay");
  const panel=dialog.querySelector(".panel");
  let ref,book,draft,dirty=false,saving=false,epoch=0,zoom=1,drawing=false,drag;
  const picker=document.createElement("aside");
  picker.id="markPicker";
  picker.hidden=true;
  picker.innerHTML=`<small>LINK TO REFERENCE</small><h3></h3><div class="preview"></div>
    <p>Pick in the viewport or use Scene, its parts, Models or Scene groups. Choose a selection below to bring it back.</p>
    <div class="targets"></div><button>← Back without linking</button>`;
  document.querySelector(".layout").append(picker);
  picker.querySelector("button").onclick=()=>returnToMark();
  function choice(parent,g,select) {
    if(g.proposalId || g.sceneKey!==book.snapshot)return;
    const target=selectionTarget(g);
    const b=document.createElement("button");
    b.className="choice";
    b.disabled=!target;
    b.textContent=target?"Use "+g.kind+" · "+describe(target):"Choose one model or up to 32 placements";
    b.onclick=()=>select(target);
    parent.append(b);
    if(!g.pin && g.kind!=="area")return;
    for(const part of (g.snappedParts??[]).slice(0,3)) {
      const partButton=document.createElement("button");
      partButton.className="choice";
      partButton.textContent="Use part · "+(part.label||part.partId);
      partButton.onclick=()=>select({objectId:part.objectId,partId:part.partId,
        ...(part.instanceId?{instanceIds:[part.instanceId]}:{})});
      parent.append(partButton);
    }
  }
  let targetValue="";
  function setTarget(t) {
    targetValue=t==="xyz"?"xyz":t?JSON.stringify(t):"";
    el("Relink").checked=false;
    el("Anchor").checked=false;
    dirty=true;sync();
  }
  function returnToMark(target) {
    if(picker.hidden)return;
    pickScene(null);
    picker.hidden=true;
    dialog.showModal();
    if(target)setTarget(target);
    resize();
  }
  el("Pick").onclick=()=>{
    if(!img.naturalWidth || !frame.clientWidth){
      el("Error").textContent="Wait for the photo to load before picking a target.";
      return;
    }
    const ok=pickScene(()=>{
      const targets=picker.querySelector(".targets");
      targets.replaceChildren();
      for(const g of state.selections)choice(targets,g,returnToMark);
    });
    if(!ok){el("Error").textContent="Return to Scene and finish placement first.";panel.scrollTop=0;return;}
    picker.querySelector("h3").textContent=el("Label").value||ref.id;
    const overlay=svg.cloneNode(true);
    overlay.removeAttribute("id");
    for(const path of overlay.querySelectorAll("path"))path.setAttribute("vector-effect","non-scaling-stroke");
    overlay.style.display="block";
    overlay.setAttribute("viewBox","0 0 "+frame.clientWidth+" "+frame.clientHeight);
    for(const shape of overlay.querySelectorAll("g"))if(shape.dataset.id!==(draft.id||""))shape.remove();
    const preview=picker.querySelector(".preview");
    preview.style.aspectRatio=img.naturalWidth+"/"+img.naturalHeight;
    preview.replaceChildren(img.cloneNode(),overlay);
    dialog.close();
    picker.hidden=false;
  };
  el("Unlink").onclick=()=>setTarget();
  el("Coords").onclick=()=>{setTarget("xyz");el("XYZ").focus();};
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
        const point=x===u && y===v;
        const color=outlines.length?"#7cf2ff":"#ffb579";
        outlines.push(color);
        for(const [stroke,width] of [["#151618",6],[color,3]]) {
          const rect=document.createElementNS(svg.namespaceURI,point?"circle":"rect");
          const left=w/2+(x-cx)*k,top=h/2+(y-cy)*k;
          const geometry=point?{cx:left,cy:top,r:10}:{x:left,y:top,width:(u-x)*k,height:(v-y)*k};
          for(const [key,val] of Object.entries({...geometry,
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
        const linked=line(card,"div",(row.target?.worldMetres?"Linked point "+describe(row.target):
          "Linked bounds "+row.linked.map(p=>p.join(", ")).join(" → "))+" m","subtle");
        if(row.id===selected && outlines.length)linked.style.color=outlines[0];
      }
      if(row.offsetXYM) line(card,"p","Scene centre minus mark centre (X, Y) "+row.offsetXYM.join(", ")+" m");
      if(row.id===selected) {
        const item=book.marks.find(m=>m.id===selected);
        if(item.note)line(card,"p",item.note);
        const change=(candidate)=>{
          stopCompare();edit(item);
          if(!candidate)return;
          setTarget(candidate.target);
          el("Save").focus();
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
    if(saving || dirty || el("Feedback").value.trim()){el("Error").textContent="Save or cancel this mark first.";panel.scrollTop=0;return;}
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

  function canLeave() {return !saving && ((!dirty && !el("Feedback").value.trim()) || confirm("Discard unsaved changes to this mark?"))}
  function reset() {if(!picker.hidden){pickScene(null);picker.hidden=true;}stopCompare();epoch++;dialog.close();book=ref=draft=drag=null;dirty=saving=false;img.removeAttribute("src")}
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

  function linkPhoto() {
    if (comparing) stopCompare();
    if (!draft) edit({shape:"whole",points:[],intent:"observe",label:"",note:""});
    panel.scrollTop=0;
    el("Pick").focus();
  }
  el("Link").onclick=linkPhoto;
  async function open(image,id,link=false) {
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
      if(link)linkPhoto();
      resize();
      if(changed) stage.scrollTo(0,0);
    } catch(e) {
      if(token!==epoch)return;
      if(dialog.open) el("Error").textContent=e.message;
      else toast(e.message,true);
    }
  }

  function populateLinks(m) {
    el("Choices").replaceChildren();
    for(const g of state.selections)choice(el("Choices"),g,setTarget);
    targetValue=m.target?JSON.stringify(m.target):"";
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

  function stepMark(delta) {
    if(!canLeave())return;
    const marks=book.marks,i=marks.findIndex(m=>m.id===draft.id);
    edit(marks[(i+marks.length+delta)%marks.length]);
  }
  el("Next").onclick=()=>stepMark(1);
  el("Prev").onclick=()=>stepMark(-1);
  function labelText() {
    const t=targetValue && targetValue!=="xyz" && JSON.parse(targetValue);
    return (el("Label").value.trim() || el("Note").value.trim().split("\n")[0] ||
      (t && describe(t)) || (targetValue==="xyz"?"World point":"")).slice(0,80);
  }
  let original;
  function edit(m) {
    original=null;
    el("Reply").textContent=el("Feedback").value="";
    el("Revert").hidden=true;
    el("More").open=false;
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

  function setBusy(busy) {
    el("Busy").hidden=!busy;
    el("Ask").disabled=el("Audit").disabled=busy;
    if(dialog.open)sync();
  }
  function sync() {
    const fresh=draft?.source==="suggested" && !dirty;
    el("Cancel").textContent=dirty || !draft?.id ? "Cancel" : "All marks";
    const linked=draft?.target && JSON.stringify(draft.target)===targetValue;
    const stale=linked && draft.link!=="current";
    const target=targetValue;
    el("XYZBox").hidden=target!=="xyz";
    el("Link").hidden=!!draft;
    el("Pick").textContent=target?"Change link":"Pick in scene";
    el("Context").textContent=target==="xyz"?"XYZ · "+el("XYZ").value:target?"Linked · "+describe(JSON.parse(target)):
      el("Choices").childElementCount?"Use a selection below or pick another target.":"Connect this "+(draft?.shape==="whole"?"photo":"mark")+" to the scene.";
    el("Unlink").hidden=!target;
    el("Redraw").hidden=!draft?.id || draft.shape==="whole" || drawing;
    el("Assist").hidden=!draft?.id;
    el("Feedback").disabled=!!state.data.activeRun && !el("Feedback").value;
    el("Step").hidden=!draft?.id || book.marks.length<2;
    el("Revise").disabled=!!state.data.activeRun || saving || drawing || !el("Feedback").value.trim() || !labelText() ||
      (stale && (draft.link==="missing" || !el("Relink").checked));
    el("AnchorBox").hidden=draft?.shape!=="point" || (target!=="xyz" && !(target && JSON.parse(target).worldMetres));
    el("Rotation").hidden=drawing || !(draft?.shape==="box" || rotateFrom);
    el("Fitting").hidden=!["box","polygon"].includes(draft?.shape);
    if(draft)el("Kind").textContent=tools[draft.shape]+" · "+(draft.id||"New");
    el("Stale").textContent=!stale?"":draft.link==="missing"?"Target missing. Replace or remove the link.":"Target changed since this mark was saved.";
    el("RelinkBox").hidden=!stale || draft.link!=="changed";
    el("Save").textContent=original?"Save correction":fresh?"Confirm":draft?.id?"Save changes":target?"Save link":"Save mark";
    el("Save").disabled=saving || drawing || !!el("Feedback").value.trim() || !labelText() || (!!draft?.id && !fresh && !dirty) ||
      (stale && (draft.link==="missing" || !el("Relink").checked));
    el("Cite").disabled=el("Use").disabled=dirty;
    el("Remove").disabled=saving;
    el("Draw").hidden=!(drawing && draft.shape==="polygon");
    el("Finish").disabled=(draft?.points.length||0)<3;
    el("Undo").disabled=!draft?.points.length;
    el("Hint").textContent=drawing?hints[draft.shape]:draft && draft.shape!=="whole"?
      "Drag the shape to move it or a handle to adjust it. Scroll to zoom.":"Choose a tool or select a mark. Scroll to zoom and drag to pan.";
    svg.style.cursor=drawing?"crosshair":zoom>1?"grab":"default";
  }
  el("Form").oninput=e=>{if(e.target!==el("Feedback"))dirty=true;sync()};
  el("Cancel").onclick=()=>edit();
  el("Undo").onclick=()=>{draft.points.pop();paint();sync()};
  el("Finish").onclick=()=>{drawing=false;sync();paint();el("Label").focus()};

  el("Redraw").onclick=()=>{
    geometryReset();
    draft.points=[];
    drawing=dirty=true;
    if(svg.hidden)el("Visibility").click();
    sync();paint();
  };
  function applyPreview(next) {
    geometryReset();
    drawing=false;
    draft.shape=next.shape;
    draft.points=structuredClone(next.points);
    el("Label").value=next.label;
    el("Note").value=next.note;
    dirty=true;
    sync();paint();
  }
  el("Revert").onclick=()=>{
    const old=original;
    original=null;
    el("Revert").hidden=true;
    el("Reply").textContent="";
    applyPreview(old);
    dirty=old.dirty || old.links!==linkFields();
    sync();
  };
  function linkFields() {
    return JSON.stringify([targetValue,el("Intent").value,el("XYZ").value,el("Peer").value,
      el("Anchor").checked,el("Decision").value,el("Relink").checked]);
  }
  el("Revise").onclick=()=>mutate("preview");
  el("Feedback").onkeydown=e=>{
    if(e.key==="Enter" && !e.shiftKey && !e.isComposing) {e.preventDefault();el("Revise").click();}
  };
  async function mutate(action) {
    if(saving || !draft) return;
    const token=epoch;
    const {projectId,snapshot,version,ref:refId}=book;
    const data={action,projectId,snapshot,version,ref:refId,id:draft.id};
    saving=true;
    sync();
    el("Form").inert=true;
    try {
      if(action==="preview") {
        data.feedback=el("Feedback").value;
        el("Reply").textContent="Ash is checking this mark…";
      }
      if(action==="save" || action==="preview") {
        const value=targetValue;
        const xyz=el("XYZ").value.trim().split(/[,\s]+/).filter(Boolean).map(Number);
        const target=value==="xyz"?{worldMetres:xyz}:value?JSON.parse(value):undefined;
        Object.assign(data,{shape:draft.shape,points:draft.points,label:labelText(),
          note:el("Note").value,intent:el("Intent").value,peer:el("Peer").value||undefined,
          target,relink:el("Relink").checked,decision:el("Decision").value||undefined,
          planSize:!el("AnchorBox").hidden && el("Anchor").checked ? [img.naturalWidth,img.naturalHeight] : undefined});
      }
      const result=await fetchJson("/api/annotations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      if(token!==epoch) return;
      if(action==="preview") {
        saving=false;
        if(!result.preview) {
          el("Reply").textContent=result.answer;
          sync();
          return;
        }
        original={shape:data.shape,points:data.points,label:data.label,note:data.note,dirty,links:linkFields()};
        el("Feedback").value="";
        el("Revert").hidden=false;
        el("Reply").textContent="Unsaved suggestion. Save to keep it."+
          (data.label!==result.preview.label?"\nPrevious label · "+data.label:"")+
          (data.note!==result.preview.note?"\nPrevious note · "+(data.note||"none"):"");
        if(svg.hidden)el("Visibility").click();
        applyPreview(result.preview);
        return;
      }
      await refreshState();
      if(token!==epoch) return;
      saving=false;
      await open(ref,result.ids[0]);
    } catch(e) {
      if(token!==epoch) return;
      saving=false;
      if(action==="preview")el("Reply").textContent="";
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
      const group=draw("g",{"data-id":m.id||"",cursor:drawing?"crosshair":active && !comparing?"move":"pointer"});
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
      if(m.id && !(active && !comparing)) {
        const text=m.id.slice(5)+(active || book.marks.length<=6?" · "+m.label.slice(0,22):"");
        const length=text.length*7+12,tx=Math.max(0,Math.min(w-length,x+9)),ty=y<26?y+10:y-25;
        draw("rect",{x:tx,y:ty,width:length,height:19,fill:"#181818ec",stroke:color},group);
        draw("text",{x:tx+6,y:ty+13,fill:color,"font-family":"monospace","font-size":11},group).textContent=text;
      }
      pts.forEach(([cx,cy],i)=>draw("circle",{cx,cy,r:active?6:4,stroke:"#171713","stroke-width":2,
        fill:color,...(active && !drawing && !comparing?{"data-handle":i,cursor:"move"}:{})},group));
    }
    if(!draft || (!comparing && !original && !drawing && book.marks.length<=6)) for(const m of book.marks) if(m.id!==draft?.id)render(m,false);
    if(original && !drawing) {
      render({...original,source:"confirmed"},false);
      const ghost=svg.lastElementChild;
      if(ghost && original.points.length) {
        ghost.style.pointerEvents="none";
        ghost.style.opacity=.6;
        for(const p of ghost.querySelectorAll("path"))p.setAttribute("stroke-dasharray","4 6");
      }
    }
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
    else if(id || e.target.closest("[data-id]") && draft) {
      if(id && id!==draft?.id) {
        if(!canLeave())return;
        edit(book.marks.find(m=>m.id===id));
      }
      drag={translate:true,start:p,points:structuredClone(draft.points)};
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
    if(rotateFrom || seeds)geometryReset();
    if(drag.translate) {
      const delta=xy(e).map((v,i)=>{
        const a=drag.points.map(p=>p[i]);
        return Math.min(1000-Math.max(...a),Math.max(-Math.min(...a),v-drag.start[i]));
      });
      if(!delta.some(Boolean) && !drag.moved)return;
      drag.moved=true;
      draft.points=drag.points.map(p=>p.map((v,i)=>Math.round((v+delta[i])*10)/10));
    } else draft.points[drag.handle]=xy(e);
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
          b.onclick=()=>locate(m.id);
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
  return {open,reset,searchBox,locate,returnToMark,setBusy};
}
