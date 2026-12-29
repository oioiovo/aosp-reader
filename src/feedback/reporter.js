import { github } from "./github.js";
import { report } from "./report.js";

export function reporter(
  store,
  env = process.env,
  request = fetch,
  now = Date.now,
) {
  const mode = env.AOSP_FEEDBACK_MODE ?? "confirm";
  const repo = env.AOSP_FEEDBACK_REPO ?? "oioiovo/aosp-reader";
  const token = env.AOSP_GITHUB_TOKEN?.trim();
  const secrets = [
    token,
    env.AOSP_AUTHORIZATION,
    env.AOSP_AUTHORIZATION?.split(/\s+/).at(-1),
    env.USER,
    env.USERNAME,
  ].filter(Boolean);
  const recent = new Map(),
    pending = new Set();
  let writes = [],
    checks = [];
  return async (input, confirm, signal = new AbortController().signal) => {
    if (mode === "off") return { status: "disabled" };
    if (!["draft", "confirm", "auto"].includes(mode))
      return { status: "invalid_configuration" };
    const context = store.get(input.contextId ?? input.traceId);
    if (!context && (input.contextId || input.traceId))
      return { status: "unknown_context" };
    if (!context && input.category !== "feature_request")
      return { status: "context_required" };
    const auto =
      mode === "auto" &&
      input.category === "tool_error" &&
      ["type_error", "syntax_error"].includes(context?.failure);
    const data = auto
      ? { tool: context.tool, failure: context.failure }
      : context;
    const issue = report(input, data, secrets, auto);
    const { fingerprint: fp } = issue;
    const draft = { mode, repo, ...issue };
    if (mode === "draft") return { ...draft, status: "draft" };
    let api;
    try {
      api = github(repo, token, request);
    } catch {
      return { status: "invalid_configuration" };
    }
    const manual = () => ({ ...draft, status: "manual", ...api.links(issue) });
    if (pending.has(fp)) return { status: "pending", fingerprint: fp };
    const time = now();
    for (const [key, item] of recent)
      if (item.until <= time) recent.delete(key);
    if (recent.has(fp)) return { ...recent.get(fp).result, fingerprint: fp };
    if (!confirm && !auto) return manual();
    pending.add(fp);
    try {
      if (!auto) {
        let accepted;
        try {
          accepted = await confirm(draft);
        } catch {
          return { ...draft, status: "confirmation_unavailable" };
        }
        if (accepted !== true || signal.aborted) return { status: "cancelled" };
      }
      checks = checks.filter((t) => now() - t < 3600000);
      if (checks.length >= 20) return { status: "rate_limited" };
      checks.push(now());
      let url;
      try {
        url = await api.find(fp, signal);
      } catch {
        return {
          ...draft,
          status: "search_failed",
          searchUrl: api.links(issue).searchUrl,
        };
      }
      const remember = (result) => {
        recent.set(fp, { result, until: now() + 3600000 });
        return { ...result, fingerprint: fp };
      };
      if (url) return remember({ status: "duplicate", url });
      if (!token) return manual();
      if (signal.aborted) return { status: "cancelled" };
      writes = writes.filter((t) => now() - t < 3600000);
      if (writes.length >= 3) return { status: "rate_limited" };
      writes.push(now());
      try {
        url = await api.create(issue, signal);
        remember({ status: "duplicate", url });
        return { status: "created", url, fingerprint: fp };
      } catch {
        return remember({
          status: "submission_unknown",
          searchUrl: api.links(issue).searchUrl,
        });
      }
    } finally {
      pending.delete(fp);
    }
  };
}
