// Lay the pixel graphics directly onto the rendered sequence. Output raw
// RGBA to an encoder so the entire cut need never be resident at once.
import fs from 'node:fs';
import {once} from 'node:events';
import {readPlanPixels,composeSheet,encodePng,makeImage} from '../../src/core/png.ts';
import {rgba,parseColor} from '../../src/core/color.ts';
import {shots,pose} from './shots.mjs';

const dir='out/film/cut01',W=480,H=270;
const paper=parseColor('#fff1ce'),gold=parseColor('#ffb373'),dark=parseColor('#171728');
const template=fs.readFileSync(new URL('./board.html',import.meta.url),'utf8');
const font=Object.fromEntries([...template.matchAll(/([A-Z]|'[0-9.,>]'):'([\da-f]{14})'/g)].map(m=>[m[1].replaceAll("'",""),m[2]]));
let image;
function box(x,y,w,h,c){
  for(let j=y;j<y+h;j++)image.pixels.fill(c,j*W+x,j*W+x+w);
}
function label(text,x,y,z,c){
  for(const ch of text){
    if(ch!==' '){
      const shape=font[ch];
      if(!shape)throw Error('Missing letter '+ch);
      for(let j=0;j<7;j++)for(let k=0;k<5;k++)if(parseInt(shape.slice(2*j,2*j+2),16)&(16>>k))box(x+k*z,y+j*z,z,z,c);
    }
    x+=6*z;
  }
}
function blend(a,b,t){
  const ch=s=>Math.round((a>>>s&255)*(1-t)+(b>>>s&255)*t);
  return rgba(ch(0),ch(8),ch(16));
}
function fade(t){
  if(t>0)for(let i=0;i<image.pixels.length;i++)image.pixels[i]=blend(image.pixels[i],dark,t);
}
function card(frame){
  image=makeImage(W,H,dark);
  // Three bands of Studio's 16-pixel flame. The ember catches at the cut.
  const path=[
    ['#f5894c',[[8,0,2,3],[6,3,4,1],[6,4,6,1],[4,5,8,2],[2,7,12,6],[4,13,8,2]]],
    ['#ffc37d',[[8,5,2,2],[6,7,4,2],[4,9,6,1],[4,10,8,3],[6,13,4,2]]],
    ['#fff1ce',[[8,9,1,2],[6,11,4,4]]]];
  for(const [color,parts] of path)for(const [x,y,w,h] of parts)box(150+4*x,78+4*y,4*w,4*h,parseColor(color));
  label('ASH',230,89,6,blend(dark,paper,Math.min(1,(frame-659)/6)));
  if(frame>=675)label('BUILD WHAT YOU REMEMBER.',97,161,2,blend(dark,gold,Math.min(1,(frame-674)/5)));
}
const proof=[0,24,30,51,82,119,120,164,203,222,247,299,300,340,360,375,390,405,455,481,510,539,540,555,581,614,645,698];
const samples=[];
for(let f=0;f<720;f++){
  if(f>=660)card(f);
  else{
    const img=readPlanPixels(fs.readFileSync(dir+'/negatives/'+String(f).padStart(4,'0')+'.png'));
    if(img.width!==W||img.height!==H)throw Error('Frame size changed');
    image={width:W,height:H,pixels:new Uint32Array(img.data.buffer)};
    if(f<54){
      const back=image.pixels.slice();
      box(17,218,446,33,dark);
      label('CURTAINS AND A LAMP BY THE WINDOW.',48,227,2,paper);
      if(f<30){
        label('>',30,227,2,gold);
        if(f%16<10)box(454,227,2,14,gold);
      }else{
        const mint=parseColor('#82e2c1');
        for(const [x,y] of [[0,3],[1,4],[2,5],[3,4],[4,3],[5,2],[6,1]])box(29+x*2,227+y*2,2,2,mint);
      }
      if(f>=48)for(let i=218*W;i<251*W;i++)image.pixels[i]=blend(image.pixels[i],back[i],(f-47)/7);
    }
    if(f>=360&&f<420){
      const v=pose(shots[9],(f-360)/59).rev;
      box(20,18,64,28,dark);
      label('R'+String(v).padStart(3,'0'),29,25,2,paper);
      for(let j=0;j<4;j++)box(20+j*17,46,13,3,f>=360+j*15?gold:dark);
    }
    if(f>=654)fade((f-653)/7);
  }
  if(proof.includes(f))samples.push(image);
  if(!process.stdout.write(Buffer.from(image.pixels.buffer)))await once(process.stdout,'drain');
}
fs.writeFileSync(dir+'/proof.png',encodePng(composeSheet(samples,{columns:4,padding:4,gap:4})));
