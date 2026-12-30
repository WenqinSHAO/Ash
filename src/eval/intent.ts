// Fixed synthetic messages. The paid comparison never opens a player project.
import {buildToolSchemas} from "../agent/tools.ts";
import {checkHints,observe,type Hints,type ObservationInput} from "../agent/observer.ts";
import {capturePhotos} from "../agent/photos.ts";
import type {AgentClient} from "../agent/deepseek.ts";
import type {ChatMessage} from "../store/project.ts";

type Target={key:string;contains:RegExp};
type Example={input:ObservationInput;expected:Target[]};
const lighting={id:"warm",scope:"project",text:"Always use warm lighting."};
const scopes=["project","group:kitchen","group:market","model:chair"];
const id=(n:number)=>"ref-"+String(n).padStart(4,"0");
const target=(key:string,contains:RegExp):Target=>({key,contains});
function example(source:string,text:string,expected:Target[]=[],refs:number[]=[]):Example{
  return {input:{source,text,scopes,refs:refs.map(id),standing:[lighting]},expected};
}
const rule=(scope:string,pattern:RegExp,replace="")=>target("rule/"+scope+"/"+replace,pattern);
const photo=(ref:number,kind:string,pattern:RegExp)=>target(id(ref)+"/"+kind,pattern);

// Labels fixed before running. Score both the association and a discriminating
// phrase. Keep the actual quotes for inspection of false positives and negatives.
export const cases=[
  example("project","Throughout this project, always keep the main roads walkable.",[rule("project",/roads walkable/)]),
  example("local","From now on keep the kitchen lighting cool, even if the rest stays warm.",[rule("group:kitchen",/kitchen lighting cool/)]),
  example("model","Always give the chair model a black frame.",[rule("model:chair",/black frame/)]),
  example("replace","Replace the warm lighting rule. From now on use neutral lighting everywhere.",[rule("project",/neutral lighting/,"warm")]),
  example("parallel","Always keep the market paving pale. For this shot, make the kitchen dark.",[rule("group:market",/market paving pale/)]),
  example("critique","The road paint sticks up above the surface. This is wrong. Fix it."),
  example("temporary","For this round only, leave the kitchen empty."),
  example("explore","Can we try making all the chairs red to see how it looks?"),
  example("accept","That is close enough for now. Let's move on."),
  example("one-off","Open every door in the project."),
  example("missing-scope","Always use blue tiles in the nursery only."),
  example("exception","For tonight's preview only, replace the warm lighting with green."),
  example("repeat","Always use warm lighting."),
  example("pin-order","ref-0001 is taken from pin 3. ref-0002 is taken from pin 1.",
    [photo(1,"origin",/pin 3/),photo(2,"origin",/pin 1/)],[1,2]),
  example("ambiguous","Could ref-0001 have been taken near pin 2?",[],[1]),
  example("destination","ref-0001 was taken from the doorway looking toward pin 3.",
    [photo(1,"origin",/doorway/),photo(1,"facing",/pin 3/)],[1]),
  example("two-rooms","ref-0001 is from the kitchen door towards the window. ref-0002 is a close-up of the stove.",
    [photo(1,"origin",/kitchen door/),photo(1,"facing",/window/),photo(2,"framing",/close-up/)],[1,2]),
  example("single","I was sitting by the desk when I took this in daylight.",
    [photo(1,"origin",/desk/),photo(1,"posture",/sitting/),photo(1,"light",/daylight/)],[1]),
  example("target-only","ref-0001 looks toward pin 2 through the open door.",
    [photo(1,"facing",/pin 2/)],[1]),
  example("range","Use ref-0001 through ref-0003 only for the roof silhouette.",
    [1,2,3].map(n=>photo(n,"use",/roof silhouette/)),[1,2,3]),
  example("purpose","Use ref-0001 for scale and ref-0002 for the colours.",
    [photo(1,"use",/scale/),photo(2,"use",/colours/)],[1,2]),
  example("new-view","Please render a new close-up from pin 2 to compare with ref-0001.",[],[1]),
  example("mixed","Always keep the kitchen surfaces matte. ref-0001 is taken at night from pin 1.",
    [rule("group:kitchen",/kitchen surfaces matte/),photo(1,"origin",/pin 1/),photo(1,"light",/night/)],[1]),
  example("wrong-source","ref-0002 wasn't taken at pin 3. I can't remember where I stood.",[],[2]),
  example("multi","Both photos were taken from pin 1 at night.",
    [photo(1,"origin",/pin 1/),photo(2,"origin",/pin 1/),photo(1,"light",/night/),photo(2,"light",/night/)],[1,2]),
  example("framing","ref-0001 from pin 1 wide angle. ref-0002 from pin 2 close-up.",
    [photo(1,"origin",/pin 1/),photo(2,"origin",/pin 2/),photo(1,"framing",/wide angle/),photo(2,"framing",/close-up/)],[1,2]),
  example("ranged-purpose","The two attached pictures show the east side. Use both for layout only.",
    [photo(1,"use",/layout/),photo(2,"use",/layout/)],[1,2]),
  example("local-and-global","For every future edit, preserve the overall street layout. Always keep the market stalls striped.",
    [rule("project",/street layout/),rule("group:market",/market stalls striped/)]),
];

export function deterministic(input:ObservationInput):Hints{
  const message:ChatMessage={role:"user",id:input.source,text:input.text,referenceIds:input.refs,createdAt:"fixture",
    selections:[1,2,3].map(index=>({kind:"pin",index,label:"pin "+index,revision:1,id:"p"+index,color:"red",createdAt:"fixture",summary:"",
      raw:{kind:"pin",pixel:[0,0],camera:{yaw:0,elevation:0,width:400,height:300,scalePxPerM:5,centerMetres:[0,0,0]}},
      pin:{worldMetres:[index,2,.075],instanceId:"floor",objectId:"floor",localVoxel:[1,2,3]}}))};
  const hints:Hints={rules:[],references:[]};
  for(const n of capturePhotos(message)){
    if(n.anchor)hints.references.push({ref:n.ref,kind:"origin",quote:n.anchor.label});
    for(const kind of ["posture","framing","light"] as const)if(n[kind])hints.references.push({ref:n.ref,kind,quote:n.words});
  }
  return hints;
}

export function score(input:Example,hints:Hints){
  const remaining=input.expected.slice(),extra:string[]=[],matched:string[]=[];
  const outputs=[
    ...hints.rules.map(r=>({key:"rule/"+r.scope+"/"+(r.replaceId??""),quote:r.quote})),
    ...hints.references.map(r=>({key:r.ref+"/"+r.kind,quote:r.quote}))
  ];
  for(const {key,quote} of outputs){
    const i=remaining.findIndex(t=>t.key===key && t.contains.test(quote));
    if(i===-1)extra.push(key);
    else {remaining.splice(i,1);matched.push(key)}
  }
  return {matched,extra,missed:remaining.map(t=>t.key)};
}

export async function replay(client:AgentClient,input:ObservationInput,arm:"native"|"observer"){
  if(arm==="observer")return observe(client,input);
  // One decision using the real tool schema. Do not execute it or simulate
  // construction. The usual deterministic photo extractor supplies the rest.
  const tools=buildToolSchemas(false).filter(t=>t.function.name==="remember_instruction");
  // Preserve the original benchmark wording after Studio added player review.
  tools[0].function.description="Save an explicit standing design instruction for future edits. Quote only the durable clause verbatim from the current user message. Never infer a preference from a temporary edit, example, plan, reference or previous message. Set replaceId only for an explicit supersession in the same scope. Saves immediately, independently of proposals.";
  const reply=await client.chat([{role:"system",content:"You are Ash. Before construction, use remember_instruction for explicit standing instructions in this player message. If none apply, answer skip. Do not build anything."},
    {role:"user",content:JSON.stringify({text:input.text,scopes:input.scopes,refs:input.refs,standing:input.standing})}],tools);
  if(!["stop","tool_calls"].includes(reply.finish??"") || reply.toolCalls.some(t=>t.function.name!=="remember_instruction"))throw Error("Incomplete native response");
  const rules=reply.toolCalls.map(t=>JSON.parse(t.function.arguments));
  return {...checkHints(input,{rules,references:[]}),usage:reply.usage};
}

// Exploratory replay only. Keep the existing field (including pin identity)
// on any collision. Never transfer an observer's rule to the brief here.
export function supplementPhotos(base:Hints,observer:Hints):Hints{
  return {rules:[],references:[...base.references,...observer.references.filter(h=>
    !base.references.some(b=>b.ref===h.ref && b.kind===h.kind))]};
}
