import { automatic } from "../trace/auto.js";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { loadGraph, route } from "../trace/graph.js";
import { file, locate, url } from "../source/gitiles.js";
const saved = new Map();
const ident = z
  .string()
  .regex(/^[A-Za-z_$][\w$]*$/)
  .max(150);
const method = z
  .string()
  .regex(/^[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*$/)
  .max(300);
const endpoint = z
  .string()
  .regex(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/)
  .max(220);
const note =
  "Static candidates with partial type inference. Runtime order and IPC are unverified. Verify receiver and overloads.";
function save(result) {
  if (!result.edges.length) return result;
  if (saved.size >= 24) saved.delete(saved.keys().next().value);
  const traceId = randomUUID();
  saved.set(traceId, result.edges);
  return { ...result, traceId };
}
function retrieve(id) {
  const rows = saved.get(id);
  if (!rows) throw Error("Unknown traceId. Run trace, binder or async again.");
  return rows;
}
export function citations(rows) {
  return rows
    .map((e, i) =>
      [
        i + 1 + ".",
        "[" + e.from + "](" + e.site + ")",
        ...(e.otherSites || []).map(
          (s) => "[另一个调用点 L" + s.split("#").at(-1) + "](" + s + ")",
        ),
        e.kind,
        e.confidence ? "(" + e.confidence + ")" : "",
        "→",
        "[" + e.to + "](" + e.definition + ")",
        e.factory ? "[callback](" + e.factory + ")" : "",
        e.aidl ? "[" + e.interface + "](" + e.aidl + ")" : "",
      ]
        .join(" ")
        .trim(),
    )
    .join("\n");
}
export function diagram(rows, format) {
  const sequence = format === "sequence";
  const labels = new Map();
  const key = (s) => (sequence ? s.split(".")[0] : s);
  for (const e of rows)
    for (const s of [e.from, e.to])
      if (!labels.has(key(s))) labels.set(key(s), "N" + labels.size);
  const safe = (s) => s.replace(/[^a-zA-Z0-9_.]/g, "_");
  const lines = sequence ? ["sequenceDiagram", "autonumber"] : ["flowchart TD"];
  for (const [s, k] of labels)
    lines.push(
      sequence
        ? "participant " + k + " as " + safe(s)
        : k + '["' + safe(s) + '"]',
    );
  for (const e of rows) {
    const a = labels.get(key(e.from)),
      b = labels.get(key(e.to));
    const label = safe(e.code || e.scheduler || e.interface || e.kind);
    const async = e.kind === "message" || e.kind === "callback" || e.oneway;
    lines.push(
      sequence
        ? a +
            (async ? "-->>" : "->>") +
            b +
            ": " +
            safe(e.from.split(".")[1]) +
            " to " +
            safe(e.to.split(".")[1]) +
            " (" +
            label +
            ")"
        : a + (async ? " -.->" : " -->") + "|" + label + "| " + b,
    );
  }
  return lines.join("\n");
}
export function registerTrace(tool, base) {
  tool(
    "auto_trace",
    "Discover Java/AIDL sources and trace between two methods. Inspect guards, objects, evidence, confidence and decisions. Check search.truncated and search.reasons before interpreting a miss. Static candidates only. Android 14 by default. Qualify at least one Class.method. A bare method inherits the other class.",
    {
      from: endpoint,
      to: endpoint,
      ref: base.ref.optional(),
      line: z.number().int().positive().optional(),
      toLine: z.number().int().positive().optional(),
    },
    async (a) => save(await automatic(a)),
  );
  const scope = {
    ref: base.ref,
    repo: base.repo,
    files: z
      .array(base.path.refine((s) => /\.(java|aidl)$/.test(s)))
      .min(1)
      .max(20)
      .describe("Include Java caller and target files, plus AIDL for Binder."),
  };
  const metadata = (g) => ({
    note,
    files: g.files,
    errors: g.errors,
    partial: g.partial,
  });
  tool(
    "trace",
    "Use only from and to to discover Android framework sources automatically (default Android 14). Or supply files and ref for explicit search.",
    {
      ...scope,
      files: scope.files.optional(),
      ref: base.ref.optional(),
      from: endpoint,
      to: endpoint.optional(),
      sites: z
        .array(
          z.object({
            method,
            definition: z.number().int().positive().optional(),
            line: z.number().int().positive(),
          }),
        )
        .max(16)
        .optional()
        .describe(
          "Restrict outgoing calls for a method to a source line to select a branch",
        ),
      toLine: z.number().int().positive().optional(),
      line: z.number().int().positive().optional(),
      depth: z.number().int().min(1).max(16).default(6),
    },
    async (a) => {
      if (!a.files) {
        if (!a.to) throw Error("Automatic mode requires to");
        if ((a.repo && a.repo !== "platform/frameworks/base") || a.sites)
          throw Error(
            "Supply files for custom repositories or call-site constraints",
          );
        return save(await automatic({ ...a, depth: 55 }));
      }
      if (!a.ref) throw Error("Supply ref for explicit files");
      const g = await loadGraph(a);
      return save({ ...metadata(g), ...route(g, a) });
    },
  );
  for (const type of ["binder", "async"]) {
    tool(
      type,
      type === "binder"
        ? "Match AIDL methods to Java extends Interface.Stub and candidate callers."
        : "Match Handler message constants to cases, lambda or method-reference callbacks to scheduling calls.",
      {
        ...scope,
        query: ident.optional(),
        offset: z.number().int().nonnegative().default(0),
      },
      async (a) => {
        const g = await loadGraph(a);
        const edges = [];
        let total = 0;
        for (const d of g.defs) {
          for (const { edge: e } of g.edges(d)) {
            if (
              type === "binder"
                ? e.kind !== "binder"
                : !["message", "callback"].includes(e.kind)
            )
              continue;
            if (
              a.query &&
              ![
                e.code,
                e.interface,
                e.scheduler,
                e.to.split(".")[1],
                d.name,
              ].includes(a.query)
            )
              continue;
            if (total++ >= a.offset && edges.length < 40) edges.push(e);
          }
        }
        const declarations =
          type === "binder"
            ? g.interfaces
                .filter((i) => !a.query || [i.iface, i.name].includes(a.query))
                .slice(0, 40)
                .map((i) => ({
                  ...i,
                  implementations: g.defs
                    .filter(
                      (d) =>
                        d.name === i.name &&
                        d.arity === i.arity &&
                        d.base.endsWith(i.iface + ".Stub"),
                    )
                    .map((d) => d.source),
                }))
            : undefined;
        return save({
          ...metadata(g),
          edges,
          declarations,
          total,
          next: total > a.offset + 40 ? a.offset + 40 : null,
        });
      },
    );
  }
  const traceId = z.string().uuid();
  tool(
    "cite",
    "Generate official Markdown links from a traceId or verified file and line numbers.",
    {
      traceId: traceId.optional(),
      ref: base.ref.optional(),
      repo: base.repo,
      path: base.path.optional(),
      lines: z.array(z.number().int().positive()).min(1).max(40).optional(),
    },
    async (a) => {
      if (a.traceId) return { markdown: citations(retrieve(a.traceId)) };
      if (!a.ref || !a.path || !a.lines)
        throw Error("Provide traceId or ref, path, lines");
      const dest = await locate(a),
        text = await file(dest);
      const lines = text ? text.replace(/\n$/, "").split("\n") : [];
      return {
        markdown: a.lines
          .map((n) => {
            if (n > lines.length) throw Error("Line exceeds file length");
            return "[L" + n + "](" + url(dest) + "#" + n + ")";
          })
          .join(" · "),
      };
    },
  );
  tool(
    "diagram",
    "Render candidate edges as Mermaid with Markdown evidence. Use a targeted trace for a sequence. Order is static traversal, not runtime.",
    { traceId, format: z.enum(["sequence", "flowchart"]).default("flowchart") },
    (a) => {
      const rows = retrieve(a.traceId);
      return {
        note,
        mermaid: diagram(rows, a.format),
        markdown: citations(rows),
      };
    },
  );
}
