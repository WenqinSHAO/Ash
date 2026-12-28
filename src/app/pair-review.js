// One temporary batch belongs to a single presentation and snapshot. Capture
// resolved scene picks for display, but send only their seeds for validation.
export function createPairReview({state,toast,changed,choose,rebuild,setMode,resolve,submit}) {
  const panel=document.createElement("section");
  panel.id="pairReview";
  panel.hidden=true;
  panel.innerHTML=`<style>
    #pairReview{background:#242521;border-top:1px solid #827253;max-height:51%;overflow:auto;padding:10px 12px;flex-shrink:0;font:12px/1.35 system-ui}
    #pairReview .line{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:6px}
    #pairReview strong{color:var(--accent);margin-right:auto;letter-spacing:.04em}
    #pairReview input,#pairReview textarea,#pairReview select{background:#181817;color:var(--text);border:1px solid var(--line);margin:0;padding:5px 6px;min-width:0}
    #pairReview input{width:100%;margin-bottom:5px}
    #pairReview textarea{width:100%;resize:vertical;margin:1px 0 6px}
    #pairReview button{font-size:11px;padding:4px 7px}
    #pairReview button[aria-pressed=true]{color:#171614;background:#79ffe4}
    #pairReview .caption{color:var(--muted);font:11px var(--mono);margin:6px 0;overflow-wrap:anywhere}
    #pairReview #pairHint{color:#ffcb98;line-height:1.4;margin-bottom:6px}
    #pairReview [data-edited=true]{border-bottom:2px solid #ffb579}
    #pairReview #pairSend{margin-left:auto}
    #tourLinks button[data-edited=true]{box-shadow:inset 0 -3px #ffb579}
  </style>
  <div class="line"><strong id="pairTitle"></strong><button id="pairReset">Reset pair</button><button id="pairClose">Hide</button></div>
  <div class="line" id="pairLetters"></div>
  <input id="pairConcept" maxlength="100" aria-label="Correct identity" placeholder="What does this feature represent?">
  <div class="line"><select id="pairVerdict" aria-label="Pair feedback">
    <option value="">Revise this match</option><option value="wrong">Wrong match</option>
    <option value="missing">Missing in scene</option><option value="unsure">Unsure</option>
  </select><span id="pairCount"></span></div>
  <div class="caption" id="pairRefLabel"></div>
  <div class="line" id="pairRefTools"></div>
  <div class="caption" id="pairSceneLabel"></div>
  <div class="line" id="pairSceneTools"></div>
  <div class="line" id="pairChoices"></div>
  <div class="line" id="pairHint" role="status"></div>
  <textarea id="pairNote" maxlength="400" rows="2" placeholder="What should Ash reconsider?" aria-label="Feedback on this pair"></textarea>
  <div class="line"><span>Draft · read-only review</span><button class="primary" id="pairSend">Ask Ash together</button></div>`;
  document.querySelector(".composer").before(panel);
  const el=id=>panel.querySelector("#pair"+id);
  const toggle=document.getElementById("correctPairs");
  const rows=new Map(),extras=new Set();
  const add=document.getElementById("newPair");
  function entries() {
    return [...(active?.landmarks??[]).map((l,i)=>[l.letter??String.fromCharCode(65+i),l]),
      ...[...extras].sort().map(id=>[id,null])];
  }
  let active,visible=false,expanded=false,tool=null;
  const current=()=>rows.get(active?.letter)??{};
  function button(parent,title,action) {
    const b=document.createElement("button");
    b.textContent=title;b.onclick=action;parent.append(b);return b;
  }
  function change(key,value) {
    const row={...current()};
    if(value)row[key]=value;
    else delete row[key];
    if(Object.keys(row).length)rows.set(active.letter,row);
    else rows.delete(active.letter);
    status();changed();
  }
  function stop() {
    const old=tool;
    tool=null;
    if(old?.previous)setMode(old.previous);
  }
  function cancel() {stop();status();changed()}
  function setTool(side,kind) {
    if(tool?.side===side && tool.kind===kind)return cancel();
    stop();
    tool={side,kind,points:[]};
    if(side==="scene") {
      tool.previous=state.selectMode;
      setMode(kind==="line" || kind==="polygon"?"pin":kind);
    }
    status();changed();
  }
  const shapeNames={point:"Point",box:"Box",line:"Line",polygon:"Outline",pin:"Pin",area:"Area",object:"Object",part:"Part"};
  for(const [side,kinds] of [["reference",["point","box","line","polygon"]],["scene",["pin","area","line","polygon","object","part"]]]) {
    const dest=el(side==="reference"?"RefTools":"SceneTools");
    for(const kind of kinds) {
      const b=button(dest,shapeNames[kind],()=>setTool(side,kind));
      b.dataset.side=side;b.dataset.kind=kind;
    }
  }
  function finish() {
    const {side,kind,points}=tool;
    stop();
    change(side,side==="reference"?{shape:kind,points}:{kind,vertices:points});
  }
  function status() {
    const count=rows.size;
    toggle.textContent=count?"Corrections · "+count:"Correct pairs";
    toggle.classList.toggle("active",expanded);
    for(const parent of [el("Letters"),document.getElementById("tourLinks")]) {
      for(const b of parent.children) {
        b.dataset.edited=String(rows.has(b.dataset.letter));
      }
    }
    if(panel.hidden)return;
    const r=current();
    el("Reset").textContent=extras.has(active.letter)?"Remove pair":"Reset pair";
    el("Reset").disabled=!extras.has(active.letter) && !rows.has(active.letter) && !tool;
    el("Count").textContent=count+" in batch";
    el("Send").textContent=count?"Send "+count+" to Ash":"Send to Ash";
    el("Send").disabled=!count || !!tool || !!state.data.activeRun;
    el("RefLabel").textContent="REFERENCE · "+(r.reference?shapeNames[r.reference.shape]:"redraw or leave open");
    el("SceneLabel").textContent=(r.verdict==="missing"?"INTENDED SITE":"SCENE")+" · "+
      (r.scene?.label || shapeNames[r.scene?.kind] || "pick here or use a selection");
    for(const b of panel.querySelectorAll("[data-kind]"))
      b.setAttribute("aria-pressed",String(b.dataset.side===tool?.side && b.dataset.kind===tool?.kind));
    const hint=el("Hint");
    hint.replaceChildren();
    if(tool) {
      const {side,kind,points}=tool;
      hint.textContent=(side==="scene"?"Scene":"Reference")+" · "+
        (kind==="polygon"?"Click corners ("+points.length+"/12)":kind==="line" && side==="scene"?"Click both ends ("+points.length+"/2)":
          kind==="line" || kind==="area" || kind==="box"?"Drag across the feature":"Click the feature");
      if(kind==="polygon" && points.length>=3)button(hint,"Finish",finish);
      if(points.length)button(hint,"Undo",()=>{points.pop();status();changed()});
      button(hint,"Cancel",cancel);
    } else {
      if(r.reference)button(hint,"Reset reference",()=>change("reference"));
      if(r.scene)button(hint,"Reset scene",()=>change("scene"));
      if(!r.reference && !r.scene)hint.textContent="Words alone are fine. Switch letters to keep adding feedback.";
    }
  }
  function sceneReady(ready) {
    for(const button of el("SceneTools").children)if(button.disabled===ready)button.disabled=!ready;
  }
  function choices() {
    if(panel.hidden)return;
    const list=el("Choices");
    list.replaceChildren();
    for(const g of state.selections) {
      if(g.sceneKey!==active.snapshot || g.view==="proposal" || g.kind==="object")continue;
      button(list,"Use #"+g.index+" · "+g.label,()=>{stop();change("scene",g)}).title=g.summary;
    }
  }
  function show(next,shown) {
    stop();
    active=next;visible=shown;
    add.hidden=!visible;
    const available=!!(visible && entries().length);
    toggle.hidden=!available;
    panel.hidden=!available || !expanded;
    if(!panel.hidden) {
      el("Title").textContent="PAIR "+active.letter;
      el("Letters").replaceChildren();
      entries().forEach(([id,l])=>{
        const b=button(el("Letters"),id,()=>choose(id));
        b.dataset.letter=id;
        b.setAttribute("aria-pressed",String(active.letter===id));
        b.title=rows.get(id)?.concept || l?.mark?.label || id;
      });
      const row=current();
      el("Concept").value=row.concept??"";
      el("Verdict").options[0].textContent=extras.has(active.letter)?"New feature":"Revise this match";
      el("Verdict").value=row.verdict??"";
      el("Note").value=row.note??"";
      choices();
    }
    status();
  }
  function expand(value) {
    expanded=value;
    show(active,visible);
    changed();
  }
  add.onclick=()=>{
    if(!active)return;
    const ids=new Set(entries().map(([id])=>id));
    const id=[..."ABCDEFGHIJKL"].find(letter=>!ids.has(letter));
    if(!id)return toast("Review up to twelve pairs together.",true);
    extras.add(id);active.letter=id;expanded=true;rebuild();changed();
    el("Concept").focus();
  };
  toggle.onclick=()=>expand(!expanded);
  el("Close").onclick=()=>expand(false);
  el("Reset").onclick=()=>{
    stop();rows.delete(active.letter);
    if(extras.delete(active.letter))active.letter=entries()[0]?.[0];
    rebuild();changed();
  };
  el("Note").oninput=e=>change("note",e.target.value.trim());
  el("Concept").oninput=e=>change("concept",e.target.value.trim());
  el("Verdict").onchange=e=>change("verdict",e.target.value);
  el("Send").onclick=submit;
  panel.onkeydown=e=>{if(e.key==="Escape")cancel();e.stopPropagation()};
  function reference(start,end) {
    if(tool?.side!=="reference")return false;
    const {kind,points}=tool;
    if(kind==="polygon") {
      if(points.some(p=>p[0]===end[0] && p[1]===end[1]))return true;
      points.push(end);
      if(points.length===12)finish();
      else {status();changed()}
    } else {
      if(kind==="box" && start.some((v,i)=>v===end[i]) || kind==="line" && start.every((v,i)=>v===end[i])) {
        toast("Drag to draw this shape.",true);return true;
      }
      stop();
      change("reference",{shape:kind,points:kind==="point"?[end]:[start,end]});
    }
    return true;
  }
  // Capture the active tool at click time. Slow pick results must never
  // overwrite a different letter, or become ordinary composer selections.
  function capture() {
    if(tool?.side!=="scene")return;
    const pending=tool;
    return async seed=>{
      if(pending!==tool)return;
      try {
        const g=await resolve(seed);
        if(tool!==pending || g.sceneKey!==active.snapshot || g.view==="proposal")return;
        if(tool.kind==="line" || tool.kind==="polygon") {
          if(!g.pin)return;
          if(tool.points.some(p=>p.pin.worldMetres.every((v,i)=>v===g.pin.worldMetres[i])))
            return toast("Pick a different vertex.",true);
          tool.points.push(g);
          if(tool.points.length===(tool.kind==="line"?2:12))finish();
          else {status();changed()}
        } else {stop();change("scene",g)}
      } catch(e){toast(e.message,true)}
    };
  }
  function serialize() {
    return [...rows].map(([letter,{scene,...fields}])=>({letter,...fields,...(extras.has(letter)?{newPair:true}:{}),
      ...(scene?{scene:scene.raw??{kind:scene.kind,pins:scene.vertices.map(g=>g.raw)}}:{})}));
  }
  function reset() {
    stop();rows.clear();extras.clear();expanded=false;
    if(active)active.letter=active.landmarks?.[0]?.letter??(active.landmarks?.length?"A":undefined);
    show(null,false);
  }
  return {show,reset,choices,sceneReady,capture,reference,serialize,entries,cancel,concept:id=>rows.get(id)?.concept,isNew:()=>extras.has(active?.letter),
    count:()=>rows.size,current,expanded:()=>expanded,
    tool:()=>tool};
}
