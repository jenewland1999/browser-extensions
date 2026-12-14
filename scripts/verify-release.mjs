import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function verifyRelease(release, tag, directory) {
  if (
    release.tag_name !== tag ||
    release.draft !== false ||
    release.prerelease !== tag.includes("-canary.")
  ) {
    throw new Error(`Unexpected release type, draft or tag for ${tag}.`);
  }

  const names = readdirSync(directory);
  if (
    !names.includes("SHA256SUMS") ||
    !names.some((name) => name.endsWith(".zip")) ||
    names.length !== release.assets.length
  ) {
    throw new Error(`Unexpected release asset list for ${tag}.`);
  }
  for (const name of names) {
    const asset = release.assets.find((item) => item.name === name);
    const data = readFileSync(join(directory, name));
    const digest = createHash("sha256").update(data).digest("hex");
    if (asset?.state !== "uploaded" || asset.digest !== `sha256:${digest}`) {
      throw new Error(`Missing, incomplete or mismatched asset for ${tag}: ${name}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY, RELEASE_TAG, RELEASE_ASSET_DIRECTORY } = process.env;
  const release = execFileSync(
    "gh",
    ["api", `repos/${GITHUB_REPOSITORY}/releases/tags/${RELEASE_TAG}`],
    { encoding: "utf8" },
  );
  verifyRelease(JSON.parse(release), RELEASE_TAG, RELEASE_ASSET_DIRECTORY);
}
