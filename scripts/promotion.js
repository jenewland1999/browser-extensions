import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";
import { archives } from "./archive-spec.js";
import { parseStableTag, parseCanaryTag, compareVersions } from "./release-version.js";

export const eligible = [
  "copy-tab-urls",
  "copy-page-url",
  "npmjs-to-npmx",
  "page-screenshot",
  "reading-list-manager",
  "export-saved-groups",
  "tessera",
];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function selection(mode, input = "") {
  if (!["changed", "selected", "all"].includes(mode)) {
    throw Error("Unknown release mode");
  }
  if (mode !== "selected") {
    if (input.trim()) {
      throw Error("Use selected mode to specify extensions");
    }
    return eligible;
  }
  const slugs = input.split(",").map((s) => s.trim());
  if (slugs.some((s) => !eligible.includes(s)) || new Set(slugs).size !== slugs.length) {
    throw Error("Invalid or duplicate extension");
  }
  return slugs;
}

export function changelog(markdown) {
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
  if (versions.some((v, i) => i && compareVersions(v, versions[i - 1]) >= 0)) {
    throw Error("Expected descending release history");
  }
  return versions[0].version;
}

export function packageZip(input, slug, version, previous = false) {
  const files = unzipSync(input);
  const spec = archives.find((item) => item.extension === slug);
  if (
    !spec ||
    (!previous &&
      JSON.stringify(Object.keys(files).sort()) !== JSON.stringify([...spec.files].sort()))
  ) {
    throw Error("Candidate files differ from reviewed allowlist for " + slug);
  }
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  if (manifest.manifest_version !== 3 || manifest.key || manifest.update_url) {
    throw Error("Invalid store manifest");
  }
  delete manifest.version_name;
  manifest.version = version;
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2) + "\n");
  return zipSync(
    Object.fromEntries(
      Object.keys(files)
        .sort()
        .map((f) => [f, files[f]]),
    ),
    { level: 9, mtime: new Date(1980, 0, 1) },
  );
}

export function planItem({ slug, sha, markdown, bytes, previous, mode }) {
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

function release(tag, prerelease) {
  const data = JSON.parse(
    execFileSync("gh", ["api", "repos/{owner}/{repo}/releases/tags/" + tag], { encoding: "utf8" }),
  );
  if (
    data.tag_name !== tag ||
    data.draft !== false ||
    data.prerelease !== prerelease ||
    !data.immutable
  ) {
    throw Error("Expected immutable published release " + tag);
  }
  return data;
}
function download(data, file) {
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

export function writeItem(item, markdown) {
  const { slug, file, zip, hash, ...metadata } = item;
  const dir = "release-assets/" + slug;
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + "/" + file, zip);
  writeFileSync(dir + "/CHANGELOG.md", markdown);
  const sums = hash + "  " + file + "\n" + digest(markdown) + "  CHANGELOG.md\n";
  writeFileSync(dir + "/SHA256SUMS", sums);
  return { ...metadata, slug, file, hash, sums: digest(sums) };
}

export function promote({ CANARY, MODE, SLUGS, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY }) {
  const candidate = parseCanaryTag(CANARY);
  const sha = git("rev-parse", "refs/tags/" + CANARY + "^{commit}");
  git("merge-base", "--is-ancestor", sha, "origin/main");
  if (Number(git("rev-list", "--count", sha)) !== candidate.ordinal) {
    throw Error("Unexpected canary ordinal");
  }
  const source = release(CANARY, true);
  const matrix = [];
  const summary = [
    "## " + CANARY + " · " + sha,
    "",
    "| Extension | Release | ZIP SHA-256 |",
    "| --- | --- | --- |",
  ];
  for (const slug of selection(MODE, SLUGS)) {
    const markdown = git("show", sha + ":extensions/" + slug + "/CHANGELOG.md") + "\n";
    const bytes = download(source, slug + "-" + CANARY + ".zip");
    const manifest = JSON.parse(strFromU8(unzipSync(bytes)["manifest.json"]));
    if (manifest.version_name !== candidate.versionName) {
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
    const item = planItem({ slug, sha, markdown, bytes, previous, mode: MODE });
    if (item) {
      matrix.push(writeItem(item, markdown));
    }
    summary.push(`| ${slug} | ${item?.tag ?? "Unchanged"} | ${item?.hash ?? ""} |`);
  }
  appendFileSync(GITHUB_OUTPUT, "items=" + JSON.stringify(matrix) + "\n");
  appendFileSync(GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
}
if (import.meta.main) {
  if (process.argv[2] === "preview") {
    for (const slug of eligible) {
      const markdown = readFileSync("extensions/" + slug + "/CHANGELOG.md", "utf8");
      const bytes = readFileSync("extensions/" + slug + "/dist/" + slug + ".zip");
      writeItem(planItem({ slug, sha: "preview", markdown, bytes }), markdown);
    }
  } else {
    promote(process.env);
  }
}
