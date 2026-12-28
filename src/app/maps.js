// Display geometry only. Map data never joins the voxel world or PNG export.
const colors={block:"#e6b461",water:"#68b6f0",space:"#94ce76",building:"#74f9dc",street:"#ffb874",path:"#c6b7a4"};
const element=(tag,label)=>Object.assign(document.createElement(tag),{textContent:label??""});
function button(parent,label,click) {
  const b=element("button",label);
  b.onclick=click;parent.append(b);return b;
}
function credit() {
  const a=element("a","© OpenStreetMap contributors");
  a.style.color="#84d7c7";a.href="https://www.openstreetmap.org/copyright";a.target="_blank";a.rel="noopener noreferrer";return a;
}
function trace(path,f) {
  for(const line of [...f.paths,...(f.holes??[])]) {
    path.moveTo(...line[0]);
    for(let i=1;i<line.length;i++)path.lineTo(...line[i]);
  }
}
function vector(features) {
  const paths={};
  for(const f of features) {
    trace(paths[f.kind]??=new Path2D(),f);
  }
  return (ctx,scale,overlay=false)=>{
    for(const [kind,color] of Object.entries(colors)) {
      const path=paths[kind];
      if(!path || (overlay && kind==="block"))continue;
      ctx.globalAlpha=kind==="path" ? .4 : .9;
      ctx.strokeStyle=color;
      ctx.lineWidth=(kind==="street"?2:1)/scale;
      ctx.stroke(path);
      if(!overlay && ["building","space","water"].includes(kind)){
        ctx.fillStyle=color;ctx.globalAlpha=.24;ctx.fill(path,"evenodd");
      }
    }
  };
}
export function createMaps({state,fetchJson,refreshState,toast,compose,redraw,top}) {
  const hide=document.getElementById("hideMap");
  let active,expanded,loading=0;
  function clear(){loading++;active=null;expanded=null;hide.hidden=true}
  hide.onclick=()=>{clear();redraw()};
  async function load(id) {
    const project=state.data.project.id;
    const sheet=await fetchJson("/api/maps?id="+encodeURIComponent(id)+"&project="+encodeURIComponent(project));
    if(project!==state.data.project.id)throw Error("Project changed.");
    return sheet;
  }
  function quality(fit) {
    const checks=fit.errorsM.filter((_,i)=>fit.anchors[i].check);
    return checks.length?"max check "+Math.max(...checks)+" m":"no independent check";
  }
  function refresh() {
    if(!active)return;
    const {fit,snapshot}=active;
    hide.hidden=false;hide.replaceChildren();
    hide.append((snapshot!==state.data.revision.snapshotId?"Earlier fit · recheck · ":"")+"RMS "+fit.rmsM+" m · "+quality(fit)+" · ",credit()," ");
    button(hide,"Hide map",e=>{e.stopPropagation();clear();redraw()});
    hide.querySelector("a").onclick=e=>e.stopPropagation();
  }
  function card(div,{id,frame,snapshot},audit) {
    const old=snapshot!==state.data.revision.snapshotId;
    button(div,(old?"Earlier map fit":"Show map fit")+" · "+quality(frame),()=>overlay(id,frame,snapshot));
    button(div,"Test better fit",()=>compose("/map-audit "+id+" Compare a spread-out fit to the existing one using the same independent junctions. Preview the better fit and explain the difference briefly."));
    if(audit)button(div,"Plan scene fixes",()=>compose("Plan the most important scene corrections from the latest audit of "+id+". Read it with query_map audit:true and recheck the fit first. Show where the discrepancies are. Preserve intentional simplifications. Do not change the saved fit."));
  }
  async function overlay(id,fit,snapshot,keep=false) {
    const token=++loading;
    try {
      const sheet=await load(id);
      if(loading!==token)return;
      const points=k=>fit.anchors.map(a=>a.sceneXY[k]);
      const low=k=>Math.min(...points(k)),high=k=>Math.max(...points(k));
      if(!top([0,1].map(k=>(low(k)+high(k))/2),Math.max(80,high(0)-low(0),high(1)-low(1)),keep))return;
      active={fit,snapshot,features:sheet.features,draw:vector(sheet.features)};
      refresh();redraw();
    } catch(e){toast(e.message,true)}
  }
  function draw(ctx,meta,project,basis) {
    if(!active)return;
    const {angle,shift:[x,y]}=active.fit,c=Math.cos(angle),s=Math.sin(angle);
    if(meta.projection==="perspective") {
      if(!meta.eyeMetres)return;
      // Project ground lines once per camera. Clip segments crossing the eye
      // plane before perspective division. Keep them out of the depth buffer.
      const {forward:f,right:r,up:u}=basis(meta.yaw,meta.pitch||0);
      const [ex,ey,ez]=meta.eyeMetres,near=meta.nearMetres??.03;
      const k=meta.height/(2*Math.tan((meta.fov||70)*Math.PI/360));
      const camera=([a,b])=>{
        const dx=x+c*a-s*b-ex,dy=y+s*a+c*b-ey;
        return [r,u,f].map(v=>dx*v[0]+dy*v[1]-ez*v[2]);
      };
      const clip=(a,b)=>a[2]>=near?a:a.map((v,i)=>v+(b[i]-v)*(near-a[2])/(b[2]-a[2]));
      const screen=([a,b,d])=>[meta.width/2+k*a/d,meta.height/2-k*b/d];
      if(active.meta!==meta) {
        const paths={};
        for(const feature of active.features) {
          if(!colors[feature.kind]||feature.kind==="block")continue;
          const path=paths[feature.kind]??=new Path2D();
          for(const line of [...feature.paths,...feature.holes??[]]) {
            let prev;
            for(const xy of line) {
              const next=camera(xy);
              if(prev && Math.max(prev[2],next[2])>=near) {
                path.moveTo(...screen(clip(prev,next)));path.lineTo(...screen(clip(next,prev)));
              }
              prev=next;
            }
          }
        }
        active.meta=meta;active.paths=paths;
      }
      ctx.save();ctx.globalAlpha=.72;
      for(const [kind,path] of Object.entries(active.paths)){
        ctx.strokeStyle=colors[kind];ctx.lineWidth=kind==="street"?2:1;ctx.stroke(path);
      }
      ctx.restore();return;
    }
    const [u,v]=project([x,y,0],meta),[a,b]=project([x+c,y+s,0],meta),[d,e]=project([x-s,y+c,0],meta);
    ctx.save();ctx.transform(a-u,b-v,d-u,e-v,u,v);
    active.draw(ctx,meta.scale,true);ctx.restore();
  }
  async function inspect(r,box) {
    if(box.childElementCount){box.hidden=!box.hidden;return}
    try {
      const sheet=await load(r.id),draw=vector(sheet.features);
      const canvas=element("canvas");canvas.width=canvas.height=600;
      canvas.style="width:100%;touch-action:none;cursor:crosshair;background:#151713";
      const label=element("div","Scroll to zoom · drag to pan · click a feature");
      const rank=["junction","building","street","path","water","space","block"];
      const features=sheet.features.slice().sort((a,b)=>rank.indexOf(a.kind)-rank.indexOf(b.kind));
      let selection;
      function pick(p) {
        ctx.save();ctx.resetTransform();ctx.lineWidth=12/scale;
        try {
          for(const f of features) {
            const path=new Path2D();
            trace(path,f);
            if(f.kind==="junction") {
              const [a,b]=f.paths[0][0];
              if(Math.hypot(a-p[0],b-p[1])*scale<10)return {f,path};
            } else if(f.closed?ctx.isPointInPath(path,...p,"evenodd"):ctx.isPointInStroke(path,...p))return {f,path};
          }
        } finally {ctx.restore()}
      }
      let scale=1,x=0,y=0;
      const ctx=canvas.getContext("2d");
      function fit() {
        const lengths=sheet.features.flatMap(f=>f.paths.flatMap(p=>p.map(([a,b])=>Math.max(Math.abs(a),Math.abs(b)))));
        lengths.sort((a,b)=>a-b);
        scale=275/Math.max(1,lengths[Math.floor(lengths.length*.98)]);x=y=0;paint();
      }
      function paint() {
        ctx.resetTransform();ctx.clearRect(0,0,600,600);
        ctx.translate(300,300);ctx.scale(scale,scale);ctx.translate(-x,-y);
        draw(ctx,scale);
        if(selection) {
          ctx.globalAlpha=1;ctx.strokeStyle="#fff";ctx.lineWidth=4/scale;
          if(selection.hit)ctx.stroke(selection.hit.path);
          ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(...selection.p,7/scale,0,2*Math.PI);ctx.fill();
        }
      }
      const xy=e=>{
        const b=canvas.getBoundingClientRect();
        return [x+((e.clientX-b.left)/b.width-.5)*600/scale,y+((e.clientY-b.top)/b.height-.5)*600/scale];
      };
      canvas.onwheel=e=>{
        e.preventDefault();
        const p=xy(e);
        scale=Math.max(.005,Math.min(200,scale*(e.deltaY>0 ? .8 : 1.25)));
        const q=xy(e);x+=p[0]-q[0];y+=p[1]-q[1];paint();
      };
      let start;
      canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start=[e.clientX,e.clientY,x,y]};
      canvas.onpointermove=e=>{
        if(!start)return;
        const k=600/canvas.getBoundingClientRect().width/scale;
        x=start[2]-(e.clientX-start[0])*k;y=start[3]-(e.clientY-start[1])*k;paint();
      };
      canvas.onpointercancel=()=>{start=null};
      canvas.onpointerup=e=>{
        if(!start)return;
        const moved=Math.hypot(e.clientX-start[0],e.clientY-start[1]);start=null;
        if(moved>4)return;
        const p=xy(e).map(n=>+n.toFixed(2));
        selection={p,hit:pick(p)};paint();
        const f=selection.hit?.f;
        label.textContent=(f?(f.name||f.kind)+" · "+f.id+" · ":"")+"Map ["+p+"] m ";
        button(label,"Add to chat",()=>compose(r.id+(f?" "+f.id:"")+" mapXY ["+p+"] m",true));
      };
      box.append(canvas,label);button(box,"Fit",fit);fit();
      expanded={id:r.id,box};
    } catch(e){toast(e.message,true)}
  }
  function sidebar(body) {
    const project=state.data.project.id;
    const file=element("input");file.type="file";file.accept=".json,application/json";file.hidden=true;
    file.onchange=async()=>{
      try {
        if(!file.files[0])return;
        if(file.files[0].size>8388608)throw Error("Choose a smaller extract (max 8 MiB).");
        await fetchJson("/api/maps?project="+encodeURIComponent(project),{method:"POST",body:file.files[0]});
        await refreshState();
      } catch(e){toast(e.message,true)}
    };
    body.append(file);
    button(body,"＋ OSM extract",()=>file.click()).title="Import Overpass JSON · out geom · max 8 MiB";
    for(const r of state.data.maps) {
      const row=element("div");row.className="tab-hint";
      row.style="margin:6px 0;padding:7px;border:1px solid var(--line);overflow-wrap:anywhere";
      const box=expanded?.id===r.id?expanded.box:element("div");
      row.append(element("div",r.id+" · "+(r.date||r.loaded).slice(0,10)),
        element("div",(r.counts.block||0)+" blocks · "+(r.counts.building||0)+" buildings · "+(r.counts.street||0)+" streets"),
        element("div","Lon/lat "+r.origin.map(v=>v.toFixed(4)).join(", ")));
      button(row,"View",()=>inspect(r,box)).className="map-view";
      button(row,"Audit",()=>compose("/map-audit "+r.id+" Check street blocks and building footprints against this scene. Verify the fit independently and suggest next steps.")).className="map-audit";
      const latest=state.data.chat.findLast(m=>m.mapPreview?.id===r.id)?.mapPreview;
      const candidate=latest && (latest.snapshot===state.data.revision.snapshotId || r.snapshot!==state.data.revision.snapshotId) ? latest : r;
      if(candidate?.frame) {
        const {frame,snapshot}=candidate;
        row.append(element("div",(snapshot===state.data.revision.snapshotId?"":"Earlier fit · recheck · ")+quality(frame)));
        button(row,"Overlay",()=>overlay(r.id,frame,snapshot,true));
        button(row,"Frame map",()=>overlay(r.id,frame,snapshot));
        if(r.frame && candidate!==r && JSON.stringify(r.frame)!==JSON.stringify(frame))
          button(row,"Saved fit",()=>overlay(r.id,r.frame,r.snapshot,true));
      }
      row.append(box,credit());body.append(row);
    }
  }
  return {sidebar,clear,refresh,card,draw};
}
