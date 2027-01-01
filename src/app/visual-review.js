// A review lives beside the scene. The main viewport never changes camera.
// Keep the exact frame for each drawing even while the player compares angles.
import { STUDIO_FAR_M } from "/camera.js";

function element(tag,text,cls) {
  const e=document.createElement(tag);
  if(text)e.textContent=text;
  if(cls)e.className=cls;
  return e;
}
function button(text,action,cls) {
  const b=element("button",text,cls);
  b.type="button"; b.onclick=action;
  return b;
}
function select(label,entries,value,change) {
  const s=element("select");
  s.setAttribute("aria-label",label);
  for(const [id,title] of entries)s.add(new Option(title,id));
  s.value=value;
  s.onchange=()=>change(s.value);
  return s;
}
function renderURL(id,item,view,c) {
  const q=new URLSearchParams({w:c.width,h:c.height,yaw:c.yaw,view:view==="accepted"?"accepted":"proposal"});
  if(view!=="accepted")q.set("proposalId",id);
  if(view==="only")q.set("reviewId",item);
  if(view==="previous")q.set("previous","1");
  const extra=c.projection==="perspective" ?
    {projection:"perspective",eye:c.eyeMetres,pitch:c.pitch,fov:c.fov,near:.03,far:c.farMetres??STUDIO_FAR_M} :
    {center:c.centerMetres,scale:c.scalePxPerM,elevation:c.elevation,clip:c.clipMetres};
  for(const [k,v] of Object.entries(extra))if(v!=null)q.set(k,v);
  return "/api/render?"+q;
}
function thumbnail(img) {
  const {naturalWidth:w,naturalHeight:h}=img, canvas=element("canvas");
  const scale=Math.min(1,Math.sqrt(76800/(w*h)));
  canvas.width=Math.max(1,Math.floor(w*scale)); canvas.height=Math.max(1,Math.floor(h*scale));
  canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
  return {frame:canvas.toDataURL("image/png").split(",")[1],width:w,height:h,strokes:[]};
}
// Highlight visible differences on the clean buffers only. No drawing or
// highlight is baked into the evidence sent to Ash.
function compareFrames(hint) {
  let first;
  return (img,outline)=>{
    const w=img.naturalWidth,h=img.naturalHeight;
    const canvas=element("canvas");
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext("2d");
    ctx.drawImage(img,0,0);
    const pixels=new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer);
    if(!first){first={pixels,outline};return}
    if(first.pixels.length!==pixels.length)return;
    let left=w,top=h,right=0,bottom=0;
    for(let i=0;i<pixels.length;i++)if(first.pixels[i]!==pixels[i]) {
      const x=i%w,y=Math.floor(i/w);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    if(left===w)hint.textContent="No visible difference here. Try another angle.";
    else if(right-left<w*.8 && bottom-top<h*.8) {
      const box=[left/w,top/h,(right-left+1)/w,(bottom-top+1)/h];
      first.outline(box);outline(box);
    }
    first=null;
  };
}
function picture(url,label,mark,save,toast,compare) {
  const panel=element("div",null,"vr-image");
  const image=element("img");
  image.alt=label;
  const canvas=element("canvas");
  const message=element("span","Loading "+label+"…");
  const ctx=canvas.getContext("2d");
  let line,box;
  function paint() {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    if(box) {
      const [x,y,w,h]=box.map((v,i)=>v*(i%2?canvas.height:canvas.width));
      ctx.save();ctx.strokeStyle="#65dcc6";ctx.lineWidth=3;ctx.setLineDash([12,7]);
      ctx.strokeRect(x-9,y-9,w+18,h+18);ctx.restore();
    }
    for(const path of [...(mark?.strokes||[]),...(line?[line]:[])]) {
      ctx.beginPath();
      for(const [x,y] of path)ctx.lineTo(canvas.width*x/1000,canvas.height*y/1000);
      ctx.lineCap=ctx.lineJoin="round";
      for(const [color,width] of [["#29180d",9],["#ffa53c",5]]) {
        ctx.lineWidth=width*canvas.width/800; ctx.strokeStyle=color; ctx.stroke();
      }
    }
  }
  image.onload=()=>{
    if(!panel.isConnected)return;
    const k=1200/Math.max(image.naturalWidth,image.naturalHeight);
    canvas.width=Math.max(1,Math.round(image.naturalWidth*k));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*k));
    paint(); message.remove();panel.append(canvas);
    compare?.(image,b=>{box=b;paint()});
  };
  image.onerror=()=>message.textContent="View unavailable. Try another angle.";
  panel.append(message);image.src=url;
  if(!save)return panel;
  canvas.className="vr-draw";
  canvas.setAttribute("aria-label","Draw on "+label);
  function point(e) {
    const r=canvas.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(v=>Math.max(0,Math.min(1000,Math.round(v*1000))));
  }
  canvas.onpointerdown=e=>{
    if(line || e.button!==0)return;
    if(mark?.strokes.length>=4)return toast("Four strokes per picture. Undo a stroke to draw again.",true);
    canvas.setPointerCapture(e.pointerId);
    line=[point(e)];
  };
  canvas.onpointermove=e=>{
    if(!line || !canvas.hasPointerCapture(e.pointerId))return;
    line.push(point(e));paint();
  };
  canvas.onpointercancel=()=>{line=null;paint()};
  canvas.onpointerup=e=>{
    if(!line || !canvas.hasPointerCapture(e.pointerId))return;
    line.push(point(e));
    const points=line;line=null;
    mark??=thumbnail(image);
    mark.strokes.push(points.length<=48?points:Array.from({length:48},(_,i)=>points[Math.round(i*(points.length-1)/47)]));
    paint();save(mark);
  };
  return panel;
}

export function visualReview({state,fetchJson,toast,refreshState,startPolling,reviewCamera,reviewBounds,frameNavOnBounds}) {
  const root=document.getElementById("visualReview");
  const queue=document.getElementById("reviewQueue");
  const drafts=new Map();
  let active;
  const keyOf=p=>[state.data.revision.snapshotId,p.id,p.changes.filter(c=>c.status==="pending").length].join("|");
  function close() {root.hidden=queue.hidden=true;root.replaceChildren();queue.replaceChildren();active=null}
  root.onkeydown=e=>{e.stopPropagation();if(e.key==="Escape")close()};
  function sync() {
    for(const [id,draft] of drafts) {
      const current=state.data.proposals.find(p=>p.id===id);
      if(!current || current.status!=="pending" || keyOf(current)!==draft.key || draft.project!==state.data.project.id) {
        drafts.delete(id);
        if(active===draft)close();
      }
    }
  }
  function card(card,p) {
    const pending=p.status==="pending";
    if(pending)card.append(button("Compare & comment",()=>open(p),"vr-launch primary"));
    for(const n of p.revision?.outcomes||[]) {
      const status=(n.changed?"Changed":"Preserved")+(n.unresolved?" · Still open":"");
      const b=button(status+" · "+n.targets.map(t=>t.slice(t.indexOf(":")+1)).join(", ")+"\n"+n.finding,
        ()=>open(p,n.next,n),"vr-outcome");
      b.disabled=!pending || !(n.next?p.reviewItems.some(i=>i.id===n.next && i.status==="pending"):comparable(p));
      b.title=n.text;
      if(n.unresolved)b.classList.add("vr-open");
      card.append(b);
    }
  }
  function comparable(p) {
    return p.revision?.snapshot===state.data.revision.snapshotId && p.changes.every(c=>c.status==="pending");
  }
  function open(p,id,outcome) {
    sync();
    const items=p.reviewItems.filter(i=>i.status==="pending");
    if(!items.length)return;
    const d=drafts.get(p.id) || {project:state.data.project.id,key:keyOf(p),version:state.data.brief.version,
      notes:new Map(),items,p};
    drafts.set(p.id,d); active=d;
    d.current=reviewCamera() ?? d.current;
    d.index=Math.max(0,items.findIndex(i=>i.id===id));
    d.reverted=outcome && !outcome.next ? outcome : null;
    root.hidden=false;show();
  }
  function show() {
    const d=active;
    const {p,items,notes}=d;
    const item=items[d.index];
    const outcome=d.reverted || p.revision?.outcomes.find(n=>n.next===item.id);
    const finding=p.findings?.find(f=>p.changes.some(c=>item.changeIds.includes(c.id) && c.lock.type+":"+c.lock.id===f.target));
    const b=reviewBounds(p,item) || p.focusBounds || {min:[-1,-1,0],max:[1,1,2]};
    const detail=(a)=>{
      const {center,scale,yaw,elevation}=frameNavOnBounds(b,a.yaw,a.elevation);
      return {width:800,height:600,centerMetres:center,scalePxPerM:scale,yaw,elevation};
    };
    const angles=new Map();
    const add=(id,name,c)=>{if(c && c.width<=1024 && c.height<=1024 && c.width>=64 && c.height>=64)angles.set(id,{name,c})};
    add("original","Comment angle",outcome?.camera);
    const checked=p.reviewViews||[];
    add(finding?.viewId,"Ash’s check",checked.find(v=>v.id===finding?.viewId)?.camera);
    add("detail","Close-up",detail(p.reviewAngle || {yaw:45,elevation:35}));
    add("mine","My camera",d.current);
    for(const [id,yaw,elevation] of [["Front",0,0],["Side",90,0],["Top",0,90],["Oblique",45,32]])add(id,id,detail({yaw,elevation}));
    for(const v of checked)if(!angles.has(v.id))add(v.id,"Ash · "+v.id,v.camera);
    const previous=comparable(p);
    const refs=state.data.references;
    const instructions=state.data.brief.entries;
    const initialRef=outcome?.ref || finding?.ref;
    const noteKey=d.reverted?"returned:"+outcome.item:item.id;
    const n=notes.get(noteKey) || {item:item.id,text:"",angle:angles.keys().next().value,
      view:previous?"all":"only",source:previous?"previous":refs.some(r=>r.id===initialRef)?initialRef:"accepted"};
    if(!d.reverted)notes.set(noteKey,n);
    if(n.sceneMark?.angle==="mine")angles.set("mine",{name:"My camera · marked",c:n.sceneMark.camera});
    const camera=angles.get(n.angle).c;
    n.camera=camera;
    const ref=refs.find(r=>r.id===n.source);
    const instruction=instructions.find(i=>"rule:"+i.id===n.source);
    if(!instruction && n.source.startsWith("rule:"))n.source="accepted";
    const on=n=>!!(n.intent || n.text.trim() || n.sceneMark || n.refMark);
    const current=()=>[...notes.values()].filter(on);
    const navigate=i=>{d.index=i;d.reverted=null;show()};
    const header=element("div",null,"vr-row");
    const selector=select("Edit",items.map((it,i)=>[String(i),(i+1)+" · "+it.title]),String(d.index),v=>navigate(Number(v)));
    header.append(button("‹",()=>navigate((d.index+items.length-1)%items.length)),selector,
      button("›",()=>navigate((d.index+1)%items.length)),button("Back to scene",close));
    const info=element("div",null,"vr-info");
    info.append(element("strong",d.reverted?"Returned to accepted · "+outcome.targets.join(", "):item.title),
      element("div",d.reverted?"No remaining edit for this target":item.detail,"vr-muted"));
    if(outcome?.instruction)info.append(element("div","Design intention · "+outcome.instruction.text,"vr-muted"));
    if(outcome)info.append(element("div",(outcome.text?"“"+outcome.text+"” · ":"")+outcome.finding+(outcome.unresolved?" · Still open":"")),
      element("div",outcome.checked?"Final draft rendered from your comment angle":"No final render recorded with this comment camera","vr-muted"));
    else if(finding)info.append(element("div",finding.finding));
    const controls=element("div",null,"vr-row");
    const sources=[...(previous?[["previous","Previous proposal"]]:[]),["accepted","Accepted scene"],
      ...instructions.map(i=>["rule:"+i.id,"Instruction · "+i.text.slice(0,80)]),
      ...refs.slice().reverse().map(r=>[r.id,r.id+" · "+(r.title||r.caption||"Reference")])];
    const source=select("Compare with",sources,n.source,v=>{
      if(n.refMark && v!==n.refMark.ref && refs.some(r=>r.id===v)) {
        source.value=n.source;
        toast("Undo your reference strokes before switching to a different image.",true);return;
      }
      n.source=v;show();
    });
    source.title="Compare with the accepted scene, a saved design instruction or a reference image such as a three-view drawing";
    const angle=select("Angle",[...angles].map(([id,a])=>[id,a.name]),n.angle,v=>{n.angle=v;show()});
    controls.append(source,angle);
    const views=element("div",null,"vr-row");
    for(const [id,name] of [["accepted","Before"],...(previous?[["previous","Previous"]]:[]),
        ...(!d.reverted?[["only","This edit"]]:[]),["all",previous?"Revised":"All edits"]])
      views.append(button(name,()=>{n.view=id;show()},n.view===id?"active":""));
    const pair=element("div",null,"vr-pair");
    const left=element("div",null,"vr-pane"),right=element("div",null,"vr-pane");
    const describe=v=>({accepted:"Accepted scene",previous:"Previous proposal",only:"This edit only",all:previous?"Revised proposal":"All edits"})[v];
    left.append(element("small",ref?ref.id:instruction?"Design intention · "+instruction.scope:describe(n.source)));
    right.append(element("small",describe(n.view)));
    const sceneHere=!n.sceneMark || (n.sceneMark.angle===n.angle && n.sceneMark.view===n.view);
    const refHere=!n.refMark || n.refMark.ref===ref?.id;
    const hint=element("span",null,"vr-muted");
    views.append(hint);
    const compare=!ref && !instruction && n.source!==n.view ? compareFrames(hint) : null;
    const image=(view,mark,save)=>picture(renderURL(p.id,item.id,view,camera),describe(view),mark,save,toast,compare);
    if(instruction)left.append(element("blockquote",instruction.text));
    else if(ref)left.append(picture(ref.url,ref.id,refHere?n.refMark:null,!d.reverted && refHere && (mark=>{
      n.refMark={...mark,ref:ref.id};update();
    }),toast));
    else left.append(image(n.source));
    right.append(image(n.view,sceneHere?n.sceneMark:null,!d.reverted && sceneHere && (mark=>{
      n.sceneMark={...mark,angle:n.angle,view:n.view,camera};update();
    })));
    pair.append(left,right);
    for(const pane of [left,right]) {
      const other=pane===left?right:left;
      const zoom=button("Enlarge",()=>{
        other.hidden=!other.hidden;
        pair.classList.toggle("focused",other.hidden);
        zoom.textContent=other.hidden?"Show both":"Enlarge";
      });
      pane.firstChild.append(zoom);
    }
    root.replaceChildren(header,info,controls,views,pair);
    queue.hidden=!!d.reverted;
    if(d.reverted) {
      root.append(button("Review remaining edits",()=>navigate(0)));
      return;
    }
    const marks=element("div",null,"vr-row");
    const actions=element("div",null,"vr-row");
    const modes=[["keep","Keep"],["check","Check"],["rework","Rework"]];
    for(const [id,title] of modes)actions.append(button(title,()=>{n.intent=n.intent===id?null:id;update()}));
    actions.append(button("Clear comment",()=>{notes.delete(noteKey);show()}));
    const input=element("textarea");
    input.setAttribute("aria-label","Comment on "+item.title);
    input.value=n.text; input.maxLength=1200; input.rows=2;
    input.placeholder="What should feel different? Describe the intention, or draw on the edit or a reference.";
    input.oninput=()=>{n.text=input.value;update()};
    const send=button("",async()=>{
      if(d.busy)return;
      if(d.version!==state.data.brief.version && current().some(row=>row.source.startsWith("rule:"))) {
        for(const row of notes.values())if(row.source.startsWith("rule:"))row.source="accepted";
        d.version=state.data.brief.version;
        show();
        return toast("Instructions changed. Select the relevant instructions again.",true);
      }
      d.busy=true;update();
      const reviewNotes=current().map(row=>({
        item:row.item,intent:row.intent || "check",text:row.text,
        camera:row.sceneMark?.camera || row.camera,view:row.sceneMark?.view || row.view,
        sceneMark:row.sceneMark,refMark:row.refMark,ref:row.refMark?.ref || refs.find(r=>r.id===row.source)?.id,
        instruction:instructions.find(i=>"rule:"+i.id===row.source)?.id,
      }));
      try {
        await fetchJson("/api/proposals/"+encodeURIComponent(p.id)+"/comment",{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({projectId:d.project,sceneKey:d.key,briefVersion:d.version,reviewNotes})});
        if(active===d)close();
        await refreshState();startPolling();
      } catch(e) {toast(e.message,true)}
      finally {d.busy=false;if(active===d)show()}
    },"primary vr-send");
    function update() {
      marks.replaceChildren();
      for(const [field,label,here] of [["sceneMark","edit",sceneHere],["refMark","reference",refHere]]) {
        const mark=n[field];
        if(!mark)continue;
        if(!here)marks.append(button("Show marked "+label,()=>{
          if(mark.ref)n.source=mark.ref;
          else {n.angle=mark.angle;n.view=mark.view}
          show();
        }));
        marks.append(button("Undo "+label+" stroke",()=>{
          if(mark.strokes.pop() && !mark.strokes.length)delete n[field];
          show();
        }));
      }
      if(!marks.childElementCount)marks.append(element("span","Draw on the edit or choose an instruction, sketch, plan or photo above.","vr-muted"));
      const selected=n.intent || (on(n)?"check":null);
      modes.forEach(([id],i)=>actions.children[i].classList.toggle("active",id===selected));
      items.forEach((it,i)=>{
        const row=notes.get(it.id);
        selector.options[i].text=(i+1)+" · "+it.title+(row && on(row)?"  ✓ "+(row.intent||"check"):"");
      });
      const count=current().length;
      queue.replaceChildren(element("strong",count?"COMMENTS · "+count:"REVIEW TOGETHER"),
        element("div",count?"Select a comment to return to its edit.":"Add a comment or drawing to any edit. Nothing is accepted here.","vr-muted"));
      for(const row of current()) {
        const i=items.findIndex(it=>it.id===row.item);
        const summary=[row.intent || "check",items[i].title,row.text.slice(0,90),row.sceneMark && "scene mark",
          row.refMark && "reference mark"].filter(Boolean).join(" · ");
        queue.append(button(summary,()=>navigate(i),i===d.index?"active":""));
      }
      send.disabled=d.busy || !count || !!state.data.activeRun;
      send.textContent="Ask Ash to revise · "+count+(count===1?" comment":" comments");
    }
    root.append(marks,actions,input,element("div","Keep protects this edit. Check lets Ash decide. Unmentioned edits stay pending.","vr-muted"),send);
    update();
  }
  return {open,card,sync};
}
