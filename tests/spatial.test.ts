import test from "node:test";
import assert from "node:assert/strict";
import { addObject, createWorld, placeInstance } from "../src/core/model.ts";
import { measure, probe, profile } from "../src/core/spatial.ts";
import { runScript } from "../src/dsl/sandbox.ts";

function scene() {
  const world = createWorld({ metersPerUnit: 0.001 });
  addObject(world, runScript(`
    const s = stack({w:3,d:2,h:1});
    s.box([0,0,0],[0,0,0],"#ff0000");
    s.box([2,1,0],[2,1,0],"#0000ff");
    return s;`, { name: "pair", density: 2 }));
  // The occupied cells in metres are x=[0.5,1) y=[0,0.5) and x=[0,0.5) y=[1,1.5).
  for (const [id, z] of [["far", -2000], ["near", 0], ["tie", 0]] as const) {
    placeInstance(world, { id, objectId: "pair", at: [0,0,z], yaw: 90 });
  }
  return world;
}

test("measure distinguishes point distance, rotated box size and axis gaps", () => {
  const world = scene();
  const single = measure(world, "near");
  assert.ok("size" in single);
  assert.deepEqual(single.size, [1,1.5,0.5]);
  assert.equal(measure(world, "near", "far").distance, 1.5);
  assert.equal(measure(world, [0,0,0], [3,0,4]).distance, 5);
  assert.equal(measure(world, "near", [4,5.5,0]).distance, 5);
  assert.deepEqual(measure(world, "near", "tie").overlap, [1,1.5,0.5]);
  assert.throws(() => measure(world, "pair"), /Unknown instance/);
  assert.throws(() => measure(createWorld(), [0,0,0]), /metric/);
});

test("probe reports first occupied surface, exact range, normalized ray and local voxel", () => {
  const world = scene();
  const hit = probe(world, [0.25,1.25,2], [0,0,-10], 1.5);
  assert.deepEqual(hit, {
    hit: true, instanceId: "near", objectId: "pair", localVoxel: [2,1,0],
    distance: 1.5, position: [0.25,1.25,0.5], normal: [0,0,1],
  });
  assert.equal(probe(world, [0.25,1.25,2], [0,0,-1], 1.49).hit, false);
  assert.equal(probe(world, [0.25,0.25,2], [0,0,-1], 10).hit, false);
  assert.equal(probe(world, [1,0.25,2], [0,0,-1], 10).hit, false);
  const angled = probe(world, [-0.5,0.25,0.25], [8,1,0], 2);
  assert.ok(angled.hit);
  assert.deepEqual(angled.localVoxel, [0,0,0]);
  assert.deepEqual(angled.normal, [-1,0,0]);
  assert.ok(Math.abs(angled.distance - Math.hypot(1,0.125)) < 1e-10);
  const inside = probe(world, [0.75,0.25,0.25], [1,0,0], 2);
  assert.ok(inside.hit);
  assert.equal(inside.distance, 0);
  assert.equal(inside.normal, null);
  assert.throws(() => probe(world, [0,0,0], [0,0,0], 1), /nonzero/);
  assert.throws(() => probe(world, [0,0,0], [1,0,0], Infinity), /maxDistance/);
});

test("profile clips runs, separates touching faces, and lists all overlapping placements",()=>{
  const w=scene();
  addObject(w,runScript('const s=stack({w:1,d:1,h:1});s.set(0,0,0,"#abcdef");return s;',
    {name:"cap",density:2.5}));
  placeInstance(w,{id:"a",objectId:"cap",at:[100,1100,632]});
  placeInstance(w,{id:"b",objectId:"cap",at:[100,1100,1032]});
  assert.deepEqual(profile(w,[.2,1.2,1.25],[.2,1.2,-.01]),{axis:"z",units:"m",runs:[
    {lo:-.01,hi:0,length:.01,ids:[]},
    {lo:0,hi:.5,length:.5,ids:["near","tie"]},
    {lo:.5,hi:.632,length:.132,ids:[]},
    {lo:.632,hi:1.032,length:.4,ids:["a"]},
    {lo:1.032,hi:1.25,length:.218,ids:["b"]}
  ]});
  assert.deepEqual(profile(w,[0,.25,0],[1,.25,0]).runs,[
    {lo:0,hi:.5,length:.5,ids:[]},{lo:.5,hi:1,length:.5,ids:["near","tie"]}
  ]);
  assert.deepEqual(profile(w,[.5,0,0],[.5,1.5,0]).runs,[
    {lo:0,hi:.5,length:.5,ids:["near","tie"]},{lo:.5,hi:1.5,length:1,ids:[]}
  ]);
  assert.deepEqual(profile(w,[.2,1.2,0],[.2,1.2,.5],["cap"]).runs,[{lo:0,hi:.5,length:.5,ids:[]}]);
  assert.throws(()=>profile(w,[1,0,1],[1,0,1]),/exactly one/);
  assert.throws(()=>profile(w,[1,0,1],[2,1,1]),/angled/);
  assert.throws(()=>profile(w,[1,0,1],[2,0,1],["near"]),/model IDs/);
});

test("profile agrees with interior probes at all yaws and rejects oversized cuts without truncation",()=>{
  const w=scene();
  const near=w.instances[1];
  for(const yaw of [0,90,180,270] as const) {
    w.instances=[{...near,id:"rotated",yaw}];
    for(const axis of [0,1,2]) for(const q of [.25,.75,1.25]) {
      const start:[number,number,number]=[q,q,.25],end:[number,number,number]=[q,q,.25];
      start[axis]=-.25;
      end[axis]=2;
      for(const run of profile(w,start,end).runs) {
        const p=start.slice() as typeof start;
        p[axis]=(run.lo+run.hi)/2;
        assert.equal(probe(w,p,[0,0,1],.001).hit,!!run.ids.length);
      }
    }
  }
  addObject(w,runScript('const s=stack({w:160,d:1,h:1});for(let i=0;i<160;i+=2)s.set(i,0,0,"#123456");return s;',
    {name:"stripes",density:10}));
  placeInstance(w,{id:"slats",objectId:"stripes",at:[0,0,0]});
  assert.throws(()=>profile(w,[0,0,0],[16,0,0]),/128 runs/);
});
