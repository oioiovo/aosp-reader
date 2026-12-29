import { createHash } from "node:crypto";
import { version } from "./context.js";

// Free text is shown only in user-reviewed reports. Never collect logs or source.
export function clean(s = "", secrets = []) {
  let v = s.normalize("NFKC");
  for (const key of secrets) if (key) v = v.replaceAll(key, "[redacted]");
  return v
    .replace(/-----BEGIN [^-]+-----[\s\S]*/gi, "[redacted]")
    .replace(
      /(?:authorization|bearer|cookie|password|passwd|secret|api[_ -]?key|token|credentials?)\b[^\r\n]*/gi,
      "[redacted]",
    )
    .replace(
      /(?:https?|file|ssh):\/\/\S+|(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w-]+|[\w+=-]{28,}/gi,
      "[redacted]",
    )
    .replace(
      /[\w.+-]+@[\w.-]+|@[\w.-]+|\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
      "[redacted]",
    )
    .replace(/(?:[a-z]:[\\/]|~?\/|\\\\|\.{1,2}\/)[^\r\n]*/gi, "[path]")
    .replace(/[\p{C}`<>#@]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
export function report(input, context, secrets = [], automatic = false) {
  const { category, severity } = input;
  const sanitize = (s) => clean(s, secrets);
  const data = { ...context };
  for (const k of ["from", "to", "ref"])
    if (data[k] && secrets.some((s) => s && data[k].includes(s)))
      delete data[k];
  const title = automatic ? data.failure : sanitize(input.title);
  const identity = [
    version,
    category,
    data.tool,
    data.ref,
    data.from,
    data.to,
    data.line,
    data.toLine,
    data.failure,
  ];
  if (
    !data.from ||
    !data.to ||
    ![
      "missing_trace",
      "tool_error",
      "incorrect_trace",
      "incorrect_branch",
    ].includes(category)
  )
    identity.push(title.toLowerCase().replace(/\s/g, ""));
  if (category === "incorrect_branch")
    identity.push(data.branches ?? title.toLowerCase().replace(/\s/g, ""));
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(identity))
    .digest("hex")
    .slice(0, 32);
  const body = [
    "aosp-reader " + version + " · " + category + " · " + severity,
    "",
    "~~~json",
    JSON.stringify(data, null, 2),
    "~~~",
  ];
  if (!automatic)
    for (const [label, key] of [
      ["描述", "description"],
      ["预期", "expected"],
      ["实际", "actual"],
    ]) {
      const value = sanitize(input[key]);
      if (value) body.push("", label, "", "    " + value);
    }
  body.push("", "Feedback-ID: " + fingerprint);
  return {
    title: "[" + category + "] " + (title || "aosp-reader"),
    body: body.join("\n"),
    fingerprint,
  };
}
