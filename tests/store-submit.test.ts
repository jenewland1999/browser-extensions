import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { submit } from "../scripts/store-submit.ts";
const bytes = Buffer.from("test");
const env = {
  ITEM_ID: "a".repeat(32),
  SLUG: "tessera",
  ITEM_SLUG: "tessera",
  UNLISTED: "true",
  DELIVERY: "staged-review",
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
  const calls: { url: string; body: unknown }[] = [];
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
      calls.push({ url, body: init?.body });
      return replies.shift();
    },
    async () => {},
  );
  assert.equal(replies.length, 0);
  assert.ok(calls[2]);
  assert.ok(typeof calls[5]?.body === "string");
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
    { ITEM_ID: "bad" },
    { ITEM_SLUG: "other" },
    { UNLISTED: "false" },
    { DELIVERY: "github-only" },
    { SLUG: "servicenow-advanced-service-view", ITEM_SLUG: "servicenow-advanced-service-view" },
    { SLUG: "unknown-package", ITEM_SLUG: "unknown-package" },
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
          if (url.endsWith(":publish")) {
            published = true;
          }
          return responses.shift();
        },
        async () => {},
      ),
    );
    assert.equal(published, false);
  }
});

test("explicit publish-after-review still requests Google review", async () => {
  const replies = [
    { access_token: "token" },
    live,
    { uploadState: "SUCCEEDED", crxVersion: env.VERSION },
    live,
    { state: "PENDING_REVIEW" },
    pending,
  ];
  const calls: { url: string; body: unknown }[] = [];
  await submit({ ...env, DELIVERY: "publish-after-review" }, bytes, async (url, init) => {
    calls.push({ url, body: init?.body });
    return replies.shift();
  });
  assert.ok(typeof calls[4]?.body === "string");
  assert.deepEqual(JSON.parse(calls[4].body), {
    publishType: "DEFAULT_PUBLISH",
    skipReview: false,
  });
});
test("an already published version cannot be uploaded again", async () => {
  const responses = [{ access_token: "token" }, live];
  await assert.rejects(
    submit({ ...env, VERSION: "1.3.0" }, bytes, async () => responses.shift()),
    /newer version/,
  );
});
