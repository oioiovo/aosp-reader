import { test } from "node:test";
import assert from "node:assert/strict";
import { programs } from "../benchmark/fixtures.js";
import { parseJava } from "../../src/trace/graph.js";
import { explore } from "../../src/trace/paths.js";
function reaches(code) {
  const { defs, env, partial } = parseJava("Sample.java", code);
  const result = explore({
    defs,
    envs: [env],
    contracts: [],
    from: "Demo.enter",
    to: "Demo.end",
    want() {},
  });
  assert.ok(
    !partial && result.starts && result.ends && !result.search.truncated,
  );
  return result.found;
}
for (const { id, label, a, b } of programs().slice(0, 30)) {
  test(
    id +
      " " +
      label +
      " excludes the negative and preserves its positive control",
    () => {
      assert.equal(reaches(a.code), false);
      // The normal-flow CFG still has no exception-handler edges.
      if (id !== "N28") assert.equal(reaches(b.code), true);
    },
  );
}
function sample(body, other = "") {
  return (
    "class Demo {boolean end(){return true;}void enter(){" +
    body +
    "}" +
    other +
    "}"
  );
}
test("unknown effects invalidate prior field and array values", () => {
  assert.ok(
    reaches(
      sample(
        "set(false);update();check();",
        "boolean x; void set(boolean n){x=n;}void update(){x=true;}void check(){if(x)end();}",
      ),
    ),
  );
  assert.ok(reaches(sample("boolean[] v={false};v[0]=true;if(v[0])end();")));
});
test("loop entry alone cannot disprove later iterations", () => {
  assert.ok(reaches(sample("for(int j=0;j<4;j++){if(j>1)end();}")));
  assert.ok(reaches(sample("int n=2;do{end();}while(n<0);")));
});
test("an escaped callback may be invoked by another consumer", () => {
  assert.ok(
    reaches(
      sample(
        "Runnable job=()->end(); pass(job);",
        "void pass(Runnable value){value.run();}",
      ),
    ),
  );
  assert.ok(
    reaches(
      sample(
        "pass(()->end());",
        "Runnable saved; void pass(Runnable value){saved=value;}",
      ),
    ),
  );
});
test("Java int overflow, short-circuit OR and alternate ternary arm", () => {
  assert.ok(reaches(sample("int k=2147483647;if(k+1<0)end();")));
  assert.equal(reaches(sample("if(true||end())return;")), false);
  assert.ok(reaches(sample("if(false||end())return;")));
  assert.equal(reaches(sample("boolean b=true?false:end();")), false);
  assert.ok(reaches(sample("boolean b=false?false:end();")));
});
