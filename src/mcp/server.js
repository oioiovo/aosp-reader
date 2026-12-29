#!/usr/bin/env node
import { registerTrace } from "./trace-tools.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createTwoFilesPatch } from "diff";
import {
  context,
  url,
  file,
  json,
  tree,
  manifest,
  tags,
  revision,
  resolve,
  locate,
  safe,
} from "../source/gitiles.js";
import { lookup } from "../source/indexer.js";
import { literal, search } from "../source/search.js";
import { analyze } from "../source/syntax.js";
import { contexts, version } from "../feedback/context.js";
import { registerFeedback, instructions } from "./feedback-tools.js";
const store = contexts();
const enabled = process.env.AOSP_FEEDBACK_MODE !== "off";
const server = new McpServer(
  { name: "aosp-reader", version },
  enabled ? { instructions } : {},
);
const path = z
  .string()
  .min(1)
  .max(700)
  .refine((v) => {
    try {
      safe(v);
      return true;
    } catch {
      return false;
    }
  });
const ref = path.describe(
  "Release (14 or api-34 selects android-14.0.0_r1), exact tag, refs/heads/main or SHA",
);
const base = {
  ref,
  repo: path
    .optional()
    .describe(
      "Git project e.g. platform/frameworks/base. Omit for workspace paths",
    ),
  path: path.describe(
    "Relative to repo, or full AOSP workspace path when repo omitted",
  ),
};
const dir = { ...base, path: path.optional() };
const offset = z.number().int().min(0).max(10000000).default(0);
const start = z.number().int().positive().default(1);
const count = z.number().int().min(1).max(150).default(60);
const query = z.string().min(1).max(200);
function tool(name, description, inputSchema, run) {
  server.registerTool(
    "aosp_" + name,
    { description, inputSchema, annotations: { readOnlyHint: true } },
    async (args, extra) => {
      try {
        const signal = AbortSignal.any([
          extra.signal,
          AbortSignal.timeout(
            name === "auto_trace" || (name === "trace" && !args.files)
              ? 115000
              : 45000,
          ),
        ]);
        const result = await context.run(signal, () => run(args));
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                enabled &&
                  result &&
                  !Array.isArray(result) &&
                  typeof result === "object"
                  ? { ...result, ...store.record(name, args, result) }
                  : result,
              ),
            },
          ],
        };
      } catch (e) {
        const meta = enabled ? store.record(name, args, null, e) : null;
        return {
          isError: true,
          ...(meta ? { _meta: meta } : {}),
          content: [
            {
              type: "text",
              text:
                e.message +
                " " +
                (e.cause?.message || "") +
                (meta ? "\n" + JSON.stringify(meta) : ""),
            },
          ],
        };
      }
    },
  );
}
function page(items, offset, n = 100) {
  return {
    total: items.length,
    items: items.slice(offset, offset + n),
    next: offset + n < items.length ? offset + n : null,
  };
}
tool(
  "versions",
  "List official manifest Android tags, optionally filtered by substring.",
  { filter: query.optional(), offset },
  async (a) =>
    page(
      (await tags()).filter((t) => !a.filter || t.includes(a.filter)),
      a.offset,
    ),
);
tool(
  "projects",
  "List manifest projects with paths and revisions.",
  { ref, filter: query.optional(), offset },
  async (a) => {
    const { projects, warnings } = await manifest(revision(a.ref));
    return {
      warnings,
      ...page(
        projects.filter(
          (p) =>
            !a.filter || p.root.includes(a.filter) || p.repo.includes(a.filter),
        ),
        a.offset,
      ),
    };
  },
);
tool(
  "resolve",
  "Map workspace path, or locate a fully qualified JVM class using source roots. For className omit repo unless supplying repo-relative roots.",
  {
    ...dir,
    className: z
      .string()
      .regex(/^[\w.$]+$/)
      .max(300)
      .optional(),
    roots: z.array(path).min(1).max(12).optional(),
  },
  resolve,
);
tool(
  "list",
  "List project directory, omit path for project root.",
  { ...dir, offset },
  async (a) => {
    const dest = await locate(a);
    const t = await tree(dest);
    const { items, ...rest } = page(t.entries, a.offset);
    return { source: url(dest) + "/", tree: t.id, ...rest, entries: items };
  },
);
function read(text, source, start, count) {
  const lines = text ? text.replace(/\n$/, "").split(/\r?\n/) : [];
  const rows = [];
  let budget = 18000;
  for (let i = start - 1; i < Math.min(lines.length, start - 1 + count); i++) {
    const line = lines[i];
    if (line.length > budget && rows.length) break;
    rows.push([
      i + 1,
      line.slice(0, budget) + (line.length > budget ? "…[truncated]" : ""),
    ]);
    budget -= line.length;
    if (budget <= 0) break;
  }
  return {
    source: source + "#" + start,
    total: lines.length,
    rows,
    next: start + rows.length <= lines.length ? start + rows.length : null,
  };
}
tool(
  "read",
  "Read numbered UTF-8 lines (1-based).",
  { ...base, start, count },
  async (a) => {
    const dest = await locate(a);
    return read(await file(dest), url(dest), a.start, a.count);
  },
);
tool(
  "find",
  "Case-sensitive literal search within one file.",
  { ...base, query, start },
  async (a) => {
    const dest = await locate(a);
    return {
      source: url(dest),
      ...literal(await file(dest), a.query, a.start),
    };
  },
);
tool(
  "symbol",
  "Tree-sitter type and method outline or exact name. Set body to extract the first matching definition on this page.",
  {
    ...base,
    query: query.optional(),
    offset,
    body: z.boolean().default(false),
  },
  async (a) => {
    const dest = await locate(a),
      text = await file(dest),
      source = url(dest);
    const result = analyze(dest.path, text, "symbol", a.query, a.offset);
    const first = result.hits[0];
    return {
      source,
      ...result,
      body:
        first && a.body
          ? read(
              text,
              source,
              first.start,
              Math.min(150, first.end - first.start + 1),
            )
          : undefined,
    };
  },
);
tool(
  "lookup",
  "Query session index populated by aosp_index. List files, definitions, incoming or outgoing calls by exact method name.",
  {
    ref,
    query: query.optional(),
    mode: z.enum(["files", "definitions", "incoming", "outgoing"]),
    offset,
  },
  lookup,
);
for (const name of ["search", "references", "index"]) {
  tool(
    name,
    (name === "index"
      ? "Build an in-memory syntax index for aosp_lookup. No query needed. "
      : "") +
      "Paged scan. Supply ref, query and files or directory roots or repo or global=true (entire manifest, very slow). Continue with cursor alone. References are syntactic candidates, not type-resolved.",
    {
      ...dir,
      ref: ref.optional(),
      query: query.optional(),
      files: z.array(path).min(1).max(30).optional(),
      roots: z.array(path).min(1).max(12).optional(),
      global: z.boolean().default(false),
      cursor: z.string().uuid().optional(),
      mode:
        name === "index"
          ? z.literal("index").default("index")
          : name === "search"
            ? z.enum(["text", "symbol"]).default("text")
            : z.enum(["references", "calls"]).default("references"),
      extensions: z
        .array(z.string().regex(/^\w{1,12}$/))
        .min(1)
        .max(30)
        .default(["java", "kt", "c", "cpp", "cc", "h", "hpp"]),
      budget: z.number().int().min(1).max(24).default(8),
    },
    (a) => {
      if (
        !a.cursor &&
        (!a.ref ||
          (!a.query && name !== "index") ||
          (!a.global && !a.files && !a.roots && !a.path && !a.repo))
      )
        throw Error("Missing ref, query or scope");
      if (a.global && (a.files || a.path || a.roots || a.repo))
        throw Error("global cannot be combined with a narrower scope");
      return search(a);
    },
  );
}
tool(
  "diff",
  "Unified diff between two revisions of a file. Optional target path for moved files.",
  { ...base, toRef: ref, toPath: path.optional(), offset },
  async (a) => {
    const left = await locate(a),
      right = await locate({ ...a, path: a.toPath || a.path, ref: a.toRef });
    const [before, after] = await Promise.all([file(left), file(right)]);
    const patch = createTwoFilesPatch(
      url(left),
      url(right),
      before,
      after,
      "",
      "",
      { context: 3, timeout: 2500, maxEditLength: 12000 },
    );
    if (patch === undefined) throw Error("Diff too large");
    return {
      from: url(left),
      to: url(right),
      changed: before !== after,
      ...page(
        patch
          .split("\n")
          .map((line) => (line.length > 500 ? line.slice(0, 500) + "…" : line)),
        a.offset,
        80,
      ),
    };
  },
);
tool(
  "commit",
  "Read project commit metadata and parents without history access.",
  { ref, repo: path },
  async (a) => {
    const d = await locate(a);
    const { commit, parents, author, message } = await json(url(d));
    return {
      source: url(d),
      commit,
      parents,
      author,
      message: message?.slice(0, 6000),
    };
  },
);
tool(
  "log",
  "Gitiles history, may require authenticated access.",
  {
    ...dir,
    limit: z.number().int().min(1).max(30).default(10),
    cursor: query.optional(),
  },
  async (a) => {
    const source = url(await locate(a), "+log");
    const { log, next } = await json(source, {
      n: a.limit,
      ...(a.cursor ? { s: a.cursor } : {}),
    });
    return {
      source,
      next,
      log: log.map(({ commit, author, message }) => ({
        commit,
        author,
        message: message.slice(0, 800),
      })),
    };
  },
);
tool(
  "blame",
  "Gitiles attribution for selected lines, may require authenticated access.",
  { ...base, start, count },
  async (a) => {
    const source = url(await locate(a), "+blame");
    const raw = await json(source);
    const regions = raw.regions ?? raw;
    if (!Array.isArray(regions)) throw Error("Unsupported blame response");
    return {
      source,
      regions: regions.flatMap((r) =>
        (r.ranges ?? [r])
          .filter(
            (x) => x.start < a.start + a.count && x.start + x.count > a.start,
          )
          .map((x) => ({
            commit: r.commit,
            path: r.path,
            author: r.author,
            start: x.start,
            count: x.count,
          })),
      ),
    };
  },
);
registerTrace(tool, base);
registerFeedback(server, store);
await server.connect(new StdioServerTransport());
