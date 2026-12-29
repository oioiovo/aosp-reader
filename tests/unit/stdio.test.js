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

import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
test(
  "feedback through stdio requires client consent, strips private input and deduplicates",
  { timeout: 15000 },
  async (t) => {
    const client = new Client(
      { name: "confirm-check", version: "1" },
      { capabilities: { elicitation: { form: {} } } },
    );
    t.after(() => client.close());
    let accepted = false,
      requests = 0;
    client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
      requests++;
      assert.match(params.message, /oioiovo\/aosp-reader/);
      assert.doesNotMatch(
        params.message,
        /privateHost|fixture-only|secretQuery/,
      );
      return { action: "accept", content: { publish: accepted } };
    });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          "--import",
          new URL("../fixtures/github.js", import.meta.url).href,
          fileURLToPath(new URL("../../server.js", import.meta.url)),
        ],
        env: { AOSP_GITHUB_TOKEN: "fixture-only" },
      }),
    );
    assert.match(client.getInstructions(), /aosp_feedback/);
    const call = (name, args) => client.callTool({ name, arguments: args });
    const read = await call("aosp_lookup", {
      mode: "files",
      ref: "14",
      query: "secretQuery",
    });
    const { contextId } = JSON.parse(read.content[0].text);
    assert.ok(contextId);
    const input = {
      category: "other",
      contextId,
      title: "Lookup diagnostic",
      description: "fixture-only /Users/privateHost",
    };
    const spoof = await call("aosp_feedback", { ...input, confirmed: true });
    assert.ok(spoof.isError);
    const send = async () =>
      JSON.parse((await call("aosp_feedback", input)).content[0].text);
    assert.equal((await send()).status, "cancelled");
    accepted = true;
    const result = await send();
    assert.equal(result.status, "created");
    assert.equal(
      result.url,
      "https://github.com/oioiovo/aosp-reader/issues/123",
    );
    assert.equal((await send()).status, "duplicate");
    assert.equal(requests, 2);
    const error = await call("aosp_cite", { traceId: contextId });
    assert.ok(error.isError && error._meta.contextId);
    assert.match(error.content[0].text, /contextId/);
  },
);
