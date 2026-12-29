import { revision } from "../source/gitiles.js";
import { randomUUID } from "node:crypto";
import pkg from "../../package.json" with { type: "json" };
export const version = pkg.version;
const safeAtom = (v, regex) =>
  typeof v === "string" &&
  v.length <= 100 &&
  regex.test(v) &&
  !/(?:gh[pousr]_|github_pat_|token|secret|password|[a-f0-9]{24})/i.test(v)
    ? v
    : undefined;
export function contexts(now = Date.now) {
  const entries = new Map();
  function prune() {
    for (const [k, v] of entries) if (v.expires <= now()) entries.delete(k);
  }
  return {
    record(name, args, result, error) {
      prune();
      if (entries.size >= 64) entries.delete(entries.keys().next().value);
      const contextId = randomUUID();
      const automatic =
        name === "auto_trace" || (name === "trace" && !args.files);
      const data = { tool: "aosp_" + name };
      const ref = safeAtom(
        args.ref ?? (automatic ? "14" : null),
        /^(?:api-)?\d{1,3}$|^(?:refs\/tags\/)?android-[\d.]+_r\d+$/,
      );
      if (ref) {
        try {
          data.ref = revision(ref).replace(/^refs\/tags\//, "");
        } catch {
          data.ref = ref;
        }
      }
      if (automatic) {
        for (const k of ["from", "to"]) {
          const value = safeAtom(
            args[k],
            /^[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*$/,
          );
          if (value) data[k] = value;
        }
        for (const k of ["line", "toLine"])
          if (Number.isSafeInteger(args[k])) data[k] = args[k];
      }
      if (error) {
        const message = String(error.message);
        data.failure = /HTTP \d+|timeout|abort|fetch failed|network/i.test(
          message,
        )
          ? "transport"
          : /unknown traceId|invalid|not found|ambiguous/i.test(message)
            ? "input"
            : error instanceof TypeError
              ? "type_error"
              : error instanceof SyntaxError
                ? "syntax_error"
                : "other";
      }
      if (typeof result?.found === "boolean") data.found = result.found;
      for (const k of ["edges", "errors", "partial", "files"])
        if (Array.isArray(result?.[k])) data[k] = result[k].length;
      if (result?.partial === true) data.partial = true;
      if (Array.isArray(result?.decisions)) {
        const line = (site) =>
          Number(/#(\d{1,8})$/.exec(site)?.[1]) || undefined;
        data.branches = result.decisions.slice(0, 5).map((d) => ({
          step: Number.isSafeInteger(d.step) ? d.step : undefined,
          line: line(d.site),
          alternatives: d.choices
            ?.slice(0, 4)
            .map((c) => line(c.site))
            .filter(Boolean),
        }));
      }
      const level = result?.confidence?.level ?? result?.confidence;
      if (["low", "medium", "high"].includes(level)) data.confidence = level;
      if (result?.search?.truncated) {
        data.truncated = true;
        data.limits = result.search.reasons
          .map((r) => r.kind)
          .filter((k) =>
            [
              "depth",
              "visited",
              "queue",
              "states",
              "reverse",
              "files",
              "characters",
            ].includes(k),
          );
      }
      const recommended = !!(
        (data.failure && !["transport", "input"].includes(data.failure)) ||
        data.found === false ||
        data.errors ||
        data.partial
      );
      entries.set(contextId, {
        data,
        traceId: result?.traceId,
        expires: now() + 1800000,
      });
      return { contextId, feedbackRecommended: recommended };
    },
    get(id) {
      prune();
      return (
        entries.get(id)?.data ??
        [...entries.values()].find((x) => x.traceId === id && id)?.data
      );
    },
  };
}
