import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCanaryTag } from "./release-version.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
export function notes(tag: string, sha: string, baseline: string) {
  parseCanaryTag(tag);
  const prior =
    git("tag", "--merged", sha + "^", "--list", "v*-canary.*", "--sort=-version:refname")
      .split("\n")
      .filter((t) => /^v\d+\.\d+\.\d+-canary\.\d+$/.test(t))
      .sort((a, b) => parseCanaryTag(b).ordinal - parseCanaryTag(a).ordinal)[0] ?? baseline;
  const changes = git("log", "--no-merges", "--format=- %s (%H)", prior + ".." + sha);
  return `# ${tag}\n\nChanges since ${prior} in ${sha}\n\n${changes || "Merge only."}\n`;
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
