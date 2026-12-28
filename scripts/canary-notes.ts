import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCanaryTag } from "./release-version.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
export function notes(tag: string, sha: string, baseline: string) {
  parseCanaryTag(tag);
  // Follow main's history across version resets, including the last legacy tag.
  const prior = git(
    "describe",
    "--tags",
    "--first-parent",
    "--abbrev=0",
    "--always",
    "--match",
    "v[0-9]*.[0-9]*.[0-9]*-canary.[0-9]*",
    sha + "^",
  );
  const from = prior.startsWith("v") ? parseCanaryTag(prior).tag : baseline;
  const changes = git("log", "--no-merges", "--format=- %s (%H)", from + ".." + sha);
  return `# ${tag}\n\nChanges since ${from} in ${sha}\n\n${changes || "Merge only."}\n`;
}
if (import.meta.main) {
  const { RELEASE_TAG, RELEASE_SHA, PREVIOUS_STABLE_TAG, RELEASE_ASSET_DIRECTORY } = process.env;
  if (!RELEASE_TAG || !RELEASE_SHA || !PREVIOUS_STABLE_TAG || !RELEASE_ASSET_DIRECTORY) {
    throw Error("Missing canary metadata");
  }
  writeFileSync(
    join(RELEASE_ASSET_DIRECTORY, "CHANGELOG.md"),
    notes(RELEASE_TAG, RELEASE_SHA, PREVIOUS_STABLE_TAG),
  );
}
