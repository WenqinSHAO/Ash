// A camera is proposed by referring to a render the agent actually received.
// Store just the frames chosen for presentation, never a bitmap in chat.
import {shortText} from "./landmarks.ts";
import type { Lighting } from "../core/lighting.ts";
import type { World } from "../core/model.ts";
import type { RenderMeta } from "../core/render.ts";
import {resolveSelection,validateSelectionCameraMetres,type SelectionGroup,type SelectionCameraMetres} from "./selection.ts";

type Args=Record<string,unknown>;
export type InspectedView={
  camera:SelectionCameraMetres;
  lighting?:Lighting;
  highlight?:Pick<SelectionGroup,"kind"|"label"|"pin"|"boundsMetres"|"placements"|"raw">;
  path:string;
  registration?:{ref:string;reason:string;version:number};
};
export type PresentedView=InspectedView & {photoMatch?:boolean;title:string;reason:string;alignment?:import("./alignment.ts").AlignmentOffer};
export type Presentation={snapshot:string;revision:number;views:PresentedView[]};

export function sceneFocusGroup(world:World,focus:unknown,revision:number) {
  const f=focus as Args;
  if(!f || typeof f!=="object" || !["instances","group","part"].includes(String(f.kind)))
    throw Error("Use focus kind instances, part or group.");
  if(f.kind==="instances" && (!Array.isArray(f.instanceIds) || f.instanceIds.length>16))
    throw Error("Focus on 1–16 placements.");
  const g=resolveSelection(world,f,1,revision);
  if(!g.boundsMetres)throw Error("Focus has no scene bounds.");
  return g;
}

export function inspectedView(meta:RenderMeta,mpu:number,path:string,clip:unknown,group?:SelectionGroup,lighting?:Lighting):InspectedView {
  const [width,height]=meta.size,p=meta.perspective;
  const camera=validateSelectionCameraMetres(p ? {
    projection:"perspective",eyeMetres:p.eye.map(v=>v*mpu),yaw:p.yaw,pitch:p.pitch,fov:p.fov,width,height,
    farMetres:Math.round(p.far*mpu*1e6)/1e6
  }:{
    yaw:meta.yaw,elevation:meta.elevation,centerMetres:meta.target.map(v=>v*mpu),
    scalePxPerM:meta.scale/mpu,width,height,clipMetres:clip
  });
  const highlight=group && {kind:group.kind,label:group.label,raw:group.raw,pin:group.pin,
    boundsMetres:group.boundsMetres,placements:group.placements};
  return {camera,highlight,lighting,path};
}

export function offerView(view:InspectedView|undefined,args:Args):PresentedView {
  if(!view) throw Error("Choose a nonempty viewId returned by render_view of base earlier this turn.");
  const c=view.camera;
  if(c.projection!=="perspective" && c.width*3!==c.height*4) {
    // Preserve the full inspected area at uniform scale, adding context around it.
    view={...view,camera:{...c,width:800,height:600,scalePxPerM:c.scalePxPerM*Math.min(800/c.width,600/c.height)}};
  }
  if(c.projection==="perspective") {
    if(c.width/c.height<.25 || c.width/c.height>4)throw Error("Choose a perspective frame between 1:4 and 4:1.");
  } else if(c.clipMetres && c.clipMetres[0]!==0)throw Error("Omit clip or start it at zero.");
  function field(key:string,max:number) {
    const value=args[key];
    if(typeof value!=="string" || !value.trim())
      throw Error("Give a "+key+" of 1–"+max+" characters.");
    return shortText(value,max);
  }
  return {...view,title:field("title",72),reason:field("reason",400)};
}
