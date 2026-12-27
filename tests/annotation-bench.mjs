// Fixed synthetic library, independent of user projects and provider quality.
import assert from "node:assert/strict";
import { markContext } from "../src/agent/annotations.ts";
import { sceneFocus } from "../src/agent/scene-focus.ts";
import { buildToolSchemas } from "../src/agent/tools.ts";
const world={objects:{},instances:[],palette:[]};
const focus=sceneFocus(world,[]);
const bytes=s=>Buffer.byteLength(s);
const schemas=buildToolSchemas(false);
console.log("suggest_marks schema bytes when viewing images",bytes(JSON.stringify(schemas.find(t=>t.function.name==="suggest_marks"))));
const main={id:"mark-1",ref:"ref-0001",shape:"arrow",points:[[100,100],[500,550]],
  label:"Bedroom view",intent:"layout",note:"Look towards the green chair.",source:"user",peer:"mark-2"};
const second={id:"mark-2",ref:"ref-0002",shape:"whole",points:[],label:"Green chair",
  intent:"appearance",note:"Walnut legs, olive upholstery",source:"confirmed"};
const book={version:2,marks:[main,second]};
function context() {return markContext(book,world,focus,[],"Use mark-1");}
const expected=context();
assert.match(expected,/Walnut legs/);
assert.match(expected,/Bedroom view/);
for (const n of [2,100,1000,5000]) {
  while(book.marks.length<n) {
    const id=++book.version;
    book.marks.push({...second,id:"mark-"+id,ref:"ref-"+Math.ceil(id/20+2),label:"Other detail "+id});
  }
  const times=[];
  for(let i=0;i<30;i++) {
    const start=performance.now();
    const text=context();
    times.push(performance.now()-start);
    assert.equal(text,expected);
  }
  assert.equal(markContext(book,world,focus,[],"Move the chimney"),"");
  console.log({marks:n,rawBytes:bytes(JSON.stringify(book)),contextBytes:bytes(expected),
    medianRetrievalMs:+times.sort((a,b)=>a-b)[15].toFixed(2)});
}
const crowded=markContext(book,world,focus,["ref-8"],"Use mark-1");
assert(bytes(crowded)<6000 && crowded.includes("Walnut legs"));
console.log("Dense attachment, bytes",bytes(crowded));
