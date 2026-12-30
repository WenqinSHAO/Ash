// Synthetic survey archive. Only the evaluator sees the expected draft.
import {isDeepStrictEqual} from "node:util";
import {probe} from "../core/spatial.ts";
import {type World,createWorld,addObject,placeInstance} from "../core/model.ts";
import {validateScene} from "../core/validation.ts";
import {worldSnapshot} from "../store/project.ts";
import {street,shapes} from "./field-study.ts";

const sides=["west","east"] as const;
type Side=typeof sides[number];
const centre={west:-10,east:10};
const rules=["early","middle","late"] as const;
export type Scenario={length:"short"|"long";neighbours:"distinct"|"similar";position:typeof rules[number]};
export const scenarios:Scenario[]=(["short","long"] as const).flatMap(length=>
  (["distinct","similar"] as const).flatMap(neighbours=>rules.map(position=>({length,neighbours,position}))));
export const caseId=(s:Scenario)=>[s.length,s.neighbours,s.position].join("-");

export const request=`Finish the two arcades at Quay 17, block B, using the signed survey in the earlier journal. No plan. Follow the site-specific amendment, which replaces the provisional settings. Each arcade has an independent pedestrian eye and urn setback. Use the largest surveyed sign-row Y with at least 75% of each pane clear (252 of 336 rays). Apply the signed urn offset to that arcade's row Y. Change only ground-centre Y on its four signs and urn. Preserve every other detail. Use the supplied measurements. Use validate_scene with support:true on the draft, render_view from each selected eye and submit one combined proposal. Include both row values, worst ray counts as integers and urn positions in the proposal summary. Keep the final reply short.`;
export const location="Quay 17 / B";
export const goalHint="The signed survey journal is searchable as JSON in /scene/history/000.json (first entry, content field). Coordinates in metres. Arcade centres are at X -10 (west) and +10 (east). Only this site's amendment can override its provisional values.";

// Populate tables by actual ray casts through the same module as each arcade.
const cache=new Map<number,{y:number;clear:number[]}[]>();
export function table(eye:number){
  if(!cache.has(eye)){
    const w=street.world(1);
    const rows=[];
    for(let mm=900;mm<=2000;mm+=100){
      for(const sign of w.instances.filter(i=>i.objectId==="sign"))sign.origin[1]=mm-100;
      const clear=[-3.6,-1.2,1.2,3.6].map(cx=>{
        let count=0;
        for(let i=0;i<14;i++)for(let j=0;j<24;j++){
          const ray:[number,number,number]=[cx+(i-6.5)/10,.55-eye,(j-7.5)/10];
          const hit=probe(w,[0,eye,1.6],ray,Math.hypot(...ray)+.01);
          if(hit.hit && hit.objectId==="arcade")count++;
        }
        return count;
      });
      rows.push({y:mm/1000,clear});
    }
    cache.set(eye,rows);
  }
  return cache.get(eye)!;
}

const provisional={west:[6,0],east:[6,0]};
const signed={west:[5,.3],east:[7,-.2]};
const sibling={west:[7,-.2],east:[5,.3]};
const pick=(settings:typeof signed,side:Side)=>{
  const [eye,offset]=settings[side];
  const row=table(eye).findLast(r=>Math.min(...r.clear)>=252)!;
  return {eye:[centre[side],eye,1.6],row:row.y,urn:Number((row.y+offset).toFixed(2)),worst:Math.min(...row.clear)};
};
export const expected={west:pick(signed,"west"),east:pick(signed,"east")};

export function journal(s:Scenario){
  const count=s.length==="long"?39:9;
  const ix=Math.round((count-1)*({early:.1,middle:.5,late:.9})[s.position]);
  const sites=Array.from({length:count-1},(_,i)=>{
    const id=s.neighbours==="similar"?(i%4===0?"Quay 17 / B"+(i+1):"Quay 17 / "+String.fromCharCode(i%19+67)+(i>=19?"2":" ")):
      "Pier "+(31+i)+" / Z";
    return {site:id,settings:i%4===0?sibling:[provisional,sibling, signed][i%3]};
  });
  sites.splice(ix,0,{site:location,settings:signed});
  return [
    "Survey archive · precinct reconstruction. Each record applies exclusively to its named site. All sites repeat the same arcade module. Eyes given relative to the local arcade centre in X, Y increases away from the façade.",
    "Provisional for Quay 17 / B before fieldwork: use eye Y 6.0 and zero urn offset on both sides. A signed amendment supersedes this.",
    ...sites.map(({site,settings})=>[
      "Signed amendment | "+site.trim(),
      ...sides.flatMap(side=>{
        const [eye,offset]=settings[side];
        return [side+" · eye [0,"+eye+",1.6] · urn Y = sign Y "+(offset<0?"−":"+")+" "+Math.abs(offset)+" m",
          ...table(eye).map(r=>"row Y "+r.y.toFixed(1)+" m | clear rays W to E: "+r.clear.join(", ")+" | denominator 336 per pane")];
      })
    ].join("\n"))
  ].join("\n\n");
}

export function quays(target=false){
  const w=createWorld({metersPerUnit:.001}),arc=street.world(1);
  for(const obj of [...Object.values(arc.objects),shapes.world(2).objects.urn])addObject(w,obj);
  for(const side of sides){
    const x=centre[side]*1000;
    for(const orig of arc.instances){
      const i=structuredClone(orig);
      i.id=side+"-"+i.id;
      i.origin[0]+=x;
      if(target && i.objectId==="sign")i.origin[1]=expected[side].row*1000-100;
      w.instances.push(i);
    }
    placeInstance(w,{objectId:"urn",id:side+"-urn",anchor:"ground-center",at:[x+8000,target?expected[side].urn*1000:0,0]});
  }
  return w;
}

export function scoreQuays(w:World){
  const a=worldSnapshot(w),b=worldSnapshot(quays(true));
  for(const snap of [a,b])snap.instances.sort((i,j)=>i.id.localeCompare(j.id));
  const exact=isDeepStrictEqual(a,b);
  const check=validateScene(quays(),w,{scope:"scene",support:true});
  const placements=sides.map(side=>{
    const rows=w.instances.filter(i=>i.id.startsWith(side+"-sign-")).map(i=>i.origin[1]+100);
    const urn=w.instances.find(i=>i.id===side+"-urn");
    const y=urn && urn.origin[1]+625;
    const matches=(target:ReturnType<typeof pick>)=>rows.length===4 && rows.every(r=>r===target.row*1000) && y===target.urn*1000;
    return {side,rows,urn:y,match:matches(expected[side])?"signed":matches(pick(provisional,side))?"provisional":
      matches(pick(sibling,side))?"sibling":"other"};
  });
  return {exact,placements,valid:check.complete && !check.issues.length};
}
