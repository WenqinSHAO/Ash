// Extended SDK for SDK-first and Hybrid. The current draft and its locks are read-only.
import {readFileSync,writeFileSync} from "node:fs";
import {applyPlacements} from "/ash/core/placements.ts";
import {world} from "/ash/sdk/index.mjs";
export * from "/ash/sdk/index.mjs";
const locks=new Set(JSON.parse(readFileSync("/scene/locks.json","utf8")));

export function previewEdits(base,ops) {
  const {instances,groups}=applyPlacements(base,ops,60,locks);
  return {...base,instances,groups};
}

// This produces data for Studio. Only edit_scene can change the turn draft.
export function writeEdits(file,ops) {
  const data=JSON.stringify(ops);
  previewEdits(world,JSON.parse(data));
  writeFileSync(file,data);
}
