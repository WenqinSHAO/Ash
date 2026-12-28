// The reference stays next to the live canvas. Rough picks belong to the
// current message only, and use image coordinates independent of zoom.
export function createAlignment({state,refresh,ask,toast}) {
  const host=document.querySelector(".viewport-body");
  const side=document.createElement("section");
  side.id="alignment";
  side.hidden=true;
  side.innerHTML=`<style>
    @media(min-width:1150px){.layout:has(.aligning){grid-template-columns:215px minmax(0,1fr) 335px}}
    .viewport-body.aligning{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1fr);gap:10px;padding:8px;justify-items:center}
    .viewport-body.aligning.stack{grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr))}
    .center .viewport-body.aligning.stack .canvas-wrap{width:min(100%,calc(66.66cqh - 12px))}
    #alignment{width:100%;height:100%;display:flex;flex-direction:column;background:#181817;border:1px solid var(--line);min-height:0}
    #alignment .row{padding:5px;flex-wrap:wrap;display:flex;align-items:center;gap:4px}
    #alignment button{font-size:11px;padding:4px 7px}
    #alignment b{font:11px var(--mono);color:var(--accent);margin-right:auto}
    #alignment .surface{flex:1;min-height:0;overflow:auto;display:grid;place-items:safe center}
    #alignment .frame{position:relative;touch-action:none;user-select:none;cursor:crosshair}
    #alignment img,#alignment svg{position:absolute;width:100%;height:100%;inset:0;pointer-events:none}
    #alignment small{padding:5px 8px;color:var(--muted);font:11px/1.35 var(--mono)}
    .chip.ref-pick{border-color:#b78456;color:var(--accent)}
    #tourReason{white-space:pre-line}
    .align-ref{margin:4px 0 0 4px;font-size:11px}
  </style>
  <div class="row"><b></b><button id="alignAsk">Ask Ash to match</button><button id="alignLayout">Stack</button>
    <button id="alignFit">Fit</button><button id="alignUndo">Undo</button></div>
  <div class="surface"><div class="frame"><img draggable="false" alt="Reference"><svg></svg></div></div>
  <small>Click a point or drag a box · Scroll to zoom · Shift-drag to pan</small>`;
  host.prepend(side);
  const el=q=>side.querySelector(q);
  const area=el(".surface"),frame=el(".frame"),image=el("img"),svg=el("svg");
  let active,picks=[],drag,zoom=1,send=false,next=1;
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
    const mark=active?.mark;
    if(mark)outline(mark.shape,mark.points,mark.id,"#79ffe4");
    picks.forEach(({points:p,id})=>outline(p.length===1?"point":"box",p,id,"#ffb579"));
    if(drag?.end)outline("box",[drag.start,drag.end],"R"+next,"#ffb579");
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
  function canShow(view) {
    if(!view.alignment || !active || active.ref===view.alignment.ref || !picks.length)return true;
    toast("Send or clear the picks on "+active.ref+" before opening another reference.",true);
    return false;
  }
  function show(view,tour) {
    const next=view?.alignment;
    // Keep unsent picks in the composer when returning to the scene.
    if(!next && picks.length && active) {
      side.hidden=true;host.classList.remove("aligning","stack");drag=null;refresh();return;
    }
    const same=!side.hidden && active && next && active.ref===next.ref && active.runId===tour.runId && active.index===tour.index;
    if(same)return;
    if(!next || next.ref!==active?.ref || tour.snapshot!==active.snapshot)reset();
    drag=null;
    side.hidden=!next;
    host.classList.toggle("aligning",!!next);
    if(next) {
      const ref=state.data.references.find(r=>r.id===next.ref);
      active={...next,snapshot:tour.snapshot,runId:tour.runId,index:tour.index};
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
    refresh();
  }
  function layout(stack) {
    host.classList.toggle("stack",stack);
    el("#alignLayout").textContent=stack?"Side by side":"Stack";
  }
  el("#alignLayout").onclick=()=>layout(!host.classList.contains("stack"));
  el("#alignFit").onclick=()=>{zoom=1;fit()};
  el("#alignUndo").onclick=()=>{picks.pop();paint();refresh()};
  el("#alignAsk").onclick=()=>{if(ask(active.ref)){send=true;refresh()}};
  function point(e) {
    const box=frame.getBoundingClientRect();
    const coord=v=>Math.max(0,Math.min(1000,Math.round(v*1000)));
    return [coord((e.clientX-box.left)/box.width),coord((e.clientY-box.top)/box.height)];
  }
  frame.onpointerdown=e=>{
    if(drag || e.button>1)return;
    const pan=e.shiftKey || e.button===1;
    drag={id:e.pointerId,start:point(e),pan,x:e.clientX,y:e.clientY,left:area.scrollLeft,top:area.scrollTop};
    frame.setPointerCapture(e.pointerId);
  };
  frame.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    if(drag.pan)area.scrollTo(drag.left+drag.x-e.clientX,drag.top+drag.y-e.clientY);
    else {drag.end=point(e);paint()}
  };
  frame.onpointercancel=()=>{drag=null;paint()};
  frame.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    const {pan,start,x,y}=drag;
    drag=null;
    if(!pan) {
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
    chip(active.ref+" · alignment",clear);
    picks.forEach(({points:p,id},i)=>chip(id+(p.length===1?" · point":" · box"),()=>{
      picks.splice(i,1);paint();refresh();
    }));
  }
  function reset(){active=null;drag=null;picks=[];zoom=1;send=false;next=1}
  function clear(){
    picks=[];send=false;next=1;
    if(side.hidden)reset();
    paint();refresh();
  }
  function feedback() {
    if(!active || !send)return;
    const {ref,snapshot,runId,index}=active;
    return {ref,snapshot,runId,index,gestures:picks};
  }
  return {canShow,show,chips,feedback,clear,reset};
}
