import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { verifyRelease } from "./verify-release.ts";

const { GH_REPO, TAG, SHA, FILE, SUMS, GA_ENABLED, SLUG } = process.env;
if (GA_ENABLED !== "true") {
  throw Error("Enable only after protecting github-ga");
}
if (!GH_REPO || !TAG || !SHA || !FILE || !SUMS || !SLUG) {
  throw Error("Missing release inputs");
}
const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8" }).trim();
if (createHash("sha256").update(readFileSync("candidate/SHA256SUMS")).digest("hex") !== SUMS) {
  throw Error("Changed checksums");
}
execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: "candidate" });
const refs: { ref: string; object: { sha: string } }[] = JSON.parse(
  gh("api", "repos/" + GH_REPO + "/git/matching-refs/tags/" + SLUG + "@", "--paginate", "--slurp"),
).flat();
const ref = refs.find((r) => r.ref === "refs/tags/" + TAG);
if (refs.some((r) => r.ref.slice(10).localeCompare(TAG, "en", { numeric: true }) > 0)) {
  throw Error("A newer release exists. Replan before publishing.");
}
if (ref && ref.object.sha !== SHA) {
  throw Error("Tag already points elsewhere");
}
if (!ref) {
  const notes = readFileSync("candidate/CHANGELOG.md", "utf8").split(/^## /m)[1];
  if (!notes?.trim()) {
    throw Error("Missing release notes");
  }
  writeFileSync("notes.md", notes);
  gh(
    "release",
    "create",
    TAG,
    "candidate/" + FILE,
    "candidate/SHA256SUMS",
    "candidate/CHANGELOG.md",
    "--title",
    TAG,
    "--target",
    SHA,
    "--notes-file",
    "notes.md",
    "--latest=false",
  );
}
const live = JSON.parse(gh("api", "repos/" + GH_REPO + "/releases/tags/" + TAG));
if (!live.immutable) {
  throw Error("Check release immutability");
}
verifyRelease(live, TAG, "candidate");
