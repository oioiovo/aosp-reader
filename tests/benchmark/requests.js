// Benchmark-only observer in the child process. Count HTTP requests without
// reading URLs, headers, bodies, credentials or intercepting fetch.
import { channel } from "node:diagnostics_channel";
import { appendFileSync } from "node:fs";
channel("undici:request:create").subscribe(() =>
  appendFileSync(process.env.AOSP_BENCH_COUNTER, "."),
);
