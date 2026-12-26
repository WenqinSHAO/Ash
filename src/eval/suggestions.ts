import { compactSuggestion, matchesRequest, suggestGroups, type Signals } from "../agent/suggestions.ts";
import { resolveSelection } from "../agent/selection.ts";
import { addObject, createWorld, localToWorldOffset, makeObjectVersion, placeInstance,
  type World, YAW_VALUES } from "../core/model.ts";
import type { ProposalRecord } from "../agent/changes.ts";
import type { ProjectStore } from "../store/project.ts";

interface Trial {
  world: World;
  signals: Signals;
  target: string[];
}

// Score only the first result, with no oracle search down the candidate list.
// Precision/recall are micro averages over placement ids across the trials.
function score(trials: Trial[], pick: (world: World, signals: Signals) => string[]) {
  let matches = 0, retrieved = 0, relevant = 0, exact = 0, empty = 0;
  for (const { world,signals,target } of trials) {
    const ids = new Set(pick(world,signals));
    const hits = target.filter(id => ids.has(id)).length;
    if (hits === ids.size && hits === target.length) exact++;
    if (!ids.size) empty++;
    matches += hits;
    retrieved += ids.size;
    relevant += target.length;
  }
  return { exact, empty, matches, retrieved, relevant,
    precision:retrieved ? matches/retrieved : null, recall:relevant ? matches/relevant : null };
}

function compare(trials: Trial[]) {
  const first = (w:World,s:Signals) => suggestGroups(w,s)[0]?.instanceIds ?? [];
  let hintBytes = 0;
  const prompt = score(trials,(w,s)=>{
    const hints = suggestGroups(w,s).filter(matchesRequest).slice(0,3);
    for (const h of hints) hintBytes += Buffer.byteLength(JSON.stringify(compactSuggestion(h)));
    return hints[0]?.instanceIds ?? [];
  });
  return {
    trials:trials.length,
    all:score(trials,w=>w.instances.map(i=>i.id)),
    selection:score(trials,(_,s)=>s.selections?.flatMap(g=>g.raw.kind === "instances" ?
      g.raw.instanceIds : g.hits?.map(h=>h.instanceId) ?? []) ?? []),
    geometry:score(trials,w=>first(w,{})),
    construction:score(trials,(w,s)=>first(w,{initial:s.initial})),
    combined:score(trials,first),
    prompt:{ ...prompt, hintBytes },
  };
}

// A larger distractor competes with each intended target. Vary orientation,
// metric scale and placement order independently of candidate generation.
export function evaluateSuggestions() {
  const trials: Trial[] = [];
  for (const [k,yaw] of YAW_VALUES.entries()) {
    const mm = [25,100,500,2000][k];
    const world = createWorld({metersPerUnit:0.001});
    const make = (name:string, w=1,d=1,h=1) => makeObjectVersion({name,w,d,h,density:1000/mm,
      voxels:new Uint32Array(w*d*h).fill(1), script:"", seed:0, dslVersion:"fixture"});
    const shell = make("shell",24,12,4);
    shell.parts = [
      {id:"west",label:"West bay",kind:"area",source:"script",boxes:[[0,0,0,8,7,3]]},
      {id:"east",label:"East bay",kind:"area",source:"script",boxes:[[10,0,0,22,7,3]]},
    ];
    addObject(world,shell);
    addObject(world,make("fixture"));
    placeInstance(world,{id:"host",objectId:"shell",yaw,at:[0,0,0]});
    const place = (id:string,x:number,y:number) => {
      const [a,b] = localToWorldOffset(x+0.5,y+0.5,24,12,yaw);
      placeInstance(world,{id,objectId:"fixture",at:[(a-0.5)*mm,(b-0.5)*mm,0]});
      return id;
    };
    const bay = [place("a",1,1),place("b",4,2),place("c",6,4)];
    const poles = [0,1,2,3,4,5].map(i=>place("pole"+i,10+i*2,3));
    const rail = [0,1,2,3].map(i=>place("rail"+i,1+i*3,11));
    if (k%2) world.instances.reverse();
    const select = (...instanceIds:string[]) => [resolveSelection(world,{kind:"instances",instanceIds},1,1)];
    trials.push({world,signals:{text:"Refine the West bay."},target:bay});
    trials.push({world,signals:{selections:select(rail[2])},target:rail});
    const set = [bay[0],poles[3]];
    trials.push({world,signals:{selections:select(...set)},target:set});
    const initial = structuredClone(world);
    for (const inst of initial.instances) if (set.includes(inst.id)) inst.origin[2] += mm;
    trials.push({world,signals:{initial},target:set});
    // An underspecified request leaves a real ambiguity. Keep these misses
    // in the score instead of granting credit for any plausible group.
    trials.push({world,signals:{text:"Refine a bay."},target:bay});
  }
  return compare(trials);
}

// Accepted multi-placement edits are a proxy for relevance. Use only a
// pre-edit snapshot and its incoming request for ranking. Do not feed the
// agent's eventual tool calls or successful moves into this prediction.
export function evaluatePastEdits(store: ReturnType<typeof ProjectStore.readOnly>, revision: number) {
  const trials: Trial[] = [];
  const seen = new Set<string>();
  const finished = new Map<string,string | undefined>();
  for (let n=revision; n>1 && n>revision-32; n--) {
    const {proposalId} = store.getRevision(n);
    if (!proposalId || seen.has(proposalId)) continue;
    seen.add(proposalId);
    const p = store.getProposal(proposalId) as ProposalRecord | null;
    if (!p || p.status !== "accepted" || p.supersedes || p.baseRevision >= n) continue;
    const target = p.changes.filter(c => c.kind === "move_instance" && c.status === "accepted").map(c=>c.lock.id);
    if (target.length < 2) continue;
    const run = store.getRun(p.runId);
    if (!run || run.request.objectEditId) continue;
    const world = store.loadWorldAtRevision(p.baseRevision);
    // Part annotations are keyed by hash, not revision. Omit edits written
    // by this or later runs, and records of unknown age.
    for (const obj of Object.values(world.objects)) if (obj.parts) {
      obj.parts = obj.parts.filter(part => {
        if (!part.runId || part.runId === run.id) return false;
        if (!finished.has(part.runId)) finished.set(part.runId,store.getRun(part.runId)?.finishedAt);
        const time = finished.get(part.runId);
        return time && time < run.createdAt;
      });
    }
    const {text,selections,modelRefs} = run.request;
    trials.push({world,signals:{text,selections,modelRefs},target});
  }
  // There is no construction trace available at prediction time.
  const { construction: _construction, ...prior } = compare(trials);
  return prior;
}
