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
