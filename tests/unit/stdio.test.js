import assert from "node:assert/strict";
import test from "node:test";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test(
  "root stdio entry works outside the project directory",
  { timeout: 15000 },
  async (t) => {
    const client = new Client({ name: "entry-check", version: "1" });
    t.after(() => client.close());
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("../../server.js", import.meta.url))],
        cwd: tmpdir(),
      }),
    );
    const { tools } = await client.listTools();
    const names = new Set(tools.map((tool) => tool.name));
    for (const name of [
      "aosp_auto_trace",
      "aosp_trace",
      "aosp_cite",
      "aosp_diagram",
      "aosp_index",
    ]) {
      assert.ok(names.has(name), name);
    }
  },
);
