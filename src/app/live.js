// Keep the live card separate from the viewport and from the next chat draft.
export function liveStudio({state,fetchJson,toast,refreshState}) {
  const $=id=>document.getElementById(id);
  const dock=$("buildDock"), input=$("buildNote"), send=$("guideBuild"), stop=$("stopBuild");
  let sending=false, stopping=false, draftRun, retry, expandedRun;
  const current=()=>state.chatTab==="scene" ? state.data?.activeRun : null;

  function controls(){
    const run=current(), live=run?.live;
    const canGuide=live?.canGuide && !live.closed && !live.stopping;
    const unsent=input.value && draftRun && (!canGuide || run?.id!==draftRun);
    dock.hidden=!live && !unsent;
    $("composeRow").hidden=!!canGuide && !unsent;
    $("composerHint").hidden=$("composeRow").hidden;
    $("guideRow").hidden=!canGuide && !unsent;
    $("buildImage").hidden=!!unsent;
    $("discardNote").hidden=!unsent;
    send.hidden=!!unsent;
    send.disabled=sending || !input.value.trim() || !canGuide;
    stop.hidden=!live || live.closed;
    stop.disabled=!!live?.stopping || stopping;
    stop.textContent=stop.disabled?"Stopping…":"Stop";
    $("buildHint").textContent=unsent?"Unsent · copy this text to a follow-up or discard it."
      :live?.stopping?"Stopping safely…":live?.closed?"Saving result…"
      :canGuide?"Text only · applies before the next action":"Build in progress";
  }

  input.oninput=()=>{
    if(!input.value)draftRun=null;
    else draftRun??=current()?.id;
    controls();
  };
  input.onkeydown=e=>{
    if(!e.isComposing && e.key==="Enter" && !e.shiftKey){
      e.preventDefault();
      if(!send.hidden && !send.disabled)send.click();
    }
  };
  $("discardNote").onclick=()=>{input.value="";draftRun=retry=null;controls()};
  async function act(action){
    const runId=current()?.id;
    const guide=action==="guide", text=input.value;
    if(!runId || (guide && (draftRun!==runId || sending || !text.trim())))return;
    if(guide){
      if(retry?.text!==text || retry?.runId!==runId)retry={runId,text,id:crypto.randomUUID()};
      sending=true;
    }else stopping=true;
    controls();
    try{
      const data=await fetchJson("/api/activity/"+action,{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(guide?retry:{runId})});
      if(guide){
        if(input.value===text && draftRun===runId){input.value="";draftRun=null}
        retry=null;
      }
      if(state.data.activeRun?.id===runId)sync(data.activeRun);
    }catch(error){
      toast(error.message,true);
      await refreshState();
    }finally{
      if(guide)sending=false;
      else stopping=false;
      controls();
    }
  }
  send.onclick=()=>act("guide");
  stop.onclick=()=>act("stop");

  function notes(parent,list,ended=false){
    parent.replaceChildren();
    for(const g of list??[]){
      const line=document.createElement("div");
      line.className="build-guidance";
      const label=g.state==="delivered"?"Delivered":ended?"Delivery unconfirmed":g.state==="sent"?"Sending":"Queued";
      line.textContent="You · "+label+" — "+g.text;
      parent.append(line);
    }
  }

  function card(run){
    const el=document.createElement("div");
    el.className="activity live-build";
    el.innerHTML='<div class="activity-title"><span class="spinner"></span><strong></strong><time></time></div>'+
      '<div class="build-caption" aria-live="polite"></div><button class="build-image" type="button" hidden><img alt=""><span><span class="frame-label"></span><span class="frame-caption"></span></span></button>'+
      '<div class="build-notes"></div><details><summary></summary><ul></ul></details>';
    const details=el.querySelector("details");
    details.open=expandedRun===run.id;
    details.ontoggle=()=>{if(el.isConnected)expandedRun=details.open?run.id:null};
    const image=el.querySelector("img");
    el.querySelector(".build-image").onclick=()=>{
      if(!image.naturalWidth)return;
      // Freeze the already loaded image even if a newer preview arrives.
      const canvas=$("buildZoom").querySelector("canvas");
      canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      canvas.getContext("2d").drawImage(image,0,0);
      $("buildZoomCaption").textContent=image.alt;
      $("buildZoom").showModal();
    };
    paint(el,run);
    return el;
  }

  function paint(el,run){
    const live=run.live;
    const age=Math.max(0,Math.floor((Date.now()-Date.parse(run.startedAt))/1000));
    el.querySelector("time").textContent=Math.floor(age/60)+"m "+age%60+"s";
    el.querySelector("strong").textContent=live.stopping?"Stopping…":live.phase;
    const caption=el.querySelector(".build-caption");
    const line=live.caption ? "Ash · "+live.caption : live.lastAction;
    if(caption.textContent!==line)caption.textContent=line;
    const preview=live.preview, button=el.querySelector(".build-image");
    if(preview){
      const image=button.querySelector("img");
      const label=preview.label+(preview.stale?" · Before latest edits":"");
      button.querySelector(".frame-label").textContent=label+" · Enlarge";
      // When work moves on, keep the old frame's own explanation beside it.
      button.querySelector(".frame-caption").textContent=preview.caption && preview.caption!==live.caption ? preview.caption : "";
      image.alt=preview.caption?label+" — "+preview.caption:label;
      if(image.dataset.index!==String(preview.index)){
        button.hidden=true;
        image.dataset.index=preview.index;
        image.onload=()=>{
          const log=$("messages"), atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<60;
          button.hidden=false;
          if(atEnd)log.scrollTop=log.scrollHeight;
        };
        image.src="/api/activity/preview?runId="+encodeURIComponent(run.id)+"&index="+preview.index;
      }
    }
    const noteList=el.querySelector(".build-notes"), signature=JSON.stringify(live.guidance);
    if(noteList.dataset.key!==signature){
      notes(noteList,live.guidance);
      noteList.dataset.key=signature;
    }
    const list=el.querySelector("ul");
    if(list.childElementCount && list.childElementCount===run.activity.length)return;
    const atEnd=list.scrollHeight-list.scrollTop-list.clientHeight<30;
    for(const a of run.activity.slice(list.childElementCount)){
      const li=document.createElement("li");
      if(a.kind==="error")li.className="err";
      const b=document.createElement("b");
      b.textContent=a.label;
      li.append(b,a.detail?" — "+a.detail:"");
      list.append(li);
    }
    if(atEnd)list.scrollTop=list.scrollHeight;
    const errors=run.activity.filter(a=>a.kind==="error").length;
    el.querySelector("summary").textContent="Activity · "+run.activity.length+(errors?" · "+errors+" errors":"");
  }

  function sync(run){
    state.data.activeRun=run;
    controls();
    const log=$("messages"),el=log.querySelector(".live-build");
    if(!el)return;
    const near=log.scrollHeight-log.scrollTop-log.clientHeight<60;
    paint(el,run);
    if(near)log.scrollTop=log.scrollHeight;
  }
  return {card,sync,controls,notes};
}
