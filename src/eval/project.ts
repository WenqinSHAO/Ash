import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { sceneOverview } from "../agent/harness.ts";
import { suggestGroups } from "../agent/suggestions.ts";
import { evaluatePastEdits } from "./suggestions.ts";
import type { ProposalRecord } from "../agent/changes.ts";
import { resolveSelection } from "../agent/selection.ts";
import type { World } from "../core/model.ts";
import { validateScene } from "../core/validation.ts";
import { cloneInstance, ProjectStore, type RunRecord } from "../store/project.ts";

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor((values.length-1)/2)] + sorted[Math.floor(values.length/2)]) / 2;
}

function simulate(world: World, revision: number) {
  if (!world.instances.length || !world.metersPerUnit) return null;
  const instances = world.instances.map(cloneInstance);
  const shift = Math.max(1, Math.round(0.1 / world.metersPerUnit));
  instances.at(-1)!.origin[0] += shift;
  const draft = { ...world, instances };
  function measure(scope: "changes" | "scene") {
    const times = [];
    // Exclude the first check, including lazy occupancy cache initialization.
    const warmup = validateScene(world,draft,{ scope });
    if (!warmup.complete) return warmup;
    for (let i=0; i<5; i++) {
      const start = performance.now();
      const report = validateScene(world,draft,{ scope });
      times.push(performance.now()-start);
      if (!report.complete) return report;
    }
    return { complete:true as const, counts:warmup.counts, pairs:warmup.work.pairs,
      medianMs:Number(median(times)!.toFixed(3)) };
  }
  const changes = measure("changes"), scene = measure("scene");
  const sameDeltaCounts = changes.complete && scene.complete
    ? changes.counts.introduced === scene.counts.introduced && changes.counts.resolved === scene.counts.resolved
    : null;
  // A conventional sample group, created only in memory. Keep existing ids.
  let id = "sample";
  while (world.groups?.some(g => g.id === id)) id += "_";
  const instanceIds = world.instances.slice(-4).map(i => i.id);
  const sample: World = { ...world, groups:[...(world.groups ?? []),
    { id, label:"Sample", kind:"collection", instanceIds }] };
  const selection = resolveSelection(sample,{ kind:"group", groupId:id },1,revision);
  return { shiftMetres:shift * world.metersPerUnit, changes, scene, sameDeltaCounts,
    overview:{ members:instanceIds.length, staticBytes:Buffer.byteLength(sceneOverview(sample,[],undefined,[],{expandAll:true})),
      focusedBytes:Buffer.byteLength(sceneOverview(sample,[selection])) } };
}

// Count each reported field independently. Older backends may have tool
// results but no model usage, and failed calls may lack token counts.
function metric(values: (number | undefined)[]) {
  const valid = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return { reported:valid.length, total:valid.length ? valid.reduce((a,b) => a+b,0) : null, median:median(valid) };
}

function history(root: string, store: ReturnType<typeof ProjectStore.readOnly>) {
  const dir = join(root,"runs");
  const proposals = store.listProposals();
  const byId = new Map(proposals.map(p => [p.id,p]));
  const recovered = new Map(proposals.filter(p => p.recoveredFromRunId).map(p => [p.recoveredFromRunId,p]));
  const buckets = new Map<string, RunRecord[]>();
  if (existsSync(dir)) for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith(".json")) continue;
    const run = store.getRun(file.slice(0,-5));
    if (!run || run.request.objectEditId) continue;
    const key = JSON.stringify([run.backend, run.model, run.sceneContext?.version,run.codingWorkspace,
      run.resources?.windowTokens,run.resources?.maxMs,run.imagePolicy,run.proposalReply]);
    if (!buckets.has(key)) buckets.set(key,[]);
    buckets.get(key)!.push(run);
  }
  return [...buckets.values()].map(runs => {
    const first = runs[0];
    const calls = runs.flatMap(r => r.modelCalls ?? []);
    const liveRuns=runs.filter(r=>r.progressEnabled);
    const structured=liveRuns.flatMap(r=>r.updates?.filter(u=>u.toolIndex!==undefined)??[]);
    const tools = runs.flatMap(r => r.toolCalls);
    const resources=runs.flatMap(r=>r.resources?[r.resources]:[]);
    const complete=resources.filter(r=>r.calls===r.reported && r.calls>0);
    const toolCounts = new Map<string,number>();
    for (const t of tools) toolCounts.set(t.name,(toolCounts.get(t.name) ?? 0)+1);
    const outcomes = { accepted:0, partial:0, rejected:0, superseded:0, pending:0, missing:0, noProposal:0 };
    const promotions = { proposed:0, groupAccepted:0, groupRejected:0, batchAccepted:0, batchRejected:0 };
    for (const r of runs) {
      if (!r.proposalId && !recovered.has(r.id)) { outcomes.noProposal++; continue; }
      const p = r.proposalId ? byId.get(r.proposalId) : recovered.get(r.id);
      if (p && !p.supersededBy) for (const c of (p as unknown as ProposalRecord).changes ?? []) {
        const count = c.promotions?.length ?? 0;
        promotions.proposed += count;
        if (!count || !c.decision?.scope) continue;
        const direct = c.decision.scope === "groupChange";
        if (c.status === "accepted") promotions[direct ? "groupAccepted" : "batchAccepted"] += count;
        if (c.status === "rejected") promotions[direct ? "groupRejected" : "batchRejected"] += count;
      }
      if (p?.supersededBy) outcomes.superseded++;
      else if (p?.status === "pending" || p?.status === "accepted" || p?.status === "rejected" || p?.status === "partial") {
        outcomes[p.status]++;
      } else outcomes.missing++;
    }
    return { backend:first.backend, model:first.model, context:first.sceneContext?.version ?? "unversioned",
      runs:runs.length, errors:runs.filter(r => r.status === "error" && !r.interrupted).length, outcomes, promotions,
      imagePolicy:first.imagePolicy,proposalReply:first.proposalReply,
      images:{sentPerCall:metric(calls.map(c=>c.images)),
        previewFailures:tools.filter(t=>t.name==="view_image" && t.error).length,
        renderFailures:tools.filter(t=>t.name==="render_view" && t.error).length,
        evicted:calls.reduce((n,c)=>n+(c.imagesEvicted??0),0),
        deduplicated:calls.reduce((n,c)=>n+(c.imagesDeduplicated??0),0),
        rewrittenCalls:calls.filter(c=>c.imagesRewritten).length,
        menuChanges:calls.filter(c=>c.menuChanged).length,
        uncachedWithoutRewrite:first.imagePolicy?metric(calls.filter(c=>!c.imagesRewritten).map(c=>c.usage?.prompt_cache_miss_tokens)):undefined,
        uncachedAfterRewrite:metric(calls.filter(c=>c.imagesRewritten).map(c=>c.usage?.prompt_cache_miss_tokens))},
      publicUpdates:runs.reduce((n,r)=>n+(r.updates?.length??0),0),
      progress:{enabledRuns:liveRuns.length,withStructuredUpdates:liveRuns.filter(r=>r.updates?.some(u=>u.toolIndex!==undefined)).length,
        structuredUpdates:structured.length,firstUpdateCall:metric(liveRuns.map(r=>r.updates?.[0]?.call))},
      playerStops:runs.filter(r=>r.interrupted).length,
      guidance:runs.reduce((n,r)=>n+(r.guidance?.length??0),0),
      guidanceDelivered:runs.reduce((n,r)=>n+(r.guidance?.filter(g=>g.state==="delivered").length??0),0),
      reportWarnings:runs.filter(r=>r.reportWarning).length,
      skippedAfterSubmission:runs.reduce((n,r)=>n+(r.skippedTools?.length ?? 0),0),
      interface:first.codingWorkspace===true?"workspace":first.codingWorkspace||"native",
      resources:resources.length?{
        windowTokens:resources[0].windowTokens,maxMs:resources[0].maxMs,
        warnings:metric(resources.map(r=>r.warnings)),
        noteCalls:metric(resources.map(r=>r.handoffCalls)),
        prepared:runs.flatMap(r=>r.contextRenewals??[]).filter(e=>e.reason==="pressure").length,
        recoveredWithoutNote:runs.flatMap(r=>r.contextRenewals??[]).filter(e=>e.reason==="recovery").length,
        deadlineStops:resources.filter(r=>r.stop==="time").length,
        repeatedFailureStops:resources.filter(r=>r.stop==="repeated-failure").length,
        checkpoints:runs.filter(r=>r.stepDraft?.savedChanges).length,
        resumes:runs.filter(r=>r.stepDraft?.resumedFrom).length,
        elapsedMs:metric(resources.map(r=>r.elapsedMs)),modelMs:metric(resources.map(r=>r.modelMs)),
        toolMs:metric(resources.map(r=>r.toolMs)),peakEstimate:metric(resources.map(r=>r.peakEstimate)),
        missingUsageCalls:resources.reduce((n,r)=>n+r.calls-r.reported,0),
        cached:metric(complete.map(r=>r.cached)),uncached:metric(complete.map(r=>r.uncached)),
        output:metric(complete.map(r=>r.output)),
        estimatedUSD:{low:metric(complete.map(r=>r.estimatedUSD?.low)),high:metric(complete.map(r=>r.estimatedUSD?.high))},
      }:undefined,
      budget: {
        reported:runs.filter(r => r.toolBudget).length,
        reserveUsed:runs.filter(r => r.toolBudget?.reserveUsed).length,
        blockedSubmissions:tools.filter(t => t.name === "submit_proposal" && t.error?.includes("tool call budget reached")).length,
        recovered:runs.filter(r => recovered.has(r.id)).length,
      },
      overviewBytes:metric(runs.map(r => r.sceneContext?.overviewBytes)),
      contextBytes:metric(runs.map(r => r.sceneContext?.contextBytes)),
      briefBytes:metric(runs.map(r => r.sceneContext?.briefBytes)),
      historyBytes:metric(runs.map(r => r.sceneContext?.historyBytes)),
      referenceBytes:metric(runs.map(r => r.sceneContext?.referenceBytes)),
      planning:{ routed:runs.filter(r => r.planningReason).length,
        saved:runs.filter(r => r.planningReason && r.planId).length,
        afterTruncation:runs.filter(r => r.planningReason === "output-limit").length },
      firstPromptTokens:metric(runs.map(r => r.modelCalls?.[0]?.usage?.prompt_tokens)),
      peakPromptTokens:metric(runs.map(r => {
        const values = r.modelCalls?.map(c => c.usage?.prompt_tokens);
        return values?.length && values.every(v => typeof v === "number") ? Math.max(...values) : undefined;
      })),
      uncachedTokensPerRun:metric(runs.map(r => {
        const values = r.modelCalls?.map(c => c.usage?.prompt_cache_miss_tokens);
        return values?.length && values.every(v => typeof v === "number") ? values.reduce((a,b) => a+b,0) : undefined;
      })),
      toolCounts:Object.fromEntries(toolCounts),
      toolsPerRun:metric(runs.map(r => r.toolCalls.length)), toolErrors:tools.filter(t => t.error).length,
      modelCallsPerRun:metric(runs.map(r => r.modelCalls?.length)),
      perCall:{ requestBytes:metric(calls.map(c => c.requestBytes)), ms:metric(calls.map(c => c.ms)),
        promptTokens:metric(calls.map(c => c.usage?.prompt_tokens)),
        completionTokens:metric(calls.map(c => c.usage?.completion_tokens)),
        cacheHitTokens:metric(calls.map(c => c.usage?.prompt_cache_hit_tokens)) } };
  });
}

export function evaluateProject(root: string, includeHistory = false) {
  const store = ProjectStore.readOnly(root);
  const revision = store.info().currentRevision;
  const world = store.loadWorldAtRevision(revision);
  const candidates = suggestGroups(world);
  return { revision, models:Object.keys(world.objects).length, placements:world.instances.length,
    untargetedOverview:{ previousBytes:Buffer.byteLength(sceneOverview(world,[],undefined,[],{expandAll:true})),
      currentBytes:Buffer.byteLength(sceneOverview(world,[])) },
    geometricCandidates:{ regions:candidates.filter(c=>c.kind==="region").length,
      collections:candidates.filter(c=>c.kind==="collection").length },
    simulation:simulate(world,revision), ...(includeHistory ? {
      history:history(root,store), pastEdits:evaluatePastEdits(store,revision),
    } : {}) };
}
