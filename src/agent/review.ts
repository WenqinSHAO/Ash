// Human review actions: accept / reject individual changes or all remaining.

import type { World } from "../core/model.ts";
import { cloneInstance, type ProjectStore } from "../store/project.ts";
import {
  applyChangeToWorld,
  applyOrder,
  proposalStatus,
  type ProposalChange,
  type ProposalRecord,
} from "./changes.ts";

export interface ReviewResult {
  ok: boolean;
  error?: string;
  revision?: number;
  proposal?: ProposalRecord;
}

function loadProposal(store: ProjectStore, proposalId: string): ProposalRecord | null {
  const raw = store.getProposal(proposalId);
  if (!raw) return null;
  const p = raw as unknown as ProposalRecord;
  if (!Array.isArray(p.changes)) p.changes = [];
  return p;
}

function save(store: ProjectStore, p: ProposalRecord): void {
  p.status = proposalStatus(p.changes);
  store.saveProposal(p as unknown as Record<string, unknown> & { id: string });
}

function cloneWorld(world: World): World {
  const copy: World = {
    palette: world.palette.map((x) => ({ ...x })),
    objects: { ...world.objects },
    instances: world.instances.map(cloneInstance),
    ...(world.groups ? { groups: structuredClone(world.groups) } : {}),
  };
  if (world.metersPerUnit !== undefined) copy.metersPerUnit = world.metersPerUnit;
  return copy;
}

export function acceptChange(
  store: ProjectStore,
  proposalId: string,
  changeId: string,
  opts: { note?: string } = {},
): ReviewResult {
  const p = loadProposal(store, proposalId);
  if (!p) return { ok: false, error: `proposal "${proposalId}" not found` };
  const change = p.changes.find((c) => c.id === changeId);
  if (!change) return { ok: false, error: `change "${changeId}" not found` };
  if (change.status !== "pending") return { ok: false, error: `change "${changeId}" is already ${change.status}` };

  const world = store.loadCurrentWorld();
  const res = applyChangeToWorld(world, change, (meta) => store.loadObjectVersion(meta));
  if (!res.ok) {
    if (res.retryable) {
      // Dependency order (e.g. the object change has not been accepted yet):
      // leave this change pending so the user can accept the other one first.
      return { ok: false, error: res.reason, proposal: p };
    }
    change.status = "conflict";
    change.conflict = res.reason;
    change.decision = { at: new Date().toISOString(), ...(opts.note ? { note: opts.note } : {}) };
    save(store, p);
    return { ok: false, error: res.reason, proposal: p };
  }
  const revision = store.addRevision(world, {
    reason: `Accept: ${change.summary}`,
    proposalId,
    changeId,
  });
  change.status = "accepted";
  change.decision = { at: new Date().toISOString(), ...(opts.note ? { note: opts.note } : {}),
    ...(change.promotions ? { scope:"groupChange" } : {}) };
  delete change.conflict;
  save(store, p);
  return { ok: true, revision, proposal: p };
}

export function rejectChange(
  store: ProjectStore,
  proposalId: string,
  changeId: string,
  opts: { note?: string } = {},
): ReviewResult {
  const p = loadProposal(store, proposalId);
  if (!p) return { ok: false, error: `proposal "${proposalId}" not found` };
  const change = p.changes.find((c) => c.id === changeId);
  if (!change) return { ok: false, error: `change "${changeId}" not found` };
  if (change.status !== "pending") return { ok: false, error: `change "${changeId}" is already ${change.status}` };
  change.status = "rejected";
  change.decision = { at: new Date().toISOString(), ...(opts.note ? { note: opts.note } : {}),
    ...(change.promotions ? { scope:"groupChange" } : {}) };
  save(store, p);
  return { ok: true, proposal: p };
}

export function acceptChanges(
  store: ProjectStore,
  proposalId: string,
  changeIds: string[],
  opts: { note?: string; label?: string; all?: boolean } = {},
): ReviewResult {
  const p = loadProposal(store, proposalId);
  if (!p) return { ok: false, error: `proposal "${proposalId}" not found` };
  if (!Array.isArray(changeIds) || changeIds.length === 0) {
    return { ok: false, error: "no change ids given", proposal: p };
  }
  const unique = [...new Set(changeIds)];
  const selected: ProposalChange[] = [];
  for (const id of unique) {
    const change = p.changes.find((c) => c.id === id);
    if (!change) return { ok: false, error: `change "${id}" not found`, proposal: p };
    if (change.status !== "pending") return { ok: false, error: `change "${id}" is already ${change.status}`, proposal: p };
    selected.push(change);
  }
  const ordered = [...selected].sort((a, b) => applyOrder(a) - applyOrder(b));
  const current = store.loadCurrentWorld();
  const draft = cloneWorld(current);
  for (const change of ordered) {
    const res = applyChangeToWorld(draft, change, (meta) => store.loadObjectVersion(meta));
    if (!res.ok) {
      if (!res.retryable) {
        change.status = "conflict";
        change.conflict = res.reason;
        change.decision = { at: new Date().toISOString() };
        save(store, p);
      }
      return { ok: false, error: `Change ${change.id} (${change.summary}): ${res.reason}`, proposal: p };
    }
  }
  const reason =
    opts.label ??
    (ordered.length === 1
      ? `Accept: ${ordered[0].summary}`
      : `Accept: ${ordered.map((c) => c.summary).join(" · ")}`);
  const revision = store.addRevision(draft, {
    reason: reason.slice(0, 500),
    proposalId,
  });
  const at = new Date().toISOString();
  for (const change of ordered) {
    change.status = "accepted";
    change.decision = { at, ...(opts.note ? { note: opts.note } : {}),
      ...(change.promotions ? { scope:opts.all || selected.length > 1 ? "batch" : "groupChange" } : {}) };
    delete change.conflict;
  }
  save(store, p);
  return { ok: true, revision, proposal: p };
}

export function acceptAllRemaining(store: ProjectStore, proposalId: string): ReviewResult {
  const p = loadProposal(store, proposalId);
  if (!p) return { ok: false, error: `proposal "${proposalId}" not found` };
  const pending = p.changes.filter((c) => c.status === "pending");
  if (pending.length === 0) return { ok: false, error: "no pending changes remain", proposal: p };
  return acceptChanges(store, proposalId, pending.map((c) => c.id), { label: `Accept all: ${p.summary}`, all:true });
}

export function rejectChanges(
  store: ProjectStore,
  proposalId: string,
  changeIds: string[],
  opts: { note?: string; all?: boolean } = {},
): ReviewResult {
  const p = loadProposal(store, proposalId);
  if (!p) return { ok: false, error: `proposal "${proposalId}" not found` };
  if (!Array.isArray(changeIds) || changeIds.length === 0) {
    return { ok: false, error: "no change ids given", proposal: p };
  }
  const unique = [...new Set(changeIds)];
  const selected: ProposalChange[] = [];
  for (const id of unique) {
    const change = p.changes.find((c) => c.id === id);
    if (!change) return { ok: false, error: `change "${id}" not found`, proposal: p };
    if (change.status !== "pending") return { ok: false, error: `change "${id}" is already ${change.status}`, proposal: p };
    selected.push(change);
  }
  const at = new Date().toISOString();
  for (const change of selected) {
    change.status = "rejected";
    change.decision = { at, ...(opts.note ? { note: opts.note } : {}),
      ...(change.promotions ? { scope:opts.all || selected.length > 1 ? "batch" : "groupChange" } : {}) };
  }
  save(store, p);
  return { ok: true, proposal: p };
}

export function rejectAllRemaining(store: ProjectStore, proposalId: string): ReviewResult {
  const p = loadProposal(store, proposalId);
  if (!p) return { ok: false, error: `proposal "${proposalId}" not found` };
  const pending = p.changes.filter((c) => c.status === "pending");
  if (pending.length === 0) return { ok: false, error: "no pending changes remain", proposal: p };
  return rejectChanges(store, proposalId, pending.map((c) => c.id), { all:true });
}

export function pendingChanges(p: ProposalRecord): ProposalChange[] {
  return p.changes.filter((c) => c.status === "pending");
}
