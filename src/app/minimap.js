// North is -Y. The accepted top render, photo pins and perspective eye all
// share world metres. Moving the eye never requests another map render.
export function photoLocations({references,views}) {
  const saved=new Map(views.filter(v=>v.photoLocation && v.referenceId).map(v=>[v.referenceId,v]));
  const locations=[];
  for(const ref of references) {
    const anchor=ref.photo?.observation?.anchor;
    const match=saved.get(ref.id) || ref.photo?.ashEstimate;
    const point=match?.camera.eyeMetres || anchor?.pointM;
    if(!point)continue;
    const status=saved.has(ref.id)?"Pinned":match?.needsRecheck?"Previous":match?"Estimated":"Source";
    locations.push({ref,anchor,match,point,status});
  }
  return locations;
}

export function mapBounds(instances,locations) {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,low=Infinity;
  function include([x,y,z],w=0,d=0) {
    left=Math.min(left,x); top=Math.min(top,y);
    right=Math.max(right,x+w); bottom=Math.max(bottom,y+d);
    low=Math.min(low,z);
  }
  for(const i of instances)if(i.originMetres)include(i.originMetres,...i.footprintMetres);
  for(const loc of locations)include(loc.point);
  if(!Number.isFinite(left))return;
  return {x:(left+right)/2,y:(top+bottom)/2,span:Math.max(right-left,bottom-top,1)*1.24,low};
}

export function mapXY(frame,x,y) {
  return [.5+(x-frame.x)/frame.span,.5+(y-frame.y)/frame.span];
}
export function worldXY(frame,u,v) {
  return [frame.x+(u-.5)*frame.span,frame.y+(v-.5)*frame.span];
}

export function createMinimap({state,vp,reviewFrame,travel,visit,toast}) {
  const el=id=>document.getElementById(id);
  const panel=el("minimap"), toggle=el("mapToggle"), field=el("mapField");
  const image=el("mapGround"), pins=el("mapPins"), eye=el("mapEye"), menu=el("mapChoices");
  let frame,base,locations=[],source,desired,ready,cut,gesture;
  const open={orbit:false,walk:true,comparison:false};
  const context=()=>!el("alignment").hidden ? "comparison" : walking()?"walk":"orbit";
  const walking=()=>state.cameraMode==="walk";
  const position=(node,u,v)=>{
    node.style.left=u*100+"%";
    node.style.top=v*100+"%";
  };
  function closeChoices() {
    menu.hidden=true;
    menu.replaceChildren();
  }
  function openPhoto(item) {
    closeChoices();
    if(vp.mode!=="accepted")return toast("Choose Before to compare photos with the accepted scene.",true);
    open.comparison=false;
    setLarge(false);
    visit(item);
  }
  function choose(group) {
    closeChoices();
    if(group.length===1)return openPhoto(group[0]);
    const back=document.createElement("button");
    back.textContent="‹ Back to map";
    back.onclick=closeChoices;
    menu.append(back);
    for(const loc of group) {
      const row=document.createElement("button"),thumb=document.createElement("img");
      thumb.src=loc.ref.url;
      thumb.alt="";
      row.append(thumb,loc.ref.id+" · "+loc.status);
      row.onclick=()=>openPhoto(loc);
      menu.append(row);
    }
    menu.hidden=false;
    back.focus();
  }
  function drawPins() {
    pins.replaceChildren();
    const groups=[],width=field.clientWidth;
    for(const loc of locations) {
      const [u,v]=mapXY(frame,...loc.point);
      if(u<0 || u>1 || v<0 || v>1)continue;
      const near=groups.find(g=>Math.hypot(g.u-u,g.v-v)*width<21);
      if(near)near.items.push(loc);
      else groups.push({u,v,items:[loc]});
    }
    for(const {u,v,items} of groups) {
      const button=document.createElement("button"),loc=items[0];
      button.className="map-pin";
      button.dataset.status=loc.status;
      button.dataset.ref=loc.ref.id;
      button.title=items.map(p=>[p.ref.id,p.anchor?.spot,p.status,p.ref.title].filter(Boolean).join(" · ")).join("\n");
      button.setAttribute("aria-label",button.title);
      if(items.length>1)button.textContent=items.length;
      else if(loc.match)button.style.setProperty("--turn",-loc.match.camera.yaw+"deg");
      position(button,u,v);
      button.onclick=()=>choose(items);
      pins.append(button);
    }
  }
  function updateEye() {
    const p=state.walkPose;
    eye.style.display=walking() && p?"":"none";
    if(!walking() || !p)return;
    const [u,v]=mapXY(frame,p.x,p.y);
    const outside=u<0 || u>1 || v<0 || v>1;
    eye.classList.toggle("outside",outside);
    position(eye,Math.max(.04,Math.min(.96,u)),Math.max(.04,Math.min(.96,v)));
    eye.style.transform="translate(-50%,-50%) rotate("+(-p.yaw)+"deg)";
  }
  // Keep the overview and one higher-resolution crop. This bounds bitmap
  // memory even at street level. Panning is local, with one trailing refresh.
  let overview,detail,detailTimer,fetching=false;
  function paintGround() {
    if(!ready)return;
    const ctx=image.getContext("2d"),side=image.width;
    ctx.imageSmoothingEnabled=false;
    ctx.clearRect(0,0,side,side);
    function draw(bitmap,region) {
      const [u,v]=mapXY(frame,region.x,region.y);
      const size=side*region.span/frame.span;
      const x=u*side-size/2,y=v*side-size/2;
      ctx.clearRect(x,y,size,size);
      ctx.drawImage(bitmap,x,y,size,size);
    }
    draw(overview,base);
    if(detail && detail.span<frame.span*2)draw(detail.bitmap,detail);
  }
  function query(region,side) {
    const q=new URLSearchParams({view:"accepted",w:side,h:side,yaw:0,elevation:90,
      center:[region.x,region.y,0].join(","),scale:side/region.span});
    if(cut!=null)q.set("clip",[Math.min(base.low,cut)-1,cut].join(","));
    return "/api/render?"+q;
  }
  function refine() {
    clearTimeout(detailTimer);
    if(!ready || panel.hidden || frame.span>base.span/2 || gesture)return;
    if(detail && detail.span<frame.span*2 &&
       2*Math.max(Math.abs(frame.x-detail.x),Math.abs(frame.y-detail.y))+frame.span<=detail.span)return;
    detailTimer=setTimeout(async()=>{
      if(panel.hidden || fetching || gesture || !ready)return;
      const key=desired, region={...frame,span:frame.span*1.35};
      fetching=true;
      try {
        const {blob,meta}=await reviewFrame(query(region,640));
        if(key!==desired || meta.sceneKey!==state.data.revision.snapshotId)return;
        const bitmap=await createImageBitmap(blob);
        if(key!==desired){bitmap.close();return}
        detail?.bitmap.close();
        detail={...region,bitmap};
        paintGround();
      } catch {
        if(desired===key)toast("Showing the overview. Zoom again to retry the detail.");
        return;
      } finally {
        fetching=false;
        if(key!==desired || region.x!==frame.x || region.y!==frame.y || region.span!==frame.span*1.35)refine();
      }
    },220);
  }
  function paint() {
    closeChoices();
    paintGround();
    refine();
    el("mapScale").textContent=Number((frame.span/4).toPrecision(2))+" m";
    el("mapPlus").disabled=frame.span<=minimum();
    el("mapMinus").disabled=frame.span>=base.span;
    drawPins();
    updateEye();
  }
  async function load() {
    const url=query(base,image.width);
    const snapshot=state.data.revision.snapshotId,key=snapshot+"|"+url;
    if(desired===key)return;
    desired=key;
    ready=false;
    image.hidden=true;
    detail?.bitmap.close();
    detail=null;
    el("mapMessage").textContent="Drawing map…";
    try {
      const {blob,meta}=await reviewFrame(url);
      if(desired!==key)return;
      if(meta.sceneKey!==snapshot)throw Error("Scene changed");
      const bitmap=await createImageBitmap(blob);
      if(desired!==key){bitmap.close();return}
      overview?.close();
      overview=bitmap;
      ready=true;
      image.hidden=false;
      paintGround();
      refine();
      el("mapMessage").textContent="";
    } catch(e) {
      if(desired!==key)return;
      desired=null;
      el("mapMessage").textContent="Map unavailable";
      toast(e.message,true);
    }
  }
  function refresh() {
    const data=state.data;
    const available=data && state.chatTab==="scene" && vp.mode!=="object" && data.world.instances.length;
    toggle.disabled=!available;
    const mode=context();
    if(mode!=="comparison")open.comparison=false;
    const visible=available && open[mode];
    toggle.classList.toggle("active",!!visible);
    toggle.setAttribute("aria-expanded",String(!!visible));
    panel.hidden=!visible;
    if(!visible){gesture=null;closeChoices();return}
    gesture=null;
    const changed=!source || source.data!==data || source.views!==data.views;
    if(changed) {
      locations=photoLocations(data);
      const next=mapBounds(data.world.instances,locations);
      if(!next){panel.hidden=true;return}
      if(!base || JSON.stringify(base)!==JSON.stringify(next))frame={...next};
      base=next;
      source={data,views:data.views};
    }
    el("mapLegend").textContent=locations.length ? locations.length+" located · □ source · ▲ estimate · green pinned" : "No photos located yet";
    el("mapHint").textContent=walking() && state.walkCollide?"Click to walk":"Click to fly";
    el("mapLocate").hidden=!walking();
    el("mapSlice").hidden=!walking();
    if(!walking())cut=null;
    el("mapSlice").classList.toggle("active",cut!=null);
    paint();
    void load();
  }
  const minimum=()=>Math.max(.5,base.span/256);
  function zoom(factor,u=.5,v=.5) {
    const [x,y]=worldXY(frame,u,v);
    frame.span=Math.min(base.span,Math.max(minimum(),frame.span*factor));
    frame.x=x-(u-.5)*frame.span;
    frame.y=y-(v-.5)*frame.span;
    if(frame.span===base.span)frame={...base};
    paint();
  }
  function uv(e) {
    const r=field.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];
  }
  field.onwheel=e=>{
    e.preventDefault();
    if(!gesture && ready)zoom(e.deltaY<0 ? .75 : 4/3,...uv(e));
  };
  field.onpointerdown=e=>{
    if(!ready || gesture || e.button!==0 || e.target.closest("button"))return;
    field.setPointerCapture(e.pointerId);
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...frame}};
  };
  field.onpointermove=e=>{
    if(!gesture || gesture.id!==e.pointerId)return;
    const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
    if(!gesture.drag && Math.hypot(dx,dy)<4)return;
    gesture.drag=true;
    frame.x=gesture.start.x-dx*frame.span/field.clientWidth;
    frame.y=gesture.start.y-dy*frame.span/field.clientHeight;
    paint();
  };
  field.onlostpointercapture=field.onpointercancel=()=>{if(gesture){gesture=null;refine()}};
  field.onpointerup=e=>{
    if(!gesture || gesture.id!==e.pointerId)return;
    const {drag}=gesture;
    gesture=null;
    refine();
    if(!drag && ready)void travel(...worldXY(frame,...uv(e)));
  };
  toggle.onclick=el("mapHide").onclick=()=>{
    const key=context();
    open[key]=!open[key];
    refresh();
  };
  function setLarge(large) {
    panel.classList.toggle("large",large);
    el("mapSize").textContent=large?"Shrink":"Expand";
  }
  el("mapSize").onclick=()=>setLarge(!panel.classList.contains("large"));
  el("mapFit").onclick=()=>{frame={...base};paint()};
  el("mapLocate").onclick=()=>{
    if(!walking())return;
    frame.x=state.walkPose.x;
    frame.y=state.walkPose.y;
    paint();
  };
  el("mapPlus").onclick=()=>zoom(.5);
  el("mapMinus").onclick=()=>zoom(2);
  el("mapSlice").onclick=()=>{
    const p=state.walkPose;
    cut=cut==null?p.footZ+p.eyeHeightM:null;
    refresh();
  };
  new ResizeObserver(()=>{if(frame && !panel.hidden)drawPins()}).observe(field);
  return {refresh,move:()=>{if(!panel.hidden && frame)updateEye()}};
}
