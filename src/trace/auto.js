import { discover } from "./catalog.js";
import { setTimeout as sleep } from "node:timers/promises";
import { context, url, file, revision } from "../source/gitiles.js";
import { parseJava, aidl } from "./graph.js";
import { explore } from "./paths.js";
const maxFiles = 44,
  maxCharacters = 18500000;
const short = (s) => s.split(".").slice(-2).join(".");
const owner = (s) => short(s).split(".")[0];
const cache = new Map();
async function fetchParsed(dest, remote) {
  const source = url(dest);
  const hit = cache.get(source);
  if (hit && hit.until > Date.now()) return hit;
  const text = await remote(() => file(dest));
  const result = {
    size: text.length,
    until: Date.now() + (dest.ref.startsWith("refs/tags/") ? 900000 : 60000),
    imports: [
      ...text.matchAll(/^import ((?:android|com\.android)\.[\w.]+);/gm),
    ].map((x) => x[1]),
    parsed: dest.path.endsWith(".aidl")
      ? aidl(source, text)
      : parseJava(source, text),
  };
  if (cache.size >= 80) cache.delete(cache.keys().next().value);
  cache.set(source, result);
  return result;
}
export async function automatic(a) {
  const ref = revision(a.ref || "14");
  const from = a.from.includes(".")
    ? short(a.from)
    : owner(a.to) + "." + a.from;
  const to = a.to.includes(".") ? short(a.to) : owner(from) + "." + a.to;
  if (!a.from.includes(".") && !a.to.includes("."))
    throw Error("Qualify at least one endpoint as Class.method");
  const errors = [],
    files = [],
    partial = [],
    loaded = new Set(),
    envs = [],
    defs = [],
    contracts = [];
  const sources = new Map(),
    fieldCounts = new Map();
  let chars = 0,
    retries = 0,
    resume = 0,
    limited = false;
  async function remote(request) {
    for (let i = 0; ; i++) {
      if (limited) throw Error("Gitiles rate limit, retry later");
      if (resume > Date.now())
        await sleep(resume - Date.now(), undefined, {
          signal: context.getStore(),
        });
      try {
        return await request();
      } catch (e) {
        if (e.status !== 429) throw e;
        const delay = Math.max(1000, e.delay || 5000 * 2 ** i);
        if (i >= 2 || delay > 25000) {
          limited = true;
          throw e;
        }
        retries++;
        resume = Math.max(resume, Date.now() + delay);
      }
    }
  }
  const { names, scanned, catalog, entry } = await discover(
    ref,
    [a.from, a.to].filter((x) => x.includes(".")),
    remote,
    errors,
  );
  const aliases = new Map(
    [a.from, a.to]
      .filter((x) => x.includes("."))
      .map((x) => [owner(x), entry(x)]),
  );
  async function load(t) {
    const dest = names.get(t);
    const path = dest?.path;
    if (!path || loaded.has(t)) return;
    loaded.add(t);
    try {
      const source = url(dest),
        entry = await fetchParsed(dest, remote);
      if ((chars += entry.size) > maxCharacters)
        throw Error("Source budget exceeded");
      files.push(source);
      if (path.endsWith(".aidl")) {
        contracts.push(...entry.parsed);
        return;
      }
      const p = entry.parsed;
      if (p.partial) partial.push(source);
      defs.push(...p.defs);
      envs.push(p.env);
      for (const type of new Set(p.env.fields.values()))
        fieldCounts.set(type, (fieldCounts.get(type) || 0) + 1);
      for (const d of p.defs) sources.set(d.owner, t);
      for (const pkg of entry.imports) {
        const k = pkg.split(".").at(-1);
        const exact = catalog
          .get(k)
          ?.find((x) =>
            x.path.endsWith("/" + pkg.replaceAll(".", "/") + ".java"),
          );
        if (exact && !loaded.has(k) && !aliases.has(k)) names.set(k, exact);
      }
    } catch (e) {
      errors.push({ path, reason: e.message });
    }
  }
  const initial = new Set(
    [owner(from), owner(to)].map((x) => aliases.get(x) || x),
  );
  await Promise.all([...initial].map(load));
  let result,
    remaining = 0;
  while (true) {
    const wanted = new Map();
    function want(t, score = 0) {
      if (loaded.has(t) || sources.has(t) || !names.has(t)) return;

      wanted.set(
        t,
        Math.max(
          wanted.get(t) ?? -1,
          score + Math.min(3, fieldCounts.get(t) || 0) * 15,
        ),
      );
    }
    // Rank declarations which bridge the known source and destination types.
    const goalName = to.split(".")[1];
    for (const env of envs) {
      for (const [cls, parent] of env.parents)
        if (
          parent.endsWith(".Stub") &&
          defs.some(
            (d) => d.owner === cls && d.calls.some((c) => c.name === goalName),
          )
        )
          want(parent.slice(0, -5), 400);
    }
    // A superclass and implemented interfaces are direct evidence, even
    // when the method declaration is inherited by a nested class.
    for (const env of envs) {
      for (const t of env.parents.values()) {
        if (
          t.endsWith(".Stub") &&
          defs.some((d) => d.base === t && d.key === to)
        )
          want(t.slice(0, -5), 155);
        else if (t.endsWith("Native")) want(t, 160);
      }
    }
    // A Stub implementation can be nested in another class. Locate
    // packages and field types sharing a suffix with the contract.
    for (const i of new Set(contracts.map((c) => c.iface))) {
      const last = i.match(/[A-Z][a-z]+$/)?.[0];
      if (
        !last ||
        last.length < 4 ||
        envs.some((e) => [...e.parents.values()].includes(i + ".Stub"))
      )
        continue;
      // Candidate discovery only. Actual Binder edges require a parsed Stub.
      const stem = i
        .replace(/^I(?=[A-Z])/, "")
        .replace(/(Manager|Service)$/, "");
      if (stem.length > 2) {
        const matches = [...names.keys()].filter(
          (t) =>
            t.endsWith(stem + "Service") && names.get(t).path.endsWith(".java"),
        );
        if (matches.length <= 4) for (const t of matches) want(t, 205);
      }
      const dir = names.get(i)?.path.split("/").slice(0, -1).join("/");
      for (const t of fieldCounts.keys()) {
        if (t === i || !t.endsWith(last) || t.startsWith("I")) continue;
        const samePackage =
          dir && names.get(t)?.path.split("/").slice(0, -1).join("/") === dir;
        want(t, samePackage && !names.has(i.slice(1) + "Service") ? 315 : 130);
      }
    }
    defs.sort((a, b) => a.source.localeCompare(b.source));
    const query = {
      defs,
      envs,
      contracts,
      want,
      from,
      to,
      line: a.line,
      toLine: a.toLine,
      depth: a.depth || 55,
    };
    result = explore(query);
    if (!result.found && result.starts > 1 && result.ends) {
      const fallback = explore({ ...query, allEntries: true });
      if (fallback.found || fallback.search.truncated) {
        result = fallback;
        result.entryFallback = true;
      }
    }
    remaining = wanted.size;
    // Resolve constructor summaries only for competing object allocations.
    if (result.found && !limited) {
      const need = new Set();
      for (const e of result.edges)
        if (e.otherSites)
          for (const o of e.objects || [])
            if (names.has(o.type) && !loaded.has(o.type)) need.add(o.type);
      remaining = need.size;
      if (need.size && loaded.size < maxFiles) {
        await Promise.all(
          [...need].slice(0, Math.min(3, maxFiles - loaded.size)).map(load),
        );
        continue;
      }
    }
    if (
      limited ||
      result.found ||
      loaded.size >= maxFiles ||
      !result.starts ||
      !result.ends
    )
      break;
    const next = [...wanted]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, Math.min(4, maxFiles - loaded.size))
      .filter((x, i, list) => !i || x[1] >= list[0][1] * 0.85);
    if (!next.length) break;
    await Promise.all(next.map(([t]) => load(t)));
  }
  const search = result.search;
  search.limits.files = maxFiles;
  search.limits.characters = maxCharacters;
  search.observed.files = loaded.size;
  search.observed.characters = chars;
  if (chars > search.limits.characters)
    search.reasons.push({
      kind: "characters",
      limit: search.limits.characters,
      observed: chars,
      dropped: chars - search.limits.characters,
    });
  if (loaded.size >= maxFiles && remaining && !limited) {
    search.observed.files += remaining;
    search.reasons.push({
      kind: "files",
      limit: maxFiles,
      observed: loaded.size + remaining,
      dropped: remaining,
    });
  }
  search.truncated = search.reasons.length > 0;
  search.outcome = result.found
    ? "candidate"
    : errors.length || partial.length
      ? "incomplete"
      : !result.starts || !result.ends
        ? "unresolved_endpoint"
        : search.truncated
          ? "truncated"
          : "no_match";
  return {
    ref,
    from,
    to,
    assumptions: [
      result.entryFallback ? "alternate overload" : "lowest arity entry",
      "normal paths only",
      "bounded static dispatch",
    ],
    ...result,
    discovery: { roots: scanned, classes: names.size },
    retries,
    files: files.sort(),
    partial,
    errors,
    note: "Static candidate, not runtime proof. Unqualified endpoint uses the other endpoint class.",
  };
}
