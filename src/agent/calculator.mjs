// Disposable child process. The VM only receives JSON and a fixed query
// interface. The scene and its voxel buffers stay in the parent process.
import { readSync, writeSync } from "node:fs";
import vm from "node:vm";

function receive() {
  const fragments = [];
  const buf = Buffer.alloc(65536);
  // Only one query can be outstanding, so no read-ahead is necessary.
  for (;;) {
    const n = readSync(0,buf,0,buf.length,null);
    if (!n) throw Error("Input closed");
    fragments.push(Buffer.from(buf.subarray(0,n)));
    if (buf[n-1]===10) return Buffer.concat(fragments).toString("utf8");
  }
}
function send(text) {
  const bytes = Buffer.from(text+"\n");
  for (let i=0;i<bytes.length;) i+=writeSync(1,bytes,i,bytes.length-i);
}
function bridge(request) {
  if (typeof request!=="string" || request.length>32000) return '{"error":"Query too large"}';
  send('{"query":'+request+'}');
  return receive();
}

try {
  const {code,input,library,queryLimit} = JSON.parse(receive());
  const context = vm.createContext(Object.create(null),{
    codeGeneration:{strings:false,wasm:false},microtaskMode:"afterEvaluate"
  });
  // Compile each body independently. No host functions, file names or
  // mutable outer scopes are interpolated into the supplied source.
  const compile = source=>vm.compileFunction('"use strict"; return (function(){\n'+source+'\n})();',
    ["scene","params","placements","rows"],{parsingContext:context});
  const body = compile(code);
  const helpers = library.map(item=>compile(item.code));
  const setup = vm.compileFunction(`
    "use strict";
    globalThis.Date = undefined;
    globalThis.WebAssembly = undefined;
    globalThis.SharedArrayBuffer = undefined;
    Math.random = () => { throw Error("Use deterministic arithmetic"); };
    const {params,placements,rows} = JSON.parse(data);
    const parse = JSON.parse, stringify = JSON.stringify;
    const finite = (key,v)=>{
      if (typeof v==="number" && !Number.isFinite(v)) throw Error("Non-finite number");
      if (v===undefined) throw Error(key==="" ? "Missing return value. End the function with return <JSON>." :
        "Undefined field "+key+". Use null for missing data. Check hit before reading probe fields. Instances have id,objectId,yaw,min,max,center. Models have id,dimensions,density.");
      if (typeof v==="function" || typeof v==="symbol" || v instanceof Promise) throw Error("Return synchronous JSON values.");
      return v;
    };
    const scene = Object.create(null);
    scene.remaining = () => remaining;
    for(const name of ["instances","models","groups","parts","measure","probe","profile","fitLens","slice","sample","contacts","result","mark","map"]) {
      scene[name] = (...args)=>{
        const request = stringify([name,...args],finite);
        remaining--;
        const answer = parse(query(request));
        if (answer.error) throw Error(answer.error);
        return answer.value;
      };
    }
    const functions = new Map(JSON.parse(names).map((id,i)=>[id,helpers[i]]));
    scene.call = (id,args={})=>{
      const fn = functions.get(id);
      if (!fn) throw Error("Declare this version in uses first.");
      return fn(scene,args,[],{});
    };
    Object.freeze(scene);
    return () => stringify(body(scene,params,placements,rows),finite);
  `,["query","body","helpers","names","data","remaining"],{parsingContext:context});
  context.run = setup(bridge,body,helpers,JSON.stringify(library.map(f=>f.id)),JSON.stringify(input),queryLimit);
  const result = vm.runInContext("run()",context,{timeout:1500});
  if (typeof result!=="string" || Buffer.byteLength(result)>64000) throw Error("Return up to 64 KB of JSON.");
  send('{"value":'+result+'}');
} catch (error) {
  const message=String(error?.message ?? error).slice(0,350);
  const bare=/^(probe|profile|fitLens|slice|measure|instances|models|groups|parts|sample|contacts|result) is not defined$/.exec(message);
  send(JSON.stringify({error:bare ? "Use scene."+bare[1]+"(...). See procedures({action:'api'})." : message}));
}
