import { test } from "node:test";
import assert from "node:assert/strict";
import {
  safe,
  url,
  revision,
  locate,
  resolve,
  file,
  manifest,
} from "../../src/source/gitiles.js";
import { literal, search } from "../../src/source/search.js";
import { lookup } from "../../src/source/indexer.js";
test("path validation and encoding", () => {
  for (const p of ["..", "a/./b", "a/../b", "/foo", "a//b", "a\\b", "a\n"])
    assert.throws(() => safe(p));
  assert.equal(
    url({ repo: "platform/a", ref: "abc", path: "x?#%" }),
    "https://android.googlesource.com/platform/a/+/abc/x%3F%23%25",
  );
  assert.equal(revision("api-34"), revision("14"));
  assert.equal(revision("12.1"), "refs/tags/android-12.1.0_r1");
  assert.throws(() => revision("api999"));
});
test("literal pagination and exclusion of source comments from AST", () => {
  assert.equal(literal("aa\nbb\naa", "aa", 1, 1).next, 3);
  assert.equal(literal("aa\nbb\naa", "aa", 3).matches[0][0], 3);
});
test("mocked manifest, traversal, continuation, indexing and errors", async (t) => {
  const ref = "14";
  const xml =
    '<manifest><default revision="refs/tags/android-14.0.0_r1"/><project name="platform/base" path="f"/><include name="extra.xml"/></manifest>';
  const extra =
    '<manifest><project name="platform/nested" path="f/n"/></manifest>';
  const source = "class Foo { /* bar(); */ void run(){ bar(); } }";
  const mock = (text) => new Response(Buffer.from(text).toString("base64"));
  t.mock.method(globalThis, "fetch", async (u, opt) => {
    assert.equal(opt.redirect, "error");
    if (u.endsWith("default.xml?format=TEXT")) return mock(xml);
    if (u.endsWith("extra.xml?format=TEXT")) return mock(extra);
    if (u.endsWith("/Foo.java?format=TEXT")) return mock(source);
    if (u.endsWith("/?format=JSON"))
      return new Response(
        ")]}'\n" +
          JSON.stringify({
            entries: [
              { type: "blob", name: "Foo.java" },
              { type: "blob", name: "missing.java" },
            ],
          }),
      );
    if (u.includes("binary")) return mock("\0");
    return new Response("", { status: 404 });
  });
  assert.equal((await manifest(revision(ref))).projects.length, 2);
  assert.equal((await locate({ ref, path: "f/n/x" })).repo, "platform/nested");
  assert.equal(
    (await resolve({ ref, className: "Foo", roots: ["f/n"] })).verified,
    true,
  );
  const r = await search({
    mode: "index",
    ref,
    roots: ["f/n"],
    extensions: ["java"],
    budget: 1,
  });
  assert(r.cursor);
  const second = await search({ cursor: r.cursor });
  const third = await search({ cursor: second.cursor });
  assert.equal(third.failed, 1);
  assert.equal(third.scannedFiles, 1);
  assert(third.exhausted);
  await assert.rejects(search({ cursor: r.cursor }));
  const out = lookup({ ref, mode: "incoming", query: "bar", offset: 0 });
  assert.equal(out.total, 1);
  assert.equal(out.hits[0].owner, "run");
  assert.equal(lookup({ ref: "13", mode: "files", offset: 0 }).files, 0);
  await assert.rejects(file({ ref, repo: "x", path: "binary" }), /Binary/);
});
