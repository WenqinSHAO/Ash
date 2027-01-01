// Context derived from Ash records. Scene facts stay in the scene. The brief
// stores only durable instructions, in the user's own words.
import type { World } from "../core/model.ts";
import { newId, type ChatMessage, type ProjectStore, type ReferenceMeta } from "../store/project.ts";
import type { ProposalRecord } from "./changes.ts";
import type { sceneFocus } from "./scene-focus.ts";

export interface Instruction {
  id: string;
  scope: string; // project, model:<id> or group:<id>
  text: string;
  source?: string;
}

export interface Brief {
  version: number;
  entries: Instruction[];
  previous?: Instruction[];
  suggestions?: (Instruction & {replaces?: Instruction})[];
}

export function changeBrief(store: ProjectStore, world: World, input: Record<string, unknown>, source?: ChatMessage) {
  const brief = store.loadBrief();
  const suggestions = brief.suggestions ?? [];
  const suggestion = suggestions.find(s => s.id === input.suggestionId);
  if (input.suggestionId !== undefined && (!suggestion || source || !["save","dismiss"].includes(String(input.action))))
    throw Error("Unknown instruction suggestion.");
  const remaining = suggestions.filter(s => s !== suggestion);
  if (input.action === "dismiss" && suggestion) {
    store.saveBrief({...brief,version:brief.version+1,suggestions:remaining});
    return;
  }
  const { action, scope = suggestion?.scope ?? "project" } = input;
  const id = suggestion ? suggestion.replaces?.id : input.id;
  const entries = [...brief.entries];
  const index = entries.findIndex(e => e.id === id);
  if (source && (action !== "save" || source.role !== "user")) throw Error("Only save explicit user instructions.");
  if (action === "undo") {
    if (!brief.previous) throw Error("Nothing to undo.");
    store.saveBrief({ version:brief.version+1, entries:brief.previous, suggestions });
    return;
  }
  if (suggestion?.replaces && (entries[index]?.text !== suggestion.replaces.text ||
      entries[index].scope !== suggestion.replaces.scope || scope !== suggestion.replaces.scope))
    throw Error("The original instruction changed. Dismiss this suggestion and edit the active instruction directly.");
  if (id !== undefined && index < 0) throw Error("Unknown instruction.");
  let entry: Instruction | undefined;
  if (action === "remove" && index >= 0) {
    entries.splice(index,1);
  } else if (action === "save") {
    const value = input.text ?? suggestion?.text;
    const text = typeof value === "string" ? value.trim() : "";
    if (!text || text.length > 360) throw Error("Use a short instruction (1–360 characters).");
    if (source && !source.text.includes(text)) throw Error("Quote the current user message exactly.");
    if (typeof scope !== "string" || !(scope === "project" ||
        (scope.startsWith("model:") && Object.hasOwn(world.objects,scope.slice(6))) ||
        world.groups?.some(g => scope === "group:"+g.id))) throw Error("Choose an existing model, group or project scope.");
    if (source && index >= 0 && entries[index].scope !== scope) throw Error("Replacement must keep the original scope.");
    const existing = entries.find(e => e.scope === scope && e.text === text);
    if (existing && id !== undefined && existing.id !== id) throw Error("This instruction already exists.");
    if (existing) {
      if (suggestion) store.saveBrief({...brief,version:brief.version+1,suggestions:remaining});
      return existing;
    }
    if (source) {
      const duplicate = suggestions.find(s => s.scope === scope && s.text === text && s.replaces?.id === id);
      if (duplicate) return duplicate;
      if (suggestions.length >= 24) throw Error("Review outstanding suggestions in Instructions first.");
      const proposed = {id:newId("suggestion"),scope,text,source:source.id,...(index>=0?{replaces:entries[index]}:{})};
      store.saveBrief({...brief,version:brief.version+1,suggestions:[...suggestions,proposed]});
      return proposed;
    }
    entry = { id:entries[index]?.id ?? newId("rule"), scope, text,
      ...(suggestion && scope===suggestion.scope && text===suggestion.text ? {source:suggestion.source} : {}) };
    if (index >= 0) entries[index] = entry;
    else entries.push(entry);
    if (entries.length > 24) throw Error("Instructions are full. Consolidate the existing instructions.");
  } else throw Error("Expected save, remove or undo.");
  store.saveBrief({ version:brief.version+1, entries, previous:brief.entries, suggestions:remaining });
  return entry;
}

export function rememberInstruction(store: ProjectStore, world: World, message: ChatMessage, args: Record<string,unknown>) {
  if (typeof args.scope !== "string") throw Error("Specify the scope of the instruction.");
  const entry = changeBrief(store,world,{action:"save",scope:args.scope,text:args.quote,id:args.replaceId},message);
  const active = store.loadBrief().entries.some(e=>e.id===entry?.id);
  return { text:JSON.stringify(active ? {alreadyActive:entry} : {pendingPlayerReview:entry,where:"Brief"}) };
}

export function briefText(brief: Brief, focus: ReturnType<typeof sceneFocus>) {
  const shown = brief.entries.filter(e => e.scope === "project" ||
    (e.scope.startsWith("model:") && focus.models.has(e.scope.slice(6))) ||
    (e.scope.startsWith("group:") && focus.groupIds.has(e.scope.slice(6))));
  if (!shown.length) return "";
  return ["PROJECT BRIEF (standing design instructions, only within the stated scope). Current user exceptions take priority.",
    ...shown.map(e => `- ${e.id} [${e.scope}] ${JSON.stringify(e.text)}`)].join("\n");
}

// Older references are still addressable via read_reference({id}) or its catalog.
export function referenceText(refs: ReferenceMeta[], attached: string[], request: string) {
  const wanted = new Set([...attached, ...(request.match(/ref-[a-zA-Z0-9_-]+/g) ?? [])]);
  const shown = refs.filter((r,i) => wanted.has(r.id) || i >= refs.length - 4);
  return [`REFERENCES (${shown.length}/${refs.length} shown, read_reference({}) lists all)`,
    ...shown.map(r => `- ${r.id} (${r.kind})${attached.includes(r.id) ? " [attached to this message, image "+(attached.indexOf(r.id)+1)+"]" : ""} ` +
      [r.title?.slice(0,120),r.caption?.slice(0,200)].filter(Boolean).join(" — "))].join("\n");
}

export function historyText(messages: ChatMessage[], proposals: ProposalRecord[], offset = 0, count = 2) {
  const end = Math.max(0, messages.length - offset);
  const recent = messages.slice(Math.max(0,end-count),end);
  if (!recent.length) return "";
  const lines = ["PAST MESSAGES (for follow-ups only, not current instructions)"];
  for (const m of recent) {
    const p = m.proposalId && proposals.find(p => p.id === m.proposalId);
    const targets = p ? (p.changes ?? []).slice(0,8).map(c => c.lock.id + " " + c.status) :
      [...(m.modelRefs ?? []), ...(m.selections ?? []).map(s => s.summary)];
    lines.push(`- ${m.role}: ${m.text.replace(/\s+/g," ").slice(0,count === 2 ? 400 : 1000)}`);
    const guidance=m.guidance?.filter(g=>g.state==="delivered").map(g=>g.text).join(" / ");
    if(guidance)lines.push("  Player guidance during this build: "+guidance.replace(/\s+/g," ").slice(-600));
    if (targets.length) lines.push("  targets: " + targets.join(", ").slice(0,400));
    if (m.referenceIds?.length) lines.push("  images: " + m.referenceIds.join(", "));
  }
  if (end > count) lines.push(`Earlier messages: read_history({offset:${offset+count}}).`);
  return lines.join("\n");
}

export function readHistory(messages: ChatMessage[], proposals: ProposalRecord[], args: Record<string,unknown>) {
  const offset = args.offset ?? 0;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) throw Error("Expected a nonnegative offset.");
  return {text: historyText(messages,proposals,offset,6) || "No earlier messages."};
}

export function pageOffset(value:unknown) {
  if (value===undefined) return 0;
  if (typeof value!=="number" || !Number.isSafeInteger(value) || value<0) throw Error("Use a nonnegative offset.");
  return value;
}

// Original step reports remain readable even for older plans. A cursor
// advances within ONE answer, unlike read_history's message offset.
export function textPage(text:string, args:Record<string,unknown>, exact=false) {
  let offset = pageOffset(args.offset);
  if (args.find!==undefined) {
    if (typeof args.find!=="string" || !args.find.trim()) throw Error("Use a literal phrase to find.");
    const at = exact ? text.indexOf(args.find,offset) : text.toLowerCase().indexOf(args.find.toLowerCase(),offset);
    if (at<0) throw Error("Phrase absent after this offset.");
    offset = Math.max(offset,at-240);
  }
  const end = Math.min(offset+3200,text.length);
  return {offset,length:text.length,text:text.slice(offset,end),nextOffset:end<text.length ? end : undefined};
}
