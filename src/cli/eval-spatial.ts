import { evaluateContext } from "../eval/context.ts";
import { evaluateSuggestions } from "../eval/suggestions.ts";
import { evaluateGroups } from "../eval/groups.ts";
import { evaluateValidation, evaluateIncremental } from "../eval/validation.ts";
import { baseline, direct, evaluate } from "../eval/spatial.ts";

for (const [name, strategy] of Object.entries({ baseline, direct })) {
  const results = await evaluate(strategy);
  const failures = results.filter(r => !r.pass);
  if (failures.length) process.exitCode = 1;
  console.log(JSON.stringify({
    name, tasks: results.length, passed: results.length - failures.length,
    calls: results.reduce((sum,r) => sum + r.calls, 0),
    resultBytes: results.reduce((sum,r) => sum + r.resultBytes, 0),
    ...(process.argv.includes("--details") ? { results } : { failures }),
  }));
}

const validation = evaluateValidation();
const incremental = evaluateIncremental();
console.log(JSON.stringify({ validation, incremental }));
if (validation.occupied.falsePositives || validation.occupied.falseNegatives ||
    !incremental.sameFindings || incremental.introduced !== 1) process.exitCode = 1;

const retrieval = await evaluateGroups();
console.log(JSON.stringify({ retrieval }));
for (const stage of [retrieval.initial, retrieval.moved]) {
  if (stage.collection.recall !== 1 || stage.collection.precision !== 1) process.exitCode = 1;
}

const context = evaluateContext();
console.log(JSON.stringify({ context }));
const { focused, requests } = context;
if (focused.bytes >= context.static.bytes || [focused.hierarchy, focused.protectedBounds, focused.positions,
  focused.parts].some(value => value !== requests)) process.exitCode = 1;

const suggestions = evaluateSuggestions();
console.log(JSON.stringify({ suggestions }));
if (suggestions.combined.exact < 16 || suggestions.prompt.exact < 12) process.exitCode = 1;
