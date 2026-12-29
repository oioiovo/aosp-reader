import test from "node:test";
import assert from "node:assert/strict";
import { parseJava } from "../../src/trace/graph.js";
import { explore } from "../../src/trace/paths.js";

function run(body, limits = {}) {
  const { defs, env } = parseJava(
    "fixture.java",
    "class Sample { Object listener;\n" + body + "\nvoid finish(){}\n}",
  );
  return explore({
    defs,
    envs: [env],
    contracts: [],
    from: "Sample.begin",
    to: "Sample.finish",
    limits,
    want() {},
  });
}
function diamond(order, second) {
  return run(`void begin(){${order}}
 void left(){join(false);}
 void right(){join(${second});}
 void join(boolean enabled){boolean alias=enabled; forward(alias);}
 void forward(boolean flag){if(!flag)return; if(listener != null)finish();}`);
}
for (const order of ["left();right();", "right();left();"]) {
  test("distinct arguments survive convergence: " + order, () => {
    const r = diamond(order, true);
    assert.equal(r.found, true);
    assert.equal(r.edges[0].to, "Sample.right");
    assert.equal(
      r.edges.at(-1).guards.find((g) => g.test.includes("flag")).status,
      "confirmed",
    );
    assert.equal(r.search.truncated, false);
  });
  test("both contradictory prefixes fail: " + order, () => {
    const r = diamond(order, false);
    assert.equal(r.found, false);
    assert.equal(r.search.truncated, false);
  });
}
test("mutual recursion reaches a fixed point and preserves changed facts", () => {
  const src = `void begin(){one(false);}
 void one(boolean b){two(b); if(b)finish();}
 void two(boolean b){one(!b);}`;
  const result = run(src);
  assert(result.found);
  const negative = run(src.replace("!b", "b"));
  assert(!negative.found);
  assert(negative.search.merged > 0);
  assert(!negative.search.truncated);
});
const chain = `void begin(){a(true);}
 void a(boolean x){if(x){b(x);}}
 void b(boolean y){if(listener != null){finish();}}`;
for (const kind of ["depth", "queue", "visited"]) {
  test("report " + kind + " exhaustion separately from no match", () => {
    const r = run(chain, { [kind]: 1 });
    assert(!r.found);
    assert(r.search.truncated);
    assert.deepEqual(r.search.reasons, [
      { kind, limit: 1, observed: 2, dropped: 1 },
    ]);
    assert.equal(run(chain).search.truncated, false);
  });
}
test("state pruning is visible even when a candidate survives", () => {
  const src = `void begin(){
 pass(true);
 pass(false);
 }
 void pass(boolean enabled){if(enabled)finish();}`;
  const r = run(src, { states: 1 });
  assert(r.found);
  assert.deepEqual(r.search.reasons, [
    { kind: "states", limit: 1, observed: 2, dropped: 1 },
  ]);
  const clipped = run(src.replace("if(enabled)", "if(!enabled)"), {
    states: 1,
  });
  assert(!clipped.found && clipped.search.truncated);
  assert(run(src.replace("if(enabled)", "if(!enabled)")).found);
});
test("exact limits and unreachable goal do not imply truncation", () => {
  const r = run("void begin(){unrelated();} void unrelated(){}", {
    queue: 2,
    depth: 1,
    visited: 2,
    states: 1,
  });
  assert(!r.found);
  assert.deepEqual(r.search.reasons, []);
  assert(!r.search.truncated);
});

test("self recursion can change a guard but identical facts terminate", () => {
  const src = `void begin(){step(false);}
 void step(boolean b){if(!b)step(true); if(b)finish();}`;
  const r = run(src);
  assert(r.found);
  assert.equal(r.edges.length, 3);
  const no = run(src.replace("step(true)", "step(false)"));
  assert(!no.found && !no.search.truncated);
});
test("reverse cap is visible when forward search still succeeds", () => {
  const r = run("void begin(){a();} void a(){finish();}", { reverse: 1 });
  assert(r.found && r.search.truncated);
  assert.deepEqual(r.search.reasons, [
    { kind: "reverse", limit: 1, observed: 2, dropped: 1 },
  ]);
});
test("default state limit reports actual fan-out and retained count", () => {
  const r = run("void begin(){\n" + "finish();\n".repeat(27) + "}");
  assert.equal(r.analysis.variants, 24);
  assert.deepEqual(r.search.reasons, [
    { kind: "states", limit: 24, observed: 27, dropped: 3 },
  ]);
});
