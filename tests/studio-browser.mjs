// Optional browser smoke test. Uses a fresh Chrome profile and a disposable project.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { startAppServer } from "../src/app/server.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ash-studio-"));
const models = ["red", "blue"];
const turns = [
  [["plan_tasks", { goal:"Two lamps", subtasks:[
    { id:"build", title:"Build the lamps", instruction:"Place two lamps." },
    { id:"check", title:"Check spacing", instruction:"Check the distance." },
  ] }]],
  [
    ...models.map((name,i) => ["run_script", { name, code:
      `const s=stack({w:4,d:4,h:4});s.box([0,0,0],[3,3,3],"${i ? "#0000ff" : "#ff0000"}");return s;` }]),
    ["edit_scene", { ops:models.map((objectId,i) => ({ op:"place", id:objectId, objectId, at:[i,0,0] })) }],
    ["submit_proposal", { summary:"Two lights at opposite ends." }],
  ],
];
const app = await startAppServer({ projectDir:path.join(tmp,"studio"), mock:true, port:0,
  makeClient() {
    const calls = turns.shift() ?? [];
    return { model:"scripted", backend:"scripted", async chat() {
      const next = calls.shift();
      if (!next) return {content:"Done.",toolCalls:[],finish:"stop"};
      const [name,args] = next;
      return {content:"",finish:"tool_calls",toolCalls:[{id:"t"+calls.length,type:"function",
        function:{name,arguments:JSON.stringify(args)}}]};
    }};
  },
});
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
  await click("#plansPanel summary");
  assert.ok(await run("!plansPanel.querySelector('button') && messages.clientHeight > 120 && plansPanel.getBoundingClientRect().bottom <= messages.getBoundingClientRect().top"));
  await click("#planActions .primary");
  await until("vpStats.innerText.includes('proposal preview') && reviewScope.options.length === 3");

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
  await click("#reviewActions .accept");
  await until("reviewScope.options.length===2 && reviewScope.value && reviewActions.querySelector('.reject:enabled') !== null");
  assert.equal(app.store.loadCurrentWorld().instances.length,1);
  await click("#reviewActions .reject");
  await until("reviewPanel.hidden && planActions.innerText.includes('Run step 2')");
  assert.equal(app.store.loadCurrentWorld().instances.length,1);
  assert.deepEqual(errors,[]);
  console.log("Studio passed · plan, picks, separate outlines, item comparison, accept, reject, step progression");
} finally {
  ws?.close();
  chrome.kill();
  await app.close();
  if (chrome.exitCode === null && chrome.signalCode === null) await Promise.race([new Promise(r => chrome.once("exit",r)),sleep(1000)]);
  fs.rmSync(tmp,{force:true,recursive:true,maxRetries:3});
}
