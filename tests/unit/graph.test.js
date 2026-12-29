import { test } from "node:test";
import assert from "node:assert/strict";
import { build, route } from "../../src/trace/graph.js";
import { diagram, citations } from "../../src/mcp/trace-tools.js";
const g = build([
  {
    source: "A.java",
    text: `class A {
void start(){send(1);}
void send(int arg){remote.open(arg);}
void send(){other();}
void async(){sendMessage(H.RUN,1); h.post(()->work()); executor.execute(this::work);}
void work(){}
}`,
  },
  {
    source: "B.java",
    text: "class B extends IService.Stub { public void open(int n){} } class H {void handleMessage(Message msg){switch(msg.what){case RUN: break;}}}",
  },
  {
    source: "IService.aidl",
    text: "interface IService { /* void bogus(); */ oneway void open(in int n); }",
  },
]);
test("BFS, overloads, AIDL evidence and depth", () => {
  const a = { from: "A.start", to: "B.open", depth: 2 };
  const r = route(g, a);
  assert.equal(r.edges.length, 2);
  assert.equal(r.edges[1].kind, "binder");
  assert.equal(r.edges[1].oneway, true);
  assert.equal(g.interfaces.length, 1);
  assert.equal(route(g, { ...a, depth: 1 }).found, false);
  assert.match(citations(r.edges), /IService.aidl#1/);
  assert.match(diagram(r.edges, "sequence"), /-->>/);
  assert.match(diagram(r.edges, "flowchart"), /flowchart TD/);
});
test("Handler constants and posted lambda and method reference", () => {
  const r = route(g, { from: "A.async", depth: 1 });
  assert.deepEqual(
    r.edges.map((e) => e.kind),
    ["message", "callback", "callback"],
  );
  assert.equal(r.edges[0].code, "RUN");
});
test("annotations and target overload selection", () => {
  const h = build([
    {
      source: "A.java",
      text: "class A { @Deprecated\n void a(){b(1);b();}\n void b(int i){}\n void b(){} }",
    },
  ]);
  for (const line of [1, 2]) {
    const r = route(h, { from: "A.a", line, to: "A.b", toLine: 4, depth: 1 });
    assert.equal(r.edges[0].definition, "A.java#4");
  }
});
