// A review item is a projection of the stored operations. Old proposals need no migration.
import type { World } from "../core/model.ts";
import type { ProposalChange, ProposalRecord } from "./changes.ts";

export function reviewGroups(p: ProposalRecord): ProposalChange[][] {
  const groups = new Map(p.changes.map(c => [c.id, [c]]));
  function link(a: ProposalChange, b?: ProposalChange) {
    if (!b || a.status !== b.status) return; // honour already split decisions from older clients
    const left = groups.get(a.id)!, right = groups.get(b.id)!;
    if (left === right) return;
    const [large, small] = left.length >= right.length ? [left, right] : [right, left];
    large.push(...small);
    for (const c of small) groups.set(c.id, large);
  }
  const models = new Map(p.changes.filter(c => c.lock.type === "object").map(c => [c.lock.id, c]));
  const added = p.changes.filter(c => c.kind === "add_instance");
  const removed = p.changes.filter(c => c.kind === "remove_instance");
  const memberships = p.changes.find(c => c.kind === "set_groups");
  const members = (groups: World["groups"]) => new Set(groups?.flatMap(g => g.kind === "collection" ? g.instanceIds : []));
  const before = members(memberships?.baseGroups), after = members(memberships?.groups);
  for (const c of added) {
    const id = c.instance!.objectId;
    const model = models.get(id);
    if (model?.kind === "add_object") link(c, model);
    if (after.has(c.lock.id)) link(c, memberships);
    if (c.replaces) link(c, removed.find(r => r.lock.id === c.replaces));
    // Legacy edits often regenerated a placement id during a one-for-one model refinement.
    if (model?.kind === "replace_object" && added.filter(a => a.instance?.objectId === id).length === 1) {
      const old = removed.filter(r => r.baseInstance?.objectId === id);
      if (old.length === 1 && (!c.replaces || c.replaces === old[0].lock.id) && !added.some(a => a !== c && a.replaces === old[0].lock.id)) {
        link(c, old[0]);
        link(c, model);
      }
    }
  }
  for (const c of removed) {
    const model = models.get(c.baseInstance!.objectId);
    if (model?.kind === "remove_object") link(c, model);
    if (before.has(c.lock.id)) link(c, memberships);
  }
  // Preserve proposal order regardless of the order links were discovered.
  const ordered = new Map<ProposalChange[], ProposalChange[]>();
  for (const c of p.changes) {
    const group = groups.get(c.id)!;
    if (!ordered.has(group)) ordered.set(group, []);
    ordered.get(group)!.push(c);
  }
  return [...ordered.values()];
}

export function reviewItems(p: ProposalRecord, world: World) {
  const cm = (n: number) => +(n * 100).toFixed(2);
  // Only live decisions get live placement counts. Historical cards must
  // not imply that placements added later were part of an earlier proposal.
  const placements = new Map<string, string[]>();
  if (p.status === "pending") {
    for (const i of world.instances) {
      if (!placements.has(i.objectId)) placements.set(i.objectId, []);
      placements.get(i.objectId)!.push(i.id);
    }
  }
  return reviewGroups(p).map(changes => {
    const first = changes[0];
    const models = changes.filter(c => c.lock.type === "object");
    const placed = changes.filter(c => c.lock.type === "instance");
    const added = placed.find(c => c.kind === "add_instance");
    const removed = placed.find(c => c.kind === "remove_instance");
    const modelIds = new Set(models.map(c => c.lock.id));
    const affected = new Set(placed.map(c => c.lock.id));
    if (first.status === "pending") {
      for (const id of modelIds) for (const instance of placements.get(id) ?? []) affected.add(instance);
    }
    const verb = added && removed ? "Replace" : ({
      add_object: "Create", replace_object: "Refine", remove_object: "Delete model",
      add_instance: "Place", move_instance: "Move", remove_instance: "Remove", set_groups: "Organize",
    })[first.kind];
    const subject = added && removed ? added.instance!.objectId :
      first.kind === "set_groups" ? "scene groups" : first.lock.id;
    const title = models.length > 1 || (placed.length > 1 && changes.some(c => c.kind === "set_groups"))
      ? "Linked edits · " + changes.length + " operations"
      : verb + " " + subject.replace(/[-_]+/g, " ");
    const details: string[] = [];
    for (const c of models) {
      const dims = (m: NonNullable<ProposalChange["object"]>) => [m.w,m.d,m.h].map(v => cm(v/m.density)).join(" × ");
      const old = c.baseObject, next = c.object;
      if (old && next) {
        const delta = c.voxelDelta;
        if (delta && (delta.added || delta.removed || delta.recolored)) {
          details.push("Voxels · " + [delta.added && delta.added + " added", delta.removed && delta.removed + " removed",
            delta.recolored && delta.recolored + " recolored"].filter(Boolean).join(", "));
        } else if (dims(old) !== dims(next)) details.push(dims(old) + " → " + dims(next) + " cm");
        else details.push(old.stats.voxels === next.stats.voxels ? "Model updated · " + dims(next) + " cm" :
          old.stats.voxels + " → " + next.stats.voxels + " voxels");
        const count = first.status === "pending" ? placements.get(c.lock.id)?.length ?? 0 : 0;
        if (count > 1) details.push("Shared model · affects all " + count + " placements");
      } else if (next) details.push(dims(next) + " cm");
    }
    const a = removed?.baseInstance ?? first.baseInstance, b = added?.instance ?? first.instance;
    if (a && b && (first.kind === "move_instance" || (added && removed && placed.length === 2))) {
      const delta = b.origin.map((v,k) => cm((v-a.origin[k]) * (world.metersPerUnit ?? 1)));
      if (delta.some(Boolean)) details.push(delta.map((v,k) => v ? "XYZ"[k] + " " + (v > 0 ? "+" : "") + v + " cm" : "").filter(Boolean).join("  "));
      if (a.yaw !== b.yaw) details.push(a.yaw + "° → " + b.yaw + "°");
      if (a.id !== b.id) details.push(a.id + " → " + b.id);
    } else if (placed.length > 1) details.push(placed.length + " placement edits");
    const grouping = changes.find(c => c.kind === "set_groups");
    if (grouping) details.push(grouping.summary);
    return { id:first.id, changeIds:changes.map(c => c.id), status:first.status, title,
      detail:details.join(" · ") || first.summary, affected:[...affected] };
  });
}
