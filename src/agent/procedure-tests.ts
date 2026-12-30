// Compare returned JSON on one draft, never stored outputs from older scenes.
// Only the inputs travel with a version. Execution stays in the calculator.
import type { Computed } from "./computation.ts";

type Params=Record<string,unknown>;

export function testCases(raw:unknown):Params[] {
  if(!Array.isArray(raw) || raw.length>3 || raw.some(p=>!p || typeof p!=="object" || Array.isArray(p))
      || Buffer.byteLength(JSON.stringify(raw))>2048)
    throw Error("Use up to three extra params objects, 2 KB total. The default case always runs.");
  return raw;
}

export function revisedCode(source:string,args:Params) {
  const {code,find,replace}=args;
  if(code!==undefined) {
    if(typeof code!=="string" || find!==undefined || replace!==undefined)
      throw Error("Use find and replace or supply the complete code.");
    return code;
  }
  if(typeof find!=="string" || !find || typeof replace!=="string")
    throw Error("Provide a nonempty literal find and a string replace.");
  const pos=source.indexOf(find);
  if(pos<0 || source.lastIndexOf(find)!==pos)
    throw Error("Match must occur exactly once. Use read with find to inspect the saved version.");
  return source.slice(0,pos)+replace+source.slice(pos+find.length);
}

function preview(value:unknown) {
  const json=JSON.stringify(value);
  return json===undefined ? "(missing)" : json.length>120 ? json.slice(0,120)+"…" : json;
}

// Property order is immaterial. Array order matters, especially for batch ops.
function difference(a:unknown,b:unknown,path=""): {path:string;before:string;after:string}|undefined {
  if(a===b)return;
  if(a && b && typeof a==="object" && typeof b==="object" && Array.isArray(a)===Array.isArray(b)) {
    for(const key of new Set([...Object.keys(a),...Object.keys(b)])) {
      const field=key.replaceAll("~","~0").replaceAll("/","~1");
      const diff=difference(Object.hasOwn(a,key)?Reflect.get(a,key):undefined,
        Object.hasOwn(b,key)?Reflect.get(b,key):undefined,path.length>160 ? path : path+"/"+field);
      if(diff)return diff;
    }
    return;
  }
  return {path:path.length>160 ? path.slice(0,160)+"…" : path,before:preview(a),after:preview(b)};
}

export async function compareCases(inputs:unknown[],candidate:(params:unknown)=>Promise<Computed>,
    baseline?:(params:unknown)=>Promise<Computed>) {
  const cases=[];
  let dependencies:Computed["dependencies"]|undefined;
  let changed=false;
  for(const [index,params] of inputs.entries()) {
    let next:Computed;
    try {next=await candidate(params)}
    catch(e) {throw Error("Candidate case "+index+" failed: "+(e as Error).message)}
    // Watches run with defaults. Test-only branches are not watch inputs.
    dependencies??=next.dependencies;
    const row={index,queries:next.queries};
    if(!baseline) {
      cases.push({...row,output:preview(next.value)});
      continue;
    }
    let old:Computed;
    try {old=await baseline(params)}
    catch(e) {
      changed=true;
      cases.push({...row,baselineError:String(e).slice(0,200),output:preview(next.value)});
      continue;
    }
    const firstDifference=difference(old.value,next.value);
    if(firstDifference)changed=true;
    cases.push({...row,previousQueries:old.queries,firstDifference});
  }
  return {dependencies:dependencies!,report:{changed:baseline ? changed : undefined,cases}};
}
