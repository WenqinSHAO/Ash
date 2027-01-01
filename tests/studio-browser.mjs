// Optional browser smoke test. Uses a fresh Chrome profile and a disposable project.
import assert from "node:assert/strict";
import fs from "node:fs";
import { inflateSync } from "node:zlib";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { addObject, placeInstance } from "../src/core/model.ts";
import { runScript } from "../src/dsl/sandbox.ts";
import { encodePng, makeImage } from "../src/core/png.ts";
import { startAppServer } from "../src/app/server.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ash-studio-"));
const models = ["red", "blue"];
let releaseBuild;
const building=new Promise(resolve=>{releaseBuild=resolve});
const turns = [
  [["render_view",{of:"base",view:"top",progress:"Checking the floor."}],
   ["query_scene",{progress:"The sketch leaves the doorway width unclear."}],["wait",{}]],
  [["revise_mark",{label:"Stone floor",shape:"box",points:[[220,200],[600,620]]}]],
  [
    ["render_view",{of:"base",view:"top",focus:{kind:"instances",instanceIds:["floor"]}}],
    ["present_view",{viewId:"view-1",title:"Overhead",reason:"Check the floor outline."}],
    ["render_view",{of:"base",eye:[0,1.8,2],target:[0,0,0],fov:60}],
    ["present_view",{viewId:"view-2",title:"Floor from above",reason:"See the surface."}]
  ],
  [
    ["present_alignment",{viewId:"comparison",ref:"ref-0001",mark:"mark-1",title:"Floor match",
        landmarks:[{mark:"mark-1",instanceId:"floor",note:"Look at the floor."},
          {at:[120,230],worldMetres:[.5,.4,0],note:"Check this corner."}],
        reason:"I matched the floor boundaries.",uncertainty:"The top edge is unclear.",question:"Which corner?"}],
  ],
  [],
  [["present_alignment",{viewId:"comparison",ref:"ref-0001",title:"Revised match",
    reason:"Checking the redrawn features.",landmarks:[{pair:"C"},{pair:"A",worldMetres:[.5,.4,0],next:"Check tile spacing."}]}]],
  [["plan_tasks", { goal:"Two lamps", subtasks:[
    { id:"build", title:"Build the lamps", instruction:"Place two lamps." },
    { id:"check", title:"Check spacing", instruction:"Check the distance." },
  ] }]],
  [
    ...models.map((name,i) => ["run_script", { name, code:
      `const s=stack({w:4,d:4,h:4});s.box([0,0,0],[3,3,3],"${i ? "#0000ff" : "#ff0000"}");return s;` }]),
    ["calculate",{kind:"check",saveAs:"pair-spacing",models,summary:"Flag pairs closer than 2 m",
      code:'return placements.length===2 && scene.measure("red","blue").distance<2 ? ["Lamps too close"] : [];'}],
    ["procedures",{action:"watch",id:"pair-spacing@1"}],
    ["edit_scene", { ops:models.map((objectId,i) => ({ op:"place", id:objectId, objectId, at:[i,0,0] })) }],
    ["interrupt",{}],
  ],
  [
    ["submit_proposal", { summary:"Two lights at opposite ends." }],
  ],
];
const sketchRequests = [];
const app = await startAppServer({ projectDir:path.join(tmp,"studio"), backend:"codex", port:0,
  makeClient(backend) {
    const calls = turns.shift() ?? [];
    const answer=calls[0]?.[0]==="present_alignment"?"Check mark-1. "+"A long explanation. ".repeat(32):"Done.";
    let cancel;
    return { cancel(){cancel?.()}, model:"scripted", backend:backend==="codex"?"codex-app-server":"deepseek-thin", async chat(messages) {
      const content=messages.find(m=>m.role==="user")?.content;
      if (messages.at(-1)?.role==="user" && Array.isArray(content) && content[0].text.includes("PLAYER SKETCH")) sketchRequests.push(content);
      const next = calls.shift();
      if (!next) return {content:answer,toolCalls:[],finish:"stop"};
      const [name,args] = next;
      if(name==="until_stop")return new Promise((resolve,reject)=>{cancel=()=>reject(Error("Stop"))});
      if(name==="wait") {
        await building;
        return {content:"Finished checking",toolCalls:[],finish:"stop"};
      }
      if(name==="interrupt")throw Error("Simulated interruption after placement.");
      return {content:name==="render_view"?"UPDATE: Checking the floor.":"",finish:"tool_calls",toolCalls:[{id:"t"+calls.length,type:"function",
        function:{name,arguments:JSON.stringify(args)}}]};
    }};
  },
});
app.store.saveBrief({version:1, entries:[],suggestions:[
  {id:"proposal-a",scope:"project",text:"Keep the doorway open",source:"photo"},
  {id:"proposal-b",scope:"project",text:"Test only"}
]});
const world = app.store.loadCurrentWorld();
addObject(world,runScript('const s=stack({w:80,d:80,h:1});s.box([0,0,0],[79,79,0],"#999999");return s;', {name:"floor",density:20}));
placeInstance(world,{id:"floor",objectId:"floor",at:[-1500,-1000,-50]});
world.groups=[{kind:"collection",id:"floor-set",label:"Room floor",instanceIds:["floor"]}];
app.store.addRevision(world,{reason:"floor for walking"});
app.store.addReference({bytes:encodePng(makeImage(12,9,0xffcccccc)),mime:"image/png",kind:"upload",filename:"photo.png"});
app.store.appendChatMessage({role:"user",id:"photo",createdAt:"now",text:"ref-0001 was taken from the doorway in daylight.",referenceIds:["ref-0001"]});
app.store.appendChatMessage({role:"assistant",id:"estimate",runId:"photo-run",text:"Estimated angle.",createdAt:"now",
  photoEstimates:[{ref:"ref-0001",snapshot:app.store.snapshotId(),revision:2,index:0,
    camera:{projection:"perspective",eyeMetres:[0,1.8,2],yaw:0,pitch:-45,fov:60,width:480,height:360},
    reason:"Floor edge.",uncertainty:"Lens unknown."}]});
const chrome = spawn(process.env.CHROME || "google-chrome", [
  "--headless=new", "--disable-background-networking", "--no-first-run",
  "--user-data-dir="+path.join(tmp,"profile"), "--remote-debugging-port=0", "--window-size=1280,820", app.url,
], {stdio:"ignore"});
const errors = [];
chrome.on("error", err => errors.push(err.message));
async function waitFor(fn, label) {
  const end = Date.now()+12000;
  while (Date.now() < end) {
    if (errors.length) throw Error(errors.join("\n"));
    const result = await fn();
    if (result) return result;
    await sleep(50);
  }
  throw Error("Timeout waiting for " + label);
}
let ws;
try {
  const file = path.join(tmp,"profile","DevToolsActivePort");
  await waitFor(() => fs.existsSync(file),"headless Chrome (set CHROME to the executable)");
  const port = fs.readFileSync(file,"utf8").split("\n")[0];
  const page = await waitFor(async () => (await (await fetch("http://127.0.0.1:"+port+"/json/list")).json())
    .find(p => p.type === "page" && p.url.startsWith(app.url)), "studio tab");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description || "Browser error");
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  };
  function send(method,params={}) {
    return new Promise((resolve,reject) => {
      pending.set(++id,msg => msg.error ? reject(Error(msg.error.message)) : resolve(msg.result));
      ws.send(JSON.stringify({id,method,params}));
    });
  }
  async function run(expression) {
    const r = await send("Runtime.evaluate",{expression,returnByValue:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description);
    return r.result.value;
  }
  const until = expr => waitFor(() => run(expr),expr);
  const click = q => run("document.querySelector("+JSON.stringify(q)+").click()");
  await send("Runtime.enable");
  await until("document.getElementById('projectMeta')?.innerText.includes('revision')");
  assert.equal(await run("agentBackend.value"),"codex");
  assert.match(await run("backendPill.innerText"),/Codex .*high/);
  await run("agentBackend.value='deepseek';agentBackend.dispatchEvent(new Event('change'))");
  assert.match(await run("backendPill.innerText"),/DeepSeek/);
  assert.equal(await run("briefBtn.textContent.trim()"),"Instructions · 2 to review");
  await click('[data-tab="instances"]');
  await until("!sceneGroups.hidden");
  await click("#sceneGroups summary");
  await until("groupList.innerText.includes('Room floor')");
  await click("#sceneGroups summary");
  await click('[data-preset="bottom"]');
  await until("vpStats.innerText.includes('elev -90')");
  await click("#gridGuide");
  await until("vpOverlay.getContext('2d').getImageData(0,0,vpOverlay.width,vpOverlay.height).data.some(n=>n>0)");
  await click("#gridGuide");
  await click('[data-preset="iso"]');
  await until("vpStats.innerText.includes('elev 35')");
  // Save a link during an in-flight build, then review an Ash suggestion.
  await run("chatInput.value='Check the scene';chatInput.dispatchEvent(new Event('input'));sendBtn.click()");
  await until("agentBackend.disabled && !briefBtn.disabled && !attachBtn.disabled");
  await until("!buildDock.hidden && messages.querySelector('.frame-caption')?.innerText==='Checking the floor.' && messages.querySelector('.build-image img')?.naturalWidth>0");
  assert.match(await run("messages.querySelector('.build-caption').innerText"),/doorway width unclear/);
  assert(await run("!messages.querySelector('.live-build details').open"));
  await click(".build-image");
  await until("buildZoom.open && buildZoom.querySelector('canvas').width>0");
  assert.equal(await run("buildZoomCaption.innerText"),"Accepted scene — Checking the floor.");
  await click("#buildZoom button");
  await run("buildNote.value='Protect the floor';buildNote.dispatchEvent(new Event('input'));guideBuild.click()");
  await until("messages.innerText.includes('Queued') && !buildNote.value");

  await click("#briefBtn");
  await until("briefDialog.open && !briefDuring.hidden");
  await click("#briefClose");
  await click("#lightButton");
  await until("saveSceneLight.offsetWidth && !saveSceneLight.disabled && lightHelp.innerText.includes('while Ash works')");
  await click("#saveSceneLight");
  await waitFor(()=>app.store.loadSceneLight().version===1,"lighting saved during build");
  assert(await run("agentBackend.disabled"));
  await click('[data-tab="references"]');
  assert.equal(await run("sceneGroups.hidden"),true);
  await click(".ref-item");
  await until("markEditor.open && markFrame.clientWidth>150");
  assert(await run("markAsk.disabled && !markBusy.hidden && !markLink.disabled"));
  await click("#markLink");
  await until("markPick.offsetWidth && markPick.textContent.includes('Pick')");
  await click("#markCancel");
  await click('#markTools [data-shape="box"]');
  const box=await run("markFrame.getBoundingClientRect().toJSON()");
  const drawAt=(type,x,y)=>send("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,
    x:box.x+box.width*x,y:box.y+box.height*y});
  await drawAt("mousePressed",.2,.3);
  await drawAt("mouseMoved",.6,.7);
  await drawAt("mouseReleased",.6,.7);
  await run(`markLabel.value='Floor colour'; markNote.value='Use the muted grey';
    markIntent.value='appearance'; markLabel.dispatchEvent(new Event('input',{bubbles:true})); markPick.click()`);
  await until("!markEditor.open && !markPicker.hidden && !!tabBody.querySelector('[data-instance]')");
  await click('[data-instance="floor"]');
  await until("!!markPicker.querySelector('.choice')");
  await click("#markPicker .choice");
  await until("markEditor.open && markContext.innerText.includes('floor') && !composerChips.querySelector('.sel')");
  assert.equal(await run("markNote.value"),"Use the muted grey");
  await click("#markSave");
  await until("markList.innerText.includes('Floor colour')");
  assert(await run("markFeedback.disabled && agentBackend.disabled"));
  releaseBuild();
  await until("!markFeedback.disabled && !agentBackend.disabled && markBusy.hidden");
  assert(await run("messages.innerText.includes('Delivered') && buildDock.hidden && !composeRow.hidden"));
  const mark=app.store.loadAnnotations().marks[0];
  assert.deepEqual(mark.target,{instanceIds:["floor"]});
  assert.equal(mark.intent,"appearance");
  assert(Math.abs(mark.points[1][1]-700)<3);
  await run(`markFeedback.value="Adjust the box to the stone edge";markFeedback.dispatchEvent(new Event('input',{bubbles:true}));markRevise.click()`);
  await until("!markForm.inert && markLabel.value==='Stone floor'");
  assert.equal(app.store.loadAnnotations().marks.length,1);
  await click("#markRevert");
  assert.equal(await run("markLabel.value"),"Floor colour");
  await click("#markIn");
  await click("#markFit");
  await click("#markUse");
  await until("chatInput.value.includes('mark-1') && !markEditor.open");
  assert.equal(await run("document.querySelectorAll('.chip img').length"),1);
  await run("chatInput.value=''; chatInput.blur(); document.querySelector('.chip img').parentElement.lastElementChild.click()");
  const {changeMarks}=await import("../src/agent/annotations.ts");
  changeMarks(app.store,world,{ref:"ref-0001",marks:[{shape:"point",points:[[640,430]],label:"Corner"}]},"run-test");
  await click(".ref-item");
  await until("markEditor.open && markList.children.length===2");
  await click("#markList .suggested");
  if(process.env.ASH_VIEW_TEST_SHOTS) {
    const shot=await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"marks.png"),Buffer.from(shot.data,"base64"));
  }
  await click("#markSave");
  await until("markSource.innerText==='Confirmed'");
  await click("#markClose");
  assert.equal(app.store.loadAnnotations().marks[1].source,"confirmed");
  await run("const lookup=document.querySelector('#tabBody input[type=search]');lookup.value='corner';lookup.dispatchEvent(new Event('input'))");
  await until("document.querySelector('#tabBody button')?.innerText.includes('Corner')");
  await click("#tabBody button");
  await until("!markEditor.open && !alignment.hidden && composerChips.innerText.includes('mark-2')");
  await click("#alignBrowse");
  await until("alignList.children.length===2 && !alignList.hidden");
  await click("#alignList button:nth-child(2)");
  await click("#alignAdjust");
  await until("!alignEdit.hidden && alignLabel.value==='Corner'");
  await until("alignment.querySelector('.frame').clientWidth>80 && !!alignment.querySelector('circle')");
  const control=await run("alignment.querySelector('circle').getBoundingClientRect().toJSON()");
  for(const [type,dx] of [["mousePressed",0],["mouseMoved",-20],["mouseReleased",-20]]) {
    await send("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,
      x:control.x+control.width/2+dx,y:control.y+control.height/2});
  }
  await click('[data-tab="instances"]');
  await click('[data-instance="floor"]');
  await until("!!alignTargets.querySelector('button')");
  await click("#alignTargets button");
  await run("alignNote.value='The far corner';alignSave.click()");
  await until("alignEdit.hidden && tourReason.textContent.includes('The far corner')");
  assert.equal(app.store.loadAnnotations().marks[1].note,"The far corner");
  assert(app.store.loadAnnotations().marks[1].points[0][0]<630);
  assert(!await run("composerChips.innerText.includes('R1')"));
  assert.deepEqual(app.store.loadAnnotations().marks[1].target.instanceIds,["floor"]);
  await click('[data-instance="floor"]');
  await until("!composerChips.querySelector('.sel')");
  await click('[data-tab="references"]');
  await click("#tourClose");
  await until("alignment.hidden && !markEditor.open");
  await click(".ref-item");
  await until("markEditor.open && markFrame.clientWidth>150");
  await click('#markTools [data-shape="polygon"]');
  for(const [x,y] of [[.1,.1],[.3,.4],[.65,.2]]) {
    await drawAt("mousePressed",x,y);
    await drawAt("mouseReleased",x,y);
  }
  await click("#markFinish");
  await drawAt("mousePressed",.35,.24);
  await drawAt("mouseMoved",.4,.29);
  await drawAt("mouseReleased",.4,.29);
  assert.equal(await run("Math.round(Number(markOverlay.querySelector('[data-handle]').getAttribute('cx'))/markFrame.clientWidth*100)"),15);
  await drawAt("mousePressed",.15,.15);
  await drawAt("mouseMoved",.1,.1);
  await drawAt("mouseReleased",.1,.1);
  await drawAt("mousePressed",.1,.1);
  await drawAt("mouseMoved",.2,.15);
  await drawAt("mouseReleased",.2,.15);
  await run("markLabel.value='Panel';markLabel.dispatchEvent(new Event('input',{bubbles:true}));markSave.click()");
  await until("markList.innerText.includes('Panel')");
  assert(Math.abs(app.store.loadAnnotations().marks[2].points[0][0]-200)<4);
  await click("#markList button");
  await until("!markRotation.hidden");
  await run("markAngle.value=25;markAngle.dispatchEvent(new Event('input',{bubbles:true})); markDecision.value='track'; markSave.click()");
  await until("markKind.textContent.startsWith('Polygon') && markSave.disabled && !markForm.inert");
  assert.equal(app.store.loadAnnotations().marks[0].points.length,4);
  assert.equal(app.store.loadAnnotations().marks[0].decision,"track");
  await click("#markCompare");
  await until("!markInspection.hidden && markScene.naturalWidth>0 && markResults.innerText.includes('Floor colour')");
  assert.equal(await run("markMatch.hidden"),true);
  assert.equal(await run("markOverlay.querySelectorAll('g').length"),1);
  assert.equal(await run("markTraces.querySelectorAll('rect').length"),2);
  assert.equal(await run("markStage.clientHeight > markEditor.clientHeight/2"),true);
  await click("#markAudit");
  await until("!markEditor.open && chatInput.value.startsWith('/compare ref-0001 mark-1')");
  await run("chatInput.value='';chatInput.blur(); document.querySelector('.chip img').parentElement.lastElementChild.click()");
  for(const [k,[x,y]] of [[100,100],[900,100],[500,800]].entries()) {
    changeMarks(app.store,world,{action:"save",ref:"ref-0001",shape:"point",points:[[x,y]],label:"Corner "+k,
      planSize:[12,9],target:{worldMetres:[.004*x-1.5,.003*y-1,0]}});
  }
  await click(".ref-item");
  await until("markEditor.open && markList.children.length===6");
  await click("#markCompare");
  await until("!markInspection.hidden && !markMatch.hidden && markMatch.naturalWidth>0");
  assert.equal(await run("markRegistration.innerText.includes('held-out')"),true);
  await click("#markCompare");
  await click("#markList button:nth-child(2)");
  await click("#markPick");
  await until("!markPicker.hidden && vpStats.innerText.includes('accepted world')");
  await click("#selectModes button:nth-child(3)");
  const pinCentre=await run("(()=>{const b=vpCanvas.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()");
  for(const type of ["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,...pinCentre,button:"left",clickCount:1});
  await until("markPicker.innerText.includes('Use pin')");
  await click("#markPicker .choice");
  await until("markEditor.open && !markAnchorBox.hidden && markContext.textContent.includes('floor')");
  await click("#markSave");
  await until("!markForm.inert && markSave.disabled");
  assert.equal(app.store.loadAnnotations().marks[1].target.worldMetres.length,3);
  await click("#markClose");
  await click('[data-tab="instances"]');
  await run("chatInput.focus();chatInput.value='Near @ref';chatInput.dispatchEvent(new Event('input'))");
  await until("!mentions.hidden && mentions.innerText.includes('ref-0001')");
  await run("chatInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert(await run("mentions.hidden && chatInput.value==='Near @ref'"));
  await run("chatInput.focus();chatInput.value='/co';chatInput.dispatchEvent(new Event('input'))");
  await until("!mentions.hidden && mentions.innerText.includes('/compare')");
  const pickSuggestion=()=>run("chatInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await pickSuggestion();
  assert.equal(await run("chatInput.value"),"/compare ");
  await pickSuggestion();
  assert.equal(await run("chatInput.value"),"/compare ref-0001 ");
  assert(await run("mentions.hidden"));
  await run("chatInput.value='';chatInput.dispatchEvent(new Event('input'));chatInput.blur()");
  async function drawCurve(){
    await click("#selectModes button:last-child");
    const centre=await run("(()=>{const b=vpCanvas.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()");
    for(const [type,dx,dy] of [["mousePressed",-24,24],["mouseMoved",-23,0],["mouseMoved",-12,-18],["mouseReleased",12,-24]]) {
      await send("Input.dispatchMouseEvent",{type,x:centre.x+dx,y:centre.y+dy,button:"left",buttons:type==="mouseReleased"?0:1,clickCount:1});
    }
    await until("composerChips.querySelector('.sketch canvas')");
  }
  await drawCurve();
  await drawCurve();
  await click(".sketch button");
  assert(await run("composerChips.innerText.includes('1/4')"));
  const beforeTour=await run("vpStats.innerText.split(' · ').slice(2,5)");
  await run("chatInput.value='Show me the floor'; chatInput.dispatchEvent(new Event('input')); sendBtn.click()");
  await until("messages.querySelectorAll('.show-view').length===2");
  await until("messages.querySelector('.msg-sketch')?.naturalWidth>0 && !composerChips.querySelector('.sketch')");
  const trace = app.store.loadChat().messages.at(-2).sketch;
  assert.equal(trace.view,"accepted");
  assert.equal(trace.strokes.length,1);
  assert.equal(trace.strokes[0].length,4);
  assert.equal(sketchRequests[0].at(-1).image_url.url,"data:image/png;base64,"+fs.readFileSync(path.join(app.store.root,trace.path)).toString("base64"));
  assert.equal(await run("messages.querySelector('.provider').innerText"),"DeepSeek");
  await run("agentBackend.value='codex';agentBackend.dispatchEvent(new Event('change'))");
  assert.equal(await run("tour.hidden"),true);
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(2,5)"),beforeTour);
  await click(".show-view");
  await until("!tour.hidden && tourTitle.innerText==='Overhead' && vpStats.innerText.includes('90°')");
  assert.equal(await run("!!composerChips.querySelector('.sel')"),false);
  await click("#tourHighlight");
  await click("#tourNext");
  await until("vpStats.innerText.includes('fly') && tourTitle.innerText.includes('Floor')");
  await click("#tourClose");
  await until("tour.hidden && !vpStats.innerText.includes('fly') && vpStats.innerText.includes('accepted world')");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(2,5)"),beforeTour);
  assert.equal(app.store.listViews().length,0);
  await click('[data-tab="references"]');
  await click(".ref-photo summary");
  await until("document.querySelector('.ref-photo').innerText.includes('doorway') && !markEditor.open");
  await click(".photo-angle");
  await until("!alignment.hidden && vpStats.innerText.includes('fly') && tourReason.innerText.includes('Lens unknown')");
  await click("#tourClose");
  await until("tour.hidden && !vpStats.innerText.includes('fly')");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(2,5)"),beforeTour);
  // Navigate the same 4 x 4 m room by map. Zooming preserves the
  // world point under the cursor. Only settled crops need another render.
  const mapClick=async (u,v)=>{
    const point=await run("(()=>{const b=mapField.getBoundingClientRect();return {x:b.x+b.width*"+u+",y:b.y+b.height*"+v+"}})()");
    for(const type of ["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount:1});
  };
  const topFrames=()=>run("performance.getEntriesByType('resource').filter(e=>e.name.includes('render?') && e.name.includes('w=768') && e.name.includes('elevation=90')).length");
  await click("#mapToggle");
  await until("!minimap.hidden && !mapGround.hidden && !!mapPins.querySelector('[data-status=Estimated]')");
  const mapCount=await topFrames();
  assert.ok(mapCount>0);
  await click(".map-pin");
  await until("!alignment.hidden && vpStats.innerText.includes('eye (0, 1.8, 2)') && !pinCamera.hidden");
  assert(await run("minimap.hidden"),"photo comparison should initially leave the scene unobstructed");
  await click("#mapToggle");
  await click("#mapSize");
  const pinCentreOnMap=()=>run("(()=>{const b=mapPins.firstChild.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()");
  const fixed=await pinCentreOnMap();
  for(let i=0;i<4;i++)await send("Input.dispatchMouseEvent",{type:"mouseWheel",...fixed,deltaX:0,deltaY:-100});
  await until("performance.getEntriesByType('resource').some(e=>e.name.includes('w=640') && e.name.includes('elevation=90'))");
  const afterZoom=await pinCentreOnMap();
  assert.ok(Math.hypot(fixed.x-afterZoom.x,fixed.y-afterZoom.y)<4);
  const localScale=await run("mapScale.innerText");
  await click("#mapPlus");
  assert.notEqual(await run("mapScale.innerText"),localScale);
  await click("#mapMinus");
  assert.equal(await run("mapScale.innerText"),localScale);
  await click("#mapFit");
  await mapClick(.60,.50);
  await until("vpStats.innerText.includes('eye (1, 1, 2)')");
  assert.equal(await topFrames(),mapCount);
  await click('#cameraModes [data-mode="walk"]');
  await until("vpStats.innerText.includes('walk') && vpStats.innerText.includes('eye (1, 1, 1.65)')");
  await mapClick(.5,.5);
  await until("vpStats.innerText.includes('eye (0.5, 1, 1.65)')");
  if(process.env.ASH_VIEW_TEST_SHOTS) {
    const shot=await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"map.png"),Buffer.from(shot.data,"base64"));
  }
  await mapClick(.025,.5);
  await until("toast.innerText.includes('No clear floor')");
  assert(await run("vpStats.innerText.includes('eye (0.5, 1, 1.65)')"));
  await click("#mapSize");
  await click("#tourClose");
  await until("tour.hidden && !vpStats.innerText.includes('walk')");
  await click("#mapHide");
  assert(await run("minimap.hidden"));
  await click(".align-ref");
  await until("!alignment.hidden && alignment.querySelector('img').naturalWidth>0");
  await click("#newPair");
  await until("!pairReview.hidden && pairTitle.textContent==='PAIR A'");
  await run("pairConcept.value='Standalone test';pairConcept.dispatchEvent(new Event('input'))");
  await click("#newPair");
  await run("pairNote.value='Another feature';pairNote.dispatchEvent(new Event('input'))");
  await click('#pairLetters [data-letter=A]');
  await click("#pairReset");
  await until("pairTitle.textContent==='PAIR B' && pairNote.value==='Another feature'");
  await click("#pairReset");
  await until("pairReview.hidden && !alignAsk.disabled");
  await click("#alignAsk");
  await run("sendBtn.click()");
  await until("messages.querySelectorAll('.show-view').length===3");
  await until("messages.querySelectorAll('.match-card img').length===2 && [...messages.querySelectorAll('.match-card img')].every(i=>i.naturalWidth)");
  assert.equal(await run("Array.from(messages.querySelectorAll('.provider')).at(-1).innerText"),"Codex");
  assert.equal(await run("messages.querySelector('.match-report').open"),false);
  await run("Array.from(messages.querySelectorAll('.show-view')).at(-1).click()");
  await until("tourTitle.innerText==='Floor match' && tourReason.innerText.includes('Which corner?')");
  await click("#tourLinks button:nth-child(2)");
  await until("tourDetail.innerText.includes('Check this corner') && composerChips.innerText.includes('alignment B')");
  await click(".match-report summary");
  await click(".match-report .mark-link");
  await until("!markEditor.open && tourDetail.innerText.includes('Look at the floor') && composerChips.innerText.includes('alignment A')");
  await click(".match-report summary");
  await click("#tourFocus");
  await until("tourOverlay.innerText==='Plan overlay' && !tourFocus.hidden");
  await click("#tourHome");
  await click("#tourOverlay");
  await until("!viewPhoto.hidden && viewPhoto.naturalWidth");
  await click("#tourOverlay");
  await until("viewPhoto.hidden");
  await click("#alignLayout");
  await sleep(120);
  const rect=await run("alignment.querySelector('.frame').getBoundingClientRect().toJSON()");
  assert(rect.width>80 && rect.height>80);
  const gesture=(type,x,y)=>send("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,
    x:rect.x+rect.width*x,y:rect.y+rect.height*y});
  await gesture("mousePressed",.2,.3);
  await gesture("mouseReleased",.2,.3);
  await gesture("mousePressed",.35,.2);
  await gesture("mouseMoved",.65,.8);
  await gesture("mouseReleased",.65,.8);
  await until("composerChips.innerText.includes('R2')");
  await click("#tourClose");
  await until("tour.hidden && alignment.hidden && composerChips.innerText.includes('R2')");
  await run("Array.from(messages.querySelectorAll('.show-view')).at(-1).click()");
  await until("!alignment.hidden && alignment.querySelector('svg').textContent.includes('R2')");
  await click('[data-tab="instances"]');
  await click('[data-instance="floor"]');
  await until("!!composerChips.querySelector('.sel')");
  await run("chatInput.focus();chatInput.value='Check @flo';chatInput.dispatchEvent(new Event('input'))");
  await until("!mentions.hidden && mentions.innerText.includes('floor')");
  await pickSuggestion();
  assert.equal(await run("chatInput.value"),"Check floor ");
  await run("chatInput.value='R1 is the north corner of #1. Check R2.';chatInput.dispatchEvent(new Event('input'));sendBtn.click()");
  await until("!composerChips.innerText.includes('R2') && messages.innerText.includes('R1 is the north corner') && !messages.querySelector('.activity')");
  assert(await run("Array.from(messages.querySelectorAll('.user mark')).some(m=>m.textContent==='#1')"));
  const feedback=app.store.loadChat().messages.findLast(m=>m.role==="user");
  assert.equal(feedback.alignment.gestures.length,2);
  assert.equal(feedback.alignment.invitation.mark,"mark-1");
  assert.equal(feedback.alignment.invitation.landmark.letter,"A");
  assert.equal(feedback.alignment.gestures[1].shape,"box");
  assert(Math.abs(feedback.alignment.gestures[0].points[0][0]-200)<8);
  assert.deepEqual(feedback.referenceIds,["ref-0001"]);
  assert.deepEqual(feedback.selections[0].raw.instanceIds,["floor"]);
  assert.equal(app.store.loadAnnotations().marks.length,6);
  // Pair edits and new features are one independent read-only review.
  const beforeCorrections=app.store.loadAnnotations();
  const beforeSnapshot=app.store.snapshotId();
  await click("#correctPairs");
  await until("!pairReview.hidden");
  await run("pairConcept.value='North slab';pairConcept.dispatchEvent(new Event('input'))");
  await click('#pairRefTools [data-kind=box]');
  const drawPair=async(selector,x1,y1,x2=x1,y2=y1)=>{
    const r=await run("document.querySelector("+JSON.stringify(selector)+").getBoundingClientRect().toJSON()");
    for(const [type,x,y] of [['mousePressed',x1,y1],['mouseMoved',x2,y2],['mouseReleased',x2,y2]])
      await send("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,x:r.left+x*r.width,y:r.top+y*r.height});
  };
  await drawPair("#alignment .frame",.25,.25,.7,.7);
  await until("!pairSceneTools.querySelector('[data-kind=area]').disabled && vpStats.innerText.includes('90°')");
  await click('#pairSceneTools [data-kind=area]');
  await drawPair("#vpCanvas",.4,.4,.6,.6);
  await until("pairHint.innerText.includes('Reset scene')");
  await click('#pairLetters [data-letter=B]');
  await run("pairVerdict.value='wrong';pairVerdict.dispatchEvent(new Event('change'))");
  await click('#newPair');
  await run("pairConcept.value='Tile joint';pairConcept.dispatchEvent(new Event('input'))");
  await click('#pairRefTools [data-kind=line]');
  await drawPair("#alignment .frame",.4,.48,.6,.48);
  await click('#pairSceneTools [data-kind=line]');
  await drawPair("#vpCanvas",.41,.5);
  await until("pairHint.innerText.includes('1/2')");
  await drawPair("#vpCanvas",.59,.5);
  await until("pairHint.innerText.includes('Reset scene')");
  await click('#pairLetters [data-letter=A]');
  await until("pairConcept.value==='North slab' && pairCount.innerText==='3 in batch'");
  assert.equal(await run("!!composerChips.querySelector('.sel')"),false);
  await click("#tourClose");
  await until("tour.hidden && composerChips.innerText.includes('A, B, C')");
  await click(".match-card");
  await until("!pairReview.hidden && pairCount.innerText==='3 in batch'");
  await click("#pairSend");
  await until("messages.innerText.includes('3 pair notes') && messages.querySelectorAll('.match-card').length===2 && !messages.querySelector('.activity')");
  const batch=app.store.loadChat().messages.findLast(m=>m.role==="user");
  assert.deepEqual(batch.alignment.corrections.map(c=>[c.letter,c.reference?.shape,c.scene?.kind,c.newPair]),
    [["A","box","area",undefined],["B",undefined,undefined,undefined],["C","line","line",true]]);
  assert.deepEqual(batch.referenceIds,["ref-0001"]);
  assert.deepEqual(app.store.loadAnnotations(),beforeCorrections);
  assert.equal(app.store.snapshotId(),beforeSnapshot);
  await run("Array.from(messages.querySelectorAll('.match-card')).at(-1).click()");
  await until("tourTitle.innerText==='Revised match' && tourLinks.innerText.includes('Tile joint')");
  assert.deepEqual(await run("Array.from(tourLinks.children,b=>b.dataset.letter)"),["A","B","C"]);
  assert(await run("tourDetail.innerText.includes('Check tile spacing') && tourDetail.innerText.includes('Your scene area')"));
  await click("#compareAlternative");
  await until("compareAlternative.innerText.includes('Hide')");
  await click('#tourLinks [data-letter=B]');
  assert(await run("tourDetail.innerText.includes('unresolved') && tourFocus.hidden"));
  await click('#tourLinks [data-letter=C]');
  assert(await run("tourDetail.innerText.includes('Your scene line') && !tourFocus.hidden"));
  await click("#alignAsk");
  assert(await run("chatInput.value.includes('Reassess my corrections')"));
  await run("chatInput.value='';chatInput.blur();chatInput.dispatchEvent(new Event('input'))");
  await click("#tourClose");
  await until("tour.hidden && alignment.hidden");
  await until("briefBtn.innerText.includes('2 to review')");
  await click(".brief-review");
  await click("#briefList [data-suggestion=proposal-b] button:last-child");
  await until("briefBtn.innerText.includes('1 to review')");
  await click("#briefList [data-suggestion=proposal-a] button.primary");
  await until("!briefList.querySelector('[data-suggestion]') && briefList.innerText.includes('Keep the doorway open')");
  await click("#briefUndo");
  await until("!briefList.querySelector('article')");
  await click("#briefClose");
  await click("#briefBtn");
  await run("briefText.value='Use warm light'; briefSave.click()");
  await until("briefList.innerText.includes('Use warm light')");
  await click("#briefList button");
  await run("briefText.value='Use neutral light'; briefSave.click()");
  await until("briefList.innerText.includes('Use neutral light')");
  await click("#briefUndo");
  await until("briefList.innerText.includes('Use warm light') && briefUndo.disabled");
  await click("#briefClose");
  await run("chatInput.value='Plan two lamps'; chatInput.dispatchEvent(new Event('input')); sendBtn.click()");
  await until("planActions.querySelector('button.primary:enabled') !== null");
  await click("#editPlanStep");
  await until("stepEditor.open && stepChoice.options.length===2");
  await run("stepChoice.value='1'; stepChoice.dispatchEvent(new Event('change'));stepText.value='Measure the gap';stepCheck.value='Report metres';saveStep.click()");
  await until("!stepEditor.open && plansPanel.textContent.includes('Report metres')");
  assert.equal(app.store.listPlans()[0].subtasks[1].instruction,"Measure the gap");
  await click("#plansPanel summary");
  assert.ok(await run("!plansPanel.querySelector('button') && messages.clientHeight > 120 && plansPanel.getBoundingClientRect().bottom <= messages.getBoundingClientRect().top"));
  await click("#planActions .primary");
  await until("planActions.querySelector('button.primary:enabled')?.textContent.includes('Resume step')");
  assert(await run("planActions.innerText.includes('Start fresh') && planActions.innerText.includes('4 edits')"));
  assert.equal(app.store.listProposals().length,0);
  assert.equal(app.store.loadCurrentWorld().instances.length,1);
  await click("#planActions .primary");
  await until("vpStats.innerText.includes('proposal preview') && reviewScope.options.length === 3");
  await until("messages.textContent.includes('Lamps too close') && messages.textContent.includes('1 needs attention')");

  // Pick the two colored objects in the actual preview and verify separate labels.
  const points = await run(`(() => {
    const ctx = vpOverlay.getContext("2d"), draw = ctx.fillText.bind(ctx);
    window.tags = [];
    ctx.fillText = (t,...args) => { tags.push(t); draw(t,...args); };
    const w=vpCanvas.width,h=vpCanvas.height,r=vpCanvas.getBoundingClientRect();
    const pixels=vpCanvas.getContext("2d").getImageData(0,0,w,h).data;
    return [0,2].map(channel => {
      let x=0,y=0,n=0;
      for(let i=0;i<w*h;i++) if(pixels[i*4+channel]>100 && pixels[i*4+1]<30) { x+=i%w; y+=Math.floor(i/w); n++; }
      return {x:r.x+x/n*r.width/w,y:r.y+y/n*r.height/h};
    });
  })()`);
  for (const point of points) {
    for (const type of ["mousePressed","mouseReleased"]) {
      await send("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount:1});
    }
  }
  await until("tags.includes('#1 red') && tags.includes('#1 blue')");
  assert.equal(await run("composerChips.querySelectorAll('.sel').length"),1);
  await click(".item-link[data-review]");
  await until("reviewScope.value && !composerChips.querySelector('.sel') && reviewActions.querySelector('.accept').innerText==='Accept'");
  await until("performance.getEntriesByType('resource').some(e=>e.name.includes('render?') && e.name.includes('reviewId='))");
  await click("#reviewDiff");
  await until("vpStats.innerText.includes('pixel diff')");
  const pose = await run("vpStats.innerText.split(' · ').slice(2,5)");
  await click("#reviewBefore");
  await until("vpStats.innerText.includes('accepted world')");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(2,5)"),pose);
  await click("#reviewAfter");
  await until("vpStats.innerText.includes('proposal preview')");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(2,5)"),pose);
  // Preserve a scoped preview across camera modes. Record a bookmark from
  // a settled frame and check that its overlay never gets baked into a PNG.
  const camera = mode => click('#cameraModes [data-mode="'+mode+'"]');
  await camera("walk");
  await until("vpStats.innerText.includes('proposal preview · walk') && !reviewPanel.hidden");
  assert.equal(await run("gridGuide.textContent"),"Horizon");
  await click("#reviewFocus");
  await until("vpStats.innerText.includes('pitch -')");
  await click('[data-tab="views"]');
  await click('#lensPresets [data-mm="35"]');
  await until("Number(viewLens.value)===35 && vpCanvas.width===480 && Number(viewFov.value)<50");
  await run("viewAspect.value='9:16';viewAspect.dispatchEvent(new Event('change'))");
  await until("vpCanvas.width===270 && vpCanvas.height===480 && Number(viewLens.value)===35 && +viewFov.value>50");
  assert.ok(await run("Math.abs(vpCanvas.clientWidth/vpCanvas.clientHeight-9/16)<.01"));
  await run("viewAspect.value='4:3';viewAspect.dispatchEvent(new Event('change'))");
  await run("viewRef.selectedIndex=1; viewRef.dispatchEvent(new Event('change')); viewFov.value=61; viewFov.dispatchEvent(new Event('input'))");
  await until("vpCanvas.width===480 && performance.getEntriesByType('resource').some(e=>e.name.includes('fov=61') && e.name.includes('w=480')) && !viewPhoto.hidden && viewPhoto.naturalWidth");
  await click("#lightButton");
  await click("#daylight");
  assert.ok(await run("roomTools.hidden"));
  await until("vpStats.innerText.endsWith(' · lit')");
  await run("clock.value='17.75'; clock.dispatchEvent(new Event('input')); cloudCover.value=62; cloudCover.dispatchEvent(new Event('input'))");
  await until("clockValue.textContent==='17:45' && cloudValue.textContent==='62%' && !cloudControl.hidden && vpCanvas.width===480 && performance.getEntriesByType('resource').some(e=>e.name.includes('w=480') && e.name.includes('17.75') && e.name.includes('0.62'))");
  assert.ok(await run("placementTools.hidden"));
  // Pick at the centre of the lamp from the aligned perspective camera.
  const point = await run("(() => {const r=vpCanvas.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
  for (const type of ["mousePressed","mouseReleased"]) {
    await send("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount:1});
  }
  await until("composerChips.querySelector('.sel') && /red|blue/.test(composerChips.querySelector('.sel').innerText)");
  await click("#useLamp");
  await until("vpStats.innerText.includes('lit + lamp')");
  await click("#lampSwitch");
  await until("vpStats.innerText.endsWith(' · lit')");
  await click("#lampSwitch");
  await click("#smoothEdges");
  await until("vpStats.innerText.endsWith('lit + lamp · smooth')");
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    const shot = await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"light.png"),Buffer.from(shot.data,"base64"));
  }
  await click('[data-tab="views"]');
  await run("viewName.value='Lamp corner';saveView.click()");
  await until("savedViews.querySelector('.open-view')");
  const saved = app.store.listViews()[0];
  assert.ok(models.includes(saved.lighting.lamp.instanceId));
  assert.equal(saved.lighting.shadows,true);
  assert.equal(saved.lighting.environment.hour,17.75);
  assert.equal(saved.lighting.environment.clouds,.62);
  assert.equal(saved.lighting.environment.visible,true);
  assert.equal(saved.quality,"edges");
  assert.equal(saved.mode,"walk");
  assert.equal(saved.camera.fov,61);
  assert.equal(saved.referenceId,"ref-0001");
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    for (const [width,height] of [[1440,900],[1024,690],[890,640]]) {
      await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
      await sleep(120);
      const shot = await send("Page.captureScreenshot",{format:"png"});
      fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"camera-"+width+".png"),Buffer.from(shot.data,"base64"));
    }
    await send("Emulation.clearDeviceMetricsOverride",{});
  }
  await drawCurve();
  await run("chatInput.value='Can you check this lamp?'; chatInput.dispatchEvent(new Event('input')); sendBtn.click()");
  await until("messages.innerText.includes('Can you check this lamp?') && reviewActions.querySelector('.accept:enabled')");
  const comment = app.store.getRun(app.store.loadChat().messages.at(-1).runId);
  assert.deepEqual(comment.request.viewport,saved.camera);
  assert.equal(comment.request.sketch.view,"proposal");
  assert.ok(comment.request.sketch.sceneKey.endsWith("|"+await run("reviewScope.value")));
  assert.equal(sketchRequests.length,2);
  assert.equal(comment.request.selections[0].view,"proposal");
  assert.ok(comment.request.reviewChangeIds.includes(await run("reviewScope.value")));
  assert.deepEqual(comment.request.referenceIds,[],"overlay photos are not sent without attachment");
  const walkPose = await run("vpStats.innerText.split(' · ').slice(3,6)");
  await click("#reviewDiff");
  await until("vpStats.innerText.includes('pixel diff · walk') && viewPhoto.hidden && !diffLegend.hidden");
  await send("Input.dispatchKeyEvent",{type:"keyDown",code:"KeyB",key:"b"});
  await until("vpStats.innerText.includes('accepted world · walk')");
  await send("Input.dispatchKeyEvent",{type:"keyUp",code:"KeyB",key:"b"});
  await until("vpStats.innerText.includes('pixel diff · walk')");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(3,6)"),walkPose);
  assert.ok(!await run("vpStats.innerText.includes(' · lit') || vpStats.innerText.includes('smooth')"));
  const renderCount = () => run("performance.getEntriesByType('resource').filter(e=>e.name.includes('/api/render?')).length");
  const count = await renderCount();
  await click("#reviewBefore");
  await until("vpStats.innerText.includes('accepted world · walk')");
  await click("#reviewDiff");
  await until("vpStats.innerText.includes('pixel diff · walk')");
  assert.equal(await renderCount(),count,"repeat comparisons use settled frames");
  await camera("fly");
  await until("vpStats.innerText.includes('pixel diff · fly')");
  await click("#reviewAfter");
  await until("vpStats.innerText.includes('proposal preview · fly')");
  const itemId = await run("reviewScope.value");
  await click("#reviewNext");
  await until("reviewScope.value !== "+JSON.stringify(itemId)+" && vpStats.innerText.includes('proposal preview · fly')");
  await click("#reviewPrev");
  await until("reviewScope.value === "+JSON.stringify(itemId));
  await click("#lightButton");
  await click("#unlit");
  await click("#smoothEdges");
  await until("!vpStats.innerText.includes(' · lit') && !vpStats.innerText.includes('smooth')");
  await click('[data-tab="views"]');
  await camera("orbit");
  await until("vpStats.innerText.includes('800×600')");
  await run("viewName.value='Overview'; saveView.click()");
  await until("savedViews.querySelectorAll('.open-view').length===2");
  await click("#hidePhoto");
  await click(".open-view");
  await until("vpStats.innerText.includes('proposal preview · walk') && !viewPhoto.hidden");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(3,6)"),walkPose);
  assert.equal(await run("reviewScope.value"),itemId);
  await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:tmp});
  assert.ok(await run("vpStats.innerText.includes('lit + lamp · smooth')"));
  await click("#lightButton");
  await click("#smoothPng");
  await click('[data-tab="views"]');
  await click("#capturePng");
  const download = await waitFor(() => fs.readdirSync(tmp).find(f=>f.endsWith(".png")),"camera PNG download");
  const png = fs.readFileSync(path.join(tmp,download));
  assert.equal(png.readUInt32BE(16),1024);
  assert.equal(png.readUInt32BE(20),768);
  assert.equal(png.toString("ascii",37,41),"iTXt");
  const shot = JSON.parse(png.toString("utf8",49,41+png.readUInt32BE(33)));
  assert.deepEqual(shot.eyeMetres,saved.camera.eyeMetres);
  assert.equal(shot.fov,61);
  assert.ok(Math.abs(shot.focalMm-Math.hypot(36,24)*.3/Math.tan(61*Math.PI/360))<.001);
  assert.deepEqual(shot.lighting,saved.lighting);
  assert.equal(shot.quality,"full");
  assert.equal(shot.view,"proposal");
  assert.ok(shot.sceneKey.endsWith("|"+itemId));
  function hasClearPixel(bytes) {
    // Ash emits a single IDAT chunk with no row filters.
    const start = 45+bytes.readUInt32BE(33);
    assert.equal(bytes.toString("ascii",start+4,start+8),"IDAT");
    const raw = inflateSync(bytes.subarray(start+8,start+8+bytes.readUInt32BE(start)));
    for (let y=0;y<768;y++) for (let x=0;x<1024;x++) {
      if (!raw[y*4097+x*4+4]) return true;
    }
    return false;
  }
  assert.equal(hasClearPixel(png),false);
  fs.renameSync(path.join(tmp,download),path.join(tmp,"first-shot.bin"));
  await click("#lightButton");
  await click("#transparentPng");
  await click('[data-tab="views"]');
  await click("#capturePng");
  const second = await waitFor(()=>fs.readdirSync(tmp).find(f=>f.endsWith(".png")),"transparent PNG");
  const clearPng = fs.readFileSync(path.join(tmp,second));
  const clearShot = JSON.parse(clearPng.toString("utf8",49,41+clearPng.readUInt32BE(33)));
  assert.equal(clearShot.lighting.environment.visible,false);
  assert.equal(clearShot.lighting.environment.hour,17.75);
  assert.equal(hasClearPixel(clearPng),true);
  assert.equal(app.store.listViews()[0].lighting.environment.visible,true);
  fs.renameSync(path.join(tmp,second),path.join(tmp,"second-shot.bin"));
  // Illustrated keeps the same camera and single-sample strokes, even when
  // the previous look used smoothing and the export removes the backdrop.
  await click("#lightButton");
  await click("#illustrated");
  await until("vpStats.innerText.includes('illustrated + lamp') && !vpStats.innerText.includes('smooth')");
  assert.ok(await run("smoothEdges.disabled && smoothPng.disabled && !inkHelp.hidden"));
  await click('[data-tab="views"]');
  await run("viewAspect.value='9:16';viewAspect.dispatchEvent(new Event('change'));viewLens.value=32;viewLens.dispatchEvent(new Event('change'))");
  await until("vpCanvas.width===270 && vpCanvas.height===480 && Number(viewLens.value)===32");
  await run("viewName.value='Portrait'; saveView.click()");
  await until("savedViews.querySelectorAll('.open-view').length===3");
  const portrait=app.store.listViews()[2];
  assert.deepEqual(portrait.camera.eyeMetres,saved.camera.eyeMetres);
  assert.equal(portrait.lighting.illustrated,true);
  assert.equal(portrait.camera.farMetres,1600);
  assert.equal(portrait.quality,undefined);
  await click(".open-view");
  await until("vpCanvas.width===480 && vpCanvas.height===360");
  await click("#savedViews > div:nth-child(3) .open-view");
  await until("vpCanvas.width===270 && vpCanvas.height===480 && Number(viewLens.value)===32");
  await click("#capturePng");
  const portraitName=await waitFor(()=>fs.readdirSync(tmp).find(f=>f.endsWith(".png")),"portrait PNG");
  const portraitPng=fs.readFileSync(path.join(tmp,portraitName));
  assert.equal(portraitPng.readUInt32BE(16),576);
  assert.equal(portraitPng.readUInt32BE(20),1024);
  const portraitMeta=JSON.parse(portraitPng.toString("utf8",49,41+portraitPng.readUInt32BE(33)));
  assert.ok(Math.abs(portraitMeta.focalMm-32)<.001);
  assert.deepEqual(portraitMeta.eyeMetres,saved.camera.eyeMetres);
  assert.equal(portraitMeta.farMetres,1600);
  assert.equal(portraitMeta.lighting.illustrated,true);
  assert.equal(portraitMeta.transparent,true);
  assert.equal(portraitMeta.quality,undefined);
  await click("#reviewDiff");
  await until("vpStats.innerText.includes('pixel diff') && !vpStats.innerText.includes('illustrated')");
  await click("#reviewAfter");
  await until("vpStats.innerText.includes('illustrated + lamp') && vpCanvas.width===270");
  await click(".open-view");
  await until("vpCanvas.width===480 && vpCanvas.height===360");

  await click("#reviewActions .accept");
  await until("reviewScope.options.length===2 && reviewScope.value && reviewActions.querySelector('.reject:enabled') !== null");
  assert.equal(app.store.loadCurrentWorld().instances.length,2);
  await until("vpStats.innerText.includes('walk') && reviewScope.value !== "+JSON.stringify(itemId));
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(3,6)"),walkPose);
  await click("#reviewActions .reject");
  await until("reviewPanel.hidden && planActions.innerText.includes('Run step 2')");
  turns.push([["refine_step",{reason:"Two independent checks",subtasks:[
    {title:"Measure",instruction:"Measure horizontal spacing."},
    {title:"Verify",instruction:"Check from the saved view."}
  ]}]]);
  await run("Array.from(planActions.querySelectorAll('button')).find(b=>b.textContent==='Split step').click()");
  await until("planActions.innerText.includes('Run step 2a')");
  assert.equal(await run("plansPanel.querySelectorAll('.plan-step.child').length"),2);
  assert.ok(await run("!planActions.innerText.includes('Split step')"));
  turns.push([["finish_step",{status:"blocked",summary:"Need a photo of the span."}]]);
  await click("#planActions .primary");
  await until("planActions.innerText.includes('Retry step 2a') && planActions.innerText.includes('Need a photo')");
  assert.ok(await run("!planActions.innerText.includes('Skip step')"));
  const spanReport=[["finish_step",{status:"done",summary:"Spacing verified."}]];
  turns.push([...spanReport]);
  await click("#planActions .primary");
  await until("planActions.innerText.includes('Run step 2b')");
  await click("#reopenPlanStep");
  await until("stepEditor.open && stepText.readOnly && stepChoice.options.length===1");
  await click("#saveStep");
  await until("!stepEditor.open && planActions.innerText.includes('Run step 2a')");
  turns.push([...spanReport]);
  await click("#planActions .primary");
  await until("planActions.innerText.includes('Run step 2b')");
  assert.equal(app.store.loadCurrentWorld().instances.length,2);
  await until("vpStats.innerText.includes('accepted world · walk')");
  await click("#savedViews > div:nth-child(2) .open-view");
  await until("vpStats.innerText.includes('800×600')");
  // Reopen the project in a fresh document. Removing the supporting floor
  // should preserve the saved eye and fall back to free flight.
  const changed = app.store.loadCurrentWorld();
  changed.instances = changed.instances.filter(i=>i.id!=="floor");
  app.store.addRevision(changed,{reason:"remove floor fixture"});
  await send("Page.reload",{ignoreCache:true});
  await sleep(350);
  await until("document.getElementById('projectMeta')?.innerText.includes('revision 4/4')");
  await click('[data-tab="views"]');
  await click(".open-view");
  await until("vpStats.innerText.includes('accepted world · fly')");
  assert.deepEqual(await run("vpStats.innerText.split(' · ').slice(3,6)"),walkPose);
  // Long lists, automatic fixture discovery and a render request too large
  // for a GET URL. Run against disposable fixtures, never a user's scene.
  const town = app.store.loadCurrentWorld();
  const post = runScript('const s=stack({w:2,d:2,h:4});s.box([0,0,0],[1,1,3],"#fef4bd");return s;', {name:"street-lamp",density:20});
  post.parts = [{id:"bulb",kind:"bulb",source:"script",boxes:[[0,0,2,1,1,3]]}];
  addObject(town,post);
  app.store.upsertPartsForObject(post,post.parts);
  for (let i=0;i<128;i++) placeInstance(town,{id:"post-"+i,objectId:post.id,at:[i*500,0,0]});
  app.store.addRevision(town,{reason:"fixture discovery"});
  await send("Page.reload",{ignoreCache:true});
  await sleep(350);
  await until("document.getElementById('fixtureFilter')?.textContent.includes('128')");
  const last = '[data-instance="post-127"]';
  await click(last);
  await until("tabBody.scrollTop>0 && tabBody.querySelector('[data-instance=post-127] details').open");
  assert.ok(await run("tabBody.querySelector('[data-instance=post-127] summary').getBoundingClientRect().bottom<=tabBody.getBoundingClientRect().bottom"));
  await click("#clearSelections");
  await click("#fixtureFilter");
  assert.equal(await run("tabBody.querySelectorAll('[data-instance]').length"),128);
  await click("#fixturesOn");
  await until("vpStats.innerText.includes('128 lights')");
  await click(last+" .fixture-switch");
  await until("vpStats.innerText.includes('127 lights')");
  await click("#fixturesOff");
  await until("fixtureCount.innerText.startsWith('0 / 128')");
  await click("#fixturesOn");
  await until("vpStats.innerText.includes('128 lights')");
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    const shot = await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"fixtures.png"),Buffer.from(shot.data,"base64"));
  }
  await click("#lightButton");
  await click("#illustrated");
  await until("vpStats.innerText.includes('illustrated + 128 lights')");
  await click("#saveSceneLight");
  await waitFor(()=>app.store.loadSceneLight().version===2,"scene lighting saved");
  assert.equal(app.store.loadSceneLight().lighting.lamps.length,128);
  await send("Page.reload",{ignoreCache:true});
  await sleep(350);
  await until("document.getElementById('vpStats')?.innerText.includes('illustrated + 128 lights')");
  // Stats reserve one line even when coordinates grow or the light count changes.
  for (const width of [1440,1024,890]) {
    await send("Emulation.setDeviceMetricsOverride",{width,height:720,deviceScaleFactor:1,mobile:false});
    assert.ok(await run(`(() => {
      const original=vpStats.textContent;
      const rect=()=>JSON.stringify(vpCanvas.getBoundingClientRect());
      const a=rect();vpStats.textContent="x";const b=rect();
      vpStats.textContent=original.repeat(4);const c=rect();vpStats.textContent=original;
      return a===b && b===c;
    })()`));
  }
  await send("Emulation.clearDeviceMetricsOverride",{});
  turns.push([
    ["scene_lighting",{action:"list",includeUnmatched:true}],
    ["scene_lighting",{action:"classify",rules:[{objectId:"street-lamp",parts:["bulb"]}]}],
    ["scene_lighting",{action:"adjust",objectId:"street-lamp",on:false,sky:.4}],
  ]);
  await click("#askFixtures");
  await until("chatInput.value.includes('light sources')");
  await click("#sendBtn");
  await until("document.querySelector('.light-preview')");
  await click(".light-preview");
  await until("fixtureCount.innerText.startsWith('0 / 128') && vpStats.innerText.endsWith(' · illustrated')");
  assert.equal(app.store.loadSceneLight().version,2);
  await click(".light-preview");
  await until("vpStats.innerText.includes('128 lights')");
  turns.push([
    ["scene_lighting",{action:"adjust",bounce:.7,ceilings:false,environment:{hour:22,clouds:.2,stars:.85}}],
    ["render_view",{camera:"user",appearance:"environment",size:[160,120]}],
  ]);
  await run("chatInput.value='Preview a starry night'; chatInput.dispatchEvent(new Event('input')); sendBtn.click()");
  await until("document.querySelectorAll('.light-preview').length===2");
  await run("document.querySelectorAll('.light-preview')[1].click()");
  await until("!lightTools.hidden && clockValue.textContent==='22:00' && showSky.checked && cloudValue.textContent==='20%' && bounceValue.textContent==='70%' && !ceilings.checked");
  assert.equal(app.store.loadSceneLight().lighting.environment.hour,12);
  await run("document.querySelectorAll('.light-preview')[1].click()");
  await until("!lightTools.hidden && clockValue.textContent==='12:00' && bounceValue.textContent==='100%' && ceilings.checked && vpStats.innerText.includes('128 lights')");
  // Direct edits only in the accepted scene. Cancel preserves geometry.
  const current = app.store.info().currentRevision;
  await click('[data-tab="instances"]');
  await click(last);
  await until("!placementTools.hidden && placementLabel.textContent==='post-127'");
  await click("#placementActions [data-action=delete]");
  await run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  assert.ok(await run("placementDraft.hidden"));
  await click("#placementActions [data-action=copy]");
  assert.ok(await run("placementApply.disabled"));
  await run("deltaY.value='50'; deltaY.dispatchEvent(new Event('input'))");
  assert.equal(app.store.info().currentRevision,current);
  await click("#placementApply");
  await until("!placementTools.hidden && placementLabel.textContent.startsWith('street-lamp#copy')");
  const copy = await run("placementLabel.textContent");
  const find = id=>app.store.loadCurrentWorld().instances.find(i=>i.id===id);
  assert.deepEqual(find(copy).origin,[63500,500,0]);
  assert.deepEqual(find("post-127").origin,[63500,0,0]);
  await click("#frameSelection");
  await until("vpCanvas.width===800 && vpStats.innerText.includes('800×600')");
  await until("vpCanvas.getAttribute('aria-busy')==='false'");
  await click("#placementActions [data-action=move]");
  const centre = await run("(()=>{const r=vpCanvas.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  async function dragOffset(dx,dy,modifiers=0,start=centre) {
    await send("Input.dispatchMouseEvent",{type:"mousePressed",...start,button:"left",buttons:1,clickCount:1,modifiers});
    for (const type of ["mouseMoved","mouseReleased"]) {
      await send("Input.dispatchMouseEvent",{type,x:start.x+dx,y:start.y+dy,button:"left",buttons:type==="mouseMoved"?1:0,clickCount:1,modifiers});
    }
  }
  const offsets = ()=>run("[deltaX.valueAsNumber,deltaY.valueAsNumber,deltaZ.valueAsNumber]");
  const poseText = "vpStats.innerText.split(' · ')[2]";
  const originalPose = await run(poseText);
  await dragOffset(55,0);
  const moved = await offsets();
  assert.ok(moved[0]!==0 || moved[1]!==0);
  assert.equal(moved[2],0);
  assert.equal(await run(poseText),originalPose);
  await until("placementFeedback.textContent.includes('On ground')");
  const movedCentre = {x:centre.x+55,y:centre.y};
  await dragOffset(0,-5,8,movedCentre);
  await until("placementFeedback.textContent.includes('Snapped') && !placementApply.disabled");
  assert.deepEqual(await offsets(),moved);
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    const shot = await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"contact.png"),Buffer.from(shot.data,"base64"));
  }
  await click("#placementSnap");
  await until("placementFeedback.textContent.includes('Unsupported')");
  assert.ok((await offsets())[2]>0);
  await click("#placementSnap");
  await until("placementFeedback.textContent.includes('Snapped')");
  assert.deepEqual(await offsets(),moved);
  await dragOffset(0,-25,8,movedCentre);
  const lifted = await offsets();
  assert.ok(lifted[2]>0);
  assert.deepEqual(lifted.slice(0,2),moved.slice(0,2));
  // Orbit from the original box after moving clear of it. Dragging back
  // across the destination must keep the original gesture captured.
  await dragOffset(85,30);
  await until("vpCanvas.width===800 && "+poseText+"!=="+JSON.stringify(originalPose));
  assert.deepEqual(await offsets(),lifted);
  assert.equal(app.store.info().currentRevision,current+1);
  const rotated = await run(poseText);
  const handle = await run("(()=>{const r=heightHandle.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  assert.ok(handle.x>0);
  await dragOffset(0,-16,0,handle);
  const raised = await offsets();
  assert.ok(raised[2]>lifted[2]);
  assert.deepEqual(raised.slice(0,2),moved.slice(0,2));
  assert.equal(await run(poseText),rotated);
  await until("placementFeedback.textContent.includes('Unsupported')");
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    const shot = await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"placement.png"),Buffer.from(shot.data,"base64"));
  }
  // Perspective navigation must preserve the edit. F looks at the moved
  // preview, even if the original placement is outside the visible frame.
  await camera("fly");
  await until("vpStats.innerText.includes('accepted world · fly') && vpCanvas.width===480");
  assert.deepEqual(await offsets(),raised);
  const flyYaw = "vpStats.innerText.split(' · ')[4]";
  const prevYaw = await run(flyYaw);
  const outside = await run("(()=>{const r=vpCanvas.getBoundingClientRect();return {x:r.x+32,y:r.y+38}})()");
  await dragOffset(42,0,0,outside);
  await until("vpCanvas.width===480 && "+flyYaw+"!=="+JSON.stringify(prevYaw));
  assert.deepEqual(await offsets(),raised);
  await click("#frameSelection");
  await until("!heightHandle.hidden && vpCanvas.width===480 && vpCanvas.getAttribute('aria-busy')==='false'");
  const flyCentre = await run("(()=>{const r=vpCanvas.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",...flyCentre});
  assert.ok(await run("vpCanvas.classList.contains('placing')"));
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    const shot = await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"fly-placement.png"),Buffer.from(shot.data,"base64"));
  }
  await dragOffset(12,0,0,flyCentre);
  const shifted = await offsets();
  assert.notDeepEqual(shifted.slice(0,2),raised.slice(0,2));
  assert.equal(shifted[2],raised[2]);
  await camera("orbit");
  await until("vpCanvas.width===800 && vpStats.innerText.includes('800×600')");
  assert.deepEqual(await offsets(),shifted);
  assert.equal(app.store.info().currentRevision,current+1);
  await run("deltaX.value='0';deltaY.value='-49';deltaZ.value='0';deltaY.dispatchEvent(new Event('input'))");
  await until("placementFeedback.textContent.includes('Collision') && placementFeedback.textContent.includes('post-127')");
  assert.equal(await run("placementApply.textContent"),"Move");
  if (process.env.ASH_VIEW_TEST_SHOTS) {
    const shot = await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"collision.png"),Buffer.from(shot.data,"base64"));
  }
  await run("deltaZ.value='1';deltaY.value='-50';deltaZ.dispatchEvent(new Event('input'));deltaZ.value='0';deltaZ.dispatchEvent(new Event('input'))");
  await until("placementFeedback.textContent.includes('Duplicate')");
  await click("#placementApply");
  await until("placementHint.classList.contains('warn') && !placementApply.disabled");
  assert.equal(app.store.info().currentRevision,current+1);
  await run("deltaY.value='10';deltaY.dispatchEvent(new Event('input'))");
  assert.ok(await run("!placementHint.classList.contains('warn')"));
  await click("#placementApply");
  await until("!placementTools.hidden && placementDraft.hidden && placementLabel.textContent==="+JSON.stringify(copy));
  assert.deepEqual(find(copy).origin,[63500,600,0]);
  await click("#placementActions [data-action=delete]");
  await click("#placementApply");
  await until("placementTools.hidden");
  assert.equal(find(copy),undefined);
  assert.equal(app.store.info().currentRevision,current+3);
  assert.ok(find("post-127"));
  await click("#undoBtn");
  await waitFor(()=>find(copy),"undo direct deletion");
  await until("!redoBtn.disabled");
  await click("#redoBtn");
  await waitFor(()=>!find(copy),"redo direct deletion");
  await until("redoBtn.disabled && !undoBtn.disabled");
  await click('[data-tab="history"]');
  await click(".history-row > summary");
  await until("document.querySelector('.history-row[open] p')?.offsetWidth");
  await click("#procedures > summary");
  await click('[data-tab="history"]'); // Rebuild while the lazy request is in flight.
  await until("document.querySelector('#procedures pre')?.textContent.includes('scene.measure')");
  await click("#procedures details summary");
  await click("#procedures button");
  await until("!document.querySelector('#procedures button')");
  assert.equal(app.store.procedures()[0].watched,false);
  // Import one synthetic OSM building, pick it, and inspect a temporary
  // alignment. No geocoder, provider, or hidden scene mutation is involved.
  const snapshot=app.store.snapshotId();
  await click('[data-tab="references"]');
  const geoFile=path.join(tmp,"map.json");
  fs.writeFileSync(geoFile,JSON.stringify({elements:[{type:"way",id:9,tags:{name:"Court",building:"yes"},
    geometry:[[0,0],[.0001,0],[.0001,.0001],[0,.0001],[0,0]].map(([lon,lat])=>({lon,lat}))}]}));
  const mapInput=await send("Runtime.evaluate",{expression:'document.querySelector("#tabBody input[type=file]")'});
  await send("DOM.setFileInputFiles",{objectId:mapInput.result.objectId,files:[geoFile]});
  await until("!!tabBody.querySelector('.map-view')");
  await click(".map-view");
  await until("!!tabBody.querySelector('canvas')");
  const centreMap=await run("(()=>{const b=tabBody.querySelector('canvas').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()");
  for(const type of ["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,...centreMap,button:"left",clickCount:1});
  await until("tabBody.innerText.includes('Court · way/9')");
  await run("Array.from(tabBody.querySelectorAll('button')).find(b=>b.textContent==='Add to chat').click()");
  assert.match(await run("chatInput.value"),/way\/9 mapXY/);
  await run("chatInput.value='';chatInput.blur();chatInput.dispatchEvent(new Event('input'))");
  const mapId=app.store.maps()[0].id;
  turns.push([["align_map",{map:mapId,anchors:[{mapXY:[0,0],sceneXY:[0,0]},{mapXY:[30,0],sceneXY:[30,0]}]}]]);
  await click(".map-audit");
  await until("chatInput.value.startsWith('/map-audit ') && !sendBtn.disabled");
  await click("#sendBtn");
  await until("messages.innerText.includes('Show map fit')");
  await run("Array.from(messages.querySelectorAll('button')).find(b=>b.textContent.includes('Show map fit')).click()");
  await until("!hideMap.hidden && vpStats.innerText.includes('90°')");
  await click("#hideMap button");
  assert(await run("hideMap.hidden"));
  await click('[data-preset="iso"]');
  await until("vpStats.innerText.includes('elev 35')");
  await run("Array.from(tabBody.querySelectorAll('button')).find(b=>b.textContent==='Overlay').click()");
  await until("!hideMap.hidden && vpStats.innerText.includes('elev 35')");
  assert(await run("vpOverlay.getContext('2d').getImageData(0,0,vpOverlay.width,vpOverlay.height).data.some(n=>n>0)"));
  await click("#hideMap button");
  await run("Array.from(messages.querySelectorAll('button')).find(b=>b.textContent==='Plan scene fixes').click()");
  await until("chatInput.value.includes('audit:true')");
  assert.equal(app.store.maps()[0].frame,undefined);
  assert.equal(app.store.snapshotId(),snapshot);
  // Keep the user's orbit and a visibly stale guide across acceptance.
  await run("Array.from(tabBody.querySelectorAll('button')).find(b=>b.textContent==='Overlay').click()");
  await until("!hideMap.hidden");
  turns.push([
    ["run_script",{name:"marker",code:'const s=stack({w:3,d:3,h:3});s.box([0,0,0],[2,2,2],"#ffa500");return s;'}],
    ["edit_scene",{ops:[{op:"place",id:"marker",objectId:"marker",at:[2,1,1]}]}],
    ["submit_proposal",{summary:"Add a survey marker."}]
  ]);
  await run("chatInput.value='Place a survey marker';chatInput.dispatchEvent(new Event('input'));sendBtn.click()");
  await until("vpStats.innerText.includes('proposal preview') && reviewActions.querySelector('.accept:enabled')");
  await click('[data-preset="back"]');
  await until("vpStats.innerText.includes('yaw 180°')");
  await click("#reviewActions .accept");
  await until("reviewPanel.hidden && vpStats.innerText.includes('accepted world') && vpStats.innerText.includes('yaw 180°')");
  assert(await run("hideMap.innerText.includes('Earlier fit')"));
  await click("#hideMap button");
  await click('[data-tab="references"]');
  await run("Array.from(tabBody.querySelectorAll('button')).find(b=>b.textContent==='Overlay').click()");
  await until("!hideMap.hidden && hideMap.innerText.includes('Earlier fit')");
  await camera("walk");
  await until("vpStats.innerText.includes('walk') || vpStats.innerText.includes('fly')");
  await click("#hideMap button");
  await until("!minimap.hidden && !mapGround.hidden && !!mapPins.querySelector('.map-pin')");
  await click(".map-pin");
  await until("!alignment.hidden && !pinCamera.hidden && vpStats.innerText.includes('fly')");
  await click("#mapToggle");
  await click("#pinCamera");
  await until("!!mapPins.querySelector('[data-status=Pinned]')");
  const confirmed=app.store.listViews().find(v=>v.photoLocation);
  assert.equal(confirmed.referenceId,"ref-0001");
  assert.deepEqual(confirmed.camera.eyeMetres,[0,1.8,2]);
  await click("#tourClose");
  turns.push([["until_stop",{}]]);
  await run("chatInput.value='Check this';chatInput.dispatchEvent(new Event('input'));sendBtn.click()");
  await until("!buildDock.hidden && !stopBuild.disabled && !guideRow.hidden");
  await run("buildNote.value='Unsent change';buildNote.dispatchEvent(new Event('input'))");
  await click("#stopBuild");
  await until("messages.innerText.includes('Stopped by you') && !discardNote.hidden && !composeRow.hidden");
  assert(await run("buildNote.value==='Unsent change' && chatInput.value===''"));
  await click("#discardNote");
  await until("buildDock.hidden");
  // Two independent edits, one revision. A drawing belongs to its
  // original camera even when the player changes angles before sending.
  const baseline=app.store.snapshotId();
  turns.push([
    ["edit_scene",{ops:["first","second"].map((id,i)=>({op:"place",id,objectId:"marker",at:[i+3,0,0]}))}],
    ["render_view",{of:"draft",view:"top"}],
    ["submit_proposal",{summary:"Two more markers",findings:[{target:"instance:first",finding:"The edge is uncertain.",viewId:"draft-1"}]}]
  ]);
  await run("chatInput.value='Place two markers';chatInput.dispatchEvent(new Event('input'));sendBtn.click()");
  await until("!reviewPanel.hidden && reviewScope.options.length===3 && !openReview.hidden");
  await click("#openReview");
  await until("visualReview.innerText.includes('edge is uncertain') && visualReview.querySelectorAll('canvas').length===2");
  const choose=async(label,v)=>run("(()=>{const s=visualReview.querySelector('[aria-label=\x22"+label+"\x22]');s.value='"+v+"';s.dispatchEvent(new Event('change'))})()");
  await choose("Angle","mine");
  assert.equal(await run("visualReview.querySelector('[aria-label=Angle]').value"),"mine");
  await choose("Angle","draft-1");
  await choose("Compare with","ref-0001");
  await until("visualReview.querySelectorAll('canvas.vr-draw').length===2");
  for(const i of [0,1]) {
    const [x,y]=await run("(()=>{const r=visualReview.querySelectorAll('canvas')["+i+"].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:x+28,y:y+15,button:"left",clickCount:1});
  }
  await until("visualReview.innerText.includes('Undo edit') && visualReview.innerText.includes('Undo reference')");
  await choose("Angle","Front");
  await run("const txt=visualReview.querySelector('textarea');txt.value='Move this out';txt.dispatchEvent(new Event('input'))");
  await choose("Edit","1");
  const rule=app.store.loadBrief().entries[0];
  await choose("Compare with","rule:"+rule.id);
  assert(await run("visualReview.querySelector('blockquote').textContent==="+JSON.stringify(rule.text)));
  await run("[...visualReview.querySelectorAll('button')].find(b=>b.textContent==='Keep').click()");
  await until("visualReview.querySelector('.vr-send').textContent.includes('2 comments')");
  assert.equal(await run("reviewQueue.querySelectorAll('button').length"),2);
  await click("#reviewQueue button");
  await run("[...visualReview.querySelectorAll('button')].find(b=>b.textContent==='Show marked edit').click()");
  if(process.env.ASH_VIEW_TEST_SHOTS) {
    await until("visualReview.querySelectorAll('canvas').length===2");
    const shot=await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.ASH_VIEW_TEST_SHOTS,"visual-review.png"),Buffer.from(shot.data,"base64"));
  }
  turns.push([
    ["edit_scene",{ops:[{op:"move",instanceId:"first",at:[3,1,0]}]}],
    ["render_view",{of:"draft",camera:"c1"}],
    ["submit_proposal",{summary:"First moved",outcomes:[
      {item:"c1",finding:"Moved it one metre south.",unresolved:false},
      {item:"c2",finding:"Second stayed put.",unresolved:false}]}]
  ]);
  await click(".vr-send");
  await until("visualReview.hidden && messages.querySelectorAll('.vr-outcome').length===2");
  const revision=app.store.listProposals().find(p=>p.revision)?.revision;
  assert.equal(app.store.snapshotId(),baseline);
  assert.equal(revision.outcomes[0].camera.elevation,90);
  assert.ok(revision.outcomes[0].sceneMark && revision.outcomes[0].refMark);
  assert.equal(revision.outcomes[0].checked,true);
  assert.equal(revision.outcomes[1].changed,false);
  assert.equal(revision.outcomes[1].instruction.text,rule.text);
  await click(".vr-outcome");
  await until("visualReview.innerText.includes('Previous proposal') && visualReview.querySelectorAll('canvas').length===2");
  assert.deepEqual(errors,[]);
  console.log("Studio passed · live updates, preview, guidance, Stop, concurrent link save, History, Scene groups, minimap, Fly and Walk travel, photo location confirmation, command completion, mentions, scene and scoped After sketches, lens and aspect controls, reference camera, resume private draft, OSM import, feature pick, read-only map overlay, reference geometry, scene picker, pin links, inline correction, comparison, search, reuse, citations, suggestions, move, copy, delete, drag, snap, contacts, collisions, undo, redo, brief, plan, Walk/Fly, time of day, Illustrated, opaque and transparent sky exports, lighting, lamp, fixture batch, agent lighting preview, stable stats, smoothing, bookmarks, overlay, PNG, scoped comment, multi-edit visual revision, picks, separate outlines, item comparison, accept, reject, step progression");
} finally {
  releaseBuild();
  ws?.close();
  chrome.kill();
  await app.close();
  if (chrome.exitCode === null && chrome.signalCode === null) await Promise.race([new Promise(r => chrome.once("exit",r)),sleep(1000)]);
  fs.rmSync(tmp,{force:true,recursive:true,maxRetries:3});
}
