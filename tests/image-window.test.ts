import test from "node:test";
import assert from "node:assert/strict";
import {compactImages} from "../src/agent/image-window.ts";
import type {ModelMessage} from "../src/agent/deepseek.ts";

function frame(id:string,url=id,render=true):ModelMessage {
  return {role:"tool",tool_call_id:id,content:[
    {type:"text",text:JSON.stringify(render?{saved:id}:{ref:id})},
    {type:"image_url",image_url:{url}},
  ]};
}
test("a repeat at the batch boundary leaves the prefix intact and counts as inspected",()=>{
  const messages=Array.from({length:8},(_,i)=>frame(String(i)));
  const previous=new WeakSet(messages);
  const old=structuredClone(messages);
  const result=compactImages([...messages,frame("new","3")],"batched",previous);
  assert.deepEqual(messages,old);
  assert.equal(result.duplicates,1);
  assert.equal(result.rewritten,0);
  assert(result.delivered.includes("new"));
});
test("batch eviction preserves user photos, recent renders, references, IDs and paths",()=>{
  const pin:ModelMessage={...frame("pin"),role:"user"};
  const frames=Array.from({length:9},(_,i)=>frame(String(i),String(i),i<4));
  const result=compactImages([pin,...frames],"batched",new WeakSet(frames.slice(0,8)));
  assert.equal(result.images,6);
  assert.equal(result.evicted,4);
  assert.equal(result.rewritten,4);
  assert.deepEqual(result.delivered.sort(),["2","3"]);
  assert(Array.isArray(pin.content));
  assert.equal(frames[0].tool_call_id,"0");
  assert.match(String(frames[0].content),/saved.*0/);
  assert.deepEqual(frames.map(f=>Array.isArray(f.content)),[false,false,true,true,false,false,true,true,true]);
});
test("encoded size triggers early eviction and rolling continues to trim every exchange",()=>{
  const frames=[frame("a"),frame("b"),frame("c")];
  assert.equal(compactImages(frames,"batched").images,3);
  assert.equal(compactImages(structuredClone(frames),"rolling").images,2);
  assert.equal(compactImages([...frames,frame("d","x".repeat(8*1024*1024))],"batched").images,2);
});
