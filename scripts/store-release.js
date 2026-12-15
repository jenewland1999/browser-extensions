import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";
import { archives } from "./archive-spec.js";

export const candidates = [
  "copy-tab-urls",
  "npmjs-to-npmx",
  "page-screenshot",
  "page-url-copier",
  "reading-list-exporter",
  "saved-group-exporter",
  "tessera",
];

export function versionNumber(version) {
  if (!/^[1-9]\d{0,4}(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(version))
    throw new Error("Expected major.minor.patch");
  return version.split(".").reduce((n, part) => {
    if (Number(part) > 65535) throw new Error("Chrome version component too large");
    return n * 65536 + Number(part);
  }, 0);
}

export function buildCandidate(extension) {
  if (!candidates.includes(extension)) throw new Error("Not eligible for unlisted release");
  const { archive, files } = archives.find((item) => item.extension === extension);
  const [current, ...history] = readFileSync(`store/${extension}/CHANGELOG.md`, "utf8")
    .trim()
    .split(/^## /m)
    .slice(1);
  const [version, ...lines] = current.split("\n");
  const notes = lines.join("\n").trim();
  let previous = versionNumber(version);
  for (const entry of history) {
    const older = versionNumber(entry.split("\n")[0]);
    if (older >= previous) throw new Error("Changelog must be newest first");
    previous = older;
  }
  if (!notes) throw new Error("Missing release notes");
  const entries = unzipSync(readFileSync(`extensions/${extension}/dist/${archive}`));
  if (JSON.stringify(Object.keys(entries)) !== JSON.stringify(files))
    throw new Error("Unexpected package contents");
  const manifest = JSON.parse(new TextDecoder().decode(entries["manifest.json"]));
  if (
    manifest.manifest_version !== 3 ||
    manifest.update_url ||
    manifest.key ||
    manifest.version_name
  )
    throw new Error("Unexpected store manifest");
  manifest.version = version;
  entries["manifest.json"] = new TextEncoder().encode(JSON.stringify(manifest, null, 2) + "\n");
  const bytes = zipSync(entries, { level: 9, mtime: new Date(1980, 0, 1) });
  const digest = createHash("sha256").update(bytes).digest("hex");
  return {
    version,
    tag: `store/${extension}/v${version}`,
    file: `${extension}-${version}.zip`,
    notes,
    bytes,
    digest,
  };
}

if (import.meta.main) {
  const extension = process.argv[2];
  const { tag, file, version, notes, bytes, digest } = buildCandidate(extension);
  const directory = "release-assets";
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/${file}`, bytes);
  writeFileSync(`${directory}/SHA256SUMS`, `${digest}  ${file}\n`);
  writeFileSync(`${directory}/notes.md`, notes + "\n");
  console.log(tag, digest);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `tag=${tag}\nfile=${file}\nversion=${version}\ndigest=${digest}\n`,
    );
}
