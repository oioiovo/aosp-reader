import test from "node:test";
import assert from "node:assert/strict";
import { parseJava, aidl } from "../../src/trace/graph.js";
import { explore } from "../../src/trace/paths.js";
function run(text, from, to, contract = "") {
  const { defs, env } = parseJava("case.java", text);
  return explore({
    defs,
    envs: [env],
    from,
    to,
    contracts: aidl("contract.aidl", contract),
    want() {},
  });
}
const fixtures = [
  [
    "parameter propagation",
    "class Alpha{void start(){dispatch(true);} void dispatch(boolean enabled){if(enabled)finish();} void finish(){}}",
    "Alpha.finish",
    ["call", "call"],
  ],
  [
    "field-backed callbacks",
    `interface Work{void execute();}
 class Command implements Work{public void execute(){}}
 class Box{Work pending; void register(Work value){this.pending=value;} void drain(){pending.execute();}}
 class Alpha{Box box;void start(){box.register(new Command());box.drain();}}`,
    "Command.execute",
    ["call", "callback"],
  ],
  [
    "switch parameter",
    `class Alpha{static final int READY=1;void start(){publish(READY);} void publish(int event){switch(event){case READY: finish();break;case SKIP: other();}}void finish(){}void other(){}}`,
    "Alpha.finish",
    ["call", "call"],
  ],
  [
    "interface binding",
    "interface Work{void execute();} class Command implements Work{public void execute(){}} class Alpha{Work value=new Command();void start(){value.execute();}}",
    "Command.execute",
    ["virtual"],
  ],
  [
    "anonymous Binder",
    `class Alpha{IRemote remote; void start(){remote.invoke();}}
 class Host{Object endpoint=new IRemote.Stub(){ public void invoke(){finish();}}; void finish(){}}`,
    "Host.finish",
    ["binder", "call"],
    "interface IRemote{void invoke();}",
  ],
  [
    "submitted command",
    `abstract class Work { abstract void execute(); }
    class LeafItem extends Work { static LeafItem obtain(){return new LeafItem();}void execute(){} }
    class Box { Work command; void addCallback(Work w){ command=w; } }
    class Alpha { void start(){Box box=new Box();box.addCallback(LeafItem.obtain());send(box);}
    void send(Box input){input.command.execute();} }`,
    "LeafItem.execute",
    ["call", "transaction"],
  ],
  [
    "anonymous override",
    `class Core{void dispatch(){compute();} void compute(){}}
 class Alpha{Core field=new Core(){void compute(){finish();}}; void start(){field.dispatch();} void finish(){}}`,
    "Alpha.finish",
    ["call", "virtual", "call"],
  ],
];
for (const [label, text, to, kinds, contract] of fixtures) {
  test("renaming preserves " + label, () => {
    const names = new Map();
    function rename(source) {
      return source.replace(/\b[A-Za-z_]\w*\b/g, (k) => {
        if (
          "class interface void int case break static final new this boolean if true public implements switch Object Stub abstract extends return"
            .split(" ")
            .includes(k)
        )
          return k;
        if (!names.has(k))
          names.set(
            k,
            (/^[A-Z_]+$/.test(k) ? "Z" : /^[A-Z]/.test(k) ? "Q" : "w") +
              names.size,
          );
        return names.get(k);
      });
    }
    for (const change of [(x) => x, rename]) {
      const r = run(
        change(text),
        change("Alpha.start"),
        change(to),
        contract && change(contract),
      );
      assert.equal(r.found, true);
      assert.deepEqual(
        r.edges.map((e) => e.kind),
        kinds,
      );
    }
  });
}
test("mismatched switch case cannot win by reverse search", () => {
  assert(!run(fixtures[2][1], "Alpha.start", "Alpha.other").found);
});
test("registration must match the actual field read", () => {
  const src = fixtures[1][1]
    .replace("Work pending;", "Work pending; Work unrelated;")
    .replace("pending.execute", "unrelated.execute");
  assert(!run(src, "Alpha.start", "Command.execute").found);
});
test("only a scheduled Runnable can cross the asynchronous boundary", () => {
  const src =
    "class Alpha{Object queue;void start(){queue.post(new Runnable(){public void run(){finish();}});}void finish(){}}";
  assert(run(src, "Alpha.start", "Alpha.finish").found);
  assert(
    !run(src.replace("post", "discard"), "Alpha.start", "Alpha.finish").found,
  );
});
