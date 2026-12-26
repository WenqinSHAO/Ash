import { resolveGroups } from "../core/groups.ts";
import type { AABB, World } from "../core/model.ts";
import type { SelectionGroup } from "./selection.ts";

function touches(a: AABB, b: AABB) {
  return a.min.every((v,i) => v <= b.max[i] && a.max[i] >= b.min[i]);
}

// Rank against this turn's draft. Never persist a rank, reorder the query
// pages or mutate the authored hierarchy in response to a selection.
export function sceneFocus(world: World, selections: SelectionGroup[],
  selection?: { instanceId?: string; objectId?: string }, modelRefs: string[] = []) {
  const placements = new Set<string>();
  const models = new Set(modelRefs);
  const named = new Set<string>();
  const boxes: AABB[] = [];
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
  const shown = ranked.slice(0,20);
  return { placements, models, groups: shown, total: groups.length, targeted };
}
