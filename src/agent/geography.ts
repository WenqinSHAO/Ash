// Neighbourhood-scale coordinates. East/right and south/down, like the
// default top view. Geographic input and output always use [longitude,latitude].
export type XY=[number,number];
export type Box=[number,number,number,number];
type Args=Record<string,unknown>;
export type Feature={
  id:string; kind:"junction"|"street"|"building"|"path"|"space"|"water"|"block";
  name?:string; tags:Record<string,string>; paths:XY[][]; holes?:XY[][];
  edges?:string[]; closed:boolean;
};
export type Frame={anchors:{mapXY:XY;sceneXY:XY;check?:boolean}[];angle:number;shift:XY;errorsM:number[];rmsM:number};
export type MapSheet={origin:XY;features:Feature[];skipped:number;date?:string};
export const round=(n:number)=>Math.round(n*1000)/1000;
export function point(v:unknown):XY {
  if(!Array.isArray(v)||v.length!==2||!v.every(Number.isFinite))throw Error("Expected two finite coordinates.");
  return [v[0],v[1]];
}
export function local(origin:XY,[lon,lat]:XY):XY {
  const phi=origin[1]*Math.PI/180;
  const east=111412.84*Math.cos(phi)-93.5*Math.cos(3*phi)+.118*Math.cos(5*phi);
  const north=111132.92-559.82*Math.cos(2*phi)+1.175*Math.cos(4*phi);
  return [round((lon-origin[0])*east),round((origin[1]-lat)*north)];
}
export function bounds(paths:XY[][]):Box {
  const b:Box=[Infinity,Infinity,-Infinity,-Infinity];
  for(const path of paths)for(const [x,y] of path) {
    b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);
    b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);
  }
  return b;
}
export function centre([x,y,a,b]:Box):XY{return [round((x+a)/2),round((y+b)/2)]}
export function project(p:XY,f?:Frame):XY {
  if(!f)return p;
  const c=Math.cos(f.angle),s=Math.sin(f.angle);
  return [round(f.shift[0]+c*p[0]-s*p[1]),round(f.shift[1]+s*p[0]+c*p[1])];
}

// Rigid fit: a bad fit is evidence. Never stretch a metre or mirror a block
// to force a match. Check points do not influence rotation or translation.
export function register(raw:unknown):Frame {
  if(!Array.isArray(raw)||raw.length<2||raw.length>16)throw Error("Supply 2–16 corresponding points.");
  const anchors=raw.map(a=>{
    const mapXY=point(a?.mapXY),sceneXY=point(a?.sceneXY);
    if([...mapXY,...sceneXY].some(n=>Math.abs(n)>1e6))throw Error("Use local metres.");
    return {mapXY,sceneXY,check:a.check===true};
  });
  const fit=anchors.filter(a=>!a.check);
  if(fit.length<2)throw Error("At least two anchors must participate in the fit.");
  const mean=(key:"mapXY"|"sceneXY")=>[0,1].map(i=>fit.reduce((n,a)=>n+a[key][i],0)/fit.length);
  const [x,y]=mean("mapXY"),[u,v]=mean("sceneXY");
  let cross=0,dot=0;
  for(const {mapXY:[a,b],sceneXY:[p,q]} of fit) {
    dot+=(a-x)*(p-u)+(b-y)*(q-v);
    cross+=(a-x)*(q-v)-(b-y)*(p-u);
  }
  if(Math.hypot(dot,cross)<1)throw Error("Use well separated, consistent landmarks.");
  const angle=Math.atan2(cross,dot),c=Math.cos(angle),s=Math.sin(angle);
  const f:Frame={angle,anchors,shift:[u-x*c+y*s,v-x*s-y*c],errorsM:[],rmsM:0};
  f.errorsM=anchors.map(a=>{
    const [p,q]=project(a.mapXY,f);
    return round(Math.hypot(a.sceneXY[0]-p,a.sceneXY[1]-q));
  });
  f.rmsM=round(Math.sqrt(f.errorsM.reduce((n,e,i)=>n+(anchors[i].check?0:e*e),0)/fit.length));
  return f;
}

function signedArea(path:XY[]) {
  return path.slice(1).reduce((a,p,i)=>a+path[i][0]*p[1]-path[i][1]*p[0],0)/2;
}
export function measureFeature(f:Feature) {
  const area=(paths:XY[][])=>paths.reduce((a,p)=>a+Math.abs(signedArea(p)),0);
  return f.closed ? {areaM2:round(area(f.paths)-area(f.holes??[]))} :
    {lengthM:round(f.paths.reduce((n,path)=>n+path.slice(1).reduce((d,[x,y],i)=>d+Math.hypot(x-path[i][0],y-path[i][1]),0),0))};
}

// Walk faces of the street network. Only shared OSM nodes are junctions.
// Exclude exterior faces, dangling spurs, grade separations and service paths.
type Segment={nodes:number[];path:XY[];id:string;name?:string};
function blocks(streets:Segment[],extent?:Box) {
  type Edge={from:number;to:number;p:XY;angle:number;street:Segment;next?:Edge;seen?:boolean};
  const graph=new Map<number,Edge[]>(),seen=new Set<string>();
  for(const street of streets)for(let i=1;i<street.nodes.length;i++) {
    for(const [a,b] of [[i-1,i],[i,i-1]]) {
      const from=street.nodes[a],to=street.nodes[b],key=from+"/"+to;
      if(from===to||seen.has(key))continue;
      seen.add(key);
      const p=street.path[a],q=street.path[b];
      const out=graph.get(from)??[];
      out.push({from,to,p,angle:Math.atan2(q[1]-p[1],q[0]-p[0]),street});
      graph.set(from,out);
    }
  }
  for(const out of graph.values())out.sort((a,b)=>a.angle-b.angle);
  for(const out of graph.values())for(const edge of out) {
    const next=graph.get(edge.to)!;
    edge.next=next[(next.findIndex(e=>e.to===edge.from)+next.length-1)%next.length];
  }
  const result:Feature[]=[];
  // Node identity is a much safer registration handle than the midpoint of
  // a named road, which can span many discontinuous OSM ways.
  for(const [id,out] of graph) {
    const names=[...new Set(out.flatMap(e=>e.street.name?[e.street.name]:[]))].sort();
    if(out.length>=3 && names.length>=2)result.push({id:"node/"+id,kind:"junction",name:names.join(" × "),
      paths:[[out[0].p]],closed:false,tags:{},edges:[...new Set(out.map(e=>e.street.id))]});
  }
  let block=0;
  for(const out of graph.values())for(const start of out) {
    if(start.seen)continue;
    let e=start;
    const ring:Edge[]=[];
    do {
      e.seen=true;
      if(ring.at(-1)?.from===e.to)ring.pop();
      else ring.push(e);
      e=e.next!;
    } while(e!==start);
    let lo=0,hi=ring.length;
    while(hi-lo>=2 && ring[lo].to===ring[hi-1].from && ring[lo].from===ring[hi-1].to){lo++;hi--}
    const face=ring.slice(lo,hi);
    if(face.length<3 || new Set(face.map(e=>e.from)).size!==face.length)continue;
    const path=face.map(e=>e.p);
    path.push(path[0]);
    if(signedArea(path)<=0 || extent && path.some(([x,y])=>x<extent[0]||x>extent[2]||y<extent[1]||y>extent[3]))continue;
    result.push({id:"block/"+(++block),kind:"block",closed:true,paths:[path],tags:{},
      name:[...new Set(face.map(e=>e.street.name).filter(Boolean))].join(" · ").slice(0,200),
      edges:[...new Set(face.map(e=>e.street.id))]});
  }
  return result;
}

const closed=(p:XY[])=>p.length>=4 && p[0].join()===p.at(-1)!.join();
// Multipolygon members may be split or reversed. Never close a missing edge.
function rings(parts:XY[][]) {
  const done:XY[][]=[];
  while(parts.length) {
    const r=parts.pop()!;
    while(!closed(r)) {
      const end=r.at(-1)!.join();
      const i=parts.findIndex(p=>p[0].join()===end||p.at(-1)!.join()===end);
      if(i<0)throw Error("Incomplete relation.");
      const [next]=parts.splice(i,1);
      if(next[0].join()!==end)next.reverse();
      r.push(...next.slice(1));
    }
    done.push(r);
  }
  return done;
}

export function parseOverpass(raw:unknown,bbox?:Box):MapSheet {
  const {elements,remark,osm3s}=(raw??{}) as Args;
  if(remark || !Array.isArray(elements)||!elements.length||elements.length>12000)
    throw Error("Need a nonempty, complete Overpass JSON extract (out geom, ≤12,000 elements). Try a smaller area.");
  const coords:XY[]=[];
  function geo(row:unknown):XY {
    const {lon,lat}=(row??{}) as Args;
    const p=point([lon,lat]);
    if(Math.abs(p[0])>180||Math.abs(p[1])>85)throw Error("Outside supported geographic range.");
    return p;
  }
  for(const e of elements) {
    if(Array.isArray(e?.geometry))for(const p of e.geometry)if(p)coords.push(geo(p));
    if(Array.isArray(e?.members))for(const m of e.members)if(Array.isArray(m?.geometry))
      for(const p of m.geometry)if(p)coords.push(geo(p));
  }
  if(!coords.length || coords.length>150000)throw Error("Expected up to 150,000 way vertices. Use out geom.");
  // Imported out geom files may include very long approaches to the area.
  // Choose a local origin near the data, not halfway along an outlying way.
  const [x,y,u,v]=bbox??bounds([coords]);
  const median=(i:number)=>coords.map(p=>p[i]).sort((a,b)=>a-b)[Math.floor(coords.length/2)];
  const origin:XY=!bbox && coords.length>300 ? [median(0),median(1)] : [(x+u)/2,(y+v)/2];
  const extent=bbox?bounds([[local(origin,[x,y]),local(origin,[u,v])]]):undefined;
  const features:Feature[]=[],streets:Segment[]=[];
  const ids=new Set<string>();
  let skipped=0;
  const path=(g:unknown)=>{
    if(!Array.isArray(g)||g.length<2||g.length>16000)throw Error("Invalid way.");
    return g.map(p=>{
      const xy=local(origin,geo(p));
      if(xy.some(n=>Math.abs(n)>25000))throw Error("Feature extends too far.");
      return xy;
    });
  };
  for(const e of elements) {
    if(!["relation","way"].includes(e?.type)||!Number.isSafeInteger(e.id)||!e.tags){skipped++;continue}
    const id=e.type+"/"+e.id;
    if(ids.has(id))continue;
    const t:Record<string,string>={};
    for(const k of ["name","highway","building","building:levels","height","width","landuse","leisure","natural","area","surface","access","amenity","layer","bridge","tunnel"])
      if(typeof e.tags[k]==="string")t[k]=e.tags[k].slice(0,160);
    try {
      let paths:XY[][],holes:XY[][]=[];
      if(e.type==="relation") {
        if(e.tags.type!=="multipolygon" || !Array.isArray(e.members)||e.members.length>512)throw Error();
        const members=e.members.filter((m:Args)=>m.type==="way");
        const collect=(inner:boolean)=>rings(members.filter((m:Args)=>(m.role==="inner")===inner).map((m:Args)=>path(m.geometry)));
        paths=collect(false);holes=collect(true);
        if(!paths.length)throw Error();
      } else paths=[path(e.geometry)];
      const kind=t.building && t.building!=="no"?"building":t.natural==="water"?"water":
        t.highway && t.area!=="yes"? /^(steps|footway|path|cycleway|bridleway|pedestrian)$/.test(t.highway)?"path":"street":
        t.area==="yes"||t.leisure||t.landuse?"space":undefined;
      const area=kind!=="street" && kind!=="path";
      if(!kind || (area && !paths.every(closed)))throw Error();
      const feature:Feature={id,kind,closed:area,name:t.name,tags:t,paths,...(holes.length?{holes}:{})};
      if(area && !(measureFeature(feature).areaM2!>0))throw Error();
      features.push(feature);ids.add(id);
      if(kind==="street" && /^(motorway|trunk|primary|secondary|tertiary|residential|living_street|unclassified)$/.test(t.highway)
        && (!t.layer||t.layer==="0") && ![t.bridge,t.tunnel].some(v=>v && v!=="no")
        && Array.isArray(e.nodes)&&e.nodes.length===paths[0].length&&e.nodes.every(Number.isSafeInteger))
        streets.push({id,name:t.name,path:paths[0],nodes:e.nodes});
    } catch {skipped++}
  }
  if(!features.length)throw Error("No usable street, building, space or water geometry.");
  features.push(...blocks(streets,extent));
  const date=(osm3s as Args)?.timestamp_osm_base;
  return {origin,features,skipped,date:typeof date==="string"?date.slice(0,35):undefined};
}
