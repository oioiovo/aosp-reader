import { analyze } from "./syntax.js";
import { revision } from "./gitiles.js";
// Bounded per-process metadata only. Do not retain the source tree.
const index = new Map();
let size = 0;
export function add(ref, source, path, text) {
  const key = revision(ref) + "\n" + source;
  if (text.length > 2000000) throw Error("Index file limit 2M characters");
  const defs = analyze(path, text, "symbol", undefined, 0, 5000);
  const calls = analyze(path, text, "calls", undefined, 0, 10000);
  const data = {
    ref: revision(ref),
    source,
    defs: defs.hits,
    calls: calls.hits,
    partial: !!(defs.next || calls.next || defs.parseErrors),
  };
  if (index.has(key)) {
    size -= index.get(key).size;
    index.delete(key);
  }
  data.size = data.defs.length + data.calls.length;
  index.set(key, data);
  size += data.size;
  while (index.size > 500 || size > 100000) {
    const oldest = index.keys().next().value;
    size -= index.get(oldest).size;
    index.delete(oldest);
  }
  return {
    partial: data.partial,
    definitions: data.defs.length,
    calls: data.calls.length,
  };
}
export function lookup({ ref, query, mode, offset }) {
  const scope = [...index.values()].filter(
    (item) => item.ref === revision(ref),
  );
  const hits = [];
  for (const entry of scope) {
    const rows =
      mode === "files"
        ? [{ partial: entry.partial, count: entry.size }]
        : mode === "definitions"
          ? entry.defs
          : entry.calls;
    for (const r of rows) {
      if (
        query &&
        !(mode === "files"
          ? entry.source.includes(query)
          : mode === "outgoing"
            ? r.owner === query
            : r.name === query)
      )
        continue;
      hits.push({
        ...r,
        source: entry.source + (r.start ? "#" + r.start : ""),
      });
    }
  }
  return {
    scope: "In-memory indexed files only. Calls matched by name, not type.",
    files: scope.length,
    partialFiles: scope.filter((e) => e.partial).length,
    total: hits.length,
    hits: hits.slice(offset, offset + 40),
    next: offset + 40 < hits.length ? offset + 40 : null,
  };
}
