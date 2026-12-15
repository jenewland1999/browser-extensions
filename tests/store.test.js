import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { unzipSync } from "fflate";
import { buildCandidate, candidates, versionNumber } from "../scripts/store-release.js";
import { submit } from "../scripts/store-submit.js";
import { archives } from "../scripts/archive-spec.js";

for (const extension of candidates) {
  test(`reproducible store package for ${extension}`, () => {
    const { bytes, version } = buildCandidate(extension);
    assert.deepEqual(bytes, buildCandidate(extension).bytes);
    const entries = unzipSync(bytes);
    const { files } = archives.find((item) => item.extension === extension);
    assert.deepEqual(Object.keys(entries), files);
    for (const file of files) {
      const source = readFileSync(`extensions/${extension}/dist/${file}`);
      if (file === "manifest.json")
        assert.deepEqual(JSON.parse(new TextDecoder().decode(entries[file])), {
          ...JSON.parse(source),
          version,
        });
      else assert.deepEqual(Buffer.from(entries[file]), source);
    }
  });
}
test("restrict store packages and Chrome versions", () => {
  assert.throws(() => buildCandidate("servicenow-advanced-service-view"));
  assert.throws(() => buildCandidate("../other"));
  for (const bad of ["1.2", "1.0.04", "1.0.0.0", "1.0.0-beta", "65536.0.0"])
    assert.throws(() => versionNumber(bad));
  assert.ok(versionNumber("2.0.0") > versionNumber("1.65535.65535"));
});
const bytes = Buffer.from("test");
const env = {
  ITEM_ID: "a".repeat(32),
  EXPECTED_ID: "a".repeat(32),
  PUBLISHER_ID: "publisher",
  CLIENT_ID: "client",
  CLIENT_SECRET: "secret",
  REFRESH_TOKEN: "refresh",
  VERSION: "1.4.0",
  DIGEST: createHash("sha256").update(bytes).digest("hex"),
};
const live = {
  publishedItemRevisionStatus: {
    state: "PUBLISHED",
    distributionChannels: [{ crxVersion: "1.3.0" }],
  },
};
const pending = {
  submittedItemRevisionStatus: {
    state: "PENDING_REVIEW",
    distributionChannels: [{ crxVersion: "1.4.0" }],
  },
};
test("only request staged review after async upload succeeds", async () => {
  const calls = [];
  const replies = [
    { access_token: "token" },
    live,
    { uploadState: "IN_PROGRESS" },
    { lastAsyncUploadState: "SUCCEEDED" },
    live,
    { state: "PENDING_REVIEW" },
    pending,
  ];
  await submit(
    env,
    bytes,
    async (url, init) => {
      calls.push({ url, ...init });
      return replies.shift();
    },
    async () => {},
  );
  assert.equal(replies.length, 0);
  assert.equal(
    calls[2].url,
    `https://chromewebstore.googleapis.com/upload/v2/publishers/publisher/items/${env.ITEM_ID}:upload`,
  );
  assert.equal(calls[2].body, bytes);
  assert.equal(
    calls[5].url,
    `https://chromewebstore.googleapis.com/v2/publishers/publisher/items/${env.ITEM_ID}:publish`,
  );
  assert.deepEqual(JSON.parse(calls[5].body), { publishType: "STAGED_PUBLISH", skipReview: false });
});
test("fail closed on identity, digest, upload, revision and status errors", async () => {
  for (const overrides of [
    { EXPECTED_ID: "b".repeat(32) },
    { DIGEST: "bad" },
    { REFRESH_TOKEN: "" },
  ]) {
    let called = false;
    await assert.rejects(
      submit({ ...env, ...overrides }, bytes, async () => {
        called = true;
      }),
    );
    assert.equal(called, false);
  }
  for (const replies of [
    [{}],
    [{ ...live, ...pending }],
    [live, { uploadState: "FAILED" }],
    [live, { uploadState: "IN_PROGRESS" }, { lastAsyncUploadState: "STALE" }],
    [live, { uploadState: "SUCCEEDED", crxVersion: "1.2.3" }],
    [live, { uploadState: "SUCCEEDED", crxVersion: env.VERSION }, { ...live, ...pending }],
  ]) {
    const responses = [{ access_token: "token" }, ...replies];
    let published = false;
    await assert.rejects(
      submit(
        env,
        bytes,
        async (url) => {
          if (url.endsWith(":publish")) published = true;
          return responses.shift();
        },
        async () => {},
      ),
    );
    assert.equal(published, false);
  }
});
