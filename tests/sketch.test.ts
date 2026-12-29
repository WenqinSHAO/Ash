import test from "node:test";
import assert from "node:assert/strict";
import {encodePng, makeImage, readPlanPixels} from "../src/core/png.ts";
import {prepareSketch} from "../src/agent/sketch.ts";

const frame = encodePng(makeImage(21,11,0xffffffff)).toString("base64");
const camera = {width:21,height:11};
const strokes = [[[0,0],[500,500],[1000,0]]];

test("a sketch is overlaid on its original frame, with positive y down",()=>{
  const result = prepareSketch({frame,strokes},camera,"r|p|1","proposal");
  assert.deepEqual(result.strokes,strokes);
  const {width,data} = readPlanPixels(result.png);
  function rgb(x:number,y:number) {
    const i=4*(y*width+x);
    return [...data.slice(i,i+3)];
  }
  assert.deepEqual(rgb(10,5),[255,150,46]);
  assert.deepEqual(rgb(0,0),[255,150,46]);
  assert.deepEqual(rgb(20,0),[255,150,46]);
  assert.deepEqual(rgb(0,10),[255,255,255]);
});

test("reject malformed or oversized sketches and frames from another camera size",()=>{
  for(const bad of [null, [], [null], [[[1,2]]], [[[0,0],[1,1001]]], [Array(49).fill([0,0])], Array(5).fill(strokes[0])])
    assert.throws(()=>prepareSketch({frame,strokes:bad},camera,"r","accepted"),/stroke/);
  assert.throws(()=>prepareSketch({frame,strokes},{width:11,height:21},"r","accepted"),/dimensions/);
  assert.throws(()=>prepareSketch({frame:"",strokes},camera,"r","accepted"),/dimensions/);
});
