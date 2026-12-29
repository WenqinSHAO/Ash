import test from "node:test";
import assert from "node:assert/strict";
import {capturePhotos,namePhotoPlaces,photoIndex,photoContext,photoEvidence} from "../src/agent/photos.ts";
import {photoSize} from "../src/agent/photo-size.ts";
import type {ChatMessage} from "../src/store/project.ts";
import {createWorld,addObject,placeInstance} from "../src/core/model.ts";
import {equivalentLens,verticalFov,perspectiveBasis,perspectiveRayDirection} from "../src/core/camera.ts";
import {fitLens} from "../src/core/optics.ts";
import {compute} from "../src/agent/computation.ts";
import {runScript} from "../src/dsl/sandbox.ts";

const note=(text:string,referenceIds=["ref-0001"]):ChatMessage=>({text,referenceIds,id:"msg",createdAt:"now",role:"user"});

test("photo hints follow explicit names, preserve picked coordinates and omit unrelated records",()=>{
  const m=note("ref-0001 from pin 3 wide angle; ref-0003 from the kitchen door towards the window; ref-0002 is taken from pin1.",
    ["ref-0001","ref-0002","ref-0003"]);
  m.selections=[1,3].map(index=>({kind:"pin",index,label:"pin "+index,revision:7,id:"p"+index,color:"red",createdAt:"now",summary:"",
    raw:{kind:"pin",pixel:[0,0],camera:{yaw:0,elevation:0,width:400,height:300,scalePxPerM:5,centerMetres:[0,0,0]}},
    pin:{worldMetres:[index,2,.075],instanceId:"floor",objectId:"floor",localVoxel:[1,2,3]}}));
  const book=photoIndex([m,{...note("Actually standing.",["ref-0001"]),role:"assistant"},
    {...note("Taken from the other side"),planSubtaskId:"a"},note("Maybe taken elsewhere?")]);
  assert.equal(book.size,3);
  assert.equal(book.get("ref-0001")?.note?.anchor?.spot,"spot-0001");
  const pair={...m,text:"ref-0004 from pin 3. ref-0005 from pin 3.",id:"second"};
  const named=namePhotoPlaces([m],capturePhotos(pair));
  assert.deepEqual(named.map(n=>n.anchor?.spot),["spot-0004","spot-0004"]);
  assert.equal(capturePhotos(pair)[0].anchor?.spot,undefined);
  const old=[m,{...pair,photoNotes:named}];
  const reuse=namePhotoPlaces(old,capturePhotos(note("Taken from spot-0004",["ref-0006"])));
  assert.equal(reuse[0].anchor?.spot,"spot-0004");
  assert.equal(namePhotoPlaces(old,capturePhotos(note("Taken towards spot-0004")))[0].anchor,undefined);
  assert.equal(namePhotoPlaces(old,capturePhotos(m))[0].anchor?.spot,"spot-0001-2");
  const ctxSpot=photoContext(old,[],"Check spot-0004","s");
  assert.match(ctxSpot,/ref-0004/);
  assert.match(ctxSpot,/ref-0005/);
  assert.doesNotMatch(ctxSpot,/ref-0001/);
  const estimate=photoEvidence({note:reuse[0],estimate:{ref:"ref-0006",reason:"edges",uncertainty:"depth",snapshot:"s",
    index:0,runId:"r",revision:7,camera:{projection:"perspective",eyeMetres:[3.3,2.4,1.6],yaw:0,pitch:0,fov:60,width:400,height:300}}},"s");
  assert.equal(estimate?.ashEstimate?.offsetXYM,.5);
  assert.deepEqual(estimate?.observation?.anchor?.pointM,[3,2,.075]);
  assert.deepEqual(book.get("ref-0001")?.note?.anchor?.pointM,[3,2,.075]);
  assert.equal(book.get("ref-0001")?.note?.framing,"wide angle");
  assert.equal(book.get("ref-0002")?.note?.anchor?.revision,7);
  assert.equal(book.get("ref-0003")?.note?.anchor,undefined);
  assert.equal(photoContext([m],[],"move the chair","s"),"");
  const ctx=photoContext([m],[],"Use ref-0003.","s");
  assert.match(ctx,/kitchen door/);
  assert.doesNotMatch(ctx,/pin 3/);
  assert.equal(capturePhotos(note("Taken at the window",m.referenceIds)).length,0);
  assert.equal(capturePhotos(note("Show me a close-up of this")).length,0);
  assert.equal(capturePhotos(note("Was this taken from near the door?")).length,0);
  assert.equal(capturePhotos(note("Both photos were taken inside.",["ref-0001","ref-0002"])).length,2);
  assert.equal(capturePhotos({...m,text:"ref-0001 was taken towards pin 1"})[0].anchor,undefined);
  assert.equal(capturePhotos({...m,text:"ref-0001 was taken at pin 1",selections:[{...m.selections[0],view:"proposal"}]})[0].anchor,undefined);
});

test("frame reads EXIF orientation without depending on focal metadata or complete image data",()=>{
  const raw=Buffer.from("ffd8ffe1002245786966000049492a0008000000010012010300010000000600000000000000ffc0000b080360060001011100ffd9","hex");
  assert.deepEqual(photoSize(raw),[864,1536]);
  for(let n=0;n<raw.length;n++)assert.doesNotThrow(()=>photoSize(raw.subarray(0,n)));
  raw[30]=1;
  assert.deepEqual(photoSize(raw),[1536,864]);
});

test("fixed-pose lens fitting recovers framing across orientations and holds out contradictory evidence",async()=>{
  const world=createWorld({metersPerUnit:.001});
  const camera={eye:[0,0,0] as [number,number,number],yaw:33,pitch:14,fov:70};
  for(const [w,h] of [[864,1536],[1536,864],[480,360],[480,480]])for(const mm of [18,24,35,50,85]){
    const fov=verticalFov(mm,w/h);
    assert.ok(Math.abs(equivalentLens(fov,w/h)-mm)<1e-8);
    const anchors=[[120,260],[800,730],[517,392]].map(([x,y],i)=>{
      const ray=perspectiveRayDirection(perspectiveBasis(33,14),fov,w/h,x/500-1,1-y/500);
      return {at:[x,y],worldMetres:ray.map(t=>t*(i+3)),check:i===2};
    });
    const result=fitLens(world,camera,[w,h],anchors);
    assert.equal(result.focalMm,mm);
    assert.equal(result.maxCheckError,0);
    anchors[2].at[1]+=40;
    const worse=fitLens(world,camera,[w,h],anchors);
    assert.equal(worse.focalMm,mm);
    assert.equal(worse.maxCheckError,40);
    assert.throws(()=>fitLens(world,camera,[w,h],[anchors[0],anchors[0]]),/separated/);
    if(w===864 && mm===24) {
      const calc=await compute(world,{models:[],params:{camera,anchors},code:"return scene.fitLens(params.camera,[864,1536],params.anchors);"});
      assert.deepEqual(calc.value,JSON.parse(JSON.stringify(worse)));
      assert.equal(calc.dependencies.all,true);
    }
  }
});

test("a point can project perfectly while obstructed",()=>{
  const w=createWorld({metersPerUnit:.001});
  addObject(w,runScript('const s=stack({w:1,d:1,h:1});s.set(0,0,0,"#abcdef");return s;',{name:"wall",density:2}));
  placeInstance(w,{id:"wall#1",objectId:"wall",at:[-250,-1500,-250]});
  const result=fitLens(w,{eye:[0,0,0],yaw:0},[100,100],[
    {at:[250,500],worldMetres:[-1,-2,0]},{at:[750,500],worldMetres:[1,-2,0]},
    {at:[500,500],worldMetres:[0,-2,0],check:true}
  ]);
  assert.equal(result.maxCheckError,0);
  assert.equal(result.verticalFov,90);
  assert.deepEqual(result.points[2].first,{id:"wall#1",beforePointM:1});
});

test("player-pinned cameras are only recalled for a referenced photo, ahead of Ash guesses",()=>{
  const saved=()=>[{id:"view",name:"Door",mode:"fly" as const,photoLocation:true,referenceId:"ref-0003",revision:9,
    camera:{projection:"perspective" as const,eyeMetres:[3,5,1.6] as [number,number,number],yaw:75,pitch:-1,fov:65,width:400,height:300}}];
  assert.equal(photoContext([],[],"Add a lamp","s",[],()=>{throw Error("unrelated")}),"");
  assert.equal(photoContext([],["ref-0002"],"","s",[],saved),"");
  assert.match(photoContext([],["ref-0003"],"","s",[],saved),/"pinnedCamera".*"yaw":75/);
});

test("WebP framing reads extended, lossy and lossless sizes without a decoder",()=>{
  for (const kind of ["VP8X","VP8 ","VP8L"]) {
    const b=Buffer.alloc(30);
    b.write("RIFF"); b.write("WEBP"+kind,8);
    if (kind==="VP8X") {
      b.writeUIntLE(1199,24,3); b.writeUIntLE(967,27,3);
    } else if (kind==="VP8 ") {
      b.writeUIntBE(0x9d012a,23,3); b.writeUInt16LE(1200,26); b.writeUInt16LE(968,28);
    } else {
      b[20]=47; b.writeUInt32LE(1199+(967<<14),21);
    }
    assert.deepEqual(photoSize(b),[1200,968]);
    for(let n=0;n<b.length;n++)assert.doesNotThrow(()=>photoSize(b.subarray(0,n)));
  }
});
