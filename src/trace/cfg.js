// Java normal-flow CFG. Lower statements backwards so both arms share the
// same continuation. Exceptional edges are deliberately outside this model.
import { parse } from "@ast-grep/napi";
const named = (n) =>
  n?.children().filter((x) => x.isNamed() && !x.kind().endsWith("comment")) ||
  [];
const field = (n, f) => n?.field(f)?.text();
const start = (n) => n.range().start.index;
const compact = (x) => x?.replace(/\s+/g, " ").trim() || "";
const cache = new WeakMap();
export function compile(d) {
  if (cache.has(d)) return cache.get(d);
  const root = parse("java", "class Analysis {\n" + d.java + "\n}").root();
  const method = root.find({ rule: { kind: "method_declaration" } });
  if (!method) return null;
  const line = (n) => n.range().start.line + d.annotationLine - 1;
  const nodes = [],
    map = new Map();
  function block(n, edges, condition) {
    const index = nodes.length;
    nodes.push({
      index,
      pos: n ? start(n) : 0,
      line: n ? line(n) : 0,
      edges,
      condition,
    });
    if (n) map.set(start(n), index);
    return index;
  }
  const exit = block(null, []);
  function lower(n, next, stop = exit, loop = exit) {
    if (!n) return next;
    const k = n.kind();
    if (
      k === "block" ||
      k === "constructor_body" ||
      k === "switch_block_statement_group"
    )
      return named(n)
        .reverse()
        .reduce((after, child) => lower(child, after, stop, loop), next);
    if (k === "if_statement") {
      const yes = lower(n.field("consequence"), next, stop, loop);
      const no = lower(n.field("alternative"), next, stop, loop);
      return block(n, [yes, no], compact(field(n, "condition")));
    }
    if (
      [
        "while_statement",
        "for_statement",
        "enhanced_for_statement",
        "do_statement",
      ].includes(k)
    ) {
      const head = block(n, [], compact(field(n, "condition")) || "iteration");
      const body = lower(n.field("body"), head, next, head);
      nodes[head].edges = [body, next];
      nodes[head].loop = true;
      return k === "do_statement" ? body : head;
    }
    if (k === "try_statement" || k === "try_with_resources_statement") {
      const last = named(n).find((x) => x.kind() === "finally_clause");
      const resume = last ? lower(named(last).at(-1), next, stop, loop) : next;
      return lower(n.field("body"), resume, stop, loop);
    }
    if (k === "synchronized_statement")
      return lower(n.field("body") || named(n).at(-1), next, stop, loop);
    if (k === "switch_expression" || k === "switch_statement") {
      const groups = named(n.field("body") || named(n).at(-1));
      let after = next;
      const cases = [];
      for (const group of groups.reverse()) {
        after = lower(group, after, next, loop);
        cases.push(after);
      }
      return block(n, [...cases, next]);
    }
    const jump = {
      return_statement: exit,
      throw_statement: exit,
      break_statement: stop,
      continue_statement: loop,
    };
    return block(n, [jump[k] ?? next]);
  }
  const entry = lower(method.field("body"), exit);
  const owner = (n) =>
    [n, ...n.ancestors()]
      .map((x) => map.get(start(x)))
      .find((x) => x !== undefined);
  const before = nodes.map(() => []);
  for (const b of nodes) for (const to of b.edges) before[to].push(b.index);
  function reach(at, links) {
    const set = new Set(),
      todo = [at];
    while (todo.length) {
      const p = todo.pop();
      if (set.has(p)) continue;
      set.add(p);
      for (const q of links(p)) todo.push(q);
    }
    return set;
  }
  const live = reach(entry, (p) => nodes[p].edges);
  // Conditions forced on all normal paths to the selected block. Cut loop
  // re-entry at the branch being tested to avoid conflating iterations.
  const guards = new Map();
  function conditions(at) {
    if (guards.has(at)) return guards.get(at);
    const prev = reach(at, (p) => before[p]);
    const facts = [];
    for (const b of nodes) {
      if (
        !b.condition ||
        b.index === at ||
        !prev.has(b.index) ||
        !live.has(b.index)
      )
        continue;
      const [yes, no] = b.edges;
      if (!prev.has(yes) && !prev.has(no)) continue;
      if (yes === no) continue;
      if (prev.has(yes) && prev.has(no) && yes !== b.index && no !== b.index) {
        if (
          !before[b.index].some((p) => nodes[p].pos >= b.pos) &&
          !nodes.some((n) => n.loop)
        )
          continue;
      }

      if (reach(entry, (p) => (p === b.index ? [] : nodes[p].edges)).has(at))
        continue;
      const cut = reach(at, (p) => before[p].filter((q) => q !== b.index));
      if (cut.has(yes) !== cut.has(no))
        facts.push({
          line: b.line,
          test: b.condition,
          value: cut.has(yes),
          loop: b.loop,
          block: b.index,
        });
    }
    guards.set(
      at,
      facts.sort((a, b) => a.line - b.line),
    );
    return guards.get(at);
  }
  const writes = [],
    calls = [],
    casts = [],
    generics = {};
  for (const n of method.findAll({
    rule: {
      any: [
        "variable_declarator",
        "assignment_expression",
        "method_invocation",
        "cast_expression",
        "instanceof_expression",
      ].map((kind) => ({ kind })),
    },
  })) {
    const block = owner(n);
    if (block == null) continue;
    const base = { line: line(n), pos: start(n), block };
    if (n.kind() === "method_invocation") {
      calls.push({
        ast: n,
        ...base,
        name: field(n, "name"),
        receiver: field(n, "object"),
        args: named(n.field("arguments")).map((x) => compact(x.text())),
        offset: start(n) - start(method),
      });
    } else if (
      n.kind() === "cast_expression" ||
      n.kind() === "instanceof_expression"
    ) {
      const raw = compact(n.text());
      const m =
        raw.match(/^\(([\w$.]+)\)\s*([\w$.]+)\.get\(/) ||
        raw.match(/^([\w$.]+)\.get\(.*?\) instanceof ([\w$.]+)/);
      if (m)
        casts.push({
          ...base,
          collection: m[0][0] === "(" ? m[2] : m[1],
          type: m[0][0] === "(" ? m[1] : m[2],
          check: n.kind() === "instanceof_expression",
        });
    } else {
      const name = field(n, "name") || field(n, "left"),
        v = n.field("value") || n.field("right");
      const element = field(n.parent(), "type")?.match(/<(\w+)>/)?.[1];
      if (element) generics[name] = element;
      if (!name || !v) continue;
      const w = {
        ...base,
        name,
        rhs: compact(v.text()),
        allocation: field(v, "type"),
        args: named(v.field("arguments")).map((x) => compact(x.text())),
        read: field(v, "object"),
      };
      writes.push(w);
    }
  }
  function reaching(name, pos, defaultBlock) {
    const at =
      writes.find((x) => x.pos === pos)?.block ??
      nodes.find((n) => n.pos === pos)?.index ??
      defaultBlock;
    const all = writes.filter((x) => x.name === name && live.has(x.block));
    if (!all.length) return null;
    const todo = [at],
      seen = new Set(),
      out = new Set();
    while (todo.length) {
      const b = todo.pop();
      if (seen.has(b) || !live.has(b)) continue;
      seen.add(b);
      const w = all.findLast((x) => x.block === b && (b !== at || x.pos < pos));
      if (w) out.add(w);
      else {
        if (b === entry) out.add(null);
        todo.push(...before[b]);
      }
      if (out.size > 1) return undefined;
    }
    return [...out][0];
  }
  const graph = {
    body: method.field("body"),
    reaching,
    nodes,
    entry,
    exit,
    live,
    conditions,
    calls,
    writes,
    casts,
    generics,
    parents: before,
    params: named(method.field("parameters")).map((x) => field(x, "name")),
  };
  cache.set(d, graph);
  return graph;
}
export function constructorFields(root) {
  const records = [];
  for (const c of root.findAll({ rule: { kind: "constructor_declaration" } })) {
    const params = named(c.field("parameters")).map((x) => field(x, "name"));
    const fields = {};
    for (const w of c.findAll({ rule: { kind: "assignment_expression" } })) {
      const left = field(w, "left")?.replace(/^this\./, ""),
        right = field(w, "right");
      if (!left || !right) continue;
      const i = params.indexOf(right);
      if (i >= 0) fields[left] = i;
      else {
        const m = right.match(/\?\s*([\w$]+)\s*:/);
        if (m && params.includes(m[1])) fields[left] = params.indexOf(m[1]);
      }
    }
    const init = c.find({ rule: { kind: "explicit_constructor_invocation" } });
    const forwards = named(init?.field("arguments")).map((x) =>
      params.indexOf(x.text()),
    );
    records.push({
      type: field(c, "name"),
      arity: params.length,
      fields,
      forwards,
    });
  }
  for (const record of records) {
    const callee = records.find(
      (r) =>
        r !== record &&
        r.type === record.type &&
        r.arity === record.forwards.length,
    );
    if (callee)
      for (const [name, j] of Object.entries(callee.fields))
        if (record.forwards[j] >= 0) record.fields[name] = record.forwards[j];
  }
  return records;
}
