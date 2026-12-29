// No GitHub write credentials are passed to the child, even on configured hosts.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
const client = new Client(
  { name: "feedback-smoke", version: "1" },
  { capabilities: { elicitation: { form: {} } } },
);
let accept = false,
  calls = 0;
client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
  assert.match(params.message, /oioiovo\/aosp-reader/);
  assert.doesNotMatch(params.message, /example\.org|fakePrivate|\/Users\//);
  calls++;
  return accept
    ? { action: "accept", content: { publish: true } }
    : { action: "decline" };
});
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../../server.js", import.meta.url))],
      env: {
        AOSP_GITHUB_TOKEN: "",
        AOSP_FEEDBACK_REPO: "oioiovo/aosp-reader",
        AOSP_FEEDBACK_MODE: "confirm",
      },
    }),
  );
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    assert.ok(!r.isError, r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  const { contextId } = await call("aosp_lookup", {
    mode: "files",
    ref: "14",
    query: "fakePrivate",
  });
  assert.ok(contextId);
  const args = {
    category: "feature_request",
    contextId,
    title: "Feedback integration check",
    description: "test@example.org /Users/fakePrivate/demo",
  };
  const first = await call("aosp_feedback", args);
  console.log(first.status);
  assert.equal(first.status, "cancelled");
  accept = true;
  const next = await call("aosp_feedback", args);
  console.log(next.status, next.fingerprint);
  assert.equal(calls, 2);
  assert.equal(next.status, "manual");
  assert.doesNotMatch(
    decodeURIComponent(JSON.stringify(next)),
    /example\.org|fakePrivate|\/Users\//,
  );
  assert.equal(new URL(next.newIssueUrl).searchParams.get("body"), next.body);
  console.log("GitHub search succeeded, manual preview verified, no POST");
} finally {
  await client.close();
}
