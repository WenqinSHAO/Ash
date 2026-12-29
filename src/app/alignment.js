// The reference stays next to the live canvas. Rough picks belong to the
// current message only, and use image coordinates independent of zoom.
import {createPairReview} from "/pair-review.js";
import {selectionTarget} from "/annotations.js";

export function createAlignment({state,refresh,ask,toast,redraw,fetchJson,refreshState,locate,setMode,resolve,submit}) {
  const host=document.querySelector(".viewport-body");
  const side=document.createElement("section");
  side.id="alignment";
  side.hidden=true;
  side.innerHTML=`<style>
    @media(min-width:1150px){.layout:has(.aligning){grid-template-columns:215px minmax(0,1fr) 335px}}
    .viewport-body.aligning{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1fr);gap:10px;padding:8px;justify-items:center}
    .viewport-body.aligning.stack{grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr))}
    .center .viewport-body.aligning.stack .canvas-wrap{width:min(100%,calc(var(--half-frame-width,66.66cqh) - 12px))}
    #alignment{width:100%;height:100%;display:flex;flex-direction:column;background:#181817;border:1px solid var(--line);min-height:0}
    #alignment .row{padding:5px;flex-wrap:wrap;display:flex;align-items:center;gap:4px}
    #alignment button{font-size:11px;padding:4px 7px}
    #alignment b{font:11px var(--mono);color:var(--accent);margin-right:auto}
    #alignment .surface{flex:1;min-height:0;overflow:auto;display:grid;place-items:safe center}
    #alignment .frame{position:relative;touch-action:none;user-select:none;cursor:crosshair}
    #alignment img,#alignment svg{position:absolute;width:100%;height:100%;inset:0;pointer-events:none}
    #alignList{overflow:auto;max-height:34%;padding:0 6px}
    #alignList button {display:block;text-align:left;width:100%;margin-bottom:3px;white-space:normal;overflow-wrap:anywhere}
    #alignList button[aria-current=true] {border-color:#79ffe4;color:#79ffe4}
    #alignEdit{overflow:auto;max-height:47%;padding:6px;display:grid;grid-template-columns:1fr auto;gap:4px;font-size:12px}
    #alignEdit>* {min-width:0}
    #alignEdit textarea,#alignEdit div,#alignEdit small {grid-column:1/-1}
    #alignEdit input,#alignEdit select,#alignEdit textarea {background:var(--bg);color:var(--text);border:1px solid var(--line);padding:4px;font:12px system-ui}
    #alignEdit #alignTarget{overflow-wrap:anywhere}
    #alignment small{padding:5px 8px;color:var(--muted);font:11px/1.35 var(--mono)}
    .chip.ref-pick{border-color:#b78456;color:var(--accent)}
    #tourReason{white-space:pre-line}
    .align-ref{margin:4px 0 0 4px;font-size:11px}
  </style>
  <div class="row"><b></b><button id="alignAsk">Ask Ash to match</button><button id="alignLayout">Stack</button>
    <button id="alignBrowse" aria-expanded="false">Marks</button><button id="alignAdjust" hidden>Edit mark</button><button id="alignFit">Fit</button><button id="alignUndo">Undo</button></div>
  <div id="alignList" hidden></div>
  <div class="surface"><div class="frame"><img draggable="false" alt="Reference"><svg></svg></div></div>
  <form id="alignEdit" hidden>
    <small>Drag vertices to adjust · Select a scene item to link</small>
    <input id="alignLabel" aria-label="Mark label" required maxlength="80">
    <select id="alignIntent" aria-label="Fidelity">${["observe","match","layout","appearance","inspire","invent"].map(s=>"<option>"+s+"</option>").join("")}</select>
    <textarea id="alignNote" aria-label="Mark note" rows="2" maxlength="480" placeholder="Intent or exception"></textarea>
    <div id="alignTarget"></div><div id="alignTargets"></div>
    <button class="primary" id="alignSave">Save</button><button id="alignCancel" type="button">Cancel</button>
  </form>
  <small id="alignHint">Click a point or drag a box · Scroll to zoom · Shift-drag to pan</small>`;
  host.prepend(side);
  const el=q=>side.querySelector(q);
  const area=el(".surface"),frame=el(".frame"),image=el("img"),svg=el("svg");
  let active,picks=[],drag,zoom=1,send=false,next=1;
  let showAlternative=false;
  const reviewed=()=>active?.landmarks?.some(l=>l.source==="Review");
  const review=createPairReview({state,toast,setMode,resolve,submit,
    rebuild:renderLinks,
    choose:id=>document.querySelector('#tourLinks [data-letter="'+id+'"]').click(),
    changed:()=>{
      showAlternative=false;
      if(review.count())send=true;
      editButton();refreshPair();
      paint();redraw();refresh();
    }});
  function paint() {
    svg.replaceChildren();
    el("#alignUndo").disabled=!picks.length;
    const w=frame.clientWidth,h=frame.clientHeight;
    function draw(tag,attrs,label) {
      const node=document.createElementNS(svg.namespaceURI,tag);
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
      if(label)node.textContent=label;
      svg.append(node);
    }
    function outline(shape,points,label,color) {
      if(!points.length)return;
      const pts=points.map(([x,y])=>[x*w/1000,y*h/1000]);
      const [[x,y],[a,b]=[]]=pts;
      if(pts.length>1) {
        const d=shape==="box"?"M"+x+","+y+" H"+a+" V"+b+" H"+x+" Z":"M"+pts.join(" L")+(shape==="polygon"?" Z":"");
        for(const [stroke,width] of [["#151618",4],[color,2]])draw("path",{d,stroke,"stroke-width":width,fill:d.endsWith("Z")?color+"28":"none"});
      }
      for(const [cx,cy] of pts)draw("circle",{cx,cy,r:4,stroke:"#151618",fill:color});
      const tx=Math.max(2,Math.min(w-8*label.length-10,x+6)),ty=Math.max(16,y-8);
      draw("rect",{x:tx,y:ty-13,width:8*label.length+8,height:17,fill:"#191916"});
      draw("text",{x:tx+4,y:ty,fill:color,"font-size":12,"font-family":"monospace"},label);
    }
    const selected=landmark();
    const replacement=review.current().reference;
    const prior=selected?.drawing?.reference;
    const mark=editing?.mark || (!replacement && displayedMark());
    if(mark)outline(mark.shape,mark.points,selected?active.letter+" · "+mark.id:mark.id,"#79ffe4");
    if(!replacement && !editing && selected?.at)outline("point",[selected.at],active.letter,"#79ffe4");
    picks.forEach(({points:p,id})=>outline(p.length===1?"point":"box",p,id,"#ffb579"));
    if(prior && !replacement)outline(prior.shape,prior.points,active.letter+" · yours","#ffb579");
    if(replacement)outline(replacement.shape,replacement.points,active.letter+" · yours","#ffb579");
    const drawing=review.tool();
    if(drawing?.side==="reference") {
      if(drawing.kind==="polygon")outline("line",drawing.points,active.letter,"#ffb579");
      else if(drag?.end)outline(drawing.kind,[drag.start,drag.end],active.letter,"#ffb579");
    } else if(drag?.end)outline("box",[drag.start,drag.end],"R"+next,"#ffb579");
  }
  function fit() {
    if(!active || !image.naturalWidth)return;
    const scale=zoom*Math.min(area.clientWidth/image.naturalWidth,area.clientHeight/image.naturalHeight);
    frame.style.width=image.naturalWidth*scale+"px";
    frame.style.height=image.naturalHeight*scale+"px";
    paint();
  }
  new ResizeObserver(fit).observe(area);
  image.onload=fit;
  image.onerror=()=>{if(active)toast("Reference unavailable.",true)};
  // Edits are explicit. Ordinary reference gestures remain temporary.
  let editing=null;
  const form=el("#alignEdit");
  function displayedMark() {return review.isNew()?undefined:landmark()?landmark().mark:active?.mark}
  const list=el("#alignList"),browse=el("#alignBrowse");
  function closeList() {
    list.hidden=true;
    browse.setAttribute("aria-expanded","false");
  }
  async function browseMarks() {
    const current=active;
    if(!current || side.hidden || preventSwitch())return;
    if(!list.hidden){closeList();return}
    try {
      const data=await fetchJson("/api/annotations?ref="+encodeURIComponent(current.ref));
      if(active!==current || editing || side.hidden || data.projectId!==state.data.project.id ||
          data.snapshot!==current.snapshot)return;
      list.replaceChildren();
      for(const m of data.marks) {
        const button=document.createElement("button");
        button.textContent=m.id+" · "+m.label;
        button.title=[m.source,m.intent,m.note].filter(Boolean).join(" · ");
        button.setAttribute("aria-current",String(m.id===displayedMark()?.id));
        button.onclick=()=>{closeList();locate(m.id)};
        list.append(button);
      }
      list.hidden=false;
      browse.setAttribute("aria-expanded","true");
    } catch(e){toast(e.message,true)}
  }
  browse.onclick=browseMarks;
  function editButton() {
    const m=displayedMark();
    browse.hidden=!!editing || !state.data?.references.find(r=>r.id===active?.ref)?.marks;
    el("#alignHint").hidden=!!editing;
    el("#alignAsk").textContent=reviewed()?"Reassess corrections":"Ask Ash to match";
    el("#alignAsk").disabled=!!editing || !!review.count();
    document.getElementById("correctPairs").disabled=!!editing;
    document.getElementById("newPair").disabled=!!editing;
    el("#alignUndo").hidden=!!editing;
    el("#alignAdjust").hidden=!m || !!editing || review.expanded() || !!review.count();
    el("#alignAdjust").textContent=m?"Edit "+m.id:"";
  }
  function finishEditing() {
    editing=null;form.hidden=true;form.inert=false;
    editButton();
    paint();
  }
  function preventSwitch() {
    if(!editing)return false;
    toast("Save or cancel the open mark adjustment first.",true);
    return true;
  }
  function choices() {
    if(!editing)return;
    const list=el("#alignTargets");
    list.replaceChildren();
    for(const g of state.selections) {
      const t=selectionTarget(g);
      if(!t || g.view==="proposal" || g.sceneKey!==active.snapshot)continue;
      const button=document.createElement("button");
      button.type="button";button.textContent="Link #"+g.index;button.title=g.summary;
      button.onclick=()=>{
        if(editing.mark.planSize && !t.worldMetres)return toast("A plan anchor requires a pin.",true);
        editing.mark.target=t;
        editing.relink=true;
        el("#alignTarget").textContent="Link to #"+g.index+" · "+g.label;
      };
      list.append(button);
    }
  }
  el("#alignAdjust").onclick=async()=>{
    const current=active,id=displayedMark()?.id;
    if(!id)return;
    try {
      const data=await fetchJson("/api/annotations/focus?id="+encodeURIComponent(id));
      if(current!==active || id!==displayedMark()?.id || side.hidden || data.projectId!==state.data.project.id ||
         data.snapshot!==active.snapshot)return;
      closeList();
      editing=data;
      const m=data.mark;
      el("#alignLabel").value=m.label;
      el("#alignNote").value=m.note;
      el("#alignIntent").value=m.intent;
      el("#alignTarget").textContent=m.target?"Current link · "+(m.target.partId || m.target.groupId || m.target.instanceIds?.join(", ") || m.target.objectId || m.target.worldMetres?.join(", ")):"Select in the scene to link";
      el("#alignSave").textContent=m.source==="suggested"?"Save as yours":"Save";
      form.hidden=false;
      choices();editButton();paint();
    } catch(e){toast(e.message,true)}
  };
  el("#alignCancel").onclick=finishEditing;
  form.onkeydown=e=>e.stopPropagation();
  form.onsubmit=async e=>{
    e.preventDefault();
    const draft=editing;
    if(!draft || form.inert)return;
    const {mark,version,snapshot,projectId,relink}=draft;
    form.inert=true;
    try {
      await fetchJson("/api/annotations",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...mark,version,snapshot,projectId,relink,action:"save",
          label:el("#alignLabel").value,note:el("#alignNote").value,intent:el("#alignIntent").value})});
      if(editing!==draft)return;
      finishEditing();
      await refreshState();
      if(state.data.project.id===projectId && state.data.revision.snapshotId===snapshot)await locate(mark.id,true);
    } catch(e){toast(e.message,true)}
    finally {form.inert=false}
  };
  function selectMark(id) {
    if(side.hidden || !active)return false;
    const index=active.landmarks?.findIndex(l=>l.mark?.id===id)??-1;
    if(index<0) {
      if(displayedMark()?.id!==id)return false;
      zoom=1;send=true;fit();refresh();
      return true;
    }
    const button=document.getElementById("tourLinks").children[index];
    button.click();
    button.scrollIntoView({block:"nearest",inline:"nearest"});
    return true;
  }
  function pairBounds() {
    const {scene,verdict}=review.current();
    if(scene?.vertices) {
      const points=scene.vertices.map(v=>v.pin.worldMetres);
      const extreme=fn=>[0,1,2].map(i=>fn(...points.map(p=>p[i])));
      return {min:extreme(Math.min),max:extreme(Math.max)};
    }
    return scene?.boundsMetres ?? (["wrong","missing"].includes(verdict)?undefined:landmark()?.bounds);
  }
  function refreshPair() {
    const links=document.getElementById("tourLinks");
    const detail=document.getElementById("tourDetail");
    const r=review.current();
    const selected=links.querySelector('[aria-pressed=true]');
    document.getElementById("tourFocus").hidden=!pairBounds();
    if(!selected)return;
    const desc=[r.concept,r.verdict,r.reference?.shape,r.scene?.label || r.scene?.kind].filter(Boolean).join(" · ");
    const l=landmark();
    detail.replaceChildren();
    if(l?.alternative && !review.expanded() && !desc) {
      const button=document.createElement("button");
      button.id="compareAlternative";
      button.textContent=showAlternative?"Hide Ash’s target":"Show Ash’s target";
      button.setAttribute("aria-pressed",String(showAlternative));
      button.onclick=()=>{showAlternative=!showAlternative;refreshPair();redraw()};
      detail.append(button," ");
    }
    detail.append(desc?"Your draft · "+desc:selected.dataset.description);
    detail.scrollTop=0;
    for(const b of links.children)b.textContent=b.dataset.letter+" · "+(review.concept(b.dataset.letter)||b.title);
  }
  function focusPair() {
    const link=landmark();
    const points=review.current().reference?.points ?? link?.drawing?.reference?.points ?? (link?.at?[link.at]:link?.mark?.points);
    if(!points?.length || !image.naturalWidth)return;
    const axis=i=>points.map(p=>p[i]);
    const lo=[0,1].map(i=>Math.min(...axis(i))),hi=[0,1].map(i=>Math.max(...axis(i)));
    zoom=1;fit();
    const scale=Math.min(...[frame.clientWidth,frame.clientHeight].map((n,i)=>
      (i===0?area.clientWidth:area.clientHeight)*.72/(n*Math.max(.1,(hi[i]-lo[i])/1000))));
    zoom=Math.max(1,Math.min(8,scale));
    fit();
    const rect=frame.getBoundingClientRect(),host=area.getBoundingClientRect();
    area.scrollBy(rect.left+(lo[0]+hi[0])*rect.width/2000-host.left-host.width/2,
      rect.top+(lo[1]+hi[1])*rect.height/2000-host.top-host.height/2);
  }
  function landmark() {
    return active?.letter && active.landmarks?.find((l,i)=>(l.letter??String.fromCharCode(65+i))===active.letter);
  }
  function renderLinks() {
    showAlternative=false;
    const links=document.getElementById("tourLinks"),detail=document.getElementById("tourDetail");
    review.show(active,!side.hidden && !!active);
    editButton();
    links.replaceChildren();
    links.hidden=detail.hidden=side.hidden || !review.entries().length;
    if(links.hidden)return;
    for(const [letter,l] of review.entries()) {
      const t=l?.target??{};
      const name=t.partId || t.groupId || t.instanceIds?.join(", ") || l?.drawing?.scene?.kind || "Scene point";
      const d=l?.drawing;
      const label=l?d?.concept || (l.source==="Review" && !l.bounds?"Unresolved":
        l.mark?.label || (d?.scene && d.note && d.note.length<=42?d.note:d?.scene?"Your "+d.scene.kind:name)):"New pair";
      const button=document.createElement("button");
      button.textContent=letter+" · "+label;
      button.title=label;button.dataset.letter=letter;
      button.setAttribute("aria-pressed",String(letter===active.letter));
      const description=!l?"New feature · add a concept, drawing or scene selection":l.source+" · "+(l.mark?.id || l.drawing?.reference?.shape || "Image point")+" ↔ "+name+(l.note?" · "+l.note:"");
      if(l?.source==="Review") {
        const status=d?.scene ? (d.verdict==="missing"?"Your intended site":"Your scene "+d.scene.kind) :
          !l.bounds ? "Scene unresolved" : "Ash suggests "+(d?.subset?"part of ":"")+name;
        const ref=d?.reference?"Your "+d.reference.shape:l.mark?.id?"Image "+l.mark.id:l.at?"Image point":"Reference unresolved";
        button.dataset.description=[ref+" · "+status,d?.note && "You — "+d.note,
          l.note && "Ash — "+l.note,l.next && "Next — "+l.next].filter(Boolean).join("  /  ");
        button.dataset.unresolved=String(!l.bounds);
      } else button.dataset.description=description;
      button.onclick=()=>{
        if(preventSwitch())return;
        showAlternative=false;active.letter=letter;review.show(active,true);editButton();
        send=true;
        for(const b of links.children)b.setAttribute("aria-pressed",String(b===button));
        refreshPair();
        button.scrollIntoView({block:"nearest",inline:"nearest"});
        zoom=1;fit();redraw();refresh();
      };
      links.append(button);
    }
    refreshPair();
    links.querySelector('[aria-pressed=true]')?.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  function canShow(view,runId,index) {
    if(preventSwitch())return false;
    if(review.count() && (active?.runId!==runId || active?.index!==index || active?.ref!==view.alignment?.ref || active?.mark?.id!==view.alignment?.mark?.id)) {
      toast("Send or clear the pending corrections before opening another comparison.",true);
      return false;
    }
    if(!view.alignment || !active || active.ref===view.alignment.ref || !picks.length)return true;
    toast("Send or clear the picks on "+active.ref+" before opening another reference.",true);
    return false;
  }
  function show(view,tour) {
    closeList();
    const next=view?.alignment;
    // Keep unsent picks in the composer when returning to the scene.
    if(!next && (picks.length || review.count()) && active) {
      side.hidden=true;host.classList.remove("aligning","stack");drag=null;renderLinks();refresh();return;
    }
    const same=!side.hidden && active && next && active.view===next;
    if(same){zoom=1;fit();renderLinks();return;}
    const last=active && next && active.runId===tour.runId && active.index===tour.index && active.ref===next.ref ? active.letter:undefined;
    if(!next || next.ref!==active?.ref || tour.snapshot!==active.snapshot ||
      (!review.count() && !picks.length && active.view!==next))reset();
    drag=null;
    side.hidden=!next;
    host.classList.toggle("aligning",!!next);
    if(next) {
      const ref=state.data.references.find(r=>r.id===next.ref);
      active={...next,markVersion:tour.markVersion,view:next,letter:((review.count() || next.landmarks?.some((l,i)=>(l.letter??String.fromCharCode(65+i))===last))?last:undefined) || next.landmarks?.[0]?.letter || (next.landmarks?.length?"A":undefined),snapshot:tour.snapshot,runId:tour.runId,index:tour.index};
      el("b").textContent=next.ref;
      el("b").title=next.mark?.label || ref.title || "";
      image.src=ref.url;
      send=true;
      layout(host.clientWidth<host.clientHeight*1.2);
      fit();
    } else {
      image.removeAttribute("src");
      host.classList.remove("stack");
    }
    renderLinks();
    refresh();
  }
  function layout(stack) {
    host.classList.toggle("stack",stack);
    el("#alignLayout").textContent=stack?"Side by side":"Stack";
  }
  el("#alignLayout").onclick=()=>layout(!host.classList.contains("stack"));
  el("#alignFit").onclick=()=>{zoom=1;fit()};
  el("#alignUndo").onclick=()=>{picks.pop();paint();refresh()};
  el("#alignAsk").onclick=()=>{if(ask(active.ref,displayedMark()?.id,reviewed())){send=true;refresh()}};
  function point(e) {
    const box=frame.getBoundingClientRect();
    const coord=v=>Math.max(0,Math.min(1000,Math.round(v*1000)));
    return [coord((e.clientX-box.left)/box.width),coord((e.clientY-box.top)/box.height)];
  }
  frame.onpointerdown=e=>{
    if(drag || e.button>1)return;
    const pan=e.shiftKey || e.button===1;
    drag={id:e.pointerId,start:point(e),pan,x:e.clientX,y:e.clientY,left:area.scrollLeft,top:area.scrollTop};
    if(editing && !pan) {
      const [x,y]=drag.start;
      drag.vertex=editing.mark.points.findIndex(([a,b])=>Math.hypot((a-x)*frame.clientWidth/1000,(b-y)*frame.clientHeight/1000)<14);
      if(drag.vertex<0){drag=null;return}
    }
    frame.setPointerCapture(e.pointerId);
  };
  frame.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    if(drag.pan)area.scrollTo(drag.left+drag.x-e.clientX,drag.top+drag.y-e.clientY);
    else if(editing){editing.mark.points[drag.vertex]=point(e);paint()}
    else {drag.end=point(e);paint()}
  };
  frame.onpointercancel=()=>{drag=null;paint()};
  frame.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    const {pan,start,x,y}=drag;
    drag=null;
    if(!pan && !editing && !review.reference(start,point(e))) {
      if(picks.length>=8)toast("Use up to eight reference picks.",true);
      else {
        const box=Math.abs(e.clientX-x)>3 && Math.abs(e.clientY-y)>3;
        picks.push({id:"R"+next++,points:box?[start,point(e)]:[start]});
        send=true;
        refresh();
      }
    }
    paint();
  };
  area.onwheel=e=>{
    e.preventDefault();
    const [x,y]=point(e);
    zoom=Math.max(1,Math.min(8,zoom*(e.deltaY<0?1.25:.8)));
    fit();
    const box=frame.getBoundingClientRect();
    area.scrollBy(box.left+x*box.width/1000-e.clientX,box.top+y*box.height/1000-e.clientY);
  };
  function chips(parent) {
    choices();review.choices();
    if(!active)return;
    function chip(text,action) {
      const node=document.createElement("span"),button=document.createElement("button");
      node.className="chip ref-pick";
      node.textContent=text;
      button.textContent="×";
      button.title="Remove "+text;
      button.onclick=action;
      node.append(button);
      parent.append(node);
    }
    if(!send) {
      const add=document.createElement("button");
      add.textContent="+ Include "+active.ref;
      add.onclick=()=>{send=true;refresh()};
      parent.append(add);
      return;
    }
    if(review.count()) {
      const letters=review.serialize().map(r=>r.letter).sort().join(", ");
      chip(active.ref+" · corrections "+letters,()=>{
        if(confirm("Clear all pending pair corrections?")){review.reset();renderLinks();paint();redraw();refresh()}
      });
    } else chip(active.ref+" · "+(active.manual?active.mark.id:"alignment"+(active.letter?" "+active.letter:"")),clear);
    picks.forEach(({points:p,id},i)=>chip(id+(p.length===1?" · point":" · box"),()=>{
      picks.splice(i,1);paint();refresh();
    }));
  }
  function reset(){review.reset();editing=null;form.hidden=true;active=null;drag=null;picks=[];zoom=1;send=false;next=1}
  function clear(){
    review.reset();
    picks=[];send=false;next=1;
    if(side.hidden)reset();
    else renderLinks();
    paint();redraw();refresh();
  }
  function feedback() {
    if(!active || !send)return;
    const {ref,snapshot,runId,index}=active;
    if(active.manual)return {ref,snapshot,mark:active.mark.id,version:active.version,gestures:picks,...(review.count()?{corrections:review.serialize()}:{})};
    return {ref,snapshot,runId,index,letter:review.isNew()?undefined:active.letter,gestures:picks,
      ...(review.count()?{version:active.markVersion,corrections:review.serialize()}:{})};
  }
  return {review,alternative:()=>showAlternative && !side.hidden && landmark()?.alternative,pairBounds,focusPair,browseMarks,visibleRef:()=>!side.hidden && active?.ref,preventSwitch,selectMark,landmark:()=>!side.hidden && landmark(),letter:()=>active?.letter,canShow,show,chips,feedback,clear,reset};
}

// Make the inspected pair the entry point, including older text-heavy runs.
export function matchCard(runId,index,title,ref,open) {
  const button=document.createElement("button");
  button.className="show-view match-card";
  button.onclick=open;
  const row=document.createElement("span");
  row.className="match-preview";
  const picture=(src,label)=>{
    const pane=document.createElement("span"),img=document.createElement("img"),caption=document.createElement("b");
    img.alt=caption.textContent=label;
    img.loading="lazy";
    img.src=src;
    pane.append(img,caption);
    row.append(pane);
  };
  if(ref)picture(ref.url,ref.id);
  picture("/api/presentation?runId="+encodeURIComponent(runId)+"&frame="+index,"Scene");
  const heading=document.createElement("strong"),sub=document.createElement("span");
  heading.textContent="Open visual comparison  ↗";
  sub.textContent=title.replace(/^Align · /,"");
  button.append(row,heading,sub);
  return button;
}
