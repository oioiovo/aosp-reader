import { test } from "node:test";
import assert from "node:assert/strict";
import { automatic } from "../../src/trace/auto.js";
import { parseJava } from "../../src/trace/graph.js";
import { resolver } from "../../src/trace/types.js";
test("resolve fields, chained returns, shadowing, parameters, inherited fields", () => {
  const src = `class Base { Wheel wheel; }
 class Car extends Base {
 Engine e;
 Engine get(){return e;}
 void run(Pedal p){p.go(); e.go();get().go();wheel.go(); {Motor e=null; e.go();} e.go();}
 }`;
  const p = parseJava("Car.java", src);
  const r = resolver(p.defs, [p.env]);
  assert.deepEqual(
    p.defs
      .find((d) => d.name === "run")
      .calls.filter((c) => c.name === "go")
      .map((c) => r.resolve(c.expr)),
    ["Pedal", "Engine", "Engine", "Wheel", "Motor", "Engine"],
  );
});
test("automatic discovery from unrelated Java classes; excludes catch block", async (t) => {
  const files = {
    "Launcher.java":
      "class Launcher{ Router router; void begin(){try{router.delegate().open();}catch(Exception e){router.fail();}}}",
    "Router.java": "class Router{Page delegate(){return null;} void fail(){} }",
    "Page.java": "class Page{void open(){}}",
  };
  t.mock.method(globalThis, "fetch", async (u) => {
    if (u.endsWith("format=JSON"))
      return new Response(
        JSON.stringify({
          entries: Object.keys(files).map((name) => ({ name })),
        }),
      );
    const name = u.split("/").pop().split("?")[0];
    return new Response(Buffer.from(files[name]).toString("base64"));
  });
  const result = await automatic({
    ref: "test",
    from: "Launcher.begin",
    to: "Page.open",
  });
  assert(result.found);
  assert.equal(result.edges[0].inferred, "Page");
  assert.equal(result.files.length, 3);
  const no = await automatic({
    ref: "test",
    from: "Launcher.begin",
    to: "Router.fail",
  });
  assert.equal(no.found, false);
});
