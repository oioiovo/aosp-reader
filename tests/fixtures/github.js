// Preloaded only in the test subprocess. No network escape hatch.
import assert from "node:assert/strict";
let posts = 0;
globalThis.fetch = async (url, opts) => {
  assert.equal(opts.headers.Authorization, "Bearer fixture-only");
  assert.equal(opts.redirect, "error");
  if (opts.method === "GET") {
    assert.equal(new URL(url).pathname, "/search/issues");
    return Response.json({
      items: [],
      total_count: 0,
      incomplete_results: false,
    });
  }
  assert.equal(opts.method, "POST");
  assert.equal(url, "https://api.github.com/repos/oioiovo/aosp-reader/issues");
  assert.match(opts.body, /aosp_lookup/);
  assert.doesNotMatch(opts.body, /fixture-only|secretQuery|privateHost/);
  assert.equal(++posts, 1);
  return Response.json({ number: 123 }, { status: 201 });
};
