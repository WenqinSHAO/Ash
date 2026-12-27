// Shared by the studio and agent. Keep this module browser-safe.
import type { Lamp, Lighting } from "./lighting.ts";
import type { PartBox } from "./semantic.ts";
import type { World } from "./model.ts";

export const daylight: Lighting = {sky:.78,sun:.52,azimuth:310,elevation:40,haze:0,shadows:true,bounce:1,ceilings:true};
export interface FixtureRule {
  objectId: string;
  parts?: string[];
  boxes?: PartBox[];
  hash?: string;
  exclude?: boolean;
}

export interface Fixture {
  instanceId: string;
  objectId: string;
  parts: string[];
  automatic?: boolean;
}

// Prefer emitter annotations over the surrounding hardware. Never match
// "light grey", a switch or an architectural lantern from free-form prose.
export function fixtures(world: Pick<World,"instances"|"objects">, rules: FixtureRule[] = []): Fixture[] {
  const byModel = new Map(rules.map(r=>[r.objectId,r]));
  const fixtures: Fixture[] = [];
  for (const {id:instanceId,objectId} of world.instances) {
    const obj = world.objects[objectId];
    if (!obj) continue;
    const named = /\b(lamps?|streetlamps?|lampposts?|lanterns?|sconces?|chandeliers?|lights?|luminaires?|bulbs?)\b/i;
    const name = (objectId+" "+obj.name).replaceAll("_"," ");
    const parts = obj.parts ?? [];
    const rule = byModel.get(objectId);
    if (rule) {
      if (rule.exclude || rule.hash && obj.hash !== rule.hash ||
          rule.parts?.some(id=>!parts.some(p=>p.id===id))) continue;
      fixtures.push({instanceId,objectId,parts:rule.parts ?? [],...(rule.boxes ? {automatic:true} : {})});
      continue;
    }
    const bulbs = parts.filter(p => /^(bulb|light|emitter|led|flame|globe)s?$/i.test(p.id.split(/[:._-]/).at(-1)!) ||
      /^(bulb|lights?|emitter|led|flame)$/i.test(p.kind));
    if (bulbs.length) {
      fixtures.push({instanceId,objectId,parts:bulbs.map(p => p.id)});
    } else if (named.test(name) && !/\b(switch|outlet|socket|panel|control|sensor|grey|gray)\b/i.test(name)) {
      const heads = parts.filter(p => /(^|[:._-])(head|shade|diffuser)$/i.test(p.id));
      fixtures.push({instanceId,objectId,parts:heads.map(p => p.id),...(heads.length ? {} : {automatic:true})});
    }
  }
  return fixtures;
}

// Custom anchors (pins, whole objects) are also controllable, even for
// models that were never classified as fixtures.
export function lightTargets(world: Pick<World,"instances"|"objects">, light: Lighting) {
  const found = fixtures(world,light.rules);
  const known = new Set(found.map(f=>f.instanceId));
  const configured = new Set(lampsOf(light).map(l=>l.instanceId));
  for (const {id,objectId} of world.instances) {
    if (!known.has(id) && configured.has(id)) found.push({instanceId:id,objectId,parts:[]});
  }
  return found;
}

export function lampsOf(light: Lighting): Lamp[] {
  return light.lamps ?? (light.lamp ? [light.lamp] : []);
}

export function anchorKey(lamp: Pick<Lamp,"instanceId"|"partId"|"voxel"|"automatic">) {
  return JSON.stringify([lamp.instanceId,lamp.partId,lamp.voxel,!!lamp.automatic]);
}

export function withLamps(light: Lighting, lamps: Lamp[]): Lighting {
  const {lamp:_,lamps:__,...rest} = light;
  if (lamps.length > 1024) throw Error("Up to 1024 light anchors per view. Narrow the selection.");
  return lamps.length === 1 ? {...rest,lamp:lamps[0]} : lamps.length ? {...rest,lamps} : rest;
}

// A configured source takes precedence over inference for that placement.
// Batch-off leaves custom anchors and individual powers intact.
export function switchFixtures(light: Lighting, targets: Fixture[], on?: boolean, power?: number) {
  const ids = new Set(targets.map(f => f.instanceId));
  const existing = new Set<string>();
  const lamps = lampsOf(light).map(l => {
    if (!ids.has(l.instanceId)) return l;
    existing.add(l.instanceId);
    return {...l,on:on ?? l.on,power:power ?? l.power};
  });
  for (const target of targets) {
    if (existing.has(target.instanceId) || on === false && power === undefined) continue;
    const {instanceId,parts,automatic} = target;
    for (const partId of parts.length ? parts : [undefined]) {
      lamps.push({instanceId,partId,automatic,on:on ?? true,power:power ?? 1.6});
    }
  }
  return withLamps(light,lamps);
}
