// Plan mode: user-validated, step-by-step subtasks. The lead proposes a plan;
// the user approves/rejects/requests changes in the UI; then each subtask runs
// as its own focused turn and produces its own proposal for separate review.

import type { SelectionGroup } from "./selection.ts";

export interface PlannedSubtask {
  id: string;
  title: string;
  instruction: string;
  doneWhen?: string;
}

export type PlanStepStatus =
  | "pending"
  | "running"
  | "awaiting_review"
  | "done"
  | "failed"
  | "skipped"
  // derived from the step's proposal status
  | "accepted"
  | "partial"
  | "rejected";

export interface PlanStepState {
  status: PlanStepStatus;
  proposalId?: string;
  runId?: string;
  error?: string;
  summary?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface PlanRequestInfo {
  text: string;
  referenceIds: string[];
  selections?: SelectionGroup[];
  modelRefs?: string[];
}

export interface PlanRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: "pending_approval" | "approved" | "done" | "rejected" | "cancelled";
  goal: string;
  subtasks: PlannedSubtask[];
  steps: PlanStepState[];
  request: PlanRequestInfo;
  runId?: string;
  supersedes?: string;
  supersededBy?: string;
}

const SUBTASK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,39}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + `…[+${text.length - max} chars]`;
}

export function validatePlanArgs(input: unknown): { goal: string; subtasks: PlannedSubtask[] } {
  if (!isRecord(input)) throw new Error("plan_tasks arguments must be an object");
  const goal = typeof input.goal === "string" ? input.goal.trim() : "";
  if (!goal) throw new Error("plan_tasks needs a short non-empty `goal`");
  if (goal.length > 2000) throw new Error("plan_tasks `goal` is too long (max 2000 characters)");
  if (!Array.isArray(input.subtasks)) throw new Error("plan_tasks needs a `subtasks` array");
  if (input.subtasks.length < 1) throw new Error("plan_tasks needs at least 1 subtask");
  if (input.subtasks.length > 12) {
    throw new Error("plan_tasks supports at most 12 subtasks; merge small ones and try again");
  }
  const subtasks: PlannedSubtask[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < input.subtasks.length; i++) {
    const raw = input.subtasks[i];
    if (!isRecord(raw)) throw new Error(`subtasks[${i}] must be an object`);
    const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `t${i + 1}`;
    if (!SUBTASK_ID_RE.test(id)) throw new Error(`subtasks[${i}].id must be a short slug`);
    if (seen.has(id)) throw new Error(`duplicate subtask id "${id}"`);
    seen.add(id);
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (!title) throw new Error(`subtasks[${i}].title must be a non-empty string`);
    if (title.length > 200) throw new Error(`subtasks[${i}].title is too long (max 200 characters)`);
    const instruction = typeof raw.instruction === "string" ? raw.instruction.trim() : "";
    if (!instruction) throw new Error(`subtasks[${i}].instruction must be a non-empty string`);
    if (instruction.length > 6000) throw new Error(`subtasks[${i}].instruction is too long (max 6000 characters)`);
    let doneWhen: string | undefined;
    if (raw.doneWhen !== undefined && raw.doneWhen !== null) {
      if (typeof raw.doneWhen !== "string") throw new Error(`subtasks[${i}].doneWhen must be a string`);
      doneWhen = raw.doneWhen.trim().slice(0, 600) || undefined;
    }
    subtasks.push({ id, title, instruction, ...(doneWhen ? { doneWhen } : {}) });
  }
  return { goal, subtasks };
}

export function isResolvedStepStatus(status: PlanStepStatus): boolean {
  return (
    status === "accepted" || status === "partial" || status === "rejected" || status === "done" || status === "skipped"
  );
}

/**
 * Derive effective step/plan statuses from proposal statuses without mutating
 * the stored record. A step awaiting review whose proposal was accepted/
 * partially accepted/rejected shows that proposal status; an approved plan
 * whose steps are all resolved shows `done`.
 */
export function planView(plan: PlanRecord, proposalStatusById: Map<string, string>): PlanRecord {
  const steps = plan.steps.map((step) => {
    let status: PlanStepStatus = step.status;
    if (step.status === "awaiting_review" && step.proposalId) {
      const ps = proposalStatusById.get(step.proposalId);
      if (ps === undefined) status = "done";
      else if (ps === "pending") status = "awaiting_review";
      else if (ps === "accepted" || ps === "partial" || ps === "rejected") status = ps;
    }
    return { ...step, status };
  });
  let status = plan.status;
  if (plan.status === "approved" && steps.length > 0 && steps.every((s) => isResolvedStepStatus(s.status))) {
    status = "done";
  }
  return { ...plan, steps, status };
}

export function buildStepSystemPrompt(baseSystemPrompt: string): string {
  return `${baseSystemPrompt}

=== PLAN STEP EXECUTION MODE (USER-VALIDATED PLAN) ===
- You are executing ONE approved step of a plan that the user validated. Earlier steps that the user accepted are already part of the current accepted world shown in the context; rejected/skipped steps are not.
- Do ONLY the current subtask. Do not redo completed steps, do not attempt later steps, and do NOT call plan_tasks — the plan is fixed and the user advances steps one at a time.
- Use tools economically for this step (build/replace objects, place/move instances, annotate semantic parts, at most a render or two), then call submit_proposal once with a concise summary of this step's changes (dimensions, positions, density, assumptions). The user reviews and accepts/rejects this step's proposal in the viewport before any later step runs.
- If the step needs no change (for example a question or verification), give a short final answer without submitting a proposal.
- Stay consistent with the plan goal, earlier accepted steps and reference images; mention any deviation in your proposal summary.`;
}

export function planProgressLines(plan: PlanRecord, currentIndex?: number): string[] {
  const labels: Record<PlanStepStatus, string> = {
    pending: "not run",
    running: "running",
    awaiting_review: "needs review",
    done: "done",
    failed: "failed",
    skipped: "skipped",
    accepted: "accepted",
    partial: "partially accepted",
    rejected: "rejected",
  };
  return plan.subtasks.map((s, i) => {
    const st = plan.steps[i]?.status ?? "pending";
    const mark = i === currentIndex ? "→ current step" : labels[st];
    const extra =
      st === "awaiting_review" && plan.steps[i]?.proposalId
        ? ` (proposal ${plan.steps[i].proposalId})`
        : plan.steps[i]?.summary
          ? ` — ${clipText(plan.steps[i].summary!, 220)}`
          : "";
    return `  ${i + 1}. [${s.id}] ${s.title} — ${mark}${extra}`;
  });
}

export function planStepInstructionText(plan: PlanRecord, index: number): string {
  const s = plan.subtasks[index];
  return s.instruction;
}

// Route only high-confidence requests. Other scene turns can still choose
// plan_tasks. A reference count alone says nothing about the size of an edit.
export function planningOptOut(request: string) {
  return /\b(?:no|skip|without|avoid|don['’]t|do not) (?:a |the )?(?:plan(?:ning)?|sub-?tasks?)\b/i.test(request);
}

export function planningReason(request: string, referenceCount: number) {
  const text = request.toLowerCase().replace(/\s+/g," ").trim();
  if (planningOptOut(text) || /\b(?:just answer|explain|why|what is|how (?:to|do|does|can))\b/.test(text)) return;
  const steps = /\b(?:step[ -]by[ -]step|(?:take|do|build) it in steps|take steps|(?:split|break|divide) .*?into (?:steps|sub-?tasks|phases))\b/;
  const plan = /\b(?:plan_tasks|(?:spatial|hierarchical) planning|(?:use|create|propose) sub-?tasks|(?:make|create|propose|give me) (?:a |an )?(?:detailed )?plan|plan (?:it |this )?first)\b/;
  if (steps.test(text) || plan.test(text) || /^(?:please )?plan (?!view\b|of\b)/.test(text)) return "explicit";

  const build = /\b(?:build|model|recreate|reconstruct|furnish|populate|design|create|fill|modeling|modelling)\b/;
  const scene = /\b(?:scene|room|interior|apartment|building|landscape|terrain|house|environment|bedroom|bathroom|kitchen)\b/;
  const broad = /\b(?:whole|entire|complex|complicated|complete|full)\b/;
  if (referenceCount >= 3 && build.test(text) && scene.test(text) && broad.test(text)) return "multi-reference";
}

export const planningPrompt = `You are Ash, planning a voxel scene for user approval. This is a planning-only turn.
Call plan_tasks alone with a short goal in the user’s language and 2–6 ordered, independently reviewable subtasks. Do not write scripts or build anything.
Use the scene, attached images and project brief. Include the relevant reference IDs in each instruction. Start with spatial layout and constraints, then group related details. Defer exact measurements and verification to the step that needs them. Never invent measurements.
When the user asks for review or checks, include a distinct final verification step against the images and accepted scene. Include a concrete doneWhen for each step. Keep each instruction under 600 characters.
Use read_history only for ambiguous follow-ups. For images named but missing, read_reference can retrieve them. Save only explicit standing rules from this message with remember_instruction before planning. The plan runs only after approval.`;
