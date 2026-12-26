import { evaluateContext } from "../src/eval/context.ts";
import { evaluateGroups } from "../src/eval/groups.ts";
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

test("authored group retrieval preserves relevance after members move beyond the original box", async () => {
  const { initial, moved } = await evaluateGroups();
  assert.equal(initial.area.recall, 1);
  assert.equal(moved.area.recall, 0.5);
  for (const result of [initial,moved]) {
    assert.equal(result.collection.precision,1);
    assert.equal(result.collection.recall,1);
    assert.equal(result.collection.calls,1);
    assert.ok(result.collection.bytes < result.all.bytes);
  }
});

test("selection ranking brings the relevant hierarchy and reserved space into the overview", () => {
  const result = evaluateContext();
  assert.ok(result.static.hierarchy < result.requests);
  assert.equal(result.focused.hierarchy, result.requests);
  assert.equal(result.focused.protectedBounds, result.requests);
  assert.equal(result.focused.parts, result.static.parts);
  assert.equal(result.focused.positions, result.requests);
  assert.ok(result.focused.bytes < result.static.bytes / 2);
});
