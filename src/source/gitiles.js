import { XMLParser } from "fast-xml-parser";
import { AsyncLocalStorage } from "node:async_hooks";
export const context = new AsyncLocalStorage();
const origin = "https://android.googlesource.com/";
const cache = new Map();
let bytes = 0;
export function safe(s) {
  if (
    typeof s !== "string" ||
    !s ||
    s.length > 900 ||
    s
      .split("/")
      .some((p) => !p || p === "." || p === ".." || /[\x00-\x1f\\]/.test(p))
  )
    throw Error("Invalid path or revision");
  return s.split("/").map(encodeURIComponent).join("/");
}
export function url({ repo, ref, path }, action = "+") {
  return (
    origin +
    safe(repo) +
    "/" +
    action +
    "/" +
    safe(ref) +
    (path ? "/" + safe(path) : "")
  );
}
export async function get(src) {
  const hit = cache.get(src);
  if (hit?.until > Date.now()) return hit.data;
  if (hit) {
    bytes -= hit.data.length;
    cache.delete(src);
  }
  if (!src.startsWith(origin)) throw Error("Unexpected host");
  const auth = process.env.AOSP_AUTHORIZATION;
  const signal = AbortSignal.any([
    context.getStore() ?? new AbortController().signal,
    AbortSignal.timeout(15000),
  ]);
  for (let i = 0; i < 2; i++) {
    const res = await fetch(src, {
      redirect: "error",
      signal,
      headers: auth ? { Authorization: auth } : {},
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (!i && [502, 503, 504].includes(res.status)) continue;
      const err = Error(
        "Gitiles HTTP " +
          res.status +
          " " +
          src +
          ([401, 403].includes(res.status)
            ? " — authenticated access required or denied (AOSP_AUTHORIZATION)"
            : ""),
      );
      err.status = res.status;
      if (res.status === 429) {
        const value = res.headers.get("retry-after");
        err.delay = value
          ? /^\d+$/.test(value)
            ? Number(value) * 1000
            : Date.parse(value) - Date.now()
          : undefined;
      }
      throw err;
    }
    const parts = [];
    let size = 0;
    for await (const chunk of res.body) {
      if ((size += chunk.length) > 8388608)
        throw Error("Response exceeds 8 MiB");
      parts.push(chunk);
    }
    const data = Buffer.concat(parts).toString();
    while (cache.size >= 100 || bytes + data.length > 32 * 1024 * 1024) {
      const key = cache.keys().next().value;
      bytes -= cache.get(key).data.length;
      cache.delete(key);
    }
    cache.set(src, {
      data,
      until: Date.now() + (src.includes("/refs/tags/") ? 900000 : 60000),
    });
    bytes += data.length;
    return data;
  }
}
export async function json(src, params = {}) {
  return JSON.parse(
    (
      await get(src + "?" + new URLSearchParams({ format: "JSON", ...params }))
    ).replace(/^\)\]\}'\s*/, ""),
  );
}
export async function file(a) {
  if (!a.path) throw Error("File path required");
  const raw = await get(url(a) + "?format=TEXT");
  const data = Buffer.from(raw, "base64");
  if (data.includes(0)) throw Error("Binary file");
  return new TextDecoder("utf8", { fatal: true }).decode(data);
}
export async function tree(a) {
  const t = await json(url(a) + "/");
  if (!t.entries) throw Error("Expected directory");
  return t;
}
const api = {
  21: "5",
  22: "5.1",
  23: "6",
  24: "7",
  25: "7.1",
  26: "8",
  27: "8.1",
  28: "9",
  29: "10",
  30: "11",
  31: "12",
  32: "12.1",
  33: "13",
  34: "14",
  35: "15",
  36: "16",
  37: "17",
};
export function revision(input) {
  let v = input;
  if (/^api-?\d+$/i.test(v)) {
    v = api[v.replace(/\D/g, "")];
    if (!v) throw Error("Use an explicit tag for this API level");
  }
  if (/^\d{1,2}(\.\d+){0,2}$/.test(v))
    v = "android-" + (v + ".0.0").split(".").slice(0, 3).join(".") + "_r1";
  return /^android-/.test(v) ? "refs/tags/" + v : v;
}
export async function tags() {
  return Object.keys(await json(origin + "platform/manifest/+refs/tags"))
    .filter((t) => /^android-\d/.test(t))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
}
const arr = (x) => (x == null ? [] : [].concat(x));
export async function manifest(ref) {
  let def,
    projects = [],
    warnings = [],
    seen = new Set();
  async function load(path) {
    if (seen.has(path) || seen.size >= 20)
      throw Error("Recursive or large manifest");
    seen.add(path);
    const xml = await file({ repo: "platform/manifest", ref, path });
    const m = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "",
      processEntities: false,
    }).parse(xml).manifest;
    def = m.default?.revision ?? def;
    for (const inc of arr(m.include)) await load(inc.name);
    if (m["extend-project"] || m["remove-project"])
      warnings.push("Manifest overlays not applied");
    for (const p of arr(m.project))
      projects.push({
        repo: p.name,
        root: p.path || p.name,
        ref: p.revision || def || ref,
      });
  }
  await load("default.xml");
  return {
    projects: projects.sort((a, b) => b.root.length - a.root.length),
    warnings,
  };
}
export async function locate(a) {
  const ref = revision(a.ref);
  if (a.repo) return { repo: a.repo, ref, path: a.path || "" };
  if (!a.path) throw Error("Supply repo or workspace-relative AOSP path");
  const { projects, warnings } = await manifest(ref);
  if (warnings.length)
    throw Error(warnings.join(",") + "; supply repo and ref explicitly");
  const p = projects.find(
    (p) => a.path === p.root || a.path.startsWith(p.root + "/"),
  );
  if (!p) throw Error("No matching manifest project for " + a.path);
  return { repo: p.repo, ref: p.ref, path: a.path.slice(p.root.length + 1) };
}
export async function resolve(a) {
  if (a.className && a.repo && !a.roots)
    throw Error("Supply repo-relative roots or omit repo");
  if (!a.className) {
    const dest = await locate(a);
    return { ...dest, source: url(dest), verified: false };
  }
  const name = a.className.split("$")[0].replaceAll(".", "/");
  const roots =
    a.roots ??
    (name.startsWith("com/android/server/")
      ? [
          "frameworks/base/services/core/java",
          "frameworks/base/services/java",
          "frameworks/base/services/usb/java",
        ]
      : name.startsWith("java/")
        ? ["libcore/ojluni/src/main/java", "libcore/luni/src/main/java"]
        : [
            "frameworks/base/core/java",
            "frameworks/base/graphics/java",
            "frameworks/base/media/java",
            "frameworks/base/location/java",
            "frameworks/base/packages/SystemUI/src",
            "packages/apps/Settings/src",
          ]);
  const attempted = [];
  for (const root of roots) {
    const path = root + "/" + name;
    let dest;
    try {
      dest = await locate({ ...a, path });
    } catch (e) {
      if (e.message.startsWith("No matching")) continue;
      throw e;
    }
    const dir = dest.path.split("/").slice(0, -1).join("/");
    attempted.push(root);
    try {
      const entries = (await tree({ ...dest, path: dir })).entries;
      for (const ext of [".java", ".kt", ".aidl"])
        if (entries.some((x) => x.name === name.split("/").at(-1) + ext)) {
          dest.path += ext;
          return { ...dest, source: url(dest), verified: true, attempted };
        }
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  return {
    verified: false,
    attempted,
    hint: "Try custom roots or aosp_search",
  };
}
