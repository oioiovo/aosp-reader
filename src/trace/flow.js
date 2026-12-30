import { inspect } from "./feasibility.js";
import { compile } from "./cfg.js";
const line = (site) => Number(site.split("#").pop());
const strip = (s) =>
  s
    ?.trim()
    .replace(/^\(([^()]*)\)$/, "$1")
    .trim();
const literal = (s) => (/^(true|false|null|-?\d+)$/.test(s) ? s : undefined);
const at = (e, n) => e.site.split("#")[0] + "#" + n;
function facts(g, call, bindings, constructors) {
  const memo = new Map();
  function value(name, pos = call.pos, level = 0) {
    if (!name || level > 7) return;
    name = strip(name);
    if (literal(name) !== undefined) return { literal: name };
    if (name.startsWith("!")) {
      const val = value(name.slice(1), pos, level + 1)?.literal;
      if (["true", "false"].includes(val))
        return { literal: val === "true" ? "false" : "true" };
    }
    if (!/^[\w$.]+$/.test(name)) return;
    const k = name + "@" + pos;
    if (memo.has(k)) return memo.get(k);
    const result = resolve(name, pos, level);
    memo.set(k, result);
    return result;
  }
  function resolve(name, pos, level) {
    const dot = name.lastIndexOf(".");
    if (dot > 0)
      return value(name.slice(0, dot), pos, level + 1)?.fields?.[
        name.slice(dot + 1)
      ];
    const w = g.reaching(name, pos, call.block);
    if (w === null) return bindings.get(name);
    if (!w) return;
    if (w.allocation) {
      const fields = Object.create(null);
      const ctor = constructors.find(
        (x) => x.type === w.allocation && x.arity === w.args.length,
      );
      for (const [f, j] of Object.entries(ctor?.fields || {})) {
        const arg = w.args[j];
        fields[f] = {
          ...value(arg, w.pos, level + 1),
          arg,
          element: g.generics[arg],
          observed: g.casts
            .filter((x) => x.pos < w.pos && x.collection === arg)
            .map((x) => x.type),
        };
      }
      return { type: w.allocation, line: w.line, fields, allocation: true };
    }
    if (w.read && w.rhs.includes("("))
      return { producer: w.rhs.slice(0, 100), line: w.line };
    return value(w.rhs, w.pos, level + 1);
  }
  function evaluate(s, pos) {
    const raw = strip(s);
    if (!raw) return;
    if (raw.includes("&&") && !raw.includes("||") && !/[()]/.test(raw)) {
      const parts = raw.split("&&").map((x) => evaluate(x, pos));
      return parts.includes(false)
        ? false
        : parts.every((x) => x === true)
          ? true
          : undefined;
    }
    const m = raw.match(/^([\w$.]+)\s*(==|!=)\s*(null|true|false|-?\d+)$/);
    if (m) {
      const v = value(m[1], pos);
      if (!v) return;
      if (v.allocation && m[3] === "null") return m[2] === "!=";
      if (v.literal !== undefined)
        return (v.literal === m[3]) === (m[2] === "==");
    }
    const v = value(raw, pos);
    if (["true", "false"].includes(v?.literal)) return v.literal === "true";
  }
  return { value, evaluate };
}
function dispatchEvidence(g, call, d, defs) {
  const stores = [];
  for (const prev of g.calls) {
    if (
      prev.pos >= call.pos ||
      call.line - prev.line > 4 ||
      !prev.args.length ||
      prev.receiver
    )
      continue;
    const guards = g.conditions(call.block);
    if (
      !g
        .conditions(prev.block)
        .every((p) =>
          guards.some((c) => c.test === p.test && c.value === p.value),
        )
    )
      continue;
    const helper = defs.find(
      (x) =>
        x.owner === d.owner &&
        x.name === prev.name &&
        x.arity === prev.args.length,
    );
    if (!helper) continue;
    const h = compile(helper);
    if (!h) continue;
    for (const use of h.calls) {
      if (!use.receiver || !use.args.some((a) => h.params.includes(a)))
        continue;
      stores.push({
        owner: d.owner,
        field: use.receiver,
        line: use.line,
        via: helper.key,
      });
    }
  }
  return stores;
}
function apply(s, edge, info, defs, ctors, methods) {
  const { d, c, target } = info;
  const g = compile(d);
  const call =
    g?.calls.find((x) => x.offset === c.offset) ??
    g?.calls.find((x) => x.name === c.name && x.line === line(edge.site));
  if (!call)
    return {
      ...s,
      edges: [...s.edges, { ...edge, flow: "not-modeled" }],
      bindings: new Map(),
      cost: s.cost + 4,
    };
  if (!g.live.has(call.block)) return null;
  const prefix = inspect(g, call, d, target, methods, s.bindings);
  if (!prefix) return null;
  const { value, evaluate } = facts(g, call, s.bindings, ctors);
  let cost = s.cost;
  const guards = [];
  for (const guard of g.conditions(call.block)) {
    const known = guard.loop
      ? undefined
      : evaluate(guard.test, g.nodes[guard.block].pos);
    if (known !== undefined && known !== guard.value) return null;
    guards.push({
      ...guard,
      test: guard.test.slice(0, 240),
      status: known === undefined ? "unknown" : "confirmed",
    });
    if (known === undefined) cost += 1;
  }
  const argValues = call.args.map((x) => value(x));
  const binding = new Map();
  if (prefix.carry)
    for (const [key, v] of prefix.fields)
      if (typeof v === "boolean" || Number.isInteger(v))
        binding.set("this." + key, { literal: String(v) });
  const params = compile(target)?.params || [];
  if (
    !["message", "binder-native", "transaction", "callback"].includes(edge.kind)
  )
    params.forEach((p, j) => {
      if (argValues[j]) binding.set(p, argValues[j]);
    });
  const evidence = [];
  const objects = [];
  for (const [j, x] of argValues.entries())
    if (x?.allocation) {
      objects.push({
        type: x.type,
        at: x.site || at(edge, x.line),
        parameter: params[j],
        argument: call.args[j],
        fields: Object.entries(x.fields)
          .filter(
            ([, v]) =>
              v.literal === "false" ||
              v.literal === "true" ||
              v.element ||
              v.observed?.length,
          )
          .slice(0, 6)
          .map(([field, v]) => ({
            field,
            argument: v.arg,
            value: v.literal,
            element: v.element,
            observed: v.observed,
          })),
      });
      if (!x.site) x.site = at(edge, x.line);
    }
  for (const [j, x] of argValues.entries())
    if (x?.producer) {
      if (!x.site) x.site = at(edge, x.line);
      evidence.push({
        kind: "producer",
        argument: call.args[j],
        parameter: params[j],
        expression: x.producer,
        site: x.site,
      });
    }
  const inst = value(call.receiver);
  if (edge.needsBinding && !inst?.allocation) return null;
  if (inst?.allocation) {
    if (edge.kind === "virtual" && inst.type !== target.owner) return null;
    evidence.push({
      kind: "receiver",
      type: inst.type,
      site: inst.site || at(edge, inst.line),
    });
  }
  const stores = [...s.stores];
  if (edge.otherSites?.length) {
    for (const store of dispatchEvidence(g, call, d, defs)) {
      stores.push(store);
      evidence.push({
        kind: "write",
        field: store.field,
        via: store.via,
        site: at(edge, store.line),
      });
    }
  }
  for (const store of stores) {
    if (store.owner !== d.owner) continue;
    for (const arg of call.args) {
      if (!/^[\w$]+$/.test(arg)) continue;
      const reads = g.writes.filter(
        (w) => w.name === arg && w.read && w.pos < call.pos,
      );
      if (!reads.some((w) => w.read === store.field)) continue;
      const last = reads.at(-1);
      if (last.read === store.field) {
        evidence.push({
          kind: "read",
          field: store.field,
          site: at(edge, last.line),
        });
        cost -= 8;
      } else {
        evidence.push({
          kind: "different-source",
          field: store.field,
          observed: last.read,
          site: at(edge, last.line),
        });
        cost += 8;
      }
    }
  }
  // Collection element evidence is a ranking hint, never a type proof.
  for (const cast of g.casts) {
    if (!cast.check || cast.pos >= call.pos) continue;
    const field = value(cast.collection, cast.pos);
    if (!field) continue;
    const mut = g.writes.find(
      (w) =>
        w.pos > cast.pos &&
        w.pos < call.pos &&
        w.rhs === "true" &&
        g.conditions(w.block).some((q) => q.line === cast.line),
    );
    if (!mut || !guards.some((x) => strip(x.test) === mut.name && x.value))
      continue;
    const seed = g.writes
      .filter((w) => w.name === mut.name && w.pos < cast.pos)
      .at(-1);
    const initial = value(seed?.rhs, seed?.pos)?.literal;
    const matches = field.observed?.includes(cast.type);
    evidence.push({
      kind: "element-test",
      site: at(edge, cast.line),
      required: cast.type,
      argument: field.arg,
      element: field.element,
      observed: field.observed,
      initial,
    });
    if (initial !== "true") {
      if (matches) cost -= 5;
      else if (field.element && field.element !== cast.type) cost += 6;
    }
  }
  const carried = Object.fromEntries(
    [...binding]
      .filter(([, v]) => v.literal !== undefined)
      .map(([k, v]) => [k, v.literal]),
  );
  return {
    edges: [...s.edges, { ...edge, guards, objects, evidence, carried }],
    bindings: binding,
    stores,
    cost,
  };
}
// Only retain facts relevant to subsequent feasibility, never the call history.
// Preserve constructor fields as they can carry guards across multiple calls.
function factKey(v, depth = 0) {
  if (v?.literal !== undefined) return v.literal;
  if (!v?.allocation) return null;
  return [
    v.type,
    v.site || v.line,
    depth < 7
      ? Object.entries(v.fields).map(([k, x]) => [k, factKey(x, depth + 1)])
      : null,
  ];
}
export function contextKey(states) {
  const keys = states.map((s) =>
    JSON.stringify(
      [...s.bindings]
        .map(([k, v]) => [k, factKey(v)])
        .filter(([, v]) => v !== null),
    ),
  );
  return JSON.stringify([...new Set(keys)].sort());
}
export function flowEngine(metadata, defs, envs, budget, methods) {
  const constructors = envs.flatMap((e) => e.constructors || []);
  const initial = {
    states: [{ cost: 0, edges: [], bindings: new Map(), stores: [] }],
    discarded: 0,
  };
  function advance(previous, edge) {
    const info = metadata.get(edge);
    const next = [];
    let discarded = previous.discarded;
    for (const opt of info.options || [edge]) {
      const data = metadata.get(opt);
      for (const state of previous.states) {
        const result = apply(state, opt, data, defs, constructors, methods);
        if (result) next.push(result);
        else discarded++;
      }
    }
    if (!next.length) return null;
    budget.allow("states", next.length);
    return {
      states: next
        .sort((a, b) => a.cost - b.cost)
        .slice(0, budget.limits.states),
      discarded,
    };
  }
  return { initial, advance };
}
export function assess({ states, discarded }, edges, metadata) {
  const graphs = new Set(edges.map((e) => metadata.get(e).d));
  const selected = states[0];
  const decisions = [];
  for (const [i, e] of selected.edges.entries()) {
    const others = states.filter((x) => x.edges[i].site !== e.site);
    const unresolved = e.guards?.some((c) => c.status === "unknown");
    const dynamic = e.kind !== "call" || e.alternatives > 1;
    e.reasons = [
      ...(e.flow ? ["unmodeled"] : []),
      ...(others.length ? ["multiple-sites"] : []),
      ...(unresolved ? ["runtime-conditions"] : []),
      ...(dynamic ? ["dispatch-or-overload"] : []),
    ];
    e.confidence = e.flow
      ? "low"
      : others.length && others[0].cost === selected.cost
        ? "low"
        : dynamic || unresolved || others.length
          ? "medium"
          : "high";
    if (e.otherSites?.length) {
      const choices = [...new Set(others.map((s) => s.edges[i].site))].map(
        (site) => {
          const s = others.find((x) => x.edges[i].site === site);
          return {
            site,
            extraCost: s.cost - selected.cost,
            guards: s.edges[i].guards,
            objects: s.edges[i].objects,
            evidence: s.edges[i].evidence,
          };
        },
      );
      decisions.push({ step: i + 1, site: e.site, choices });
    }
  }
  const confidence = selected.edges.some((e) => e.confidence === "low")
    ? "low"
    : selected.edges.some((e) => e.confidence === "medium")
      ? "medium"
      : "high";
  return {
    edges: selected.edges,
    confidence,
    decisions,
    analysis: {
      blocks: [...graphs].reduce(
        (n, d) => n + (compile(d)?.nodes.length || 0),
        0,
      ),
      discarded,
      variants: states.length,
      unknown: selected.edges
        .flatMap((e) => e.guards || [])
        .filter((c) => c.status === "unknown").length,
    },
  };
}
