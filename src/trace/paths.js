import {
  dispatchIndex,
  payloadFor,
  matchesPayload,
  switchCode,
} from "./dispatch.js";
import { consumesMessage, binderCandidates } from "./platform.js";
// All transitions require a parsed call site. Class-name heuristics are only
// used by the loader, never as proof of an edge.
import { searchBudget } from "./budget.js";
import { assess, contextKey, flowEngine } from "./flow.js";
import { resolver } from "./types.js";
const words = (s) =>
  s
    ?.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g)
    ?.map((w) => w.toLowerCase().replace(/s$/, "")) || [];
const simple = (t) => t?.split("<")[0].split(".").at(-1);
function descriptor(d) {
  return d.source + "@" + d.key + "/" + d.arity;
}
const signatureCount = (types, t, c) =>
  types.methods.get(t + "." + c.name + "/" + c.arity)?.length;
export function explore({
  defs,
  envs,
  contracts,
  from,
  to,
  line,
  toLine,
  depth = 55,
  limits,
  allEntries = false,
  want,
}) {
  const metadata = new WeakMap();
  const budget = searchBudget(depth, limits);
  const types = resolver(defs, envs);
  const flow = flowEngine(metadata, defs, envs, budget, types.methods);
  const starts = defs
    .filter(
      (d) =>
        d.key === from &&
        (!line || d.line === line || d.annotationLine === line),
    )
    .sort((a, b) => a.arity - b.arity);
  const ends = defs
    .filter(
      (d) =>
        d.key === to &&
        (!toLine || d.line === toLine || d.annotationLine === toLine),
    )
    .sort((a, b) => a.arity - b.arity);
  const goal = new Set(ends);
  const keywords = new Set(words(from + "." + to).filter((w) => w.length >= 3));
  const rank = (s) => words(s).filter((w) => keywords.has(w)).length * 65;
  const goalWords = new Set(words(to.split(".")[0]));
  const similarity = (t) => (words(t).some((w) => goalWords.has(w)) ? 95 : 0);
  const { registrations, factoryTypes, scheduled } = dispatchIndex(defs, types);
  const messages = new Map(),
    byName = new Map(),
    subtypes = new Map();
  const classes = new Set(defs.map((d) => d.owner));
  for (const cls of classes)
    for (const base of types.supers(cls)) {
      if (cls === base) continue;
      if (!subtypes.has(base)) subtypes.set(base, []);
      subtypes.get(base).push(cls);
    }
  for (const d of defs) {
    for (const c of d.calls) {
      if (!byName.has(c.name)) byName.set(c.name, []);
      byName.get(c.name).push({ d, c });
    }
    for (const x of d.cases)
      if (consumesMessage(d.name)) {
        if (!messages.has(x.code)) messages.set(x.code, []);
        messages.get(x.code).push({ d, x });
      }
  }
  // Reverse walk through resolvable callers. Keep ambiguous edges out of
  // this suffix; message and payload context is checked by forward search.
  const reverse = new Map(),
    suffix = new Map(),
    back = [...ends];
  for (const d of ends) reverse.set(d, 0);
  for (let i = 0; i < back.length && i < budget.limits.reverse; i++) {
    const target = back[i];
    for (const { d, c } of byName.get(target.name) || []) {
      if (c.arity !== target.arity || reverse.has(d) || c.exceptional) continue;
      const t = types.resolve(c.expr);
      if (
        !t ||
        !(
          types.supers(target.owner).has(t) ||
          types.lineage(t).includes(target.owner)
        )
      )
        continue;
      if (
        d.calls.some(
          (peer) =>
            peer !== c && peer.name === c.name && peer.arity === c.arity,
        ) ||
        c.branch ||
        c.reference ||
        c.post ||
        c.guarded ||
        target.abstract ||
        target.owner !== t ||
        signatureCount(types, t, c) !== 1
      )
        continue;
      reverse.set(d, reverse.get(target) + 1);
      back.push(d);
      suffix.set(d, [
        {
          origin: d.source,
          from: d.key,
          to: target.key,
          kind: "call",
          site: c.source,
          definition: target.source,
          receiver: c.receiver,
          inferred: t,
        },
        ...(suffix.get(target) || []),
      ]);
      metadata.set(suffix.get(d)[0], { d, c, target });
    }
  }
  budget.allow("reverse", back.length);
  const backwardsNames = new Set(back.map((x) => x.name));
  const queue = [],
    seen = new Set(),
    frontier = new Map();
  const request = (t, score) => {
    if (t && /^[A-Z][\w$]*$/.test(t)) want(t, score + rank(t) + similarity(t));
  };
  const interfaceFor = (t, c) =>
    contracts.find(
      (i) => i.iface === t && i.name === c.name && i.arity === c.arity,
    );
  const signature = (t, c) =>
    types.methods.get(t + "." + c.name + "/" + c.arity) || [];
  let attempted = 0,
    merged = 0,
    infeasible = 0;
  function enqueue(entry) {
    attempted++;
    if (attempted <= budget.limits.queue) queue.push(entry);
  }
  for (const d of starts.filter(
    (x) => allEntries || x.arity === starts[0]?.arity,
  ))
    enqueue({ d, path: [], parent: flow.initial });
  let best,
    meet = false;
  for (let i = 0; i < queue.length; i++) {
    const { d, path, code, item, parent, instance } = queue[i];
    if (best && path.length >= best.edges.length) break;
    const current = path.length ? flow.advance(parent, path.at(-1)) : parent;
    queue[i] = null;
    if (!current) {
      infeasible++;
      continue;
    }
    const k = JSON.stringify([
      descriptor(d),
      code,
      item?.type,
      item?.container,
      item?.fields,
      instance,
      contextKey(current.states),
    ]);
    if (seen.has(k)) {
      merged++;
      continue;
    }
    if (!budget.allow("visited", seen.size + 1)) break;
    seen.add(k);
    if (
      !code &&
      suffix.has(d) &&
      path.length + suffix.get(d).length <= budget.limits.depth
    ) {
      const tail = suffix.get(d);
      if (
        tail.length &&
        (!best || best.edges.length > path.length + tail.length)
      ) {
        let end = current;
        for (const edge of tail) {
          end = flow.advance(end, edge);
          if (!end) break;
        }
        if (end) {
          budget.allow("depth", path.length + tail.length);
          best = { found: true, ...assess(end, [...path, ...tail], metadata) };
          meet = true;
        }
      }
    }
    if (goal.has(d) && path.length) {
      best = { found: true, ...assess(current, path, metadata) };
      meet = false;
      break;
    }
    const registered = registrations.get(d) || [];
    for (const f of registered) {
      // A registration is evidence for both the callback and its container.
      request(f.factory, 330);
      request(types.resolve(f.expr), 330);
    }
    const available = [];
    for (const c of d.calls) {
      if (
        !toLine &&
        c.name &&
        d.calls.some(
          (other) =>
            other !== c &&
            other.name === c.name &&
            other.receiver === c.receiver &&
            other.arity < c.arity &&
            other.arity > 0 &&
            c.conditional !== undefined &&
            other.conditional === c.conditional &&
            !other.exceptional,
        )
      )
        continue;
      if (
        c.exceptional ||
        (c.reference && !c.post) ||
        (code && c.branch !== code)
      )
        continue;
      if (!code && c.branch) continue;
      let t = types.resolve(c.expr);
      if (
        !c.receiver &&
        d.outer &&
        d.outer !== d.owner &&
        !signature(t, c).length &&
        signature(d.outer, c).length
      )
        t = d.outer;
      const score =
        (c.argumentNames?.some((n) =>
          registered.some((f) => f.receiver === n && f.offset < c.offset),
        )
          ? 430
          : 0) +
        (backwardsNames.has(c.name) ? 75 : 0) +
        rank(c.name) +
        (c.argumentNames?.some((n) => n && d.formals.includes(n)) ? 65 : 0) +
        (c.arity > 1 ? 35 : 0) +
        Math.min(path.length, 20);
      if (!t) {
        let x = c.expr;
        while (x?.on) {
          const type = types.resolve(x.on);
          if (type) request(type, score + 45);
          x = x.on;
        }
        continue;
      }
      const nextItem = payloadFor(registered, c, item);
      const assignedType = types.bindings.get(d.owner + "." + c.receiver);
      // A field allocation is direct evidence even if its implementation
      // name has no lexical overlap with the interface.
      if (
        assignedType &&
        assignedType !== t &&
        !classes.has(assignedType) &&
        types.methods
          .get(t + "." + c.name + "/" + c.arity)
          ?.some((x) => x.abstract)
      )
        request(assignedType, 400);
      const bound =
        assignedType && types.supers(assignedType).has(t)
          ? assignedType
          : (!c.receiver || c.receiver === "this") &&
              instance &&
              types.lineage(instance).includes(t)
            ? instance
            : undefined;
      function add(target, kind, details = {}, nextCode) {
        if (target.abstract && !goal.has(target)) return;
        const edge = {
          origin: d.source,
          from: d.key,
          to: target.key,
          kind,
          site: c.source,
          definition: target.source,
          receiver: c.receiver,
          inferred: t,
          ...details,
        };
        metadata.set(edge, { d, c, target });
        if (!budget.allow("depth", path.length + 1)) return;
        const priority =
          (reverse.has(target) ? 100 - reverse.get(target) : 0) - target.arity;
        available.push({
          parent: current,
          instance: bound,
          d: target,
          path: [...path, edge],
          code: nextCode ?? switchCode(target, c),
          item: nextItem,
          priority,
        });
      }
      const task = scheduled.get(
        c.source.split("#")[0] + "#" + c.scheduleOffset,
      );
      if (task) add(task, "callback", { scheduler: c.name });
      if (c.code) {
        const handlers = messages.get(c.code) || [];
        for (const { d: h, x } of handlers) {
          const same = d.source.split("#")[0] === h.source.split("#")[0];
          if (same || handlers.length === 1)
            add(h, "message", { code: c.code, definition: x.source }, c.code);
        }
      }
      if (c.transactionCode) {
        for (const native of defs.filter(
          (n) =>
            n.name === "onTransact" &&
            n.base === "Binder" &&
            n.source.split("#")[0] === d.source.split("#")[0],
        )) {
          if (!native.calls.some((x) => x.branch === c.transactionCode))
            continue;
          if (
            !(types.interfaces.get(native.owner) || []).some((i) =>
              types.supers(d.owner).has(i),
            )
          )
            continue;
          add(
            native,
            "binder-native",
            { code: c.transactionCode },
            c.transactionCode,
          );
        }
        continue;
      }
      const contract = interfaceFor(t, c);
      if (contract) {
        const impls = subtypes.get(t + ".Stub") || [];
        if (!impls.length) request(binderCandidates(t)[0], 240);
        for (const cls of impls)
          for (const target of signature(cls, c))
            add(target, "binder", {
              interface: t,
              aidl: contract.source,
              oneway: contract.oneway,
            });
        continue;
      }
      if (
        !classes.has(t) &&
        code &&
        item &&
        c.receiver !== t &&
        c.argumentNames?.some(Boolean)
      )
        request(t, 310);
      if (!classes.has(t) && subtypes.has(t + ".Stub")) request(t, 520);

      if (!classes.has(t))
        request(
          t,
          score +
            (c.receiver === t ? -100 : 0) +
            (c.arity >= 3 ? 40 : 0) +
            (/^I[A-Z]/.test(t) ? 42 : 0),
        );
      if (bound && bound !== t && signature(bound, c).length) {
        for (const target of signature(bound, c))
          add(target, "virtual", { base: t, implementation: bound });
        continue;
      }
      let targets = [];
      for (const cls of types.lineage(t)) {
        targets = signature(cls, c);
        if (targets.length) break;
        if (cls !== t) request(cls, score + 40);
      }
      if (!targets.length && types.parents.has(t))
        request(
          types.parents.get(t),
          item && c.arity ? 510 : d.owner === t && c.arity ? 215 : score + 40,
        );
      if (targets.length === 0 && classes.has(t) && t !== d.owner)
        frontier.set(t + "." + c.name, c.source);
      const carriedTarget =
        matchesPayload(item, d, c, t, types) && signature(item.type, c).length;
      const virtual =
        c.receiver &&
        c.receiver !== "this" &&
        c.receiver !== "super" &&
        c.receiver !== t;
      if (
        !carriedTarget &&
        (virtual ||
          d.name === "onTransact" ||
          (targets.some((x) => x.abstract) &&
            (!c.receiver || c.receiver === "this"))) &&
        (!targets.length ||
          targets.some((x) => x.abstract) ||
          types.interfaces.has(t) ||
          subtypes.has(t))
      ) {
        const impls = subtypes.get(t) || [];
        const assigned = types.bindings.get(d.owner + "." + c.receiver);
        for (const cls of impls) {
          if (cls.endsWith("Proxy") && d.name === "onTransact") continue;
          if (factoryTypes.has(cls) && !assigned) continue;
          if (types.supers(cls).has("Binder") && /^I[A-Z]/.test(t)) continue;
          if (
            types.interfaces.get(cls)?.includes(t) &&
            !assigned &&
            !d.formals.includes(c.receiver) &&
            !d.allocations.includes(cls) &&
            !cls.endsWith("Proxy")
          )
            continue;
          if (assigned && assigned !== cls && impls.includes(assigned))
            continue;
          for (const target of signature(cls, c)) {
            if (target.abstract) continue;
            if (
              !goal.has(target) &&
              !targets.some((x) => x.abstract) &&
              !types.interfaces.has(cls) &&
              !assigned &&
              targets.length
            )
              continue;
            add(target, "virtual", {
              base: t,
              implementation: cls,
              needsBinding:
                (types.interfaces.get(cls)?.includes(t) &&
                  !assigned &&
                  !cls.endsWith("Proxy")) ||
                undefined,
            });
          }
        }
        if (!impls.length && targets.some((x) => x.abstract))
          request(t + "Impl", score + 60);
      }
      // Match legacy Java Binder contracts via implements and the Native base class.
      if (/^I[A-Z]/.test(t) && classes.has(t))
        request(binderCandidates(t)[1], 115);
      if (carriedTarget) {
        for (const target of signature(item.type, c))
          add(target, item.fields ? "callback" : "transaction", {
            factory: item.source,
            callback: item.type,
          });
        continue;
      }

      const scores = targets.map((x) =>
        x.params.reduce(
          (sum, p, j) =>
            sum + (simple(p) === types.resolve(c.argTypes[j]) ? 1 : 0),
          0,
        ),
      );
      for (const [j, target] of targets.entries()) {
        if (scores[j] < Math.max(...scores)) continue;
        add(target, c.post ? "callback" : "call", {
          alternatives: targets.length,
        });
      }
    }
    // A static search cannot decide between equivalent invocations on different branches.
    const same = new Map();
    for (const state of available) {
      const e = state.path.at(-1),
        key = JSON.stringify([
          e.to,
          e.definition,
          e.kind,
          state.code,
          state.item?.type,
          e.needsBinding,
        ]);
      if (!same.has(key)) same.set(key, []);
      same.get(key).push(e);
    }
    for (const group of same.values())
      if (group.length > 1)
        for (const e of group) {
          const alternatives = group
            .map((other) => other.site)
            .filter((x) => x !== e.site);
          if (alternatives.length) e.otherSites = alternatives;
          metadata.get(e).options = group;
        }
    const grouped = new Set();
    for (const state of available.sort(
      (a, b) =>
        b.priority - a.priority ||
        (a.d === b.d
          ? Number(b.path.at(-1).site.split("#")[1]) -
            Number(a.path.at(-1).site.split("#")[1])
          : 0),
    )) {
      const group = metadata.get(state.path.at(-1)).options;
      if (group && grouped.has(group)) continue;
      if (group) grouped.add(group);
      enqueue(state);
    }
  }
  budget.allow("queue", attempted);
  const search = {
    ...budget.summary(),
    enqueued: queue.length,
    merged,
    infeasible,
  };
  return {
    search,
    ...(best || { found: false, edges: [] }),
    visited: seen.size,
    reverseVisited: reverse.size,
    meet,
    starts: starts.length,
    ends: ends.length,
    diagnostic: best ? [] : [...frontier.keys()].slice(0, 15),
  };
}
