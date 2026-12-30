import { parseJava } from "../../src/trace/graph.js";
import { explore } from "../../src/trace/paths.js";
import { programs } from "./fixtures.js";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const cases = programs();
assert.equal(cases.length, 130);
assert.equal(new Set(cases.slice(30).map((x) => x.b.code)).size, 100);
// Execute each variant as a separate class with isolated statics.
const inputs = cases.flatMap((c) => [c.a, c.b]);
function executable(cmd) {
  return process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", cmd) : cmd;
}
function oracle() {
  const dir = mkdtempSync(join(tmpdir(), "aosp-fixtures-"));
  try {
    const classes = inputs
      .map(
        ({ code, owner, entry, counter }, i) => `class Trial${i} {
 static ${code}
 static int measure(){${owner} x=new ${owner}();x.${entry}();return x.${counter};}
 }`,
      )
      .join("\n");
    const calls = inputs
      .map((_, i) => "System.out.println(Trial" + i + ".measure());")
      .join("\n");
    writeFileSync(
      join(dir, "Check.java"),
      classes +
        "\npublic class Check {public static void main(String[] args){" +
        calls +
        "}}",
    );
    execFileSync(
      executable("javac"),
      ["-proc:none", "-encoding", "UTF-8", "Check.java"],
      { cwd: dir, timeout: 60000 },
    );
    const counts = execFileSync(executable("java"), ["-cp", dir, "Check"], {
      cwd: dir,
      timeout: 15000,
      encoding: "utf8",
    })
      .trim()
      .split(/\s+/)
      .map(Number);
    assert.equal(counts.length, inputs.length);
    counts.forEach((n, i) =>
      assert.equal(
        n,
        i < 60 && i % 2 === 0 ? 0 : 1,
        "Unexpected JVM oracle for variant " + i,
      ),
    );
    return counts;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const counts = oracle();
function run({ code, owner, entry, goal, names }, hits) {
  const t = performance.now();
  const { defs, env, partial } = parseJava("sample.java", code);
  const from = owner + "." + entry,
    to = owner + "." + goal;
  const r = explore({ defs, envs: [env], contracts: [], from, to, want() {} });
  const ms = +(performance.now() - t).toFixed(3);
  assert(!partial && r.starts && r.ends && !r.search.truncated);
  const original = new Map(Object.entries(names).map(([k, v]) => [v, k]));
  const decode = (name) =>
    name.replace(/[A-Za-z_]\w*/g, (k) => original.get(k) || k);
  const signature = r.edges.map((e) => [decode(e.from), e.kind, decode(e.to)]);
  return { from, to, hits, found: r.found, signature, ms };
}
for (const [i, { id, label, a, b }] of cases.entries()) {
  const before = run(a, counts[2 * i]),
    after = run(b, counts[2 * i + 1]);
  const stable =
    JSON.stringify(before.signature) === JSON.stringify(after.signature);
  const status =
    i < 30
      ? before.found
        ? "false_positive"
        : after.found
          ? "discriminated"
          : "both_missed"
      : !before.found && !after.found
        ? "both_missed"
        : !before.found
          ? "gain"
          : !after.found
            ? "loss"
            : stable
              ? "stable_hit"
              : "path_changed";
  console.log(JSON.stringify({ id, label, status, before, after }));
}
