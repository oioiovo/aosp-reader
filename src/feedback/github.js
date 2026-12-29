export function github(repo, token, request = fetch) {
  if (!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_][a-z0-9_.-]{0,99}$/i.test(repo))
    throw Error("Invalid feedback repository");
  const base = "https://github.com/" + repo + "/issues";
  const query = (fp) => "repo:" + repo + ' is:issue in:body "' + fp + '"';
  async function call(path, signal, payload) {
    const headers = { Accept: "application/vnd.github+json" };
    if (token) headers.Authorization = "Bearer " + token;
    if (payload) headers["Content-Type"] = "application/json";
    const res = await request("https://api.github.com" + path, {
      method: payload ? "POST" : "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      body: payload && JSON.stringify(payload),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw Error("GitHub HTTP " + res.status);
    }
    return res.json();
  }
  return {
    links({ title, body, fingerprint }) {
      const url = base + "/new?" + new URLSearchParams({ title, body });
      return {
        searchUrl: base + "?" + new URLSearchParams({ q: query(fingerprint) }),
        newIssueUrl: url.length <= 7500 ? url : base + "/new",
      };
    },
    async find(fp, signal) {
      const data = await call(
        "/search/issues?" +
          new URLSearchParams({ q: query(fp), per_page: "100" }),
        signal,
      );
      if (
        data.incomplete_results !== false ||
        !Array.isArray(data.items) ||
        data.total_count !== data.items.length
      )
        throw Error("Incomplete search");
      for (const item of data.items) {
        if (
          !item.pull_request &&
          Number.isSafeInteger(item.number) &&
          item.body?.includes("Feedback-ID: " + fp)
        )
          return base + "/" + item.number;
      }
      if (data.items.length) throw Error("Unverified match");
    },
    async create({ title, body }, signal) {
      const issue = await call("/repos/" + repo + "/issues", signal, {
        title,
        body,
      });
      if (!Number.isSafeInteger(issue.number))
        throw Error("Unverified response");
      return base + "/" + issue.number;
    },
  };
}
