import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
const client = new Client({ name: "smoke", version: "1" });
const base = {
  repo: "platform/frameworks/base",
  ref: "refs/tags/android-14.0.0_r1",
  path: "core/java/android/app",
};
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../../server.js", import.meta.url))],
    }),
  );
  console.log((await client.listTools()).tools.map((t) => t.name));
  async function call(name, args) {
    const r = await client.callTool({ name, arguments: { ...base, ...args } });
    assert(!r.isError, r.content[0].text);
    return JSON.parse(r.content[0].text);
  }
  const dir = await call("aosp_list", {});
  assert(dir.entries.some((e) => e.name === "Activity.java"));
  const path = base.path + "/Activity.java";
  const found = await call("aosp_find", {
    path,
    query: "protected void onCreate(",
  });
  const declaration = found.matches.find(([, line]) =>
    line.trim().startsWith("protected void onCreate("),
  );
  const start = declaration[0];
  const read = await call("aosp_read", { path, start, count: 3 });
  assert.deepEqual(read.rows[0], declaration);
  console.log(read);
  async function check(name, args) {
    const r = await client.callTool({ name: "aosp_" + name, arguments: args });
    console.log(name, r.content[0].text.slice(0, 160));
    assert(!r.isError, r.content[0].text);
    return JSON.parse(r.content[0].text);
  }
  const ref = "api-34";
  assert((await check("versions", { filter: "android-14.0.0_r1" })).total);
  assert(
    (await check("projects", { ref, filter: "frameworks/base" })).items.some(
      (p) => p.repo === base.repo,
    ),
  );
  const resolved = await check("resolve", {
    ref,
    className: "android.app.Activity",
  });
  assert.equal(resolved.path, path);
  const args = { ref, path: "frameworks/base/" + path };
  const sym = await check("symbol", { ...args, query: "onCreate", body: true });
  assert(sym.hits.some((h) => h.start <= start && h.end > start));
  const results = await check("search", {
    ref,
    query: "onCreate",
    files: [
      args.path,
      args.path.replace("Activity.java", "Instrumentation.java"),
    ],
    budget: 1,
    mode: "symbol",
  });
  assert(results.cursor);
  assert((await check("search", { cursor: results.cursor })).hits.length);
  assert(
    (
      await check("references", {
        ref,
        files: [args.path],
        query: "startActivity",
        mode: "calls",
      })
    ).hits.length,
  );
  const indexed = await check("index", { ref, files: [args.path] });
  assert.equal(indexed.scannedFiles, 1);
  assert(
    (await check("lookup", { ref, mode: "outgoing", query: "onCreate" })).hits
      .length,
  );
  assert((await check("diff", { ...args, toRef: "13" })).changed);
  assert((await check("commit", { ref, repo: base.repo })).commit);
  for (const name of ["log", "blame"]) {
    const r = await client.callTool({ name: "aosp_" + name, arguments: args });
    if (r.isError) assert.match(r.content[0].text, /HTTP (401|403)/);
    console.log(name, r.isError ? "authentication required" : "ok");
  }
} finally {
  await client.close();
}
