import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJava, aidl } from "../../src/trace/graph.js";
import { explore } from "../../src/trace/paths.js";
function check(text, from, to, contract = "") {
  const { defs, env } = parseJava("source.java", text);
  return explore({
    defs,
    envs: [env],
    from,
    to,
    contracts: aidl("api.aidl", contract),
    want() {},
  });
}
test("Reverse suffix joins a typed path. Unrelated owners do not match", () => {
  const src =
    "class Demo{Worker w;void run(){w.submit();}} class Worker{void submit(){finish();} void finish(){}} class Unknown{void finish(){}}";
  const a = check(src, "Demo.run", "Worker.finish");
  assert(a.found && a.meet);
  assert.equal(a.edges.length, 2);
  assert(!check(src, "Demo.run", "Unknown.finish").found);
});
test("Receiver implementation follows the assignment, not another implementer", () => {
  const src =
    "interface Sink{void flush();} class Writer{Sink out=new Good();void go(){out.flush();}} class Good implements Sink{public void flush(){}} class Bad implements Sink{public void flush(){}}";
  assert(check(src, "Writer.go", "Good.flush").found);
  assert(!check(src, "Writer.go", "Bad.flush").found);
});
test("Inner class resolves a call on the enclosing instance", () => {
  const src = "class Outer {class Inner {void go(){done();}} void done(){} }";
  assert(check(src, "Inner.go", "Outer.done").found);
});
test("Handwritten Binder dispatch requires matching transaction constants", () => {
  const src =
    "interface IStore{void put();} class StoreProxy implements IStore{IBinder b; public void put(){b.transact(PUT,data,reply,0);} } abstract class StoreNative extends Binder implements IStore{void onTransact(int code){switch(code){case PUT: put();}}} class Local extends StoreNative{public void put(){}}";
  const a = check(src, "StoreProxy.put", "Local.put");
  assert(a.found);
  assert.equal(a.edges[0].kind, "binder-native");
  assert(
    !check(
      src.replace("case PUT", "case DELETE"),
      "StoreProxy.put",
      "Local.put",
    ).found,
  );
});
test("AIDL ignores classes which do not extend its Stub", () => {
  const src =
    "class Caller{IWriter remote; void begin(){remote.write();}} class Sink extends IWriter.Stub{public void write(){}} class Wrong{public void write(){}}";
  const contract = "interface IWriter{void write();}";
  assert(check(src, "Caller.begin", "Sink.write", contract).found);
  assert(!check(src, "Caller.begin", "Wrong.write", contract).found);
});
test("Handler dispatch excludes unrelated switch branches", () => {
  const src =
    "class Hub{void start(){sendMessage(LOAD,1);} void handleMessage(Message m){switch(m.what){case LOAD: read();break; case SAVE: write();break;}} void read(){} void write(){} }";
  assert(check(src, "Hub.start", "Hub.read").found);
  assert(!check(src, "Hub.start", "Hub.write").found);
});
