// Shared by Studio and the agent. Marks use a square 0..1000 space but fits,
// angles and distances must use the original aspect ratio.
export type Size = [number,number];
export type Raster = {width:number;height:number;data:Uint8Array|Uint8ClampedArray};
export function imagePoint(value:unknown,[w,h]:Size) {
  if(!Array.isArray(value) || value.length!==2 || !value.every(n=>Number.isFinite(n) && n>=0 && n<=1000))
    throw Error("Use image points [x,y] from 0 to 1000.");
  return [value[0]*w/1000,value[1]*h/1000];
}

function normalized(points:number[][],[w,h]:Size) {
  return points.map(([x,y])=>[Math.round(x*10000/w)/10,Math.round(y*10000/h)/10]);
}

export function rotateBox(size:Size,points:unknown,angle:unknown) {
  if (!Array.isArray(points) || points.length!==2 || typeof angle!=="number" || !Number.isFinite(angle) || Math.abs(angle)>360)
    throw Error("Supply two opposite box corners and clockwise degrees from -360 to 360.");
  const [[x,y],[u,v]]=points.map(p=>imagePoint(p,size));
  if(x===u || y===v) throw Error("Use a nonempty box.");
  const cx=(x+u)/2,cy=(y+v)/2,r=angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  const corners=normalized([[x,y],[u,y],[u,v],[x,v]].map(([a,b])=>
    [cx+c*(a-cx)-s*(b-cy),cy+s*(a-cx)+c*(b-cy)]),size);
  if(corners.flat().some(n=>n<0 || n>1000)) throw Error("Rotated corners fall outside the image. Shrink the box first.");
  return corners;
}

// Sample connected, nearly uniform regions only. Multiple seeds can straddle
// a printed line. Reject a runaway fill instead of treating sky as a building.
export function fitColour(image:Raster,seeds:unknown,tolerance:unknown=10) {
  const {width:w,height:h,data}=image;
  if (!Array.isArray(seeds) || !seeds.length || seeds.length>6 || !Number.isInteger(tolerance) ||
      Number(tolerance)<0 || Number(tolerance)>48) throw Error("Use 1–6 interior points and a colour tolerance of 0–48.");
  const size:Size=[w,h];
  const visited=new Uint8Array(w*h),queue=new Int32Array(Math.min(w*h,1_000_000));
  const left=new Int32Array(h).fill(w),right=new Int32Array(h).fill(-1);
  let count=0,touchesEdge=false;
  for(const p of seeds) {
    const [x,y]=imagePoint(p,size);
    const start=Math.min(h-1,Math.floor(y))*w+Math.min(w-1,Math.floor(x));
    if(data[start*4+3]<128) throw Error("Pick a solid colour inside the feature.");
    let end=0;
    function add(i:number) {
      if(visited[i]) return;
      for(let j=0;j<4;j++) if(Math.abs(data[i*4+j]-data[start*4+j])>Number(tolerance)) return;
      if(++count>queue.length || count>w*h*.65) throw Error("Colour spreads too far. Choose another seed or reduce tolerance.");
      queue[end++]=i;
      visited[i]=1;
    }
    add(start);
    for(let n=0;n<end;n++) {
      const i=queue[n],x=i%w,y=Math.floor(i/w);
      left[y]=Math.min(left[y],x);
      right[y]=Math.max(right[y],x);
      if(!x || x===w-1 || !y || y===h-1) touchesEdge=true;
      if(x) add(i-1);
      if(x+1<w) add(i+1);
      if(y) add(i-w);
      if(y+1<h) add(i+w);
    }
  }
  if(count<12) throw Error("Too few connected pixels. Choose a flat interior away from text or outlines.");
  // Horizontal extremes suffice for all linear projections.
  let best=Infinity,angle=0,corners:number[][]=[];
  for(let deg=0;deg<90;deg+=.5) {
    const c=Math.cos(deg*Math.PI/180),s=Math.sin(deg*Math.PI/180);
    let u=Infinity,v=Infinity,U=-Infinity,V=-Infinity;
    for(let y=0;y<h;y++) if(right[y]>=0) {
      u=Math.min(u,left[y]*c+y*s);
      U=Math.max(U,(right[y]+1)*c+(y+1)*s);
      v=Math.min(v,y*c-(right[y]+1)*s);
      V=Math.max(V,(y+1)*c-left[y]*s);
    }
    const area=(U-u)*(V-v);
    if(area>=best) continue;
    angle=deg;best=area;
    corners=[[u,v],[U,v],[U,V],[u,V]].map(([a,b])=>[a*c-b*s,a*s+b*c]);
  }
  const points=normalized(corners,size);
  if(points.flat().some(n=>n<0 || n>1000)) throw Error("Fitted corners leave the image. Trace the visible portion with a polygon.");
  const [a,b,c,d]=corners;
  const mid=(p:number[],q:number[])=>[(p[0]+q[0])/2,(p[1]+q[1])/2];
  const wide=Math.hypot(a[0]-b[0],a[1]-b[1])>=Math.hypot(b[0]-c[0],b[1]-c[1]);
  return {shape:"polygon",points,angle,axis:normalized(wide?[mid(a,d),mid(b,c)]:[mid(a,b),mid(d,c)],size),
    pixels:count,fillFraction:Math.round(1000*count/best)/1000,touchesEdge};
}
