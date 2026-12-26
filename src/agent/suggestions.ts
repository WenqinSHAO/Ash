// Temporary interpretations of a draft. Neither discovery nor lookup edits it.
import { createHash } from "node:crypto";
import { inside, resolveGroups, type SceneGroup } from "../core/groups.ts";
import { type AABB, type Instance, type World, unionAABB } from "../core/model.ts";
import { boxesWorldBoundsMetres } from "../core/semantic.ts";
import { instanceBoundsMetres } from "../core/spatial.ts";
import type { SelectionGroup } from "./selection.ts";
import type { ProposalRecord } from "./changes.ts";

export interface Signals {
  text?: string;
  selections?: SelectionGroup[];
  modelRefs?: string[];
  initial?: World;
  declined?: Set<string>;
}

// Only learn from a decision on a single promotion, never from rejection
// of the full proposal, supersession, or a bundle of group edits.
export function declinedSuggestions(proposals: ProposalRecord[]) {
  const declined = new Set<string>();
  for (const p of proposals.slice(-32)) {
    if (p.supersededBy) continue;
    for (const c of p.changes ?? []) {
      if (c.decision?.scope !== "groupChange" || c.promotions?.length !== 1) continue;
      const {id,candidateId} = c.promotions[0];
      if (!c.groups?.some(g=>g.id === id) ||
          JSON.stringify(c.groups.filter(g=>g.id !== id)) !== JSON.stringify(c.baseGroups ?? [])) continue;
      if (c.status === "rejected") declined.add(candidateId);
      if (c.status === "accepted") declined.delete(candidateId);
    }
  }
  return declined;
}

type Evidence = "selection" | "named" | "selectedPart" | "selectedMember" | "part" | "row" | "translated" | "built";
export interface Suggestion {
  candidateId: string;
  kind: "region" | "collection";
  label: string;
  bounds: AABB;
  instanceIds: string[];
  evidence: Evidence[];
  source?: { instanceId: string; partId: string };
}

function append<T>(map: Map<string,T[]>, key: string, value: T) {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key,[value]);
}

// Consecutive runs only. Never connect points by skipping intervening members.
function rows(world: World, found: (ids: string[], label: string) => void) {
  for (const axis of [0,1,2]) {
    const lines = new Map<string,Instance[]>();
    for (const inst of world.instances) {
      const fixed = inst.origin.filter((_,i) => i !== axis);
      append(lines, JSON.stringify([inst.objectId,inst.yaw,...fixed]),inst);
    }
    for (const line of lines.values()) {
      if (line.length < 4) continue;
      line.sort((a,b) => a.origin[axis]-b.origin[axis]);
      let start = 0;
      const gap = (i: number) => line[i].origin[axis]-line[i-1].origin[axis];
      for (let end=2; end<=line.length; end++) {
        if (end < line.length && gap(end) === gap(end-1)) continue;
        if (end-start >= 4 && gap(end-1)>0) {
          found(line.slice(start,end).map(i => i.id),line[start].objectId + " · " + "XYZ"[axis] + " axis · " + line[start].id);
        }
        start = end-1;
      }
    }
  }
}

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const keyOf = (kind: Suggestion["kind"], bounds: AABB, ids: string[]) =>
  JSON.stringify(kind === "region" ? [kind,bounds.min,bounds.max] : [kind,ids]);

export function suggestGroups(world: World, signals: Signals = {}): Suggestion[] {
  const instances = new Map(world.instances.map(i => [i.id,i]));
  const boxes = new Map(world.instances.map(i => [i.id, instanceBoundsMetres(world.objects[i.objectId],i,world)]));
  const existing = new Set<string>();
  if (world.groups?.length) for (const row of resolveGroups(world)) {
    if (row.bounds) existing.add(keyOf(row.group.kind,row.bounds,[...row.members].sort()));
  }
  const candidates = new Map<string,Suggestion>();
  const marked = new Set<string>();
  const selectedParts = new Set<string>();
  const text = " " + words(signals.text ?? "") + " ";
  const named = (label: string) => {
    const name = words(label);
    return name.length >= 3 && text.includes(" " + name + " ");
  };

  function add(label: string, ids: string[], evidence: Evidence[], region?: AABB, source?: Suggestion["source"]) {
    if (!region && ids.length < 2) return;
    ids.sort();
    const kind = region ? "region" : "collection";
    const bounds = region ?? unionAABB(ids.map(id => boxes.get(id)!))!;
    const key = keyOf(kind,bounds,ids);
    if (existing.has(key)) return;
    const prev = candidates.get(key);
    if (prev) {
      prev.evidence = [...new Set([...prev.evidence,...evidence])];
      return;
    }
    candidates.set(key,{candidateId:"", kind, label:label.slice(0,100), bounds, instanceIds:ids, evidence, source});
  }

  for (const s of signals.selections ?? []) {
    const raw = s.raw;
    if (raw.kind === "instances") {
      const ids = [...new Set(raw.instanceIds)];
      if (!ids.every(id => instances.has(id))) continue;
      // The library's Place button also selects all copies as context.
      if (ids.every(id => signals.modelRefs?.includes(instances.get(id)!.objectId))) continue;
      for (const id of ids) marked.add(id);
      add(raw.label || "Selected placements",ids,["selection"]);
    }
    if (raw.kind === "part" && raw.instanceId) selectedParts.add(JSON.stringify([raw.instanceId,raw.partId]));
    if (s.pin) marked.add(s.pin.instanceId);
  }

  // Lower-bound search by left edge avoids testing every pair in tiled scenes.
  const sorted = [...boxes].sort((a,b) => a[1].min[0]-b[1].min[0]);
  for (const inst of world.instances) {
    const obj = world.objects[inst.objectId];
    for (const part of obj.parts ?? []) {
      // A single scene box cannot represent the gaps in a disjoint part.
      if (part.boxes.length !== 1) continue;
      const bounds = boxesWorldBoundsMetres(obj,part.boxes,[inst],world)!;
      if (inside(bounds,boxes.get(inst.id)!)) continue;
      let lo = 0, hi = sorted.length;
      while (lo < hi) {
        const mid = (lo+hi) >>> 1;
        if (sorted[mid][1].min[0] < bounds.min[0]-1e-8) lo = mid+1;
        else hi = mid;
      }
      const ids: string[] = [];
      for (let j=lo; j<sorted.length && sorted[j][1].min[0]<=bounds.max[0]+1e-8; j++) {
        const [id,box] = sorted[j];
        if (inside(bounds,box)) ids.push(id);
      }
      const evidence: Evidence[] = ["part"];
      if (selectedParts.has(JSON.stringify([inst.id,part.id]))) evidence.push("selectedPart");
      // Labels often include parenthesized dimensions or a longer note.
      if (named(part.id) || (part.label && named(part.label.split("(",1)[0]))) evidence.push("named");
      if (ids.length < 2 && evidence.length === 1) continue;
      add(part.label || part.id,ids,evidence,bounds,{instanceId:inst.id,partId:part.id});
    }
  }
  const before = new Map(signals.initial?.instances.map(i => [i.id,i]));
  rows(world,(ids,label) => {
    const built = signals.initial && ids.every(id => !before.has(id));
    add(label,ids,built ? ["row","built"] : ["row"]);
  });
  // Independent of batch boundaries. Compare net transforms with the world
  // at turn start, including any pending edits inherited during revision.
  if (signals.initial) {
    const moved = new Map<string,string[]>();
    for (const inst of world.instances) {
      const old = before.get(inst.id);
      if (!old || old.objectId !== inst.objectId || old.yaw !== inst.yaw) continue;
      const delta = inst.origin.map((v,i) => v-old.origin[i]);
      if (delta.some(Boolean)) append(moved,JSON.stringify(delta),inst.id);
    }
    for (const ids of moved.values()) add("Moved together",ids,["translated"]);
  }

  const score = (c: Suggestion) => c.evidence.reduce((sum,e) =>
    sum + ({selection:32,selectedPart:32,named:16,selectedMember:8,translated:4,built:4,part:2,row:1})[e],0);
  for (const c of candidates.values()) {
    if (c.instanceIds.some(id=>marked.has(id))) c.evidence.push("selectedMember");
    const stamp = (id: string) => {
      const inst = instances.get(id)!;
      const obj = world.objects[inst.objectId];
      return [id,inst.objectId,inst.origin,inst.yaw,obj.hash,obj.density];
    };
    // Opaque draft handles expire when the source or any member changes.
    c.candidateId = createHash("sha256").update(JSON.stringify([c.kind,c.bounds,c.source,c.source && stamp(c.source.instanceId),
      c.instanceIds.map(stamp)])).digest("hex").slice(0,16);
  }
  return [...candidates.values()].filter(c => !signals.declined?.has(c.candidateId) ||
    c.evidence.some(e => e === "selection" || e === "selectedPart" || e === "named")).sort((a,b) => score(b)-score(a) ||
    b.instanceIds.length-a.instanceIds.length || a.candidateId.localeCompare(b.candidateId));
}

export function describeSuggestion(c: Suggestion) {
  const {instanceIds,...rest} = c;
  return { ...rest, count:instanceIds.length, sample:instanceIds.slice(0,4) };
}

export function matchesRequest(c: Suggestion) {
  return c.evidence.some(e => e === "named" || e === "selection" || e === "selectedPart" || e === "selectedMember");
}

export function compactSuggestion(c: Suggestion) {
  return {candidateId:c.candidateId, kind:c.kind, label:c.label, count:c.instanceIds.length, evidence:c.evidence};
}

// Choose the tightest unambiguous parent. Authored groups stay untouched.
export function nestRegions(newGroups: SceneGroup[], all: SceneGroup[]) {
  const regions = all.filter(g => g.kind === "region");
  for (const g of newGroups) if (g.kind === "region") {
    const parents = regions.filter(p => inside(p.bounds,g.bounds) && !inside(g.bounds,p.bounds));
    const closest = parents.filter(p => parents.every(q => inside(q.bounds,p.bounds)));
    if (closest.length === 1) g.parentId = closest[0].id;
  }
}
