// One compact field reference for help and for failed calculations. Keep
// examples out of the initial schema and out of successful query results.
type Entry = {signature:string; example:string; note?:string};
const methods:Record<string,Entry>={
  instances:{
    signature:"instances(modelId?|{group:id}) → [{id,objectId,yaw,min,max,center}]",
    example:"return scene.instances(params.model).map(i=>[i.id,i.min[2]]);",
    note:"Omit the argument for all placements. min is the rotated bounds origin in metres. Use anchor:'origin' when placing by min."
  },
  models:{
    signature:"models() → [{id,dimensions:[w,d,h],density}]",
    example:"return scene.models().map(m=>[m.id,m.dimensions.map(n=>n/m.density)]);",
    note:"Local voxel dimensions, density in voxels per metre. No placement transform."
  },
  groups:{
    signature:"groups() → [{id,kind,count,bounds,…}]",
    example:"return scene.groups().map(g=>[g.id,g.count,g.bounds??null]);",
    note:"Use scene.instances({group:id}) for members. A region can be empty."
  },
  parts:{
    signature:"parts(instanceId) → [{id,kind,boxes,bounds,…}]",
    example:"return scene.parts(params.id).map(p=>[p.id,p.bounds]);",
    note:"boxes are local voxels. bounds are world metres."
  },
  measure:{
    signature:"measure(idOrXYZ,b?) → {min,max,size} or {distance,gap,overlap} with b",
    example:"return scene.measure(params.a,params.b).gap;",
    note:"Supply two placement IDs or points. gap and overlap are XYZ arrays for bounds. Use contacts for physical support."
  },
  contacts:{
    signature:"contacts(instanceId) → {supports,touches,complete} (12 max)",
    example:"return scene.instances(params.model).slice(0,12).map(i=>[i.id,scene.contacts(i.id)]);",
    note:"Support and touch lists use placement IDs or ground. Check complete before relying on an empty list."
  },
  probe:{
    signature:"probe(origin,dir,maxMetres,modelIds?) → {hit:false} or {hit:true,position,instanceId,objectId,distance,normal,localVoxel}",
    example:"const p=scene.probe([0.45,0.45,2],[0,0,-1],3); return p.hit?p.position[2]:null;",
    note:"First solid along any ray. Check hit before accessing position. Filter with an array of model IDs. Use profile to find every gap along an axis."
  },
  profile:{
    signature:"profile(from,to,modelIds?).runs → [{lo,hi,length,ids}]",
    example:"return scene.profile([0.45,0.45,0],[0.45,0.45,2]).runs.filter(r=>!r.ids.length);",
    note:"Change exactly one XYZ coordinate. Up to 128 ascending [lo,hi) intervals in metres. Empty ids means air, multiple means overlap. Use probe for angled rays."
  },
  sample:{
    signature:"sample(modelId,[x,y,z]) → hex or null",
    example:"return scene.sample(params.model,[0,0,0]);",
    note:"Integer local voxel indices. Use slice for occupancy across a plane. Sampling retains colour."
  },
  slice:{
    signature:"slice(modelId,axis,index).rows → strings of # solid and . air",
    example:"return scene.slice(params.model,'z',0).rows.map(row=>row.split('#').length-1);",
    note:"One query per local plane. Axis x, y or z and zero-based voxel index. Returns {u,v,density,rows}. Remaining axes follow xyz order. Read rows[v][u] before placement rotation."
  },
  fitLens:{
    signature:"fitLens(camera,[w,h],anchors) → {verticalFov,focalMm,points,maxCheckError,…}",
    example:"return scene.fitLens(params.camera,params.size,params.anchors);",
    note:"Fixed {eye,yaw,pitch,fov} in degrees with vertical fov. Supply 2–16 {worldMetres,at:[x,y],check?} pairs on photo 0–1000. Fit two separated points and withhold a third with check:true. Inspect occlusions. Max 24 fits."
  },
  mark:{
    signature:"mark(markId) → reference mark with points and optional link",
    example:"return scene.mark(params.markId).points;",
    note:"Scratch only. Coordinates use the reference image frame."
  },
  map:{
    signature:"map(mapId,filters).rows → [{id,kind,name?,mapBounds,mapXY,sceneBounds?,scenePaths?,…}]",
    example:"const page=scene.map(params.mapId,{kind:'building',geometry:true}); return page.rows.slice(0,5).map(f=>[f.id,f.name??null,f.scenePaths?.[0]?.[0]??null]);",
    note:"Scratch only. Filters include id,kind,find,block,offset. Use geometry:true for paths. scenePaths needs a fitted frame. Check nextOffset on the result. Bounds are [minX,minY,maxX,maxY]."
  },
  result:{
    signature:"result(resultId) → earlier value this turn",
    example:"const v=scene.result(params.resultId); return v==null?null:Object.keys(v).slice(0,12);",
    note:"Scratch only. compact:true returns a handle. Use the original value directly without a .value wrapper. Recompute after dependencies change."
  },
  call:{
    signature:"call('name@1',params) → saved helper value",
    example:"return scene.call(params.version,{x:2,y:4});",
    note:"Set params.version and uses to the same saved ID, e.g. version:'height@1' and uses:['height@1']. Only value helpers without preset models compose. Save with saveAs and summary. Invoke a version with use."
  },
  remaining:{
    signature:"remaining() → queries left of 1,024 (free)",
    example:"const out=[]; for(let i=params.start??0;i<params.points.length;i++){if(scene.remaining()<1)return {out,next:i}; out.push(scene.measure(params.points[i]));} return {out};",
    note:"Budget 1,024 queries. Check the cost of a complete row before starting it. Start coarse on grids. Return a cursor to continue later."
  }
};

export function calculationGuide(topic:unknown,geographic:boolean,inspection=false) {
  const available=(key:string)=>(geographic || key!=="map") && (!inspection || key!=="call");
  if (topic!==undefined) {
    if(typeof topic!=="string" || !Object.hasOwn(methods,topic) || !available(topic))
      throw Error("Choose a method name from procedures({action:'api'}).");
    return methods[topic];
  }
  return {
    inputs:"Use scene.method(...). Metres, Z up. params is JSON. placements lists instances for models, empty if omitted. Return finite JSON, null for missing values. Use topic:'probe' etc. for examples.",
    ...Object.fromEntries(Object.entries(methods).filter(([key])=>available(key)).map(([key,v])=>[key,v.signature]))
  };
}

export function calculationHint(message:string,queries:string[]) {
  const bare=/^(\w+) is not defined$/.exec(message)?.[1];
  if(bare && Object.hasOwn(methods,bare))return "Use scene."+bare+"(...). See procedures({action:'api',topic:'"+bare+"'}).";
  if(message==="scene.placements is not a function")return "Use placements for the models input or scene.instances() for all placements.";
  if(!/Missing return value|Undefined field|Cannot read propert|not (?:a function|iterable)|Non-finite number/.test(message))return message;
  const hints=queries.filter(k=>Object.hasOwn(methods,k)).slice(-2).map(k=>"scene."+methods[k].signature);
  return hints.length ? message+" Check return shapes: "+hints.join(". ")+".":message;
}
