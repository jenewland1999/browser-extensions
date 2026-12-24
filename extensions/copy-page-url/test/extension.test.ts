import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pageUrl } from "#built/url.js";

test("assigns distinct shortcuts without overriding macOS underline", async () => {
  const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
  assert.deepEqual(manifest.permissions, ["activeTab", "clipboardWrite", "offscreen"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.commands["copy-url"].suggested_key, {
    default: "Alt+U",
    mac: "Command+Shift+U",
  });
  assert.deepEqual(manifest.commands["copy-full-url"].suggested_key, {
    default: "Alt+Shift+U",
    mac: "Command+Shift+Y",
  });
});

test("removes only the query and keeps the fragment byte for byte", () => {
  const input = "https://example.org/a%3Fb?x=1&x=2#path?key=1";
  assert.equal(pageUrl(input, false), "https://example.org/a%3Fb#path?key=1");
  assert.equal(pageUrl(input, true), input);
});
test("handles empty queries and fragment-only routing", () => {
  for (const [input, expected] of [
    ["https://example.org/?", "https://example.org/"],
    ["https://example.org/?id=1", "https://example.org/"],
    ["https://example.org/#/?x=y", "https://example.org/#/?x=y"],
    ["https://example.org/", "https://example.org/"],
  ] as const) {
    assert.equal(pageUrl(input, false), expected);
    assert.equal(pageUrl(input, true), input);
  }
});
