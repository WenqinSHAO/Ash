// Suggestions insert the plain names already understood by Ash. No extra
// images are attached and no command runs until the player sends the turn.
const commands = [
  ["/compare","Compare the scene with a reference"],
  ["/map-audit","Check the scene against an imported map"],
];
function selectionTerms(g,index) {
  if(g.kind==="pin" || g.kind==="area")return [g.kind+" "+index];
  return g.raw?.instanceIds || g.raw?.objectIds || [g.label || "selection "+index];
}

export function suggestions(state, before, drawing) {
  if(state.chatTab!=="scene" || !state.data)return;
  const command=!state.composerTarget && !drawing && !state.data.activeRun &&
    /^\s*(\/[\w-]*)(?:\s+([^\s]*))?$/.exec(before);
  const mention=/(?:^|\s)@([^\s@]*)$/.exec(before);
  if(!command && !mention)return;
  const {references,maps}=state.data;
  const rows=[];
  const search=(mention?.[1] ?? command[2] ?? command[1]).toLowerCase();
  const add=(value,detail="")=>{
    if((value+" "+detail).toLowerCase().includes(search))rows.push({value,detail});
  };
  if(command && command[2]===undefined) {
    for(const [name,detail] of commands) {
      if(name==="/map-audit" && !maps.length)continue;
      if(name==="/compare" && !references.length)continue;
      if(name.startsWith(search))add(name,detail);
    }
  } else if(command && command[1]==="/map-audit") {
    for(const map of maps)add(map.id,map.title);
  } else if(mention || command[1]==="/compare") {
    if(mention && !command) {
      state.selections.forEach((g,i)=>{
        for(const term of selectionTerms(g,i+1))add(term,"Selected · "+g.kind+" · "+g.label);
      });
      const spots=new Map();
      for(const r of references) {
        const spot=r.photo?.observation?.anchor?.spot;
        if(!spot)continue;
        if(!spots.has(spot))spots.set(spot,[]);
        spots.get(spot).push(r.id);
      }
      for(const [spot,ids] of spots)add(spot,"Photo location · "+ids.join(", "));
    }
    for(const r of references.slice().reverse())
      add(r.id,r.title || r.caption || r.photo?.observation?.words || r.filename);
  }
  if(!rows.length || (command && !mention && command[2] && rows.some(r=>r.value===search)))return;
  return {start:before.length-search.length-(mention?1:0),rows};
}

export function setupMentions(input,menu,state,hasDrawing) {
  let current,active;
  function close() {
    current=null;
    menu.hidden=true;
    menu.replaceChildren();
    input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-expanded","false");
  }
  function choose(i) {
    if(!current || input.value!==current.input || input.selectionStart!==current.end || input.selectionEnd!==current.end)return close();
    const value=current.rows[i].value;
    input.setRangeText(value+" ",current.start,input.selectionStart,"end");
    close();
    input.focus();
    input.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function select(index) {
    menu.children[active]?.setAttribute("aria-selected","false");
    active=(index+current.rows.length)%current.rows.length;
    const row=menu.children[active];
    row.setAttribute("aria-selected","true");
    input.setAttribute("aria-activedescendant",row.id);
    row.scrollIntoView({block:"nearest"});
  }
  function show() {
    close();
    if(input!==document.activeElement || input.selectionStart!==input.selectionEnd ||
      /^\S/.test(input.value.slice(input.selectionEnd)))return;
    current=suggestions(state,input.value.slice(0,input.selectionStart),hasDrawing());
    if(!current)return;
    current.input=input.value;
    current.end=input.selectionStart;
    // Keep a large library out of the DOM. Typing filters the full project.
    current.rows=current.rows.slice(0,30);
    current.rows.forEach(({value,detail},i)=>{
      const row=document.createElement("div");
      row.id="mention-"+i;
      row.setAttribute("role","option");
      row.title=detail;
      const name=document.createElement("b");
      name.textContent=value;
      row.append(name,"  "+detail);
      row.onpointerdown=e=>e.preventDefault();
      row.onclick=()=>choose(i);
      menu.append(row);
    });
    input.setAttribute("aria-expanded","true");
    menu.hidden=false;
    select(0);
  }
  input.addEventListener("input",show);
  input.addEventListener("blur",close);
  input.addEventListener("click",show);
  input.addEventListener("keydown",e=>{
    if(!current || e.isComposing)return;
    if(e.key==="Escape")close();
    else if(e.key==="ArrowDown" || e.key==="ArrowUp")select(active+(e.key==="ArrowDown"?1:-1));
    else if((e.key==="Enter" || e.key==="Tab") && !e.shiftKey)choose(active);
    else {
      if(["Home","End","ArrowLeft","ArrowRight"].includes(e.key))close();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  return close;
}

// Only mark selections that belong to this message. Leave links and existing
// markup intact, even when an ID is also part of a URL.
export function markMentions(text,message) {
  const tokens=new Set();
  for(const g of message.selections??[]) {
    for(const term of selectionTerms(g,g.index))tokens.add(term);
    tokens.add("#"+g.index);
  }
  const ids=[...tokens].filter(Boolean).sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"));
  const names=["/(?:compare|map-audit)","map-[a-f0-9]{12}","(?:ref|spot)-\\d+(?:-\\d+)?",...ids];
  const pattern=new RegExp("(?<![\\w#-])("+names.join("|")+")(?![\\w#-])","gi");
  const walk=document.createTreeWalker(text,NodeFilter.SHOW_TEXT),nodes=[];
  while(walk.nextNode())if(!walk.currentNode.parentElement.closest("a,button"))nodes.push(walk.currentNode);
  for(const node of nodes) {
    const pieces=node.data.split(pattern);
    if(pieces.length<2)continue;
    node.replaceWith(...pieces.map((word,i)=>{
      if(!(i%2))return word;
      const mark=document.createElement("mark");
      mark.textContent=word;
      return mark;
    }));
  }
}
