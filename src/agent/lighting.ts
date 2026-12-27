import { adjustEnvironment } from "../core/environment.ts";
import { lampsOf, lightTargets, switchFixtures, withLamps, type FixtureRule } from "../core/fixtures.ts";
import { brightRegions, validateLighting, type Lighting } from "../core/lighting.ts";
import { inspectFixture } from "../core/render.ts";
import type { World } from "../core/model.ts";

function groupBy<T>(items: T[], key: (item:T)=>string) {
  const groups = new Map<string,T[]>();
  for (const item of items) {
    const id = key(item);
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id)!.push(item);
  }
  return groups;
}

// Work once per model. The resulting settings are a display preview, separate
// from draft geometry and from the project's saved lighting.
export function sceneLighting(world: World, current: Lighting, args: Record<string,unknown>) {
  const {action,objectId,instanceIds,on,power,all} = args;
  const models = new Map<string,number>();
  for (const i of world.instances) models.set(i.objectId,(models.get(i.objectId) ?? 0)+1);
  if (objectId !== undefined && (typeof objectId!=="string" || !models.has(objectId))) throw Error("Unknown placed model");
  if (action === "list") {
    const targets = lightTargets(world,current);
    const offset = args.offset ?? 0;
    if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset<0) throw Error("Invalid offset");
    const enabled = new Set(lampsOf(current).filter(l=>l.on && l.power).map(l=>l.instanceId));
    const groups = groupBy(targets,t=>t.objectId);
    const ids = objectId ? [objectId] : [...(args.includeUnmatched ? models : groups).keys()];
    const rows = ids.slice(offset,offset+30).map(id=>{
      const group = groups.get(id) ?? [];
      const obj = world.objects[id];
      const rule = current.rules?.find(r=>r.objectId===id);
      const sample = objectId && group[0];
      const escape = sample ? inspectFixture(world,
        switchFixtures(withLamps(current,lampsOf(current).filter(l=>l.instanceId===sample.instanceId)),[sample],true,1),
        sample.instanceId) : undefined;
      return {id,count:models.get(id),on:group.filter(f=>enabled.has(f.instanceId)).length,
        source:rule ?? (group[0]?.automatic ? "inferred" : group[0]?.parts ?? null),
        ...(objectId ? {size:[obj.w,obj.d,obj.h],parts:obj.parts?.map(p=>p.id).slice(0,40),
          ...(sample ? {sampleInstance:sample.instanceId,escapeAtHalfMetre:escape} : {}),
          inferredBoxes:group[0]?.automatic && !rule ? brightRegions(obj) : undefined} : {})};
    });
    const {sky,sun,azimuth,elevation,haze,shadows} = current;
    const rooms = world.instances.reduce((n,i)=>n+(world.objects[i.objectId].parts?.filter(p=>p.kind==="room").length ?? 0),0);
    return {text:JSON.stringify({sky,sun,azimuth,elevation,haze,shadows,roomAnnotations:rooms,
      bounce:current.bounce ?? 0,ceilings:current.ceilings ?? false,environment:current.environment ?? null,rows,
      nextOffset:offset+rows.length<ids.length ? offset+rows.length : undefined})};
  }

  let preview = current;
  if (action === "classify") {
    if (!Array.isArray(args.rules) || !args.rules.length || args.rules.length>32) throw Error("Choose 1–32 fixture rules");
    const rules = new Map(current.rules?.map(r=>[r.objectId,r]));
    const edited = new Set<string>();
    for (const rule of args.rules as FixtureRule[]) {
      if (!models.has(rule?.objectId) || edited.has(rule.objectId)) throw Error("Unknown or duplicate fixture model");
      const obj = world.objects[rule.objectId];
      const checked = validateLighting({...current,rules:[{...rule,hash:obj.hash}]}).rules![0];
      if (checked.parts?.some(id=>!obj.parts?.some(p=>p.id===id))) throw Error("Unknown fixture part");
      if (checked.boxes?.some(b=>b[3]>=obj.w || b[4]>=obj.d || b[5]>=obj.h)) throw Error("Emitter box outside model");
      edited.add(rule.objectId);
      rules.set(rule.objectId,checked);
    }
    const ids = new Set(world.instances.filter(i=>edited.has(i.objectId)).map(i=>i.id));
    const old = lampsOf(current);
    preview = withLamps({...current,rules:[...rules.values()]},old.filter(l=>!ids.has(l.instanceId)));
    const byId = groupBy(old,l=>l.instanceId);
    const replacements = lightTargets(world,preview).filter(t=>ids.has(t.instanceId) && byId.has(t.instanceId));
    for (const target of replacements) {
      const prior = byId.get(target.instanceId)!;
      preview = switchFixtures(preview,[target],prior.some(l=>l.on),prior[0].power);
    }
  } else if (action === "adjust") {
    const patch = Object.fromEntries(Object.entries(args).filter(([k])=>["sky","sun","haze","azimuth","elevation","shadows","bounce","ceilings"].includes(k)));
    if (on !== undefined || power !== undefined) {
      if ((on!==undefined && typeof on!=="boolean") ||
          (power!==undefined && (typeof power!=="number" || !(power>=0 && power<=3)))) throw Error("Invalid switch or power");
      if (Number(all===true)+Number(objectId!==undefined)+Number(instanceIds!==undefined)!==1) {
        throw Error("Choose exactly one of all:true, objectId or instanceIds");
      }
      const targets = lightTargets(world,current);
      const ids = new Set(Array.isArray(instanceIds) ? instanceIds : []);
      const matched = targets.filter(t=>all===true || t.objectId===objectId || ids.has(t.instanceId));
      if (!matched.length || instanceIds!==undefined && ids.size!==matched.length) throw Error("No matching fixture or unknown placement. List or classify first.");
      preview = switchFixtures(preview,matched,on,power);
    } else if (!Object.keys(patch).length && args.environment === undefined) throw Error("Provide an environment setting or lamp control");
    if (args.environment !== undefined) {
      const env = args.environment;
      if (!env || typeof env !== "object" || Array.isArray(env) || !Object.keys(env).length ||
          Object.keys(env).some(k=>!["hour","visible","clouds","cloudOpacity","cloudScale","stars","seed","zenith","horizon"].includes(k))) {
        throw Error("Expected an environment patch with known sky settings");
      }
      preview = adjustEnvironment(preview,env);
    }
    // Explicit overrides take priority over time-of-day defaults.
    preview = {...preview,...patch};
  } else throw Error("Expected list, classify or adjust");
  preview = validateLighting(preview);
  return {preview,text:JSON.stringify({preview:true,bounce:preview.bounce,ceilings:preview.ceilings,environment:preview.environment,fixtures:lightTargets(world,preview).length,
    enabled:lampsOf(preview).filter(l=>l.on && l.power).length,classified:preview.rules?.length ?? 0})};
}
