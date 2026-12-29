import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const client = new Client({ name: "trace-check", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../../server.js", import.meta.url))],
  }),
);
const dir = "core/java/android/app/";
const wm = "services/core/java/com/android/server/wm/";
const base = { ref: "android-14.0.0_r1", repo: "platform/frameworks/base" };
async function call(name, args) {
  const r = await client.callTool({ name: "aosp_" + name, arguments: args });
  assert(!r.isError, r.content[0].text);
  const data = JSON.parse(r.content[0].text);
  if (data.errors?.length) throw Error(JSON.stringify(data.errors));
  return data;
}
async function emit(title, result) {
  console.log("## " + title + "\n");
  if (!result.traceId) throw Error(JSON.stringify(result).slice(0, 1300));
  const d = await call("diagram", {
    traceId: result.traceId,
    format: "sequence",
  });
  assert.equal(
    d.markdown,
    (await call("cite", { traceId: result.traceId })).markdown,
  );
  console.log("```mermaid\n" + d.mermaid + "\n```\n\n" + d.markdown + "\n");
}
try {
  console.log(
    "# Android 14 · aosp-reader 自动追踪\n\nandroid-14.0.0_r1 · 三段独立的静态候选路径，重载、接收者和执行时序仍需核对。\n",
  );
  const files = [
    dir + "Activity.java",
    dir + "Instrumentation.java",
    dir + "IActivityTaskManager.aidl",
    wm + "ActivityTaskManagerService.java",
  ];
  const trace = await call("trace", {
    ...base,
    files,
    from: "Activity.startActivity",
    line: 6011,
    to: "ActivityTaskManagerService.startActivity",
  });
  await emit("调用方到系统服务", trace);
  const binder = await call("binder", {
    ...base,
    files,
    query: "startActivity",
  });
  assert(
    binder.edges.some((e) => e.from === "Instrumentation.execStartActivity"),
  );
  assert(trace.edges.some((e) => e.kind === "binder"));
  const msg = await call("async", {
    ...base,
    files: [dir + "ClientTransactionHandler.java", dir + "ActivityThread.java"],
    query: "EXECUTE_TRANSACTION",
  });
  await emit("应用主线程消息", msg);
  const end = await call("trace", {
    ...base,
    files: [
      dir + "Activity.java",
      dir + "ActivityThread.java",
      dir + "Instrumentation.java",
    ],
    from: "ActivityThread.handleLaunchActivity",
    to: "Activity.onCreate",
    sites: [{ method: "ActivityThread.performLaunchActivity", line: 3764 }],
    toLine: 1698,
  });
  assert(end.edges.some((e) => e.site.endsWith("#3764")));
  await emit("创建目标 Activity", end);
  assert(end.edges.at(-1).site.endsWith("#8595"));
  assert(end.edges.some((e) => e.to === "Activity.performCreate"));
} finally {
  await client.close();
}
