import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { copyTabUrls } from "#built/copy.js";

test("uses a toolbar popup with only tab and clipboard write permissions", async () => {
  const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action.default_popup, "popup.html");
  assert.deepEqual(manifest.permissions, ["tabs", "clipboardWrite"]);
  assert.equal(manifest.host_permissions, undefined);
});

test("copies only the current window in tab order, including duplicate and internal URLs", async (t) => {
  const url = "https://example.org/?q=a%20b&c=1#section";
  const tabs = {
    async query(options: { currentWindow: true }) {
      assert.deepEqual(options, { currentWindow: true });
      return [
        { index: 2, url },
        { index: 0, url, pinned: true },
        { index: 1, url: "chrome://settings/" },
      ];
    },
  };
  const writeText = t.mock.fn(async (_text: string) => {});
  assert.deepEqual(await copyTabUrls(tabs, { writeText }), { copied: 3, skipped: 0 });
  assert.equal(writeText.mock.callCount(), 1);
  assert.deepEqual(writeText.mock.calls[0]?.arguments, [`${url}\nchrome://settings/\n${url}`]);
});

test("uses pending destinations and skips unavailable URLs without blank lines", async (t) => {
  const tabs = {
    query: async () => [
      { index: 0, url: "about:blank", pendingUrl: "https://example.org/" },
      { index: 1, url: "" },
      { index: 2 },
      { index: 3, pendingUrl: "https://example.net/" },
    ],
  };
  const writeText = t.mock.fn(async (_text: string) => {});
  assert.deepEqual(await copyTabUrls(tabs, { writeText }), { copied: 2, skipped: 2 });
  assert.deepEqual(writeText.mock.calls[0]?.arguments, [
    "https://example.org/\nhttps://example.net/",
  ]);
});

test("leaves the clipboard untouched when no URLs are available", async (t) => {
  const writeText = t.mock.fn(async (_text: string) => {});
  for (const tabs of [[], [{ index: 0 }]]) {
    assert.deepEqual(await copyTabUrls({ query: async () => tabs }, { writeText }), {
      copied: 0,
      skipped: tabs.length,
    });
  }
  assert.equal(writeText.mock.callCount(), 0);
});

test("reports clipboard failures to the popup", async () => {
  const tabs = { query: async () => [{ index: 0, url: "https://example.org/" }] };
  const clipboard = {
    writeText: async () => {
      throw new Error("Write denied");
    },
  };
  await assert.rejects(copyTabUrls(tabs, clipboard), /Write denied/);
});
