export function evaluate([from, to, checkpoints], r) {
  if (r.failure || r.errors?.length || r.partial?.length) return "incomplete";
  if (r.search?.truncated) return "truncated";
  if (!r.found) return r.search?.outcome || "missing";
  const path = r.edges;
  const short = (s) => s.split(".").slice(-2).join(".");
  const evidence = (link) =>
    typeof link === "string" &&
    /^https:\/\/android\.googlesource\.com\/platform\/.+\/\+\/refs\/tags\/android-14\.0\.0_r1\/.+#\d+$/.test(
      link,
    ) &&
    r.files.includes(link.split("#")[0]);
  if (
    r.ref !== "refs/tags/android-14.0.0_r1" ||
    !path?.length ||
    path[0].from !== short(from) ||
    path.at(-1).to !== short(to)
  )
    return "endpoint_mismatch";
  if (
    !path.every(
      (edge, i) =>
        (!i || path[i - 1].to === edge.from) &&
        evidence(edge.site) &&
        evidence(edge.definition) &&
        (edge.kind !== "binder" || evidence(edge.aidl)) &&
        (!edge.factory || evidence(edge.factory)),
    )
  )
    return "evidence_gap";
  const seen = path.flatMap((e) => [e.kind, e.interface, e.to]);
  let index = -1;
  for (const name of checkpoints) {
    index = seen.indexOf(name, index + 1);
    if (index < 0) return "checkpoint_mismatch";
  }
  return "pass";
}
