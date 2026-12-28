import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  chromeCanaryVersion,
  compareVersions,
  incrementVersion,
  parseCanaryTag,
  parseStableTag,
  recommendedBump,
} from "../scripts/release-version.ts";
import { verifyRelease } from "../scripts/verify-release.ts";
import { releaseAssetName, validateReleaseMetadata } from "../scripts/build-release.ts";

const releaseVersionScript = fileURLToPath(
  new URL("../scripts/release-version.ts", import.meta.url),
);

function outputMap(output: string) {
  return Object.fromEntries(
    output
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("=")),
  );
}

test("parses stable and canary tags", () => {
  assert.deepEqual(parseStableTag("v1.2.3"), {
    tag: "v1.2.3",
    version: "1.2.3",
    major: 1,
    minor: 2,
    patch: 3,
  });
  assert.equal(parseCanaryTag("v2.0.0-canary.0").ordinal, 0);
  assert.throws(() => parseCanaryTag("v2.0.0-canary.00"));
  assert.equal(parseCanaryTag("v2.0.0-canary.14").stableTag, "v2.0.0");
  assert.equal(parseCanaryTag("v2.0.0-canary.65536").ordinal, 65_536);
  assert.throws(() => parseCanaryTag("v2.0.0-beta.1"), /Invalid canary tag/);
});

test("selects the highest conventional commit bump", () => {
  assert.equal(recommendedBump([{ subject: "docs: clarify installation" }]), "patch");
  assert.equal(
    recommendedBump([
      { subject: "fix: correct redirect" },
      { subject: "feat(tessera): add groups" },
    ]),
    "minor",
  );
  assert.equal(recommendedBump([{ subject: "feat!: replace stored model" }]), "major");
  assert.equal(
    recommendedBump([
      { subject: "fix: change output", body: "BREAKING CHANGE: output is now JSON" },
    ]),
    "major",
  );
});

test("increments and compares semantic versions", () => {
  const version = parseStableTag("v1.2.3");
  assert.deepEqual(incrementVersion(version, "patch"), { major: 1, minor: 2, patch: 4 });
  assert.deepEqual(incrementVersion(version, "minor"), { major: 1, minor: 3, patch: 0 });
  assert.deepEqual(incrementVersion(version, "major"), { major: 2, minor: 0, patch: 0 });
  assert.ok(compareVersions(parseStableTag("v2.0.0"), version) > 0);
});

test("maps canaries between the previous and next Chrome versions", () => {
  const previous = parseStableTag("v1.2.3");
  assert.equal(chromeCanaryVersion(previous, 9), "1.2.3.9");
  assert.throws(() => chromeCanaryVersion(previous, 65_536), /Chrome version components/);
});

test("validates release build metadata and asset names", () => {
  assert.doesNotThrow(() =>
    validateReleaseMetadata({
      tag: "v1.3.0-canary.9",
      browserVersion: "1.2.3.9",
      versionName: "1.3.0-canary.9",
    }),
  );
  assert.equal(
    releaseAssetName("reading-list-manager.zip", "v1.3.0"),
    "reading-list-manager-v1.3.0.zip",
  );
  assert.throws(
    () =>
      validateReleaseMetadata({
        tag: "v1.3.0",
        browserVersion: "1.3.0",
        versionName: "1.3.1",
      }),
    /does not match/,
  );
});

function releaseHistory(t: import("node:test").TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "canary-series-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
  const commit = (message: string) => git("commit", "--allow-empty", "-m", message);
  const tag = (name: string) => git("tag", name);
  const calculate = () =>
    outputMap(
      execFileSync(process.execPath, [releaseVersionScript, "canary"], {
        cwd: directory,
        encoding: "utf8",
      }),
    );
  git("init", "--initial-branch=main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.org");
  git("config", "commit.gpgSign", "false");
  git("config", "tag.gpgSign", "false");
  return { directory, git, commit, tag, calculate };
}

test("calculates and verifies a canary from git history", (t) => {
  const { git, commit, tag, calculate } = releaseHistory(t);
  commit("chore: establish baseline");
  tag("v1.2.3");
  commit("fix: correct redirect");
  commit("feat: add workspace groups");
  const canary = calculate();
  assert.equal(canary["existing"], "false");
  assert.equal(canary["tag"], "v1.3.0-canary.0");
  assert.equal(canary["browser_version"], "1.2.3.2");

  tag("v1.4.0-canary.3");
  assert.throws(calculate, /different canary/);
  git("tag", "-d", "v1.4.0-canary.3");
  git("switch", "-c", "unrelated", "HEAD^");
  commit("feat: unrelated");
  tag(canary["tag"]);
  git("switch", "main");
  assert.throws(calculate, /different commit/);
  git("tag", "-d", canary["tag"]);
  tag(canary["tag"]);
  assert.deepEqual(calculate(), { ...canary, existing: "true" });
  tag("v1.3.0");
  assert.deepEqual(calculate(), { ...canary, existing: "true" });
});

test("only accepts complete, published releases with matching type and digests", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "retry-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tag = "v1.2.3-canary.4";
  const assets = ["extension.zip", "SHA256SUMS"].map((name) => {
    writeFileSync(join(directory, name), "abc");
    return {
      name,
      state: "uploaded",
      digest: "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    };
  });
  const [first, second] = assets;
  assert.ok(first && second);
  const release = { tag_name: tag, draft: false, prerelease: true, assets };
  const verify = (changes: Partial<typeof release>) =>
    verifyRelease({ ...release, ...changes }, tag, directory);
  assert.doesNotThrow(() => verify({}));
  for (const changes of [
    { draft: true },
    { prerelease: false },
    { tag_name: "v1.2.3" },
    { assets: assets.slice(1) },
    { assets: [...assets, first] },
  ]) {
    assert.throws(() => verify(changes));
  }
  for (const changes of [
    { digest: "sha256:wrong" },
    { state: "open" },
    { name: "different.zip" },
  ]) {
    assert.throws(() => verify({ assets: [{ ...first, ...changes }, second] }), /extension.zip/);
  }
  writeFileSync(join(directory, "SHA256SUMS"), "changed");
  assert.throws(() => verify({}), /SHA256SUMS/);
});

test("canaries reset per version and follow independent stable releases", (t) => {
  const { directory, git, commit, tag, calculate } = releaseHistory(t);
  commit("chore: initial");
  tag("v1.3.0");
  commit("feat: new feature");
  tag("v1.4.0-canary.2");
  tag("copy-page-url@1.4.0");
  tag("unrelated@99.0.0");
  commit("build: tooling");
  tag("v1.4.0-canary.3");
  assert.equal(calculate()["tag"], "v1.4.0-canary.3");
  commit("fix: reset counter");
  const first = calculate();
  assert.equal(first["tag"], "v1.4.1-canary.0");
  assert.equal(first["browser_version"], "1.4.0.2");
  tag("v1.4.1-canary.0");
  assert.deepEqual(calculate(), { ...first, existing: "true" });
  tag("tessera@1.4.0");
  commit("fix: follow-up");
  const second = calculate();
  assert.equal(second["tag"], "v1.4.1-canary.1");
  assert.equal(second["browser_version"], "1.4.0.3");
  const script = fileURLToPath(new URL("../scripts/canary-notes.ts", import.meta.url));
  execFileSync(process.execPath, [script], {
    cwd: directory,
    env: {
      ...process.env,
      RELEASE_TAG: second["tag"],
      RELEASE_SHA: git("rev-parse", "HEAD"),
      PREVIOUS_STABLE_TAG: second["previous_stable_tag"],
      RELEASE_ASSET_DIRECTORY: directory,
    },
  });
  const notes = readFileSync(join(directory, "CHANGELOG.md"), "utf8");
  assert.match(notes, /Changes since v1\.4\.1-canary\.0/);
  assert.match(notes, /fix: follow-up/);
  assert.doesNotMatch(notes, /fix: reset counter/);
  tag("v1.4.1-canary.1");
  tag("tessera@1.4.1");
  assert.equal(calculate()["tag"], "v1.4.1-canary.1");
  commit("fix: next patch");
  assert.equal(calculate()["tag"], "v1.4.2-canary.0");
  tag("v1.4.2-canary.0");
  commit("feat: new interface");
  assert.equal(calculate()["tag"], "v1.5.0-canary.0");
  tag("v1.5.0-canary.0");
  commit("feat!: incompatible change");
  assert.equal(calculate()["tag"], "v2.0.0-canary.0");
});
