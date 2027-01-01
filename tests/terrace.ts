// A small, self-contained lighting stage. Coordinates in cells, 25 mm each.
// The stripe on the cube is paint. The footing on the column is relief.
import {addObject,createWorld,makeObjectVersion,placeInstance} from "../src/core/model.ts";
import {parseColor} from "../src/core/color.ts";

export function terrace() {
  const world=createWorld({metersPerUnit:.001});
  const [stone,sand,ochre,terracotta,brick,blue,navy,white,green,leaf]=
    "ffedcc d9b68a f6b856 e96a48 9b4239 218d99 203753 fff6dc 237665 71ab53".split(" ").map(h=>parseColor("#"+h));
  function put(name:string,at:[number,number,number],w:number,d:number,h:number,
               fill:(x:number,y:number,z:number)=>number) {
    const voxels=new Uint32Array(w*d*h);
    for(let z=0;z<h;z++)for(let y=0;y<d;y++)for(let x=0;x<w;x++)
      voxels[x+w*(y+z*d)]=fill(x,y,z);
    addObject(world,makeObjectVersion({name,w,d,h,voxels,density:40,script:"",seed:1,dslVersion:"study"}));
    placeInstance(world,{id:name,objectId:name,at:[at[0]*25,at[1]*25,at[2]*25]});
  }
  put("terrace",[-128,-84,-9],256,168,9,(_x,_y,z)=>z===8?stone:z===5?terracotta:sand);
  put("arch",[-88,-58,0],94,24,106,(x,y,z)=>{
    const dx=x-46.5;
    if(dx*dx+Math.max(0,z-48)**2<32**2)return 0;
    if(z>99 && Math.abs(dx)>(106-z)*7)return 0;
    if(z>96)return z===98?brick:terracotta;
    return y===23 && z>46 && dx*dx+(z-48)**2<36**2?white:ochre;
  });
  put("cube",[-80,2,0],45,45,45,(_x,_y,z)=>z>=28 && z<32?white:blue);
  put("ball",[-19,15,0],41,41,41,(x,y,z)=>(x-20)**2+(y-20)**2+(z-20)**2<=20**2?terracotta:0);
  put("pillar",[21,-36,0],42,42,84,(x,y,z)=>{
    if(z<7 || z>=77)return z===4 || z===78?sand:white;
    const r=z<11 || z>72?19:16;
    return (x-20.5)**2+(y-20.5)**2<=r*r?stone:0;
  });
  put("orb",[29,-28,84],26,26,26,(x,y,z)=>(x-12.5)**2+(y-12.5)**2+(z-12.5)**2<13**2?ochre:0);
  put("chair",[54,19,0],32,31,56,(x,y,z)=>{
    if(z>=20 && z<24)return z===23?ochre:brick;
    if(z>=24 && y<3 && (z>=51 || x%7<3))return terracotta;
    return z<20 && (x<3 || x>=29) && (y<3 || y>=28)?brick:0;
  });
  put("rail",[-110,-76,0],216,3,42,(x,y,z)=>z>=39 || x%10===0 && y===1?navy:0);
  put("pot",[-101,52,0],24,24,39,(x,y,z)=>{
    const r=(x-11.5)**2+(y-11.5)**2;
    if(z<16)return r<(7+z*.28)**2?brick:0;
    if(z<20)return r<12**2?terracotta:0;
    return r+(z-28)**2<110?(z>30?leaf:green):0;
  });
  return world;
}
