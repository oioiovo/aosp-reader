import { test } from "node:test";
import assert from "node:assert/strict";
import { automatic } from "../../src/trace/auto.js";
test("renamed unrelated implementation is discovered through its field allocation", async (t) => {
  const files = {
    "aa/Front.java":
      "class Front {Port port=new Jade(); void enter(){port.apply();}}",
    "bb/Port.java": "interface Port {void apply();}",
    "deep/new/package/Jade.java":
      "class Jade implements Port {public void apply(){Target.finish();}}",
    "cc/Target.java": "class Target {static void finish(){}}",
    "tests/duplicate/Jade.java": "class Jade {void apply(){}}",
  };
  t.mock.method(globalThis, "fetch", async (u) => {
    if (u.includes("format=JSON"))
      return new Response(
        JSON.stringify({
          entries: Object.keys(files).map((name) => ({ name })),
        }),
      );
    const key = Object.keys(files).find((k) => u.includes("/" + k + "?"));
    return new Response(Buffer.from(files[key]).toString("base64"));
  });
  const result = await automatic({ from: "Front.enter", to: "Target.finish" });
  assert.equal(result.found, true);
  assert.equal(result.edges[0].to, "Jade.apply");
  assert(result.files.some((f) => f.endsWith("deep/new/package/Jade.java")));
  assert.deepEqual(result.errors, []);
});

test("manifest discovery follows a new module's pinned revision and excludes test sources", async (t) => {
  const refs = [];
  t.mock.method(globalThis, "fetch", async (u) => {
    refs.push(u);
    if (u.includes("/platform/manifest/"))
      return new Response(
        Buffer.from(
          '<manifest><project path="packages/modules/Orchid" name="platform/packages/modules/Orchid" revision="fixed"/></manifest>',
        ).toString("base64"),
      );
    const module = u.includes("/packages/modules/Orchid/+/fixed/");
    if (u.includes("format=JSON"))
      return new Response(
        JSON.stringify({
          entries: module
            ? [
                "tests/src/OrchidClient.java",
                "framework/src/a/OrchidClient.java",
                "service/src/b/OrchidWorker.java",
              ].map((name) => ({ name }))
            : [],
        }),
      );
    assert(module && !u.includes("/tests/"));
    const text = u.includes("OrchidClient.java")
      ? "class OrchidClient{OrchidWorker target;void begin(){target.finish();}}"
      : "class OrchidWorker{void finish(){}}";
    return new Response(Buffer.from(text).toString("base64"));
  });
  const result = await automatic({
    from: "OrchidClient.begin",
    to: "OrchidWorker.finish",
    ref: "android-13.0.0_r1",
  });
  assert(result.found);
  assert.deepEqual(result.errors, []);
  assert(result.files.every((f) => f.includes("Orchid/+/fixed/")));
  assert(refs.some((u) => u.includes("/platform/manifest/")));
});
