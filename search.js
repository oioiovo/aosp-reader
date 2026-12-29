import { add } from "./indexer.js";
import { randomUUID } from "node:crypto";
import {
  tree,
  file,
  url,
  locate,
  manifest,
  revision,
  context,
} from "./gitiles.js";
import { analyze } from "./syntax.js";
const cursors = new Map();
export function literal(text, query, start = 1, limit = 30) {
  const lines = text.split("\n"),
    matches = [];
  for (let i = start - 1; i < lines.length; i++) {
    const pos = lines[i].indexOf(query);
    if (pos < 0) continue;
    if (matches.length === limit) return { matches, next: i + 1 };
    matches.push([
      i + 1,
      lines[i].slice(Math.max(0, pos - 100), pos + query.length + 120),
    ]);
  }
  return { matches, next: null };
}
async function init(a) {
  const queue = [];
  if (a.global) {
    const { projects, warnings } = await manifest(revision(a.ref));
    if (warnings.length) throw Error(warnings.join(","));
    for (const { repo, ref } of projects)
      queue.push({ repo, ref, path: "", dir: true });
  } else {
    for (const path of a.files || []) queue.push(await locate({ ...a, path }));
    for (const path of a.roots ?? (a.files ? [] : [a.path]))
      queue.push({ ...(await locate({ ...a, path })), dir: true });
  }
  return { queue, scanned: 0, failed: 0, dirs: 0, a };
}
export async function search(input) {
  let state = cursors.get(input.cursor);
  if (input.cursor) {
    if (!state || Date.now() > state.expiry)
      throw Error("Unknown or expired cursor");
    cursors.delete(input.cursor);
  } else state = await init(input);
  const { queue, a } = state;
  const hits = [],
    errors = [],
    parseWarnings = [];
  const until = Date.now() + 16000;
  let count = 0;
  while (
    queue.length &&
    count < a.budget &&
    Date.now() < until &&
    hits.length < 40
  ) {
    context.getStore()?.throwIfAborted();
    const task = queue.pop();
    count++;
    try {
      if (task.dir) {
        const { entries } = await tree(task);
        state.dirs++;
        const children = [];
        for (const e of entries) {
          const path = [task.path, e.name].filter(Boolean).join("/");
          if (
            e.type === "tree" ||
            (e.type === "blob" &&
              a.extensions.some((ext) => path.endsWith("." + ext)))
          )
            children.push({ ...task, path, dir: e.type === "tree" });
        }
        if (queue.length + children.length > 50000)
          throw Error("Queue limit reached. Narrow the roots.");
        queue.push(
          ...children.reverse().sort((x, y) => Number(y.dir) - Number(x.dir)),
        );
        continue;
      }
      const source = url(task);
      const text = await file(task);
      if (a.mode === "index") {
        const summary = add(a.ref, source, task.path, text);
        hits.push({ source, ...summary });
        state.scanned++;
        continue;
      }
      const result =
        a.mode === "text"
          ? literal(text, a.query, task.offset, 40 - hits.length)
          : analyze(
              task.path,
              text,
              a.mode,
              a.query,
              task.offset,
              40 - hits.length,
            );
      if (result.parseErrors) parseWarnings.push(source);
      for (const row of result.hits ??
        result.matches.map(([start, preview]) => ({ start, preview })))
        hits.push({ ...row, source: source + "#" + row.start });
      if (result.next) queue.push({ ...task, offset: result.next });
      else state.scanned++;
    } catch (e) {
      if (e.status === 429) {
        queue.push(task);
        errors.push({ path: task.path, reason: e.message });
        break;
      }
      if ([401, 403].includes(e.status) && !a.global) throw e;
      state.failed++;
      errors.push({ path: task.path, reason: e.message });
    }
  }
  let cursor = null;
  if (queue.length) {
    if (cursors.size >= 8) cursors.delete(cursors.keys().next().value);
    cursor = randomUUID();
    state.expiry = Date.now() + 900000;
    cursors.set(cursor, state);
  }
  return {
    query: a.query,
    mode: a.mode,
    ref: a.ref,
    scannedFiles: state.scanned,
    visitedDirs: state.dirs,
    failed: state.failed,
    remainingTasks: queue.length,
    errors,
    parseWarnings,
    hits,
    cursor,
    exhausted: !queue.length,
  };
}
