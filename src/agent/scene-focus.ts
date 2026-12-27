import { inside, resolveGroups } from "../core/groups.ts";
import {instanceBoundsMetres} from "../core/spatial.ts";
import type { AABB, World } from "../core/model.ts";
import type { ProposalChange } from "./changes.ts";
import type { SelectionGroup } from "./selection.ts";

// Only distinctive whole tokens. Never assign a group rule from a fuzzy label.
const generic=new Set("area scene whole image reference mark marks model object room street road house building floor wall door window tree place group part light layout block view north south east west left right front back".split(" "));
export function nameTokens(value:string) {
  return new Set(value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().split(/[^\p{L}\p{N}]+/u)
    .filter(w=>(w.length>=4 || /[\p{Script=Han}]/u.test(w)) && !generic.has(w)));
}

function touches(a: AABB, b: AABB) {
  return a.min.every((v,i) => v <= b.max[i] && a.max[i] >= b.min[i]);
}

// Rank against this turn's draft. Never persist a rank, reorder the query
// pages or mutate the authored hierarchy in response to a selection.
export function sceneFocus(world: World, selections: SelectionGroup[],
  selection?: { instanceId?: string; objectId?: string }, modelRefs: string[] = [],
  request = "", changes: ProposalChange[] = []) {
  const placements = new Set<string>();
  const models = new Set(modelRefs);
  const named = new Set<string>();
  const boxes: AABB[] = [];
  // Match complete scene identifiers, never substrings like "bed" in "bedroom".
  const words = new Set(request.toLowerCase().match(/[a-z0-9_#]+(?:[.-][a-z0-9_#]+)*/g) ?? []);
  const mentions = (id: string) => words.has(id.toLowerCase());
  if (words.size) {
    for (const id of Object.keys(world.objects)) if (mentions(id)) models.add(id);
    for (const i of world.instances) if (mentions(i.id)) placements.add(i.id);
  }
  for (const c of changes) {
    if (c.lock.type === "object") models.add(c.lock.id);
    if (c.lock.type === "instance") {
      placements.add(c.lock.id);
      const model = c.instance?.objectId ?? c.baseInstance?.objectId;
      if (model) models.add(model);
    }
  }
  const normalized = " " + request.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, " ") + " ";
  for (const g of world.groups ?? []) {
    const label = g.label.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, " ").trim();
    if (mentions(g.id) || (label && normalized.includes(" " + label + " "))) named.add(g.id);
  }
  if (selection?.instanceId) placements.add(selection.instanceId);
  if (selection?.objectId) models.add(selection.objectId);
  for (const s of selections) {
    const raw = s.raw;
    if (raw.kind === "group") named.add(raw.groupId);
    if (raw.kind === "instances") for (const id of raw.instanceIds) placements.add(id);
    if (raw.kind === "object") for (const id of raw.objectIds) models.add(id);
    if (raw.kind === "part") {
      models.add(raw.objectId);
      if (raw.instanceId) placements.add(raw.instanceId);
    }
    for (const hit of s.hits ?? []) placements.add(hit.instanceId);
    if (s.boundsMetres) boxes.push(s.boundsMetres);
  }
  // In a large scene "cathedral area" may refer to a family such as
  // cathedral-facade + cathedral-choir. Ignore broad or ambiguous matches.
  if(world.instances.length>40 && !placements.size && !models.size && !named.size && !selections.length) {
    const terms=nameTokens(request);
    const matches=Object.values(world.objects).filter(o=>
      [...nameTokens(o.id+" "+o.name)].some(t=>terms.has(t)));
    if(matches.length && matches.length<=6) {
      const ids=new Set(matches.map(m=>m.id));
      const hits=world.instances.filter(i=>ids.has(i.objectId));
      if(hits.length<=12) for(const i of hits) {
        placements.add(i.id);
        boxes.push(instanceBoundsMetres(world.objects[i.objectId],i,world));
      }
    }
  }
  const groups = world.groups?.length ? resolveGroups(world) : [];
  const byId = new Map(groups.map(r => [r.group.id, r]));
  const ancestors = new Set<string>();
  const members = new Set<string>();
  for (const id of named) {
    const row = byId.get(id);
    if (!row) continue;
    if (row.bounds) boxes.push(row.bounds);
    for (const member of row.members) members.add(member);
    let parent = row.group.parentId;
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = byId.get(parent)?.group.parentId;
    }
  }
  // Large collections are retrieved on demand. A few selected placements
  // should not expand into hundreds of unrelated model descriptions.
  if (members.size <= 8) for (const id of members) placements.add(id);
  const memberModels = new Set<string>();
  for (const inst of world.instances) {
    if (placements.has(inst.id)) models.add(inst.objectId);
    if (members.has(inst.id)) memberModels.add(inst.objectId);
  }
  if (memberModels.size <= 8) for (const id of memberModels) models.add(id);
  const targeted = named.size > 0 || placements.size > 0 || models.size > 0;
  const ranked = groups.map(row => {
    const { group, bounds } = row;
    let rank = 5;
    if (named.has(group.id)) rank = 0;
    else if (group.kind === "region" && group.keepClear && boxes.some(b => touches(b,group.bounds))) rank = 1;
    else if (ancestors.has(group.id)) rank = 2;
    else if (group.parentId && named.has(group.parentId)) rank = 3;
    else if (targeted && ((bounds && boxes.some(b => touches(b,bounds))) ||
        [...row.members].some(id => placements.has(id) || members.has(id)))) rank = 4;
    return { ...row, rank };
  });
  if (targeted) ranked.sort((a,b) => a.rank - b.rank);
  // Only actual membership, named groups and containing regions confer rules.
  // Nearby groups can be useful for geometry without sharing design constraints.
  const groupIds = new Set<string>();
  for (const { group, members } of groups) {
    if (named.has(group.id) || ancestors.has(group.id) || [...members].some(id => placements.has(id)) ||
        (group.kind === "region" && boxes.some(b => inside(group.bounds,b)))) groupIds.add(group.id);
  }
  const shown = ranked.slice(0,20);
  return { placements, models, groupIds, groups: shown, total: groups.length, targeted };
}
