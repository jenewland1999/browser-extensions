import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { zipSync, strToU8 } from "fflate";

import {
  changesSince,
  chromeProfiles,
  expectedDigest,
  extractZip,
  latestReleases,
  unpackedExtensionId,
} from "../scripts/local-extensions.ts";

const release = (tag: string, extra: { draft?: boolean; prerelease?: boolean } = {}) => ({
  tag_name: tag,
  html_url: "https://github.com/example/releases/tag/" + tag,
  draft: extra.draft ?? false,
  prerelease: extra.prerelease ?? false,
  assets: [{ name: "SHA256SUMS", browser_download_url: "https://example.test/sums" }],
});

test("picks the newest stable release per extension and ignores canaries, drafts and unknown slugs", () => {
  const releases = latestReleases(
    [
      release("v1.4.1-canary.4", { prerelease: true }),
      release("tessera@1.4.1"),
      release("tessera@1.10.0", { draft: true }),
      release("page-screenshot@1.4.0"),
      release("page-screenshot@1.5.0"),
      release("export-saved-groups@1.4.0"),
    ],
    ["page-screenshot", "tessera"],
  );
  assert.deepEqual(
    releases.map((item) => item.tag),
    ["page-screenshot@1.5.0", "tessera@1.4.1"],
  );
  assert.equal(releases[0]?.assets["SHA256SUMS"], "https://example.test/sums");
});

test("returns changelog sections newer than the installed version", () => {
  const changelog =
    "# Changelog\n\n## 1.5.0\n\n- New.\n\n## 1.4.1\n\n- Fix.\n\n## 1.4.0\n\n- Old.\n";
  assert.equal(changesSince(changelog, "1.4.0"), "## 1.5.0\n\n- New.\n\n## 1.4.1\n\n- Fix.");
  assert.equal(changesSince(changelog, "1.5.0"), "");
  assert.equal(changesSince(changelog), "## 1.5.0\n\n- New.");
});

test("derives the unpacked extension ID from the folder path", () => {
  const id = unpackedExtensionId("/Users/example/browser-extensions/tessera");
  assert.match(id, /^[a-p]{32}$/);
  assert.equal(id, unpackedExtensionId("/Users/example/browser-extensions/tessera"));
  assert.notEqual(id, unpackedExtensionId("/Users/example/browser-extensions/tessera-2"));
});

test("reads the expected digest for one file from SHA256SUMS", () => {
  const sums = `${"a".repeat(64)}  tessera-1.4.1.zip\n${"b".repeat(64)}  CHANGELOG.md\n`;
  assert.equal(expectedDigest(sums, "tessera-1.4.1.zip"), "a".repeat(64));
  assert.equal(expectedDigest(sums, "other.zip"), undefined);
});

test("extracts archives and rejects entries outside the target folder", () => {
  const target = mkdtempSync(join(tmpdir(), "local-extensions-"));
  try {
    extractZip(zipSync({ "manifest.json": strToU8("{}"), "icons/a.png": strToU8("x") }), target);
    assert.equal(readFileSync(join(target, "icons/a.png"), "utf8"), "x");
    assert.throws(
      () => extractZip(zipSync({ "../evil.txt": strToU8("x") }), target),
      /Unsafe path/,
    );
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("lists Chrome profiles with their managing domain", () => {
  assert.deepEqual(
    chromeProfiles({
      profile: {
        info_cache: {
          Default: { name: "Work", hosted_domain: "example.com" },
          "Profile 1": { name: "Personal", hosted_domain: "NO_HOSTED_DOMAIN" },
        },
      },
    }),
    [
      { folder: "Default", name: "Work", managedBy: "example.com" },
      { folder: "Profile 1", name: "Personal" },
    ],
  );
  assert.deepEqual(chromeProfiles(undefined), []);
});
