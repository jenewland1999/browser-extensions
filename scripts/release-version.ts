import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { eligible } from "./eligible.ts";

const versionPart = "(0|[1-9]\\d*)";
const stableTagPattern = new RegExp(`^v${versionPart}\\.${versionPart}\\.${versionPart}$`);
const canaryTagPattern = new RegExp(
  `^v${versionPart}\\.${versionPart}\\.${versionPart}-canary\\.${versionPart}$`,
);
const conventionalSubjectPattern = /^([a-z][a-z0-9-]*)(?:\([^\r\n()]+\))?(!)?:/;
const maximumChromeVersionPart = 65_535;

interface Version {
  major: number;
  minor: number;
  patch: number;
}
function parseNumericParts(match: RegExpExecArray, count: number) {
  const parts = match.slice(1, count + 1).map(Number);

  if (parts.some((part) => !Number.isSafeInteger(part))) {
    throw new Error("Version components must be safe integers.");
  }

  const [major, minor, patch, ordinal] = parts;
  if (
    major === undefined ||
    minor === undefined ||
    patch === undefined ||
    (count === 4 && ordinal === undefined)
  ) {
    throw Error("Missing version component");
  }
  return { major, minor, patch, ordinal: ordinal ?? 0 };
}

export function parseStableTag(tag: string) {
  const match = stableTagPattern.exec(tag);
  if (!match) {
    throw new Error(`Invalid stable tag: ${tag}`);
  }

  const { major, minor, patch } = parseNumericParts(match, 3);
  return { tag, version: `${major}.${minor}.${patch}`, major, minor, patch };
}

export function parseCanaryTag(tag: string) {
  const match = canaryTagPattern.exec(tag);
  if (!match) {
    throw new Error(`Invalid canary tag: ${tag}`);
  }

  const { major, minor, patch, ordinal } = parseNumericParts(match, 4);

  return {
    tag,
    version: `${major}.${minor}.${patch}`,
    versionName: `${major}.${minor}.${patch}-canary.${ordinal}`,
    stableTag: `v${major}.${minor}.${patch}`,
    major,
    minor,
    patch,
    ordinal,
  };
}

export function compareVersions(left: Version, right: Version) {
  for (const key of ["major", "minor", "patch"] as const) {
    if (left[key] !== right[key]) {
      return left[key] - right[key];
    }
  }
  return 0;
}

export function recommendedBump(commits: { subject: string; body?: string }[]) {
  let bump = "patch";

  for (const { subject, body = "" } of commits) {
    const match = conventionalSubjectPattern.exec(subject);
    const breaking = match?.[2] === "!" || /^BREAKING(?: |-)CHANGE:/m.test(body);

    if (breaking) {
      return "major";
    }
    if (match?.[1] === "feat") {
      bump = "minor";
    }
  }

  return bump;
}

export function incrementVersion(version: Version, bump: string) {
  if (bump === "major") {
    return { major: version.major + 1, minor: 0, patch: 0 };
  }
  if (bump === "minor") {
    return { major: version.major, minor: version.minor + 1, patch: 0 };
  }
  if (bump === "patch") {
    return { major: version.major, minor: version.minor, patch: version.patch + 1 };
  }
  throw new Error(`Unsupported version bump: ${bump}`);
}

export function chromeCanaryVersion(stableVersion: Version, ordinal: number) {
  const parts = [stableVersion.major, stableVersion.minor, stableVersion.patch, ordinal];
  if (parts.some((part) => part < 0 || part > maximumChromeVersionPart)) {
    throw new Error(`Chrome version components must be between 0 and ${maximumChromeVersionPart}.`);
  }
  if (parts.every((part) => part === 0)) {
    throw new Error("Chrome versions cannot be all zero.");
  }
  return parts.join(".");
}

function git(args: string[]) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function tagExists(tag: string) {
  const result = spawnSync("git", ["show-ref", "--verify", "--quiet", `refs/tags/${tag}`]);
  if (result.status === 0) {
    return true;
  }
  if (result.status === 1) {
    return false;
  }
  throw new Error(`Unable to inspect tag ${tag}.`);
}

function stableRelease(tag: string) {
  if (stableTagPattern.test(tag)) {
    return parseStableTag(tag);
  }
  const [slug, version, extra] = tag.split("@");
  if (
    !slug ||
    !eligible.includes(slug) ||
    extra !== undefined ||
    !stableTagPattern.test("v" + version)
  ) {
    return undefined;
  }
  return { ...parseStableTag("v" + version), tag };
}

// Only published canaries in this version series consume a number. Exclude the
// candidate itself so retrying a successful run derives exactly the same tag.
function nextOrdinal(sha: string, version: string) {
  const tags = git(["tag", "--merged", sha + "^", "--list", "v" + version + "-canary.*"]);
  const last = tags
    .split("\n")
    .filter((tag) => canaryTagPattern.test(tag))
    .map(parseCanaryTag)
    .reduce((max, tag) => Math.max(max, tag.ordinal), -1);
  if (last === Number.MAX_SAFE_INTEGER) {
    throw Error("Canary number exceeds the safe integer limit.");
  }
  return last + 1;
}

function commitsBetween(fromTag: string, toRef: string) {
  const output = git(["log", "--format=%s%x1f%b%x1e", `${fromTag}..${toRef}`]);
  if (!output) {
    return [];
  }

  return output
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [subject = "", body = ""] = record.split("\x1f");
      return { subject: subject.trim(), body: body.trim() };
    });
}

function existingTag(tag: string, sha: string) {
  if (!tagExists(tag)) {
    return false;
  }
  if (git(["rev-parse", `refs/tags/${tag}^{commit}`]) !== sha) {
    throw new Error(`${tag} already points to a different commit.`);
  }
  return true;
}

export function calculateCanary(ref: string) {
  const sha = git(["rev-parse", `${ref}^{commit}`]);
  const current = git(["tag", "--points-at", sha]).split("\n");
  const prior = current.filter((name) => canaryTagPattern.test(name));
  // Old immutable tags used the total commit count and only shared vX.Y.Z
  // baselines. Reproduce that calculation only when verifying such a tag.
  const existingOrdinal =
    prior.length === 1 && prior[0] ? parseCanaryTag(prior[0]).ordinal : undefined;
  const legacy =
    existingOrdinal !== undefined && existingOrdinal === Number(git(["rev-list", "--count", sha]));
  const releases = git(["tag", "--merged", sha])
    .split("\n")
    .filter((tag) => !current.includes(tag) && (!legacy || stableTagPattern.test(tag)))
    .map(stableRelease)
    .filter((release) => release !== undefined)
    .sort(compareVersions);
  // A second extension catching up to the same GA must not restart the
  // browser build number or lose features since the first release.
  const highest = releases.at(-1);
  const [previous] = releases
    .filter((release) => release.version === highest?.version)
    .map((release) => ({
      ...release,
      distance: Number(git(["rev-list", "--count", release.tag + ".." + sha])),
    }))
    .sort((a, b) => b.distance - a.distance);
  if (!previous) {
    throw new Error("No previous stable tag is reachable from the release commit.");
  }
  const commits = commitsBetween(previous.tag, sha);
  const browserOrdinal = previous.distance;
  if (browserOrdinal < 1) {
    throw new Error(`${ref} contains no commits after ${previous.tag}.`);
  }
  if (browserOrdinal > maximumChromeVersionPart) {
    throw new Error(`Canary build number exceeds Chrome's ${maximumChromeVersionPart} limit.`);
  }

  const bump = recommendedBump(commits);
  const next = incrementVersion(previous, bump);
  const version = `${next.major}.${next.minor}.${next.patch}`;
  const canaryNumber = legacy ? existingOrdinal : nextOrdinal(sha, version);
  const versionName = `${version}-canary.${canaryNumber}`;
  const tag = `v${versionName}`;
  if (prior.some((name) => name !== tag)) {
    throw new Error(`Commit already has a different canary: ${prior.join(", ")}`);
  }
  const existing = existingTag(tag, sha);
  if (!existing && current.some((name) => stableRelease(name))) {
    throw new Error("Cannot publish a new canary for a stable commit.");
  }
  return {
    tag,
    existing,
    version,
    version_name: versionName,
    browser_version: chromeCanaryVersion(previous, browserOrdinal),
    previous_stable_tag: previous.tag,
    previous_stable_version: previous.version,
    canary_number: String(canaryNumber),
    browser_ordinal: String(browserOrdinal),
    bump,
    sha,
  };
}

function parseArguments(arguments_: string[]) {
  const [command, ...rest] = arguments_;
  const options: Record<string, string> = {};

  for (let index = 0; index < rest.length; index += 2) {
    const name = rest[index];
    const value = rest[index + 1];
    if (!name?.startsWith("--") || value === undefined) {
      throw new Error(`Invalid argument list: ${rest.join(" ")}`);
    }
    options[name.slice(2).replaceAll("-", "_")] = value;
  }

  return { command, options };
}

function printOutputs(outputs: Record<string, string | boolean>) {
  for (const [name, value] of Object.entries(outputs)) {
    console.log(`${name}=${value}`);
  }
}

function main() {
  const { command, options } = parseArguments(process.argv.slice(2));

  if (command === "canary") {
    const outputs = calculateCanary(options["ref"] ?? "HEAD");
    printOutputs(outputs);
    return;
  }

  throw new Error("Usage: release-version.ts canary [--ref <ref>]");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
