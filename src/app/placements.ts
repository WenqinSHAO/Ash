import type { World } from "../core/model.ts";
import { validateScene } from "../core/validation.ts";
import { newId } from "../store/project.ts";

// Prepare one undoable placement change. Models and unrelated placements
// retain their identities. The caller owns the snapshot and commit checks.
export function editPlacement(base:World, body:Record<string,unknown>) {
  const {action,instanceId,deltaMetres} = body;
  const source = base.instances.find(i=>i.id===instanceId);
  if (!source) throw Error("Select an existing placement.");
  const world = {...base,instances:[...base.instances]};
  const warnings:string[] = [];
  let selected:string | undefined;
  let reason:string;
  if (action==="delete") {
    world.instances = world.instances.filter(i=>i!==source);
    if (base.groups) world.groups = base.groups.map(g=>g.kind==="collection" ?
      {...g,instanceIds:g.instanceIds.filter(id=>id!==source.id)} : g);
    reason = "Delete placement "+source.id;
  } else {
    if (action!=="move" && action!=="copy") throw Error("Choose move, copy or delete.");
    if (!Array.isArray(deltaMetres) || deltaMetres.length!==3 ||
        !deltaMetres.every(v=>Number.isFinite(v) && Math.abs(v)<=10000)) {
      throw Error("Provide three finite offsets within 10 km.");
    }
    const mpu = base.metersPerUnit ?? 1;
    const origin = source.origin.map((v,k)=>v+Math.round(deltaMetres[k]/mpu)) as typeof source.origin;
    if (!origin.every(Number.isSafeInteger)) throw Error("Position outside the world grid.");
    if (origin.every((v,k)=>v===source.origin[k])) throw Error("Move the outline away from the original first.");
    // Do not reuse a deleted ID. A saved light or camera could still refer to it.
    selected = action==="move" ? source.id : newId(source.objectId.slice(0,40)+"#copy");
    const placement = {...source,id:selected,origin};
    if (action==="copy") world.instances.push(placement);
    else world.instances[world.instances.indexOf(source)] = placement;
    const label = action==="copy" ? "Copy "+source.id+" as "+selected : "Move "+source.id;
    reason = label+" to origin ("+origin.map(v=>Number((v*mpu).toFixed(4))).join(", ")+") m";
  }
  if (base.metersPerUnit) {
    const report = validateScene(base,world,{support:true});
    if (!report.complete) warnings.push("Geometry checks incomplete");
    else {
      for (const issue of report.issues) {
        if (issue.status!=="introduced") continue;
        warnings.push(issue.kind.replaceAll("_"," ")+" · "+issue.ids.join(", "));
      }
    }
  }
  return {world,reason,selected,warnings};
}
