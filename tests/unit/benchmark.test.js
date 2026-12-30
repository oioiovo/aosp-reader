import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cases } from "../benchmark/android.js";
import { evaluate } from "../benchmark/evaluate.js";
import { programs } from "../benchmark/fixtures.js";
function snapshot(name) {
  return readFileSync(
    new URL("../../docs/benchmarks/" + name + "-1.6.1.jsonl", import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n")
    .map(JSON.parse);
}
test("v1.6.1 Android snapshot matches predeclared pairs and scoring", () => {
  const rows = snapshot("android");
  assert.equal(rows.length, 60);
  assert.equal(new Set(cases.map((c) => c.slice(0, 2).join(" "))).size, 30);
  for (const [i, row] of rows.entries()) {
    const pair = cases[Math.floor(i / 2)];
    assert.deepEqual([row.from, row.to], pair.slice(0, 2));
    assert.equal(row.pass, i % 2 ? "repeat" : "first");
    assert.equal(row.status, evaluate(pair, row.r));
    if (i % 2) assert.deepEqual(row.r.edges, rows[i - 1].r.edges);
  }
  assert.equal(rows.filter((x) => x.status === "pass").length, 54);
});
test("v1.6.1 synthetic snapshot matches generated endpoints and JVM counts", () => {
  const rows = snapshot("synthetic");
  assert.equal(rows.length, 130);
  for (const [i, { id, label, a, b }] of programs().entries()) {
    const row = rows[i];
    assert.deepEqual([row.id, row.label], [id, label]);
    for (const [fixture, value, hits] of [
      [a, row.before, i < 30 ? 0 : 1],
      [b, row.after, 1],
    ]) {
      assert.deepEqual(
        [value.from, value.to, value.hits],
        [
          fixture.owner + "." + fixture.entry,
          fixture.owner + "." + fixture.goal,
          hits,
        ],
      );
    }
  }
});
