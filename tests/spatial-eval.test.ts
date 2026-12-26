import test from "node:test";
import assert from "node:assert/strict";
import { baseline, direct, evaluate } from "../src/eval/spatial.ts";

test("legacy tools recover the expected distances, surfaces and misses at six scales", async () => {
  const rows = await evaluate(baseline);
  assert.equal(new Set(rows.map(r => r.id)).size, 36);
  assert.deepEqual(rows.filter(r => !r.pass), []);
  assert.ok(rows.some(r => r.question.kind === "gap" && r.calls > 1), "exercise pagination");
  assert.ok(rows.every(r => r.resultBytes > 0));
});

test("direct spatial queries match the reference answers in one call each", async () => {
  const rows = await evaluate(direct);
  assert.equal(rows.length, 36);
  assert.deepEqual(rows.filter(r => !r.pass || r.calls !== 1), []);
});
