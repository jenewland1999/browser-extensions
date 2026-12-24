import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";
import { archives } from "./archive-spec.ts";
import { parseStableTag, parseCanaryTag, compareVersions } from "./release-version.ts";

import { eligible, storeEligible } from "./eligible.ts";
export { eligible };
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
export function storeItems<T extends { slug: string }>(items: readonly T[]) {
  return items.filter(({ slug }) => storeEligible.includes(slug));
}

export function selection(mode: unknown) {
  if (mode === "changed" || mode === "all") {
    return eligible;
  }
  if (typeof mode === "string" && eligible.includes(mode)) {
    return [mode];
  }
  throw Error("Unknown release scope");
}

export function candidateTag(tags: string[]) {
  const candidates = tags.filter((tag) => /^v.+-canary\./.test(tag));
  const [tag] = candidates;
  if (!tag || candidates.length !== 1) {
    throw Error("Expected one canary on this commit. Check the canary run before retrying.");
  }
  parseCanaryTag(tag);
  return tag;
}

export function changelog(markdown: string) {
  const sections = markdown.split(/^## /m).slice(1);
  if (!sections.length) {
    throw Error("Missing release heading");
  }
  const versions = sections.map((section) => {
    const [name, ...lines] = section.split("\n");
    const parsed = parseStableTag("v" + name);
    if (
      !parsed.major ||
      [parsed.major, parsed.minor, parsed.patch].some((n) => n > 65535) ||
      !lines.join("").trim()
    ) {
      throw Error("Invalid version or empty notes");
    }
    return parsed;
  });
  const newest = versions[0];
  if (
    !newest ||
    versions.some((v, i) => {
      const prior = versions[i - 1];
      return prior && compareVersions(v, prior) >= 0;
    })
  ) {
    throw Error("Expected descending release history");
  }
  return newest.version;
}

function readManifest(files: Record<string, Uint8Array>): Record<string, unknown> {
  const bytes = files["manifest.json"];
  if (!bytes) {
    throw Error("Missing manifest");
  }
  const manifest: unknown = JSON.parse(strFromU8(bytes));
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw Error("Invalid manifest");
  }
  return manifest as Record<string, unknown>;
}
export function packageZip(input: Uint8Array, slug: string, version: string, previous = false) {
  const files = unzipSync(input);
  const spec = archives.find((item) => item.extension === slug);
  if (
    !spec ||
    (!previous &&
      JSON.stringify(Object.keys(files).sort()) !== JSON.stringify([...spec.files].sort()))
  ) {
    throw Error("Candidate files differ from reviewed allowlist for " + slug);
  }
  const manifest = readManifest(files);
  if (manifest["manifest_version"] !== 3 || manifest["key"] || manifest["update_url"]) {
    throw Error("Invalid store manifest");
  }
  delete manifest["version_name"];
  manifest["version"] = version;
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2) + "\n");
  return zipSync(
    Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    { level: 9, mtime: new Date(1980, 0, 1) },
  );
}

type PriorRelease = { tag?: string; sha: string; bytes: Uint8Array; version: string };
interface PlanInput {
  slug: string;
  sha: string;
  markdown: string;
  bytes: Uint8Array;
  previous?: PriorRelease | undefined;
  mode: string;
}
export function planItem({ slug, sha, markdown, bytes, previous, mode }: PlanInput) {
  const version = changelog(markdown);
  const tag = slug + "@" + version;
  const zip = packageZip(bytes, slug, version);
  const hash = digest(zip);
  if (previous) {
    const same = digest(packageZip(previous.bytes, slug, version, true)) === hash;
    if (previous.sha === sha) {
      if (previous.tag !== tag || digest(previous.bytes) !== hash) {
        throw Error("Conflicting release for " + slug);
      }
    } else {
      if (same && mode === "changed") {
        return;
      }
      if (
        compareVersions(parseStableTag("v" + version), parseStableTag("v" + previous.version)) <= 0
      ) {
        throw Error("Increase the changelog version for " + slug);
      }
    }
  }
  return { slug, tag, sha, version, file: slug + "-" + version + ".zip", hash, zip };
}

interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  immutable: boolean;
  assets: { name: string; state: string; digest: string }[];
}
function release(tag: string, prerelease: boolean): Release {
  const data = JSON.parse(
    execFileSync("gh", ["api", "repos/{owner}/{repo}/releases/tags/" + tag], { encoding: "utf8" }),
  );
  if (
    data.tag_name !== tag ||
    !Array.isArray(data.assets) ||
    data.draft !== false ||
    data.prerelease !== prerelease ||
    data.immutable !== true
  ) {
    throw Error("Expected immutable published release " + tag);
  }
  return data;
}
function download(data: Release, file: string) {
  const asset = data.assets.find((a) => a.name === file);
  if (!asset || asset.state !== "uploaded") {
    throw Error("Missing " + file);
  }
  const bytes = execFileSync(
    "gh",
    ["release", "download", data.tag_name, "--pattern", file, "--output", "-"],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  if ("sha256:" + digest(bytes) !== asset.digest) {
    throw Error("Digest mismatch for " + file);
  }
  return bytes;
}

export function writeItem(item: NonNullable<ReturnType<typeof planItem>>, markdown: string) {
  const { slug, file, zip, hash, ...metadata } = item;
  const dir = "release-assets/" + slug;
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + "/" + file, zip);
  writeFileSync(dir + "/CHANGELOG.md", markdown);
  const sums = hash + "  " + file + "\n" + digest(markdown) + "  CHANGELOG.md\n";
  writeFileSync(dir + "/SHA256SUMS", sums);
  return { ...metadata, slug, file, hash, sums: digest(sums) };
}

export function promote({
  GITHUB_SHA,
  RELEASE_INPUTS,
  GITHUB_OUTPUT,
  GITHUB_STEP_SUMMARY,
}: NodeJS.ProcessEnv) {
  if (!GITHUB_SHA || !RELEASE_INPUTS || !GITHUB_OUTPUT || !GITHUB_STEP_SUMMARY) {
    throw Error("Missing workflow context");
  }
  const inputs: Record<string, unknown> = JSON.parse(RELEASE_INPUTS);
  const mode = inputs["selection"];
  if (typeof mode !== "string") {
    throw Error("Missing release selection");
  }
  const slugs = selection(mode);
  if (inputs["delivery"] !== "github-only" && !slugs.some((slug) => storeEligible.includes(slug))) {
    throw Error("This extension is GitHub-only. Select github-only for delivery.");
  }
  const CANARY = candidateTag(git("tag", "--points-at", "HEAD").split("\n"));
  const candidate = parseCanaryTag(CANARY);
  const sha = git("rev-parse", "refs/tags/" + CANARY + "^{commit}");
  if (sha !== GITHUB_SHA) {
    throw Error("Canary does not match workflow commit");
  }
  git("merge-base", "--is-ancestor", sha, "origin/main");
  if (Number(git("rev-list", "--count", sha)) !== candidate.ordinal) {
    throw Error("Unexpected canary ordinal");
  }
  const source = release(CANARY, true);
  const matrix = [];
  const summary = [
    "## " + CANARY + " · " + sha,
    "",
    "| Extension | Release | Delivery | ZIP SHA-256 |",
    "| --- | --- | --- | --- |",
  ];
  for (const slug of slugs) {
    const markdown = git("show", sha + ":extensions/" + slug + "/CHANGELOG.md") + "\n";
    const bytes = download(source, slug + "-" + CANARY + ".zip");
    const manifest = readManifest(unzipSync(bytes));
    if (manifest["version_name"] !== candidate.versionName) {
      throw Error("Incorrect canary version");
    }
    const tag = git("tag", "--list", slug + "@*", "--sort=-version:refname").split("\n")[0];
    let previous;
    if (tag) {
      const version = parseStableTag("v" + tag.split("@")[1]).version;
      const prior = git("rev-parse", "refs/tags/" + tag + "^{commit}");
      git("merge-base", "--is-ancestor", prior, sha);
      previous = {
        tag,
        sha: prior,
        version,
        bytes: download(release(tag, false), slug + "-" + version + ".zip"),
      };
    }
    const item = planItem({ slug, sha, markdown, bytes, previous, mode });
    if (item) {
      matrix.push(writeItem(item, markdown));
    }
    const delivery = storeEligible.includes(slug) ? inputs["delivery"] : "github-only";
    summary.push(
      `| ${slug} | ${item?.tag ?? "Unchanged"} | ${item ? delivery : ""} | ${item?.hash ?? ""} |`,
    );
  }
  appendFileSync(GITHUB_OUTPUT, "store_items=" + JSON.stringify(storeItems(matrix)) + "\n");
  appendFileSync(GITHUB_OUTPUT, "items=" + JSON.stringify(matrix) + "\n");
  appendFileSync(GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
}
if (import.meta.main) {
  if (process.argv[2] === "preview") {
    for (const slug of storeEligible) {
      const markdown = readFileSync("extensions/" + slug + "/CHANGELOG.md", "utf8");
      const bytes = readFileSync("extensions/" + slug + "/dist/" + slug + ".zip");
      const item = planItem({ slug, sha: "preview", markdown, bytes, mode: "all" });
      if (!item) {
        throw Error("Missing preview");
      }
      writeItem(item, markdown);
    }
  } else {
    promote(process.env);
  }
}
