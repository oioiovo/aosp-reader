import { setTimeout as sleep } from "node:timers/promises";
import { context, tree, url, file, revision } from "../source/gitiles.js";
import { parseJava, aidl } from "./graph.js";
import { explore } from "./paths.js";
const maxFiles = 44,
  maxCharacters = 18500000;
const core = "core/java/android/app";
const dirs = [
  core,
  core + "/servertransaction",
  "services/core/java/com/android/server/wm",
  "core/java/android/os",
  "core/java/android/content",
  "core/java/android/view",
  "core/java/com/android/internal/policy",
  "services/core/java/com/android/server/am",
];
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
  const repo = "platform/frameworks/base",
    ref = revision(a.ref || "14");
  const from = a.from.includes(".")
    ? short(a.from)
    : owner(a.to) + "." + a.from;
  const to = a.to.includes(".") ? short(a.to) : owner(from) + "." + a.to;
  if (!a.from.includes(".") && !a.to.includes("."))
    throw Error("Qualify at least one endpoint as Class.method");
  const names = new Map(),
    errors = [],
    files = [],
    partial = [],
    loaded = new Set(),
    envs = [],
    defs = [],
    contracts = [];
  const sources = new Map(),
    imports = new Set(),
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
  async function directory(path) {
    try {
      const entries = (await remote(() => tree({ repo, ref, path }))).entries;
      for (const e of entries) {
        const k = e.name.replace(/\.(java|aidl)$/, "");
        if (k !== e.name && (!names.has(k) || e.name.endsWith(".java")))
          names.set(k, path + "/" + e.name);
      }
    } catch (e) {
      errors.push({ path, reason: e.message });
    }
  }
  for (let i = 0; i < dirs.length; i += 4)
    await Promise.all(dirs.slice(i, i + 4).map(directory));
  for (const endpoint of [a.from, a.to]) {
    const parts = endpoint.split(".");
    if (parts.length > 2 && parts[0] === "android")
      names.set(
        owner(endpoint),
        "core/java/" + parts.slice(0, -1).join("/") + ".java",
      );
  }
  async function load(t) {
    const path = names.get(t);
    if (!path || loaded.has(t)) return;
    loaded.add(t);
    try {
      const dest = { repo, ref, path },
        source = url(dest),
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
        if (
          !names.has(k) &&
          /^[A-Z]/.test(k) &&
          !/^I[A-Z]/.test(k) &&
          !pkg
            .split(".")
            .slice(0, -1)
            .some((x) => /^[A-Z]/.test(x)) &&
          !pkg.startsWith("com.android.server.") &&
          !pkg.startsWith("androidx.")
        ) {
          imports.add(k);
          names.set(k, "core/java/" + pkg.replaceAll(".", "/") + ".java");
        }
      }
    } catch (e) {
      errors.push({ path, reason: e.message });
    }
  }
  await Promise.all([load(owner(from)), load(owner(to))]);
  let result,
    remaining = 0;
  while (true) {
    const wanted = new Map();
    function want(t, score = 0) {
      if (loaded.has(t) || sources.has(t) || !names.has(t)) return;
      if (imports.has(t) && score < 105) return;
      wanted.set(
        t,
        Math.max(
          wanted.get(t) ?? -1,
          score + Math.min(3, fieldCounts.get(t) || 0) * 15,
        ),
      );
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
      for (const t of fieldCounts.keys())
        if (t !== i && t.endsWith(last) && !t.startsWith("I")) want(t, 130);
    }
    defs.sort((a, b) => a.source.localeCompare(b.source));
    result = explore({
      defs,
      envs,
      contracts,
      want,
      from,
      to,
      line: a.line,
      toLine: a.toLine,
      depth: a.depth || 55,
    });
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
      .slice(0, Math.min(4, maxFiles - loaded.size));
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
      "lowest arity entry",
      "normal paths only",
      "bounded static dispatch",
    ],
    ...result,
    retries,
    files: files.sort(),
    partial,
    errors,
    note: "Static candidate, not runtime proof. Unqualified endpoint uses the other endpoint class.",
  };
}
