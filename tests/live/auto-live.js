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
try {
  const r = await client.callTool(
    {
      name: "aosp_auto_trace",
      arguments: { from: "startActivity", to: "Activity.onCreate" },
    },
    undefined,
    { timeout: 125000 },
  );
  assert(!r.isError, r.content[0].text);
  const v = JSON.parse(r.content[0].text);
  console.error(
    v.files.map((x) => x.split("/").pop()),
    v.errors,
    v.diagnostic,
    v.visited,
  );
  console.error(
    v.edges
      .map(
        (e) =>
          e.from + "#" + e.site.split("#")[1] + " → " + e.to + " " + e.kind,
      )
      .join("\n"),
  );
  assert(v.found);
  assert.equal(v.errors.length, 0);
  assert.equal(v.ref, "refs/tags/android-14.0.0_r1");
  assert.deepEqual(
    v.edges.filter((e) => e.kind === "binder").map((e) => e.interface),
    ["IActivityTaskManager", "IApplicationThread"],
  );
  assert(v.edges.some((e) => e.code === "EXECUTE_TRANSACTION"));
  assert(
    v.edges.some(
      (e) => e.callback === "LaunchActivityItem" && e.factory.endsWith("#923"),
    ),
  );
  assert(v.edges.some((e) => e.site.endsWith("TaskFragment.java#1529")));
  assert(
    v.edges.at(-1).site.endsWith("#8595") &&
      v.edges.at(-1).definition.endsWith("#1698"),
  );
  for (let i = 1; i < v.edges.length; i++)
    assert.equal(v.edges[i].from, v.edges[i - 1].to);
  assert(v.edges.length > 0);
  assert(v.edges.every((e) => e.inferred && e.definition && e.site));
  const d = await client.callTool({
    name: "aosp_diagram",
    arguments: { traceId: v.traceId, format: "sequence" },
  });
  const { mermaid, markdown } = JSON.parse(d.content[0].text);
  const rows = v.edges.map(
    (e, i) =>
      "| " +
      (i + 1) +
      " | [" +
      e.from +
      "](" +
      e.site +
      ") | \`" +
      e.inferred +
      "\` | [" +
      e.to +
      "](" +
      e.definition +
      ") | " +
      (e.aidl
        ? "[" + e.interface + "](" + e.aidl + ")"
        : e.factory
          ? "[装入 " + e.callback + "](" + e.factory + ")"
          : e.code || e.kind) +
      " |",
  );
  console.log(
    [
      "# Android 14 · startActivity 到 Activity.onCreate",
      "## 验证结果",
      '通过 stdio MCP 的 aosp_auto_trace 调用，输入仅为 \`{"from":"startActivity","to":"Activity.onCreate"}\`。版本为 \`' +
        v.ref +
        "\`。共读取 " +
        v.files.length +
        " 个源码文件，得到 " +
        v.edges.length +
        " 步，网络错误 " +
        v.errors.length +
        " 个，含语法解析警告的文件 " +
        v.partial.length +
        " 个。",
      "这是目标进程已绑定、创建普通新实例时的静态候选链。图中按类区分参与者。两次 Binder 接口分发均有 AIDL 证据。Message 行指向接收端 case，事务行额外链接回调装入位置。仅显示通向终点的调用，省略同级准备操作。未验证冷启动、暂停等待、实例复用及运行时线程顺序。",
      "## 源码与接收者类型",
      "左侧链接指向调用行，右侧链接指向目标定义或消息分支。类型来自静态声明，接口与实际执行类可能不同。重载用链接中的行号区分。",
      [
        "| 步 | 调用位置 | 推导类型 | 目标 | 分发依据 |",
        "|---:|---|---|---|---|",
        ...rows,
      ].join("\n"),
      "## 时序图",
      "\`\`\`mermaid\n" + mermaid + "\n\`\`\`",
      "## 实际读取文件",
      v.files
        .sort()
        .map((x) => "- [" + x.split("/").pop() + "](" + x + ")")
        .join("\n"),
      ...(v.partial.length ? ["## 语法解析警告", v.partial.join("\n")] : []),
    ].join("\n\n"),
  );
} finally {
  await client.close();
}
