import { placementContacts } from "../core/contacts.ts";
import { instanceBoundsMetres } from "../core/spatial.ts";
import type { World } from "../core/model.ts";
import { validateScene } from "../core/validation.ts";
import { newId } from "../store/project.ts";

// Prepare one undoable placement change. Models and unrelated placements
// retain their identities. The caller owns the snapshot and commit checks.
function preparePlacement(base:World, body:Record<string,unknown>, preview=false) {
  const {action,instanceId,deltaMetres} = body;
  const source = base.instances.find(i=>i.id===instanceId);
  if (!source) throw Error("Select an existing placement.");
  const world = {...base,instances:[...base.instances]};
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
    if (!preview && origin.every((v,k)=>v===source.origin[k])) throw Error("Move the outline away from the original first.");
    // Do not reuse a deleted ID. A saved light or camera could still refer to it.
    selected = action==="move" ? source.id : newId(source.objectId.slice(0,40)+"#copy");
    const placement = {...source,id:selected,origin};
    if (action==="copy") world.instances.push(placement);
    else world.instances[world.instances.indexOf(source)] = placement;
    const label = action==="copy" ? "Copy "+source.id+" as "+selected : "Move "+source.id;
    reason = label+" to origin ("+origin.map(v=>Number((v*mpu).toFixed(4))).join(", ")+") m";
  }
  return {world,reason,selected};
}

export function editPlacement(base:World, body:Record<string,unknown>) {
  const {world,reason,selected} = preparePlacement(base,body);
  const warnings:string[] = [];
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

// Read-only. Return only geometry for the overlay, never a draft token or
// permission to skip validation on apply.
export function previewPlacement(base:World, body:Record<string,unknown>) {
  if (body.action!=="move" && body.action!=="copy") throw Error("Preview a move or copy.");
  const unit = base.metersPerUnit;
  if (!unit) throw Error("Placement previews require a metric scene.");
  const source = base.instances.find(i=>i.id===body.instanceId);
  if (!source) throw Error("Select an existing placement.");
  const radius = typeof body.snapMetres==="number" ? Math.min(.03,Math.max(0,body.snapMetres)) : 0;
  const pose = (request:Record<string,unknown>, range:number) => {
    const {world,selected} = preparePlacement(base,request,true);
    const placement = world.instances.find(i=>i.id===selected)!;
    const delta = placement.origin.map((v,k)=>(v-source.origin[k])*unit);
    const contacts = placementContacts(world,placement.id,range,body.slide===true);
    return {world,id:placement.id,delta,contacts};
  };
  const check = (p:ReturnType<typeof pose>) => {
    // Landing back at the starting position is a legitimate preview. Force
    // a check of that instance even though its pose is unchanged.
    const before = !p.delta.some(Boolean) && p.id===source.id ?
      {...base,instances:base.instances.filter(i=>i!==source)} : base;
    return validateScene(before,p.world,{support:true});
  };
  let current = pose(body,radius);
  let report;
  let snapped = false;
  const {snap} = current.contacts;
  if (snap) {
    const deltaMetres = [...current.delta];
    deltaMetres[snap.axis] += snap.shift;
    if (Math.abs(deltaMetres[snap.axis])<=10000) {
      const trial = pose({...body,deltaMetres},0);
      const result = check(trial);
      if (trial.contacts.complete && result.complete && !result.nextOffset &&
          !result.issues.some(f=>f.status==="introduced" || (f.status==="existing" && f.ids.includes(trial.id)))) {
        current = trial;
        report = result;
        snapped = true;
      }
    }
  }
  report ??= check(current);
  const {world,id,delta,contacts} = current;
  const issues = report.complete ? report.issues.filter(f=>f.status==="introduced" ||
    (f.status==="existing" && f.ids.includes(id))).map(f=>{
    const item = world.instances.find(i=>i.id===f.ids[0])!;
    const {min,max} = instanceBoundsMetres(world.objects[item.objectId],item,world);
    const centre = min.map((v,k)=>(v+max[k])/2);
    if (f.kind==="unsupported") centre[2] = min[2];
    return {kind:f.kind,other:f.regionId ?? f.ids.find(i=>i!==id),point:f.point ?? centre};
  }) : [];
  return {deltaMetres:delta,snapped,issues,patches:contacts.patches,supports:contacts.supports,
    touches:contacts.touches,complete:contacts.complete && report.complete && !report.nextOffset,
    truncated:contacts.truncated};
}
