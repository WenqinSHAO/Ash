import {readFileSync} from "node:fs";
export * from "../core/model.ts";
export * from "../core/spatial.ts";
export {placementContacts} from "../core/contacts.ts";
export {validateScene} from "../core/validation.ts";
export {runScript} from "../dsl/sandbox.ts";
export {renderWorld,renderObject,rendererForSnapshot} from "../core/render.ts";
export {encodePng,readPlanPixels} from "../core/png.ts";

export const world=JSON.parse(readFileSync("/scene/scene.json","utf8"));
for (const [id,obj] of Object.entries(world.objects)) {
  const file="/scene/objects/"+id;
  let voxels;
  Object.defineProperties(obj,{
    voxels:{get(){
      if(!voxels) {
        const bytes=readFileSync(file+".bin");
        voxels=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
      }
      return voxels;
    }},
    script:{get(){return readFileSync(file+".js","utf8")}},
  });
}
