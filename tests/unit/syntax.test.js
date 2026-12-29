import assert from "node:assert/strict";
import { analyze } from "../../src/source/syntax.js";
for (const [p, s] of [
  ["a.java", "class A{void foo(){b();}}"],
  ["b.kt", "class A { fun foo() { a.b() }\n}"],
  ["c.cpp", "void A::foo(){b();}"],
]) {
  for (const [m, q] of [
    ["symbol", "foo"],
    ["calls", "b"],
    ["references", "b"],
  ]) {
    const a = analyze(p, s, m, q);
    assert.equal(a.hits.length, 1, p + m);
    assert.equal(a.hits[0].name, q);
  }
}
