import test from "node:test";
import assert from "node:assert/strict";
import { contexts } from "../../src/feedback/context.js";
import { reporter } from "../../src/feedback/reporter.js";
import { clean } from "../../src/feedback/report.js";
const args = {
  category: "feature_request",
  title: "Handle overloads",
  description: "Expected signatures",
  severity: "medium",
};
const env = {
  AOSP_GITHUB_TOKEN: "fake-token",
  AOSP_AUTHORIZATION: "Bearer localpriv",
};
const yes = async () => true;
const empty = () =>
  Response.json({ total_count: 0, incomplete_results: false, items: [] });
test("whitelist context, resolve trace ID, expire and cap records", async () => {
  let time = 0;
  const store = contexts(() => time);
  const { contextId } = store.record(
    "auto_trace",
    {
      from: "Activity.startActivity",
      to: "Activity.onCreate",
      query: "private",
      ref: "refs/heads/company",
    },
    {
      found: false,
      errors: ["private"],
      traceId: "saved",
      edges: [{ site: "private" }],
    },
  );
  assert.deepEqual(store.get(contextId), {
    tool: "aosp_auto_trace",
    from: "Activity.startActivity",
    to: "Activity.onCreate",
    found: false,
    errors: 1,
    edges: 1,
  });
  assert.equal(store.get("saved"), store.get(contextId));
  for (let i = 0; i < 64; i++) store.record("lookup", {}, {});
  assert.equal(store.get("saved"), undefined);
  const x = store.record("read", {}, null, new Error("Gitiles HTTP 429"));
  assert.equal(x.feedbackRecommended, false);
  time += 1800000;
  assert.equal(store.get(x.contextId), undefined);
});
test("redact secrets, mentions, paths, headers, keys, URLs and contact data", () => {
  for (const text of [
    "ghp_private",
    "github_pat_private",
    "https://private.com",
    "private@test.com",
    "@private",
    "/Users/private",
    "C:\\Users\\private",
    "-----BEGIN PRIVATE KEY-----\nprivate",
    "token=private",
    "Bearer private",
    "cookie: private",
    "API_KEY=private",
    "Authorization: private",
  ])
    assert.doesNotMatch(clean(text), /private/i);
});
test("off, draft, unsupported clients, invalid repo and decline never contact GitHub", async () => {
  let calls = 0;
  const make = (opts) =>
    reporter(contexts(), { ...env, ...opts }, () => {
      calls++;
      throw Error();
    });
  for (const [mode, status] of [
    ["off", "disabled"],
    ["draft", "draft"],
    ["bad", "invalid_configuration"],
  ])
    assert.equal(
      (await make({ AOSP_FEEDBACK_MODE: mode })(args, yes)).status,
      status,
    );
  assert.equal(
    (await make({ AOSP_FEEDBACK_REPO: "x/../token" })(args, yes)).status,
    "invalid_configuration",
  );
  const send = make({});
  assert.equal((await send(args)).status, "manual");
  assert.equal((await send(args, async () => false)).status, "cancelled");
  assert.equal(
    (
      await send(args, async () => {
        throw Error();
      })
    ).status,
    "confirmation_unavailable",
  );
  assert.equal(
    (await send({ ...args, contextId: "gone" }, yes)).status,
    "unknown_context",
  );
  assert.equal(
    (await send({ ...args, category: "other" }, yes)).status,
    "context_required",
  );
  assert.equal(calls, 0);
});
test("only approved sanitized preview is posted; local and remote duplicates suppressed", async () => {
  const store = contexts();
  let preview,
    posts = 0,
    gets = 0;
  const input = {
    ...args,
    description: "fake-token\nBearer localpriv\n/Users/private",
  };
  const mock = async (url, opts) => {
    assert.equal(new URL(url).origin, "https://api.github.com");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers.Authorization, "Bearer fake-token");
    if (opts.method === "GET") {
      gets++;
      assert.equal(
        new URL(url).searchParams.get("q"),
        'repo:oioiovo/aosp-reader is:issue in:body "' +
          preview.fingerprint +
          '"',
      );
      return posts
        ? Response.json({
            incomplete_results: false,
            total_count: 1,
            items: [{ number: 17, state: "closed", body: preview.body }],
          })
        : empty();
    }
    assert.equal(
      url,
      "https://api.github.com/repos/oioiovo/aosp-reader/issues",
    );
    assert.deepEqual(JSON.parse(opts.body), {
      title: preview.title,
      body: preview.body,
    });
    assert.doesNotMatch(opts.body, /fake-token|localpriv|private/);
    posts++;
    return Response.json({ number: 17 }, { status: 201 });
  };
  const send = reporter(store, env, mock);
  const result = await send(input, async (draft) => {
    preview = draft;
    return true;
  });
  assert.equal(result.status, "created");
  assert.equal(
    (await send({ ...input, title: " HANDLE   OVERLOADS " }, yes)).status,
    "duplicate",
  );
  const duplicate = await reporter(store, env, mock)(input, yes);
  assert.equal(duplicate.status, "duplicate");
  assert.equal(
    duplicate.url,
    "https://github.com/oioiovo/aosp-reader/issues/17",
  );
  assert.deepEqual([gets, posts], [2, 1]);
});
test("parallel attempts coalesce and uncertain writes are not retried", async () => {
  let posts = 0;
  const send = reporter(contexts(), env, async (_, opts) => {
    if (opts.method === "GET") return empty();
    posts++;
    throw Error("fake-token");
  });
  const first = send(args, yes);
  assert.equal((await send(args, yes)).status, "pending");
  assert.equal((await first).status, "submission_unknown");
  assert.equal((await send(args, yes)).status, "submission_unknown");
  assert.equal(posts, 1);
});
test("incomplete, failed and ambiguous searches block creation", async () => {
  for (const result of [
    new Response("", { status: 403 }),
    Response.json({ incomplete_results: true, total_count: 0, items: [] }),
    Response.json({
      incomplete_results: false,
      total_count: 1,
      items: [{ number: 123, body: "unknown" }],
    }),
  ]) {
    let posts = 0;
    const send = reporter(contexts(), env, async (_, o) => {
      if (o.method === "POST") posts++;
      return result;
    });
    assert.equal((await send(args, yes)).status, "search_failed");
    assert.equal(posts, 0);
  }
});
test("auto reports only structured errors; untrusted text never crosses boundary", async () => {
  const store = contexts();
  let body;
  const send = reporter(
    store,
    { ...env, AOSP_FEEDBACK_MODE: "auto" },
    async (_, o) => {
      if (o.method === "GET") return empty();
      body = o.body;
      return Response.json({ number: 1 });
    },
  );
  assert.equal((await send(args)).status, "manual");
  const ctx = store.record(
    "auto_trace",
    { from: "private" },
    null,
    new TypeError("private"),
  );
  const out = await send({
    ...args,
    contextId: ctx.contextId,
    category: "tool_error",
    description: "private",
  });
  assert.equal(out.status, "created");
  assert.doesNotMatch(body, /private|Handle overloads/);
  assert.match(body, /type_error/);
});
test("writes limited to three per rolling hour", async () => {
  let now = 0;
  const send = reporter(
    contexts(),
    env,
    async (_, o) =>
      o.method === "GET" ? empty() : Response.json({ number: 1 }),
    () => now,
  );
  for (let i = 0; i < 4; i++)
    assert.equal(
      (await send({ ...args, title: "Issue " + i }, yes)).status,
      i === 3 ? "rate_limited" : "created",
    );
  now = 3600001;
  assert.equal((await send(args, yes)).status, "created");
});

test("equivalent tags and paraphrased missing traces share a fingerprint; branches contain only line numbers", async () => {
  const store = contexts();
  const send = reporter(store, { AOSP_FEEDBACK_MODE: "draft" });
  const make = (ref, title, to = "B.end") => {
    const { contextId } = store.record(
      "auto_trace",
      { from: "A.start", to, ref },
      {
        decisions: [
          { step: 1, site: "private#23", choices: [{ site: "private#45" }] },
        ],
      },
    );
    return send({ ...args, title, contextId, category: "missing_trace" });
  };
  const a = await make("14", "a");
  assert.equal(a.fingerprint, (await make("api-34", "b")).fingerprint);
  assert.notEqual(a.fingerprint, (await make("14", "a", "C.end")).fingerprint);
  assert.doesNotMatch(a.body, /private/);
  assert.match(a.body, /"line": 23/);
});
