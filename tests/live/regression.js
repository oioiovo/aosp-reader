import { extra } from "./extended.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { verify, verifyBranches } from "./verify.js";
import { fileURLToPath } from "node:url";
const client = new Client({ name: "trace-check", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../../server.js", import.meta.url))],
  }),
);
const pairs = [
  ["Handler.post", "MessageQueue.enqueueMessage"],
  ["Looper.loopOnce", "Handler.dispatchMessage"],
  ["View.measure", "View.onMeasure"],
  ["ActivityThread.handleCreateService", "Service.onCreate"],
  ["ActivityThread.handleReceiver", "BroadcastReceiver.onReceive"],
  ["ActivityThread.handlePauseActivity", "Activity.onPause"],
  ["ContextImpl.startService", "ActivityManagerService.startService"],
  [
    "ContextImpl.sendBroadcast",
    "ActivityManagerService.broadcastIntentWithFeature",
  ],
  ["Activity.setContentView", "PhoneWindow.setContentView"],
  ["ContentResolver.query", "ContentProvider.query"],
  ["ContextImpl.startService", "Service.onCreate"],
  ["ContextImpl.sendBroadcast", "BroadcastReceiver.onReceive"],
  ["startActivity", "Activity.onCreate"],
];
if (process.argv.includes("--extended")) pairs.push(...extra);
try {
  for (const [i, [from, to]] of pairs.entries()) {
    try {
      const r = await client.callTool(
        { name: "aosp_auto_trace", arguments: { from, to } },
        undefined,
        { timeout: 125000 },
      );
      if (r.isError) throw Error(r.content[0].text);
      const v = JSON.parse(r.content[0].text);
      console.log(JSON.stringify(v));
      try {
        verify(v, i);
        verifyBranches(v, i);
        if (v.search?.outcome !== "candidate" || v.search.truncated)
          throw Error(
            "Missing or truncated search diagnostics: " +
              JSON.stringify(v.search?.reasons),
          );
        if (v.errors.length || v.partial.length)
          throw Error("File or parse warnings");
      } catch (e) {
        console.error("Validation failed", i + 1, e.message);
        process.exitCode = 1;
      }
      console.error(
        from,
        to,
        v.found,
        v.files.length,
        v.errors.length,
        v.edges.length,
      );
    } catch (e) {
      console.log(
        JSON.stringify({
          from,
          to,
          found: false,
          edges: [],
          files: [],
          errors: [{ reason: e.message }],
        }),
      );
      process.exitCode = 1;
      console.error(e.message);
    }
  }
} finally {
  await client.close();
}
