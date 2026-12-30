import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import {
  mkdtempSync,
  statSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cases } from "./android.js";
import { evaluate } from "./evaluate.js";
const temp = mkdtempSync(join(tmpdir(), "reader-bench-"));
const counter = join(temp, "requests");
writeFileSync(counter, "");
const client = new Client({ name: "holdout", version: "1" });
const started = performance.now();
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        "--import",
        new URL("./requests.js", import.meta.url).href,
        fileURLToPath(new URL("../../server.js", import.meta.url)),
      ],
      env: { AOSP_BENCH_COUNTER: counter, AOSP_FEEDBACK_MODE: "off" },
    }),
  );
  console.error(
    "ready",
    client.getServerVersion(),
    process.version,
    process.platform,
    process.arch,
    Math.round(performance.now() - started),
  );
  for (const [i, pair] of cases.entries()) {
    const [from, to] = pair;
    for (const pass of ["first", "repeat"]) {
      const n = statSync(counter).size;
      const start = performance.now();
      let r;
      try {
        const result = await client.callTool(
          { name: "aosp_auto_trace", arguments: { from, to } },
          undefined,
          { timeout: 125000 },
        );
        r = result.isError
          ? { failure: result.content[0].text }
          : JSON.parse(result.content[0].text);
      } catch (e) {
        r = { failure: e.message };
      }
      const ms = +(performance.now() - start).toFixed(2);
      const row = {
        id: i + 1,
        pass,
        from,
        to,
        ms,
        requests: statSync(counter).size - n,
        status: evaluate(pair, r),
        r,
      };
      console.log(JSON.stringify(row));
      console.error(
        row.id,
        pass,
        from,
        row.status,
        ms,
        row.requests,
        r.edges?.length,
      );
      if (r.failure) process.exitCode = 1;
    }
  }
} finally {
  await client.close();
  unlinkSync(counter);
  rmdirSync(temp);
}
