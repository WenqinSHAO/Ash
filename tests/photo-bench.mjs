// Evidence replay only. Read original message snapshots, never run archived
// model code, touch project files or submit the images to a provider.
import assert from "node:assert/strict";
import fs from "node:fs";
import {ProjectStore} from "../src/store/project.ts";
import {photoContext,photoIndex,photoEvidence} from "../src/agent/photos.ts";
import {photoSize} from "../src/agent/photo-size.ts";

const root="projects/appartment";
if(!fs.existsSync(root+"/chat.json")) {
  console.log("Skipping unavailable apartment history");
} else {
  const all=ProjectStore.readOnly(root).loadChat().messages;
  const end=all.findIndex(m=>m.role==="user" && m.text.includes("ref-0021 is taken"));
  assert.ok(end>=0,"Expected apartment kitchen request");
  const messages=all.slice(0,end+1);
  const items=photoIndex(messages);
  const id=n=>"ref-"+String(n).padStart(4,"0");
  const expected=new Map([[5,1],[6,3],[7,2],[8,"office-chair-black#1"],[9,"office-chair-black#1"],
    [10,3],[11,1],[13,3],[14,4],[15,1],[16,1],[17,2],[18,3],[21,1]]);
  let portrait=0;
  for(let n=3;n<=25;n++) {
    const item=items.get(id(n)),target=expected.get(n);
    assert.ok(item?.note,id(n));
    assert.equal(item.note.anchor?.label,typeof target==="number"?"pin "+target:target,id(n));
    const [w,h]=photoSize(fs.readFileSync(root+"/references/"+id(n)+".jpg"));
    assert.deepEqual([Math.min(w,h),Math.max(w,h)],[864,1536]);
    if(w<h)portrait++;
  }
  assert.deepEqual(photoEvidence(items.get(id(8)),"").roughGuess.eye,[7.12,3.9205,1.3]);
  assert.equal(items.get(id(13)).note.framing,"wide angle");
  const context=photoContext(messages,[21,22,23,24,25].map(id),"","-");
  assert.doesNotMatch(context,/office-chair/);
  assert.match(context,/kitchen door towards the kitchen window/);
  assert.equal(items.get("ref-0017").note.anchor.spot,"spot-0017");
  assert.match(photoContext(messages,[],"Check spot-0017","-"),/ref-0017/);
  const unrelated=photoContext(messages,[],"Add a lamp.","-");
  assert.equal(unrelated,"");
  console.log({through:messages[end].id,photos:items.size,anchors:expected.size,portrait,landscape:23-portrait,
    kitchenBytes:Buffer.byteLength(context),unrelatedBytes:Buffer.byteLength(unrelated)});
}
