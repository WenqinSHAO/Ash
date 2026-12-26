// Named areas can be empty. Collections track placement identity across moves.
// Parent links organize regions by containment and collections by set union.
import { type AABB, type World, unionAABB } from "./model.ts";
import { instanceBoundsMetres } from "./spatial.ts";

interface BaseGroup {
  id: string;
  label: string;
  parentId?: string;
  purpose?: string;
}
export type SceneGroup = BaseGroup & (
  | { kind: "region"; bounds: AABB; keepClear?: boolean }
  | { kind: "collection"; instanceIds: string[] }
);

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;
export const inside = (a: AABB, b: AABB) => b.min.every((v,i) => v >= a.min[i]-1e-8 && b.max[i] <= a.max[i]+1e-8);

function parseGroup(value: unknown): SceneGroup {
  if (!value || typeof value !== "object") throw new Error("Provide a group definition.");
  const { id, label, parentId, purpose, kind, bounds, instanceIds, keepClear } = value as Record<string, unknown>;
  if (typeof id !== "string" || !ID.test(id)) throw new Error("Invalid group id.");
  if (typeof label !== "string" || !label.trim() || label.length > 100) throw new Error(`Invalid label for ${id}.`);
  if (parentId !== undefined && (typeof parentId !== "string" || !ID.test(parentId))) throw new Error("Invalid parentId.");
  if (purpose !== undefined && (typeof purpose !== "string" || purpose.length > 300)) throw new Error("Invalid purpose.");
  const common = { id, label: label.trim(), ...(parentId ? { parentId } : {}), ...(purpose ? { purpose } : {}) };
  if (kind === "collection") {
    if (bounds !== undefined || keepClear !== undefined || !Array.isArray(instanceIds) ||
      !instanceIds.every(i => typeof i === "string")) throw new Error("Collections need instanceIds and no bounds or keepClear.");
    return { ...common, kind, instanceIds: [...new Set<string>(instanceIds)].sort() };
  }
  if (kind !== "region" || instanceIds !== undefined || (keepClear !== undefined && typeof keepClear !== "boolean")) {
    throw new Error("Expected a region with bounds or a collection with instanceIds.");
  }
  const box = bounds as AABB;
  if (![box?.min, box?.max].every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) ||
      box.min.some((v,i) => v >= box.max[i])) throw new Error("Region needs increasing min and max XYZ bounds in metres.");
  return { ...common, kind, bounds: { min: [...box.min], max: [...box.max] }, ...(keepClear ? { keepClear } : {}) };
}

export function updateGroups(world: World, upsert: unknown, remove: unknown): SceneGroup[] {
  if (!Array.isArray(upsert) || !Array.isArray(remove) || !remove.every(id => typeof id === "string")) {
    throw new Error("Expected upsert and remove arrays.");
  }
  const groups = new Map((world.groups ?? []).map(g => [g.id,g]));
  const touched = new Set<string>();
  for (const id of remove) {
    if (!groups.delete(id)) throw new Error(`Unknown group "${id}".`);
    touched.add(id);
  }
  for (const value of upsert) {
    const group = parseGroup(value);
    if (touched.has(group.id)) throw new Error(`Multiple operations on "${group.id}".`);
    touched.add(group.id);
    groups.set(group.id,group);
  }
  const placements = new Set(world.instances.map(i => i.id));
  const checked = new Set<string>();
  const visiting = new Set<string>();
  function visit(g: SceneGroup) {
    if (checked.has(g.id)) return;
    if (visiting.has(g.id)) throw new Error(`Parent cycle at "${g.id}".`);
    visiting.add(g.id);
    if (g.kind === "collection") for (const id of g.instanceIds) {
      if (!placements.has(id)) throw new Error(`Missing placement "${id}" for "${g.id}".`);
    }
    if (g.parentId) {
      const parent = groups.get(g.parentId);
      if (!parent || parent.kind !== g.kind) throw new Error("Parent must exist and have the same kind.");
      if (parent.kind === "region" && g.kind === "region" && !inside(parent.bounds,g.bounds)) {
        throw new Error(`Region "${g.id}" extends outside its parent.`);
      }
      visit(parent);
    }
    visiting.delete(g.id);
    checked.add(g.id);
  }
  for (const g of groups.values()) visit(g);
  return [...groups.values()];
}

// Resolve membership against the requested snapshot. No region caches can
// become stale after a move, model replacement, partial acceptance or undo.
export function resolveGroups(world: World) {
  const groups = world.groups ?? [];
  const children = new Map<string, SceneGroup[]>();
  for (const g of groups) {
    const key = g.parentId ?? "";
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(g);
  }
  const placements = new Map(world.instances.map(i => [i.id, instanceBoundsMetres(world.objects[i.objectId], i, world)]));
  const rows: { group: SceneGroup; depth: number; members: Set<string>; bounds?: AABB }[] = [];
  function visit(group: SceneGroup, depth: number) {
    const members = new Set<string>();
    const row: typeof rows[number] = { group, depth, members };
    rows.push(row);
    if (group.kind === "region") {
      row.bounds = group.bounds;
      for (const [id,b] of placements) if (inside(group.bounds,b)) members.add(id);
    } else for (const id of group.instanceIds) if (placements.has(id)) members.add(id);
    for (const child of children.get(group.id) ?? []) {
      const ids = visit(child, depth + 1);
      if (group.kind === "collection") for (const id of ids) members.add(id);
    }
    if (group.kind === "collection") row.bounds = unionAABB([...members].map(id => placements.get(id)!)) ?? undefined;
    return members;
  }
  for (const root of children.get("") ?? []) visit(root, 0);
  return rows;
}

export function groupSummaries(world: World) {
  if (!world.groups?.length) return [];
  return resolveGroups(world).map(({ group, members, bounds, depth }) => ({
    id: group.id, kind: group.kind, label: group.label, parentId: group.parentId, purpose: group.purpose,
    bounds, depth, count: members.size, keepClear: group.kind === "region" && group.keepClear,
  }));
}
