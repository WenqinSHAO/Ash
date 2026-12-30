// Shared by the Studio draft and local workspace simulations. No storage or tool access.
import {instanceScale, rotatedDims, type ObjectVersion, type World, type Yaw} from "./model.ts";

const INSTANCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_#.-]{0,63}$/;

export function parseNumberTriple(v: unknown, label: string): [number, number, number] {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error(`${label} must be [x, y, z] numbers`);
  }
  return [v[0] as number, v[1] as number, v[2] as number];
}

function parseYaw(v: unknown, fallback: Yaw = 0): Yaw {
  if (v === undefined || v === null) return fallback;
  if (v !== 0 && v !== 90 && v !== 180 && v !== 270) {
    throw new Error(`yaw must be 0, 90, 180 or 270 (got ${JSON.stringify(v)})`);
  }
  return v;
}

function parseAnchor(v: unknown, fallback: "origin" | "ground-center" = "ground-center"): "origin" | "ground-center" {
  if (v === undefined || v === null) return fallback;
  if (v !== "origin" && v !== "ground-center") {
    throw new Error(`anchor must be "origin" or "ground-center" (got ${JSON.stringify(v)})`);
  }
  return v;
}

function originFor(world: World, object: ObjectVersion, atMetres: [number, number, number], yaw: Yaw, anchor: "origin" | "ground-center"): [number, number, number] {
  const mpu = world.metersPerUnit ?? 1;
  const x = Math.round(atMetres[0] / mpu);
  const y = Math.round(atMetres[1] / mpu);
  const z = Math.round(atMetres[2] / mpu);
  if (![x,y,z].every(Number.isSafeInteger)) throw new Error("Placement outside the supported coordinate range.");
  if (anchor === "origin") return [x, y, z];
  const { rw, rd } = rotatedDims(object, yaw);
  const scale = instanceScale(object, world);
  return [x - Math.floor((rw * scale) / 2), y - Math.floor((rd * scale) / 2), z];
}

export function applyPlacements(world: World, input: unknown, limit = 60,
  locks?: Pick<ReadonlySet<string>, "has">) {
  const lockedBy = (type: "instance" | "object", id: string) => locks?.has(type + ":" + id);
  if (!Array.isArray(input) || !input.length) throw Error("edit_scene needs a non-empty `ops` array.");
  const ops: Record<string, unknown>[] = [];
  const instances = world.instances.slice();
  const previousGroups = world.groups ?? [];
  const usedIds = new Set(instances.map(inst => inst.id));
  const created: string[] = [];
  const updated: string[] = [];
  const removed: string[] = [];
  for (const op of input) {
    if (!op || typeof op !== "object" || Array.isArray(op)) throw new Error("each op must be an object");
    const count = op.count ?? 1;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || ops.length + count > limit) {
      throw new Error(`at most ${limit} ops per edit_scene call, with positive integer counts`);
    }
    if (count === 1) { ops.push(op); continue; }
    if (op.op !== "place" || op.id !== undefined) throw new Error("Only place without an explicit id can repeat.");
    const start = parseNumberTriple(op.at, "at");
    const spacing = parseNumberTriple(op.spacing, "spacing");
    if (!spacing.some(Boolean)) throw new Error("Repeated placements need nonzero spacing.");
    for (let j = 0; j < count; j++) ops.push({ ...op, at: start.map((v, k) => v + j * spacing[k]) });
  }
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const kind = op.op;
    if (kind === "place") {
      const objectId = typeof op.objectId === "string" ? op.objectId : "";
      const object = world.objects[objectId];
      if (lockedBy("object", objectId)) {
        throw new Error(`ops[${i}]: object "${objectId}" is locked by a pending change and cannot be used by new instances`);
      }
      if (!Object.hasOwn(world.objects, objectId) || !object) {
        throw new Error(`ops[${i}]: object "${objectId}" does not exist in the draft`);
      }
      const at = parseNumberTriple(op.at, `ops[${i}].at`);
      const yaw = parseYaw(op.yaw);
      const anchor = parseAnchor(op.anchor, "ground-center");
      let id: string;
      if (op.id !== undefined) {
        if (typeof op.id !== "string" || !INSTANCE_ID_RE.test(op.id)) throw new Error(`ops[${i}]: invalid instance id`);
        if (usedIds.has(op.id)) throw new Error(`ops[${i}]: instance "${op.id}" already exists`);
        if (lockedBy("instance", op.id)) throw new Error(`ops[${i}]: instance "${op.id}" is locked by a pending change`);
        id = op.id;
      } else {
        let n = 1;
        while (usedIds.has(`${objectId}#${n}`) || lockedBy("instance", `${objectId}#${n}`)) n++;
        id = `${objectId}#${n}`;
      }
      const origin = originFor(world, object, at, yaw, anchor);
      instances.push({ id, objectId, origin, yaw });
      usedIds.add(id);
      created.push(id);
    } else if (kind === "move") {
      const instanceId = typeof op.instanceId === "string" ? op.instanceId : "";
      const idx = instances.findIndex((inst) => inst.id === instanceId);
      if (idx < 0) throw new Error(`ops[${i}]: instance "${instanceId}" does not exist`);
      if (lockedBy("instance", instanceId)) {
        throw new Error(`ops[${i}]: instance "${instanceId}" is locked by a pending change`);
      }
      const current = instances[idx];
      const object = world.objects[current.objectId];
      if (!object) throw new Error(`ops[${i}]: object "${current.objectId}" no longer exists`);
      const at = parseNumberTriple(op.at, `ops[${i}].at`);
      const yaw = parseYaw(op.yaw, current.yaw);
      const anchor = parseAnchor(op.anchor, "ground-center");
      const origin = originFor(world, object, at, yaw, anchor);
      instances[idx] = { id: current.id, objectId: current.objectId, origin, yaw };
      updated.push(instanceId);
    } else if (kind === "remove") {
      const instanceId = typeof op.instanceId === "string" ? op.instanceId : "";
      const idx = instances.findIndex((inst) => inst.id === instanceId);
      if (idx < 0) throw new Error(`ops[${i}]: instance "${instanceId}" does not exist`);
      if (lockedBy("instance", instanceId)) {
        throw new Error(`ops[${i}]: instance "${instanceId}" is locked by a pending change`);
      }
      instances.splice(idx, 1);
      usedIds.delete(instanceId);
      removed.push(instanceId);
    } else {
      throw new Error(`ops[${i}]: unknown op "${String(kind)}" (use place, move or remove)`);
    }
  }
  const groups = removed.length ? previousGroups.map(g => g.kind === "collection" ?
    { ...g, instanceIds: g.instanceIds.filter(id => usedIds.has(id)) } : g) : previousGroups;
  const membershipChanged = groups !== previousGroups && JSON.stringify(groups) !== JSON.stringify(previousGroups);
  if (membershipChanged && locks?.has("groups:scene")) throw Error("Collection membership is locked by another proposal.");
  return { instances, groups, created, updated, removed, membershipChanged };
}
