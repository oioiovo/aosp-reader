// Gitiles supplies path metadata, not a global code search API. Index source
// roots on demand and only fetch the bodies selected by the graph search.
import { json, url, manifest } from "../source/gitiles.js";
const base = "platform/frameworks/base";
const roots = ["core/java", "services", "apex", "media/java"];
const typeOf = (s) =>
  s
    .split(".")
    .slice(0, -1)
    .find((x) => /^[A-Z]/.test(x)) || s.split(".").at(-2);
const split = (s) =>
  s.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g)?.map((w) => w.toLowerCase()) || [];
const valid = (p) =>
  !/(^|\/)(?:tests?|testdata|samples?|benchmarks?|tools|mock|javatests|hosttests|cts)(?:\/|$)/i.test(
    p,
  );

export async function discover(ref, endpoints, remote, errors) {
  const names = new Map(),
    catalog = new Map(),
    scanned = [];
  async function index(repo, dir, revision = ref) {
    const path = { repo, ref: revision, path: dir };
    try {
      const entries = (
        await remote(() => json(url(path) + "/", { recursive: 1 }))
      ).entries;
      const found = [];
      for (const { name } of entries) {
        const m = name.match(/(?:^|\/)([\w$]+)\.(java|aidl)$/);
        if (!m || !valid(name)) continue;
        const full = (dir ? dir + "/" : "") + name;
        if (repo !== base && !/\/(src|java)\//.test(full)) continue;
        found.push([m[1], { ...path, path: full }]);
      }
      return found;
    } catch (e) {
      errors.push({ path: repo + "/" + dir, reason: e.message });
      return [];
    }
  }
  async function add(list) {
    const groups = await Promise.all(list.map((p) => index(...p)));
    for (const [i, entries] of groups.entries()) {
      scanned.push(list[i].slice(0, 2).join("/"));
      for (const [name, dest] of entries) {
        const choices = catalog.get(name) || [];
        if (!choices.some((x) => x.repo === dest.repo && x.path === dest.path))
          choices.push(dest);
        catalog.set(name, choices);
        const old = names.get(name);
        if (!old || (old.path.endsWith(".aidl") && dest.path.endsWith(".java")))
          names.set(name, dest);
      }
    }
  }
  await add(roots.map((dir) => [base, dir]));
  const missing = () => endpoints.map(typeOf).filter((t) => !names.has(t));
  const matches = (name) =>
    missing().some((t) => split(t).includes(name.toLowerCase()));
  if (missing().length) {
    try {
      const { entries } = await remote(() =>
        json(url({ repo: base, ref }) + "/"),
      );
      const dirs = entries.filter(
        (x) =>
          x.type === "tree" &&
          matches(x.name) &&
          !roots.some((r) => r.split("/")[0] === x.name),
      );
      await add(dirs.slice(0, 3).map((d) => [base, d.name]));
    } catch (e) {
      errors.push({ path: base, reason: e.message });
    }
  }
  if (missing().length && ref.startsWith("refs/tags/")) {
    try {
      const { projects } = await remote(() => manifest(ref));
      const modules = projects.filter(
        (p) =>
          p.root.startsWith("packages/modules/") &&
          matches(p.root.split("/").at(-1)),
      );
      await add(modules.slice(0, 3).map((p) => [p.repo, "", p.ref]));
    } catch (e) {
      errors.push({ path: "platform/manifest", reason: e.message });
    }
  }
  for (const endpoint of endpoints) {
    const key = typeOf(endpoint);
    const prefix = endpoint.split(".").slice(0, -1);
    const suffix = prefix.slice(0, prefix.indexOf(key) + 1).join("/") + ".java";
    const exact = catalog.get(key)?.find((x) => x.path.endsWith("/" + suffix));
    if (exact) names.set(key, exact);
  }
  return { names, scanned, catalog, entry: typeOf };
}
