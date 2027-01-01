// Typed proposal changes, locking rules, and applying changes to a world.

import { updateGroups } from "../core/groups.ts";
import type { AABB, Instance, ObjectVersion, World } from "../core/model.ts";
import {
  cloneInstance,
  sameInstance,
  sameObjectMeta,
  type ObjectMeta,
} from "../store/project.ts";

export type ChangeKind =
  | "set_groups"
  | "add_object"
  | "replace_object"
  | "remove_object"
  | "add_instance"
  | "move_instance"
  | "remove_instance";

export type ChangeStatus = "pending" | "accepted" | "rejected" | "conflict";

export interface ChangeLock {
  type: "object" | "instance" | "groups";
  id: string;
}

export interface ProposalChange {
  id: string;
  kind: ChangeKind;
  summary: string;
  lock: ChangeLock;
  baseGroups?: World["groups"];
  groups?: World["groups"];
  promotions?: { id: string; candidateId: string; evidence: string[]; source?: {instanceId:string; partId:string} }[];
  status: ChangeStatus;
  /** For replace/remove: the object version the proposal was made against. */
  baseObject?: ObjectMeta;
  /** For add/replace: the proposed object version. */
  object?: ObjectMeta;
  /** For move/remove_instance: the instance as it was when proposed. */
  baseInstance?: Instance;
  /** For add/move_instance: the proposed instance. */
  instance?: Instance;
  /** Paired removal when this placement replaces another instance. */
  replaces?: string;
  voxelDelta?: { added: number; removed: number; recolored: number };
  previews: { before?: string; after?: string };
  decision?: { at: string; note?: string; scope?: "groupChange" | "batch" };
  conflict?: string;
}

export interface ProposalRecord {
  procedureChecks?: Array<{id:string; issues:number; examples:string[]; error?:string}>;
  id: string;
  runId: string;
  createdAt: string;
  baseRevision: number;
  summary: string;
  status: "pending" | "accepted" | "rejected" | "partial";
  changes: ProposalChange[];
  /** Changed-region bounds in metres; used to frame review renders on the difference. */
  focusBounds?: AABB;
  reviewAngle?: {yaw:number;elevation:number};
  /** Set when this proposal revises a previous pending proposal. */
  supersedes?: string;
  revision?: import("./revision.ts").Revision;
  reviewViews?: {id:string; camera:import("./selection.ts").SelectionCameraMetres}[];
  findings?: {target:string; finding:string; viewId?:string; ref?:string}[];
  /** Set on an old proposal when a revision supersedes it. */
  supersededBy?: string;
  [key: string]: unknown;
}

export interface LockEntry {
  proposalId: string;
  changeId: string;
  kind: ChangeKind;
}

export type LockMap = Map<string, LockEntry>;

export function lockKey(lock: ChangeLock): string {
  return `${lock.type}:${lock.id}`;
}

export function pendingLockMap(proposals: ProposalRecord[]): LockMap {
  const map: LockMap = new Map();
  for (const p of proposals) {
    for (const c of p.changes ?? []) {
      if (c.status === "pending") {
        const key = lockKey(c.lock);
        if (!map.has(key)) map.set(key, { proposalId: p.id, changeId: c.id, kind: c.kind });
      }
    }
  }
  return map;
}

export function proposalStatus(changes: ProposalChange[]): ProposalRecord["status"] {
  if (changes.some((c) => c.status === "pending")) return "pending";
  const accepted = changes.filter((c) => c.status === "accepted").length;
  if (accepted === changes.length && changes.length > 0) return "accepted";
  if (accepted === 0) return "rejected";
  return "partial";
}

export type ApplyResult = { ok: true } | { ok: false; reason: string; retryable?: boolean };

export type ObjectLoader = (meta: ObjectMeta) => ObjectVersion;

function cloneChange(change: ProposalChange): ProposalChange {
  return JSON.parse(JSON.stringify(change)) as ProposalChange;
}

/**
 * Apply one typed change to an in-memory world. Validates against the current
 * world state; leaves the world untouched on failure.
 */
export function applyChangeToWorld(
  world: World,
  change: ProposalChange,
  loadObject: ObjectLoader,
): ApplyResult {
  const id = change.lock.id;
  switch (change.kind) {
    case "set_groups": {
      if (!change.groups || JSON.stringify(world.groups ?? []) !== JSON.stringify(change.baseGroups)) {
        return { ok: false, reason: "Scene groups have changed since proposal creation." };
      }
      try {
        world.groups = updateGroups({ ...world, groups: [] }, change.groups, []);
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: String(e), retryable: true };
      }
    }
    case "add_object": {
      if (!change.object) return { ok: false, reason: "change has no object" };
      if (world.objects[id]) return { ok: false, reason: `object "${id}" already exists` };
      if (change.object.id !== id) return { ok: false, reason: "object id mismatch" };
      world.objects[id] = loadObject(change.object);
      return { ok: true };
    }
    case "replace_object": {
      if (!change.object) return { ok: false, reason: "change has no object" };
      const current = world.objects[id];
      if (!current) return { ok: false, reason: `object "${id}" no longer exists` };
      if (!sameObjectMeta(current, change.baseObject)) {
        return { ok: false, reason: `object "${id}" changed since the proposal was made` };
      }
      if (sameObjectMeta(current, change.object)) {
        return { ok: false, reason: `object "${id}" already has the proposed version` };
      }
      world.objects[id] = loadObject(change.object);
      return { ok: true };
    }
    case "remove_object": {
      const current = world.objects[id];
      if (!current) return { ok: false, reason: `object "${id}" no longer exists` };
      if (!sameObjectMeta(current, change.baseObject)) {
        return { ok: false, reason: `object "${id}" changed since the proposal was made` };
      }
      if (world.instances.some((i) => i.objectId === id)) {
        return { ok: false, reason: `object "${id}" is still used by placed instances — accept/remove those instance changes first`, retryable: true };
      }
      delete world.objects[id];
      return { ok: true };
    }
    case "add_instance": {
      if (!change.instance) return { ok: false, reason: "change has no instance" };
      if (world.instances.some((i) => i.id === id)) {
        return { ok: false, reason: `instance "${id}" already exists` };
      }
      if (!world.objects[change.instance.objectId]) {
        return {
          ok: false,
          reason: `object "${change.instance.objectId}" is not in the accepted world yet — accept its object change first`,
          retryable: true,
        };
      }
      world.instances.push(cloneInstance(change.instance));
      return { ok: true };
    }
    case "move_instance": {
      if (!change.instance) return { ok: false, reason: "change has no instance" };
      const idx = world.instances.findIndex((i) => i.id === id);
      if (idx < 0) return { ok: false, reason: `instance "${id}" no longer exists` };
      const current = world.instances[idx];
      if (!sameInstance(current, change.baseInstance)) {
        return { ok: false, reason: `instance "${id}" changed since the proposal was made` };
      }
      if (change.instance.objectId !== current.objectId) {
        return { ok: false, reason: `instance "${id}" must keep its object` };
      }
      world.instances[idx] = cloneInstance(change.instance);
      return { ok: true };
    }
    case "remove_instance": {
      const idx = world.instances.findIndex((i) => i.id === id);
      if (idx < 0) return { ok: false, reason: `instance "${id}" no longer exists` };
      if (!sameInstance(world.instances[idx], change.baseInstance)) {
        return { ok: false, reason: `instance "${id}" changed since the proposal was made` };
      }
      if (world.groups?.some(g => g.kind === "collection" && g.instanceIds.includes(id))) {
        return { ok: false, reason: "Update collection membership before removing this placement.", retryable: true };
      }
      world.instances.splice(idx, 1);
      return { ok: true };
    }
    default:
      return { ok: false, reason: `unknown change kind "${String(change.kind)}"` };
  }
}

/**
 * World for the viewport "proposal preview": accepted world plus every pending
 * change of the proposal, applied best-effort.
 */
export function buildPreviewWorld(
  accepted: World,
  proposal: Pick<ProposalRecord,"changes">,
  loadObject: ObjectLoader,
  strict = false,
): World {
  const world: World = {
    palette: accepted.palette.map((p) => ({ ...p })),
    objects: { ...accepted.objects },
    instances: accepted.instances.map(cloneInstance),
    ...(accepted.groups ? { groups: structuredClone(accepted.groups) } : {}),
  };
  if (accepted.metersPerUnit !== undefined) world.metersPerUnit = accepted.metersPerUnit;
  for (const change of [...proposal.changes].sort((a,b) => applyOrder(a) - applyOrder(b))) {
    if (change.status !== "pending") continue;
    const result = applyChangeToWorld(world, cloneChange(change), loadObject);
    if (!result.ok && strict) throw new Error(`Cannot revise ${change.id}: ${result.reason}`);
  }
  return world;
}

/** Order changes so object definitions exist before instances that use them. */
export function applyOrder(change: ProposalChange): number {
  switch (change.kind) {
    case "add_object":
      return 0;
    case "replace_object":
      return 1;
    case "add_instance":
      return 2;
    case "move_instance":
      return 3;
    case "set_groups":
      return 4;
    case "remove_instance":
      return 5;
    case "remove_object":
      return 6;
    default:
      return 6;
  }
}

export { cloneChange };
