import { scheduled, sendsMessage, stubBase } from "./platform.js";
import { constructorFields } from "./cfg.js";
import "../source/syntax.js";
import { environment, resolver } from "./types.js";
import { parse } from "@ast-grep/napi";
import { file, url, locate } from "../source/gitiles.js";
const named = (n) =>
  n?.children().filter((t) => t.isNamed() && !t.kind().endsWith("_comment")) ||
  [];
const line = (n) => n.range().start.line + 1;
const find = (n, kind) => n.findAll({ rule: { kind } });
const id = (n) => n.field("name")?.text();
const message = (s) => s?.trim().match(/^(?:[\w$]+\.)*([\w$]+)$/)?.[1];
const classLike = (n) =>
  [
    "class_declaration",
    "interface_declaration",
    "enum_declaration",
    "record_declaration",
  ].includes(n.kind());
export function parseJava(source, text) {
  const root = parse("java", text).root();
  const env = environment(root);
  const defs = [],
    byStart = new Map();
  const link = (n) => source + "#" + line(n);
  for (const m of find(root, "method_declaration")) {
    const cls = m.ancestors().find(classLike);
    if (!cls) continue;
    const owner = id(cls),
      name = id(m);
    // An anonymous service implementation has a distinct dispatch owner.
    const enclosing = m.parent()?.parent();
    const anonymous =
      enclosing?.kind() === "object_creation_expression"
        ? enclosing.field("type")?.text()
        : undefined;
    const slot = enclosing?.parent();
    const fieldOwner =
      slot?.kind() === "variable_declarator" &&
      slot.parent().kind() === "field_declaration"
        ? id(slot)
        : null;
    const runnable =
      anonymous === "Runnable" &&
      name === "run" &&
      slot?.kind() === "argument_list" &&
      scheduled(id(slot.parent()));
    const stub =
      stubBase(anonymous) ||
      ((runnable || fieldOwner) && anonymous?.split("<")[0]);
    const actualOwner = stub
      ? owner + "$" + stub + "$" + line(enclosing)
      : owner;
    if (stub) {
      env.parents.set(actualOwner, anonymous.split("<")[0]);
      if (fieldOwner) env.bindings.set(owner + "." + fieldOwner, actualOwner);
    }
    const d = {
      key: actualOwner + "." + name,
      java: m.text(),
      name,
      owner: actualOwner,
      outer: stub ? owner : id(cls.ancestors().find(classLike) || cls),
      abstract: !m.field("body"),
      returns: m.field("type")?.text().split("<")[0].split(".").at(-1),
      formals: named(m.field("parameters")).map((p) => id(p)),
      allocations: find(m, "object_creation_expression").map((n) =>
        n.field("type")?.text(),
      ),
      params: named(m.field("parameters")).map((p) => p.field("type")?.text()),
      base: stub
        ? anonymous.split("<")[0]
        : cls
            .field("superclass")
            ?.text()
            .replace(/^extends\s+/, "") || "",
      arity: named(m.field("parameters")).length,
      source: link(m.field("name")),
      line: line(m.field("name")),
      annotationLine: line(m),
      calls: [],
      cases: [],
    };
    if (d.arity === 1) {
      d.stored = find(m, "assignment_expression")
        .filter((x) => x.field("right")?.text() === d.formals[0])
        .map((x) =>
          x
            .field("left")
            ?.text()
            .replace(/^this\./, ""),
        )
        .filter((k) => env.fields.has(owner + "." + k));
    }
    if (runnable) d.scheduledAt = slot.parent().range().start.index;
    defs.push(d);
    byStart.set(m.range().start.index, d);
  }
  for (const n of root.findAll({
    rule: {
      any: ["method_invocation", "switch_label", "method_reference"].map(
        (kind) => ({ kind }),
      ),
    },
  })) {
    const ancestors = n.ancestors();
    const m = ancestors.find((x) => x.kind() === "method_declaration");
    if (!m) continue;
    const d = byStart.get(m.range().start.index);
    if (!d) continue;
    if (n.kind() === "switch_label") {
      const code = message(named(n)[0]?.text());
      if (code) {
        const selector = ancestors
          .find((a) => a.kind() === "switch_expression")
          ?.field("condition")
          ?.text()
          .slice(1, -1)
          .trim();
        d.cases.push({ code, selector, source: link(n) });
      }
      continue;
    }
    const args = named(n.field("arguments"));
    const ref = n.kind() === "method_reference";
    const name = ref ? named(n).at(-1)?.text() : id(n);
    if (!name) continue;
    const obj = ref ? named(n)[0] : n.field("object");
    const receiver = obj?.text().slice(-100) || "";
    const post = ancestors.find(
      (t) =>
        t.kind() === "method_invocation" &&
        scheduled(id(t)) &&
        n.range().start.index >= t.field("arguments").range().start.index,
    );
    const deferred =
      post &&
      (ref ||
        ancestors
          .slice(0, ancestors.indexOf(post))
          .some((x) => x.kind() === "lambda_expression"));
    const code = sendsMessage(name) ? message(args[0]?.text()) : null;
    const group = ancestors.find(
      (t) => t.kind() === "switch_block_statement_group",
    );
    d.calls.push({
      expr: env.infer(obj, m, d),
      scheduleOffset: n.range().start.index,
      offset: n.range().start.index - m.range().start.index,
      transactionCode:
        name === "transact" ? message(args[0]?.text()) : undefined,
      exceptional: ancestors.some((p) => p.kind() === "catch_clause"),
      conditional: ancestors
        .find((n) => n.kind() === "if_statement" && n.field("alternative"))
        ?.range().start.index,
      guarded: ancestors.some(
        (p) =>
          p.kind() === "if_statement" &&
          p.field("condition")?.text().includes("!= null") &&
          p.field("consequence")?.range().start.index <=
            n.range().start.index &&
          p.field("consequence")?.range().end.index >= n.range().end.index,
      ),
      argumentNames: args.map((x) =>
        x.kind() === "identifier" ? x.text() : null,
      ),
      // Record allocation or factory expression; actual use is checked
      // against the receiver type and subsequent submission in the graph.
      tokens: args.map((x) =>
        /^(?:[\w$]+\.)*(?:[A-Z][A-Z_0-9]*|\d+)$/.test(x.text())
          ? message(x.text())
          : undefined,
      ),
      factoryCall: args.length === 1 && args[0].kind() === "method_invocation",
      created: args.map((x) =>
        x.kind() === "object_creation_expression"
          ? x.field("type")?.text()
          : x.kind() === "method_invocation" &&
              /^[A-Z][\w$]*$/.test(x.field("object")?.text() || "")
            ? x.field("object").text()
            : null,
      ),
      branch: group ? message(named(named(group)[0])[0]?.text()) : null,
      argTypes: args.map((x) => env.infer(x, m, d)),
      name,
      arity: ref ? null : args.length,
      receiver,
      source: link(n),
      code,
      post: deferred ? id(post) : null,
      reference: ref,
    });
  }
  return {
    defs,
    env: {
      fields: env.fields,
      constructors: constructorFields(root),
      parents: env.parents,
      interfaces: env.interfaces,
      bindings: env.bindings,
      classes: env.classes,
    },
    partial: !!root.find({ rule: { kind: "ERROR" } }),
  };
}
export function aidl(source, text) {
  const clean = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (x) =>
    x.replace(/[^\n]/g, " "),
  );
  const iface = clean.match(/\b(oneway\s+)?interface\s+(\w+)\s*\{/);
  if (!iface) return [];
  const methods = [];
  for (const m of clean.matchAll(
    /\b(\w+)\s*\(([^();]*)\)\s*(?:=\s*\d+)?\s*;/g,
  )) {
    const prefix = clean.slice(
      Math.max(
        clean.lastIndexOf(";", m.index),
        clean.lastIndexOf("{", m.index),
      ) + 1,
      m.index,
    );
    const params = m[2].replace(/<[^<>]*>/g, "");
    methods.push({
      iface: iface[2],
      name: m[1],
      arity: params.trim() ? params.split(",").length : 0,
      oneway: !!iface[1] || /\boneway\b/.test(prefix),
      source: source + "#" + clean.slice(0, m.index).split("\n").length,
    });
  }
  return methods;
}
export function build(inputs) {
  const envs = [];
  const defs = [],
    interfaces = [],
    partial = [];
  for (const { source, text } of inputs) {
    if (source.endsWith(".aidl")) {
      const list = aidl(source, text);
      interfaces.push(...list);
      if (!list.length) partial.push(source);
      continue;
    }
    const parsed = parseJava(source, text);
    envs.push(parsed.env);
    defs.push(...parsed.defs);
    if (parsed.partial) partial.push(source);
  }
  const types = resolver(defs, envs);
  const methods = new Map(),
    handlers = new Map();
  for (const d of defs) {
    if (!methods.has(d.name)) methods.set(d.name, []);
    methods.get(d.name).push(d);
    for (const c of d.cases) {
      if (!handlers.has(c.code)) handlers.set(c.code, []);
      handlers.get(c.code).push({ d, c });
    }
  }
  function edges(from) {
    const out = [];
    for (const call of from.calls) {
      const common = {
        from: from.key,
        site: call.source,
        receiver: call.receiver,
      };
      for (const { d, c } of handlers.get(call.code) || [])
        out.push({
          target: d,
          edge: {
            ...common,
            to: d.key,
            kind: "message",
            code: c.code,
            definition: c.source,
            confidence: "constant-candidate",
          },
        });
      if (call.reference && !call.post) continue;
      let candidates = (methods.get(call.name) || []).filter(
        (d) => call.arity === null || d.arity === call.arity,
      );
      const local = !call.receiver || call.receiver === "this";
      const inferred = types.resolve(call.expr);
      const preferred = candidates.filter(
        (d) => d.owner === (inferred || (local ? from.owner : call.receiver)),
      );
      if (preferred.length || local) candidates = preferred;
      for (const d of candidates) {
        if (d === from) continue;
        const contract = interfaces.find(
          (i) =>
            i.name === d.name &&
            i.arity === d.arity &&
            (d.base === i.iface + ".Stub" ||
              d.base.endsWith("." + i.iface + ".Stub")),
        );
        const binder = contract && !local && from.owner !== d.owner;
        const kind = call.post ? "callback" : binder ? "binder" : "call";
        const edge = {
          ...common,
          to: d.key,
          definition: d.source,
          kind,
          confidence:
            preferred.length === 1
              ? "owner-arity-candidate"
              : "name-arity-candidate",
          alternatives: candidates.length,
        };
        if (binder)
          Object.assign(edge, {
            aidl: contract.source,
            interface: contract.iface,
            oneway: contract.oneway,
            confidence: "stub-candidate",
          });
        if (call.post) edge.scheduler = call.post;
        out.push({ target: d, edge });
      }
    }
    return out;
  }
  return { defs, interfaces, partial, edges };
}
export async function loadGraph(a) {
  const inputs = [],
    errors = [];
  let size = 0;
  const files = [...new Set(a.files)];
  async function worker() {
    while (files.length) {
      const path = files.shift();
      try {
        const dest = await locate({ ...a, path });
        const text = await file(dest);
        if ((size += text.length) > 6500000)
          throw Error("Source budget exceeded");
        inputs.push({ source: url(dest), text });
      } catch (e) {
        errors.push({ path, reason: e.message });
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  inputs.sort((a, b) => a.source.localeCompare(b.source));
  if (!inputs.length) throw Error(JSON.stringify(errors));
  return { ...build(inputs), errors, files: inputs.map((i) => i.source) };
}
export function route(g, a) {
  const starts = g.defs.filter(
    (d) =>
      d.key === a.from &&
      (!a.line || d.line === a.line || d.annotationLine === a.line),
  );
  const queue = starts.map((d) => ({ d, path: [] })),
    seen = new Set(starts);
  const edges = [];
  let truncated = false;
  for (let i = 0; i < queue.length; i++) {
    const { d, path } = queue[i];
    if (path.length >= a.depth) {
      truncated = true;
      continue;
    }
    for (const { target, edge } of g.edges(d)) {
      const pin = a.sites?.find(
        (p) => p.method === d.key && (!p.definition || p.definition === d.line),
      );
      if (pin && !edge.site.endsWith("#" + pin.line)) continue;
      if (
        a.to &&
        target.key === a.to &&
        (!a.toLine ||
          target.line === a.toLine ||
          target.annotationLine === a.toLine)
      )
        return { found: true, edges: [...path, edge], starts: starts.length };
      if (!a.to) {
        edges.push(edge);
        if (edges.length >= 60)
          return { edges, truncated: true, starts: starts.length };
      }
      if (!seen.has(target)) {
        seen.add(target);
        queue.push({ d: target, path: [...path, edge] });
      }
    }
  }
  return {
    found: a.to ? false : undefined,
    edges,
    truncated,
    starts: starts.length,
  };
}
