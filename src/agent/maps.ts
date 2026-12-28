import {textPage} from "./context.ts";
import {createHash} from "node:crypto";
import type {ProjectStore} from "../store/project.ts";
import {worldToLocalPoint,type World} from "../core/model.ts";
import {linkedBounds} from "./comparison.ts";
import type {Target} from "./annotations.ts";
import {bounds,centre,local,measureFeature,parseOverpass,point,project,register,round,
  type Feature,type Frame,type XY,type Box,type MapSheet} from "./geography.ts";

type Args=Record<string,unknown>;
export const attribution="© OpenStreetMap contributors · ODbL · https://www.openstreetmap.org/copyright";
const limit=8*1024*1024;
export type MapRecord={
  id:string;source:string;date?:string;loaded:string;origin:XY;extent?:Box;
  counts:Record<string,number>;skipped:number;frame?:Frame;revision?:number;snapshot?:string;
};
function extentOf(value:unknown):Box {
  if(!Array.isArray(value)||value.length!==4||!value.every(Number.isFinite))throw Error("Use [west,south,east,north].");
  const [x,y,a,b]=value;
  const [w,h]=local([x,y],[a,b]);
  if(x < -180 || a>180 || y < -85 || b>85 || w<1 || -h<1 || w>2000 || -h>2000)
    throw Error("Choose a neighbourhood from 1 m to 2 km per side (west,south,east,north).");
  return [x,y,a,b];
}

export function importMap(store:ProjectStore,bytes:Buffer,extent?:Box):MapRecord {
  if(bytes.length>limit)throw Error("Use an Overpass JSON file up to 8 MiB.");
  const id="map-"+createHash("sha256").update(JSON.stringify(extent??null)).update(bytes).digest("hex").slice(0,12);
  const items=store.maps();
  const cached=items.find(r=>r.id===id);
  if(cached)return cached;
  if(items.length>=16)throw Error("Project map limit reached (16 extracts).");
  let raw;
  try {raw=JSON.parse(bytes.toString())}catch {throw Error("Expected an Overpass JSON response. Try a smaller area or import a saved extract.")}
  const sheet=parseOverpass(raw,extent);
  const counts:Record<string,number>={};
  for(const f of sheet.features)counts[f.kind]=(counts[f.kind]??0)+1;
  const item:MapRecord={id,extent,counts,origin:sheet.origin,date:sheet.date,loaded:new Date().toISOString(),
    source:extent?"overpass-api.de":"Imported Overpass JSON",skipped:sheet.skipped};
  store.saveMapSheet(id,sheet);
  store.saveMaps([...items,item]);
  return item;
}

// A fixed endpoint and a bounded numeric rectangle. Never send project
// names, images, user text, or generated query code to the provider.
async function download([w,s,e,n]:Box):Promise<Buffer> {
  const query="[out:json][timeout:18][bbox:"+[s,w,n,e].join(",")+"];(way[highway];way[building];way[leisure];way[landuse];way[natural=water];rel[type=multipolygon][building];);out geom;";
  const response=await fetch("https://overpass-api.de/api/interpreter?data="+encodeURIComponent(query),{
    redirect:"error",signal:AbortSignal.timeout(25000),headers:{"User-Agent":"Ash-Studio/0.1 (local geographic audit)"}
  });
  if(!response.ok || !response.body)throw Error("Overpass HTTP "+response.status+". Try later or import an extract.");
  const parts:Buffer[]=[];
  let size=0;
  for await(const part of response.body) {
    size+=part.length;
    if(size>limit)throw Error("Response exceeds 8 MiB. Choose a smaller area.");
    parts.push(Buffer.from(part));
  }
  return Buffer.concat(parts);
}

function summary(r:MapRecord,snapshot:string) {
  const {frame,snapshot:key,...m}=r;
  return {...m,frame:frame?{rotationDeg:round(frame.angle*180/Math.PI),fitRmsM:frame.rmsM,
    errorsM:frame.errorsM,anchors:frame.anchors.length,checkCount:frame.anchors.filter(a=>a.check).length,
    earlierSnapshot:key!==snapshot}:undefined};
}
function normalized(s:string){return s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()}
function inside([x,y]:XY,ring:XY[]) {
  let yes=false;
  for(let i=1;i<ring.length;i++) {
    const [u,v]=ring[i-1],[a,b]=ring[i];
    if((v>y)!==(b>y) && x<(a-u)*(y-v)/(b-v)+u)yes=!yes;
  }
  return yes;
}

export function featureQuery(sheet:MapSheet,args:Args,frame?:Frame,scratch=false) {
  const {kind,id,block,offset=0}=args;
  if(typeof offset!=="number"||!Number.isInteger(offset)||offset<0)throw Error("Use a nonnegative offset.");
  const q=typeof args.find==="string"?normalized(args.find):"";
  const polygon=block && sheet.features.find(f=>f.id===block && f.kind==="block");
  if(block!==undefined && !polygon)throw Error("Unknown block ID.");
  const hits=sheet.features.filter(f=>(!kind||kind===f.kind)&&(!id||id===f.id)&&(!q||q.split(" ").every(word=>normalized(f.name??"").includes(word)))
    && (!polygon || inside(centre(bounds(f.paths)),(polygon as Feature).paths[0])));
  if(id && !hits.length)throw Error("Unknown feature for this query.");
  const rows:Args[]=[];
  const maxBytes=scratch?320000:7200;
  let bytes=0;
  for(const f of hits.slice(offset,offset+(scratch?200:12))) {
    const mapBounds=bounds(f.paths);
    const paths=frame?f.paths.map(path=>path.map(p=>project(p,frame))):undefined;
    const geometry=args.geometry===true;
    const row={id:f.id,name:f.name,kind:f.kind,tags:f.tags,...measureFeature(f),
      mapBounds,mapXY:centre(mapBounds),sceneBounds:paths && bounds(paths),edges:f.edges,
      ...(geometry?{paths:f.paths,holes:f.holes,scenePaths:paths,sceneHoles:frame && f.holes?.map(path=>path.map(p=>project(p,frame)))}:{})};
    const length=Buffer.byteLength(JSON.stringify(row));
    if(bytes+length>maxBytes) {
      if(!rows.length)throw Error("Geometry too long. Use summary or scene.map in scratch calculate.");
      break;
    }
    rows.push(row);bytes+=length;
  }
  return {total:hits.length,rows,nextOffset:offset+rows.length<hits.length?offset+rows.length:undefined};
}

// A detached wing can double a bounding rectangle. Sample the full XY
// silhouette (including overhangs) at cell centres on one shared metric grid.
function footprint(world:World,ids:string[],f:Feature,frame:Frame,map:Box,scene:Box) {
  const ring=[...f.paths,...(f.holes??[])].map(p=>p.map(xy=>project(xy,frame)));
  const instances=world.instances.filter(i=>ids.includes(i.id));
  const models=instances.map(i=>world.objects[i.objectId]);
  if(!world.metersPerUnit || models.reduce((n,m)=>n+m.voxels.length,0)>32000000 ||
    ring.reduce((n,p)=>n+p.length,0)>4000)return;
  const x0=Math.min(map[0],scene[0]),y0=Math.min(map[1],scene[1]);
  const w=Math.max(map[2],scene[2])-x0,h=Math.max(map[3],scene[3])-y0;
  const step=Math.max(w/256,h/256,.01);
  const width=Math.ceil(w/step),height=Math.ceil(h/step);
  const mask=new Uint8Array(width*height);
  const col=(x:number)=>Math.max(0,Math.min(width,Math.ceil((x-x0)/step-.5)));
  for(let j=0;j<height;j++) {
    const y=y0+(j+.5)*step,cuts:number[]=[];
    for(const path of ring)for(let k=1;k<path.length;k++) {
      const [a,b]=path[k-1],[u,v]=path[k];
      if((b>y)!==(v>y))cuts.push(a+(u-a)*(y-b)/(v-b));
    }
    cuts.sort((a,b)=>a-b);
    for(let i=1;i<cuts.length;i+=2)mask.fill(1,j*width+col(cuts[i-1]),j*width+col(cuts[i]));
  }
  for(const instance of instances) {
    const m=world.objects[instance.objectId],stride=m.w*m.d;
    const occupied=new Uint8Array(stride);
    for(let k=0;k<m.voxels.length;k++)if(m.voxels[k])occupied[k%stride]=1;
    const [ox,oy]=instance.origin.map(n=>n*world.metersPerUnit!);
    for(let j=0;j<height;j++)for(let i=0;i<width;i++) {
      const [x,y]=worldToLocalPoint((x0+(i+.5)*step-ox)*m.density,(y0+(j+.5)*step-oy)*m.density,m.w,m.d,instance.yaw);
      if(x>=0 && x<m.w && y>=0 && y<m.d && occupied[Math.floor(x)+Math.floor(y)*m.w])mask[j*width+i]|=2;
    }
  }
  const counts=[0,0,0,0];
  for(const m of mask)counts[m]++;
  if(!(counts[1]+counts[3]) || !(counts[2]+counts[3]))return;
  return {cellM:round(step),iou:round(counts[3]/(counts[1]+counts[2]+counts[3])),
    mapOnlyM2:round(counts[1]*step*step),sceneOnlyM2:round(counts[2]*step*step)};
}

function compare(sheet:MapSheet,frame:Frame,world:World,items:unknown) {
  if(!world.metersPerUnit)throw Error("Map comparison requires a metric scene.");
  if(!Array.isArray(items)||!items.length||items.length>12)throw Error("Supply 1–12 map-to-scene correspondences.");
  return items.map(row=>{
    const f=sheet.features.find(f=>f.id===row?.id);
    if(!f)throw Error("Unknown map feature.");
    const {groupId,instanceIds,partId}=row;
    if((groupId!==undefined) === (instanceIds!==undefined) || groupId!==undefined && typeof groupId!=="string" ||
       instanceIds!==undefined && (!Array.isArray(instanceIds)||!instanceIds.length||instanceIds.length>64||
        instanceIds.some((id:unknown)=>!world.instances.some(i=>i.id===id))) ||
       partId!==undefined && (typeof partId!=="string"||!partId||instanceIds?.length!==1))
      throw Error("Choose a group, placements, or a part on one placement.");
    const t:Target={groupId,instanceIds,partId,objectId:partId?world.instances.find(i=>i.id===instanceIds[0])?.objectId:undefined};
    const b=linkedBounds(world,t);
    if(!b)throw Error("Scene target not found.");
    const scene:Box=[b.min[0],b.min[1],b.max[0],b.max[1]];
    const map=bounds(f.paths.map(p=>p.map(xy=>project(xy,frame))));
    const [x,y]=centre(map),[u,v]=centre(scene);
    const overlap=Math.max(0,Math.min(map[2],scene[2])-Math.max(map[0],scene[0]))*
      Math.max(0,Math.min(map[3],scene[3])-Math.max(map[1],scene[1]));
    const area=(r:Box)=>(r[2]-r[0])*(r[3]-r[1]);
    return {id:f.id,name:f.name,target:t,map,scene,
      silhouette:f.kind==="building" && instanceIds && !partId ? footprint(world,instanceIds,f,frame,map,scene):undefined,
      sceneMinusMapM:[round(u-x),round(v-y)],
      centreDistanceM:round(Math.hypot(u-x,v-y)),boundsIoU:f.closed?round(overlap/(area(map)+area(scene)-overlap)):undefined};
  });
}

export function mapRuntime(store:ProjectStore,web:boolean,load=download) {
  const cache=new Map<string,MapSheet>(),previews=new Map<string,Frame>();
  const records=store.maps(),snapshot=store.snapshotId();
  let requests=0,scratchQueries=0;
  let compared:MapRecord|undefined;
  function get(id:unknown) {
    const r=records.find(r=>r.id===id);
    if(!r)throw Error("Use query_map without arguments for project maps.");
    if(!cache.has(r.id))cache.set(r.id,store.mapSheet(r.id));
    return {r,sheet:cache.get(r.id)!,frame:previews.get(r.id)??r.frame};
  }
  function scratch(id:unknown,args:unknown) {
    if(++scratchQueries>128)throw Error("Use paged map data. At most 128 scratch map queries per turn.");
    const {sheet,frame}=get(id);
    return featureQuery(sheet,(args??{}) as Args,frame,true);
  }
  function list(){return records.map(r=>summary(r,snapshot))}
  async function execute(name:string,args:Args,world:World,readOnly=false) {
    if(name==="load_map") {
      const extent=extentOf(args.bbox);
      const cached=records.find(m=>m.extent?.every((n,i)=>n===extent[i]));
      if(cached)return {cached:true,map:summary(cached,snapshot),attribution};
      if(!web || readOnly)throw Error("Network map loading disabled. Use a cached or imported map.");
      if(++requests>2)throw Error("At most two new area requests per turn. Reuse an extract.");
      const r=importMap(store,await load(extent),extent);
      records.push(r);
      return {cached:false,map:summary(r,snapshot),attribution};
    }
    if(name==="query_map" && !args.map)return {maps:list(),attribution};
    const {r,sheet,frame}=get(args.map);
    if(name==="query_map" && args.audit===true) {
      const messages=store.loadChat().messages;
      const report=messages.findLast((m,i)=>m.role==="assistant" && !m.error && m.mapPreview?.id===r.id &&
        /^\/map-audit\b/i.test(messages[i-1]?.text.trim()??""));
      if(!report?.mapPreview)throw Error("No earlier fitted audit for this map.");
      return {map:r.id,attribution,earlierSnapshot:report.mapPreview.snapshot!==snapshot,
        auditFrame:report.mapPreview.frame,report:textPage(report.text,args)};
    }
    if(name==="align_map") {
      if(!world.metersPerUnit)throw Error("Map alignment requires a metric scene.");
      let raw=args.anchors;
      if(args.reusePreview===true) {
        if(raw!==undefined)throw Error("Choose either reusePreview or new anchor points.");
        const prior=previews.get(r.id) ?? store.loadChat().messages.findLast(m=>
          m.role==="assistant" && m.mapPreview?.id===r.id && m.mapPreview.snapshot===snapshot)?.mapPreview?.frame;
        if(!prior)throw Error("No earlier fit on this scene snapshot. Supply fresh anchors.");
        raw=prior.anchors;
      }
      const anchors=Array.isArray(raw)?raw.map(a=>{
        if(a?.junction===undefined)return a;
        const junction=sheet.features.find(f=>f.id===a.junction && f.kind==="junction");
        if(!junction || a.mapXY!==undefined)throw Error("Supply a junction node ID or a mapXY point.");
        return {...a,mapXY:junction.paths[0][0]};
      }):raw;
      const fit=register(anchors);
      const item={...r,frame:fit,snapshot,revision:store.info().currentRevision};
      if(args.save===true) {
        if(readOnly || store.snapshotId()!==snapshot)throw Error("Save a frame on the current accepted scene outside read-only review.");
        if(r.frame && args.replace!==true)throw Error("Map already aligned. Preview first. Use replace:true only for an intentional replacement.");
        store.saveMaps(store.maps().map(m=>m.id===r.id?item:m));
        Object.assign(r,item);
      }
      previews.delete(r.id);previews.set(r.id,fit);
      const checks=fit.anchors.filter(a=>a.check);
      const previousCheckErrorsM=frame && checks.length ? checks.map(a=>{
        const [x,y]=project(a.mapXY,frame);
        return round(Math.hypot(x-a.sceneXY[0],y-a.sceneXY[1]));
      }):undefined;
      return {saved:args.save===true,previousCheckErrorsM,...summary(item,snapshot),note:"Rigid fit in metres. Check independent landmarks before relying on this alignment."};
    }
    const meta={map:r.id,frame:summary({...r,frame,snapshot:previews.has(r.id)?snapshot:r.snapshot},snapshot).frame,attribution};
    if(name==="query_map")return {...meta,
      ...(args.anchors===true && frame?{anchors:frame.anchors}:{}),...featureQuery(sheet,args,frame)};
    if(name!=="compare_map"||!frame)throw Error("Align this map with align_map first.");
    const rows=compare(sheet,frame,world,args.pairs);
    compared=r;
    return {...meta,note:"Scene minus projected map in metres. boundsIoU compares rectangles. silhouette samples building footprints vs full voxel projections including roofs. Streets are centre lines. Recheck identities and fit.",
      rows};
  }
  function preview(audit=false) {
    const last=[...previews].at(-1);
    // An audit can compare with an existing registration without fitting
    // again. Keep its original snapshot so it cannot appear newly verified.
    if(audit && !last && compared?.frame && compared.snapshot)
      return {id:compared.id,frame:compared.frame,snapshot:compared.snapshot};
    return last && {id:last[0],frame:last[1],snapshot};
  }
  return {execute,scratch,list,preview};
}
