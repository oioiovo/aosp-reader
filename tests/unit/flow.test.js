import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJava } from "../../src/trace/graph.js";
import { explore } from "../../src/trace/paths.js";
function run(src, from = "Demo.start", to = "Demo.end") {
  const { defs, env } = parseJava("src.java", src);
  return explore({ defs, envs: [env], contracts: [], from, to, want() {} });
}
test("guard clause propagates boolean through two method calls", () => {
  const src =
    "class Demo{void start(){check(false);}void check(boolean p){boolean alias=p; gate(alias);}void gate(boolean ok){if(!ok)return;end();}void end(){}}";
  assert(!run(src).found);
  const result = run(src.replace("false", "true"));
  assert(result.found);
  assert.equal(result.edges.at(-1).guards[0].status, "confirmed");
});
test("null arguments eliminate an inconsistent switch of overloads", () => {
  const src = `class Demo {
 void start(){open(null);}
 void open(Object obj){
 if(obj!=null){end();}
 else{end();}
 }
 void end(){}
 }`;
  const r = run(src);
  assert.equal(r.edges.at(-1).site, "src.java#5");
  assert.equal(r.edges.at(-1).guards[0].status, "confirmed");
});
test("unknown extra preconditions are less preferred but retained", () => {
  const src = `class Demo{
 void start(boolean special,boolean enabled){
 if(!special){end();}
 else if(enabled){end();}
 }
 void end(){}
 }`;
  const r = run(src);
  assert.equal(r.edges[0].site, "src.java#3");
  assert.equal(r.decisions[0].choices[0].guards.length, 2);
  assert.equal(r.confidence, "medium");
});
test("same declared type, different instance and alias across parameters", () => {
  const src = `interface Tool{void cut();}
 class Knife implements Tool{public void cut(){}}
 class Saw implements Tool{public void cut(){}}
 class Demo{void start(){Tool a=new Knife();Tool b=new Saw();Tool alias=a;pass(alias);}
 void pass(Tool tool){tool.cut();}}`;
  assert(run(src, "Demo.start", "Knife.cut").found);
  assert(!run(src, "Demo.start", "Saw.cut").found);
});
test("contradictory local guard is unreachable, matching object is non-null", () => {
  const src =
    "class Demo{void start(){Object x=new Object();if(x==null)end();}void end(){}}";
  assert(!run(src).found);
  assert(run(src.replace("==", "!=")).found);
});
test("loop exit and branch after throw", () => {
  const src =
    "class Demo{void start(){gate(true);}void gate(boolean bad){while(ready()){break;}if(bad)throw new Error();end();}void end(){}}";
  assert(!run(src).found);
});
test("constructor field mapping follows a forwarded parameter", () => {
  const src = `class Packet{boolean flag; Packet(boolean arg){this(arg,0);} Packet(boolean val,int n){flag=val;}}
 class Demo{void start(){Packet a=new Packet(false); pass(a);}
 void pass(Packet what){if(what.flag)end();}void end(){}}`;
  assert(!run(src).found);
  assert(run(src.replace("Packet(false)", "Packet(true)")).found);
});
test("same arity variants report ambiguity, not certainty", () => {
  const src = `class Demo{
 void start(boolean flag){
 if(flag){end();}
 else {end();}
 }void end(){}
 }`;
  const r = run(src);
  assert.equal(r.confidence, "low");
  assert.equal(r.analysis.variants, 2);
});
test("a matching element in a loop can change a constructor-propagated flag", () => {
  const src = `class Job{List tasks;boolean flag;Job(List tasks,boolean flag){this.tasks=tasks;this.flag=flag;}}
 class Demo{
 void start(List tasks){
 Target target=(Target)tasks.get(0);
 Job j=new Job(tasks,false);
 submit(j);}
 void submit(Job job){
 boolean sync=job.flag;
 if(!sync){
 for(int i=0;i<job.tasks.size();i++){
 if(job.tasks.get(i) instanceof Target){
 sync=true; break;
 }}}
 if(sync){end();}
 else {end();}
 }
 void end(){}
 }`;
  const r = run(src);
  assert.equal(r.edges.at(-1).site, "src.java#14");
  assert(
    r.edges
      .at(-1)
      .evidence.some((e) => e.kind === "element-test" && e.initial === "false"),
  );
});

test("an unbound, shorter interface route must not hide a concrete path", () => {
  const src = `interface Action{void run();}
  class Target implements Action {public void run(){finish();} void finish(){}}
  class Demo {void start(Action unknown){unknown.run();via();}
  void via(){Action known=new Target(); known.run();}}`;
  const result = run(src, "Demo.start", "Target.finish");
  assert.equal(result.found, true);
  assert(result.edges.some((e) => e.to === "Demo.via"));
});

test("unreachable code after an unconditional return cannot be cited", () => {
  assert(!run("class Demo{void start(){return;end();}void end(){}}").found);
});
