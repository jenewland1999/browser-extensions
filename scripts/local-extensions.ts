// Install and update the released extensions for local, unpacked use in Google Chrome on macOS.
// Usage: node scripts/local-extensions.ts [--check] [--json] [--setup] [--restart] [--yes]
//        [--profile <name or folder>]... [--dir <path>]
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { unzipSync } from "fflate";
import { eligible } from "./eligible.ts";
import { compareVersions, parseStableTag } from "./release-version.ts";

const repository = "jenewland1999/browser-extensions";
const chromeData = join(homedir(), "Library/Application Support/Google/Chrome");
const chromeApp = "/Applications/Google Chrome.app";
const chromeBinary = join(chromeApp, "Contents/MacOS/Google Chrome");

export interface Release {
  slug: string;
  version: string;
  tag: string;
  url: string;
  assets: Record<string, string>;
}

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; browser_download_url: string }[];
}

interface InstalledEntry {
  version: string;
  tag: string;
  sha256: string;
  installedAt: string;
}

type InstalledState = Record<string, InstalledEntry>;

export interface Profile {
  folder: string;
  name: string;
  managedBy?: string;
}

function version(text: string) {
  return parseStableTag("v" + text);
}

/** Picks the newest published stable release for each slug from a GitHub releases list. */
export function latestReleases(releases: GitHubRelease[], slugs: readonly string[]): Release[] {
  const latest = new Map<string, Release>();
  for (const release of releases) {
    if (release.draft || release.prerelease) {
      continue;
    }
    const match = /^([a-z0-9-]+)@(\d+\.\d+\.\d+)$/.exec(release.tag_name);
    if (!match?.[1] || !match[2] || !slugs.includes(match[1])) {
      continue;
    }
    const [, slug, releaseVersion] = match;
    const current = latest.get(slug);
    if (current && compareVersions(version(current.version), version(releaseVersion)) >= 0) {
      continue;
    }
    latest.set(slug, {
      slug,
      version: releaseVersion,
      tag: release.tag_name,
      url: release.html_url,
      assets: Object.fromEntries(
        release.assets.map((asset) => [asset.name, asset.browser_download_url]),
      ),
    });
  }
  return slugs.flatMap((slug) => latest.get(slug) ?? []);
}

/** Returns the changelog sections newer than `installed`, or only the newest section for a first install. */
export function changesSince(changelog: string, installed?: string): string {
  const sections = changelog.split(/^(?=## \d+\.\d+\.\d+\s*$)/m).slice(1);
  const newer = sections.filter((section) => {
    const heading = /^## (\d+\.\d+\.\d+)/.exec(section)?.[1];
    return (
      heading !== undefined &&
      (installed === undefined || compareVersions(version(heading), version(installed)) > 0)
    );
  });
  return (installed === undefined ? newer.slice(0, 1) : newer).join("").trim();
}

/** Chrome derives an unpacked extension's ID from its absolute folder path. */
export function unpackedExtensionId(path: string): string {
  return [...createHash("sha256").update(path).digest().subarray(0, 16)]
    .flatMap((byte) => [
      String.fromCharCode(97 + (byte >> 4)),
      String.fromCharCode(97 + (byte & 15)),
    ])
    .join("");
}

/** Reads the expected SHA-256 for `file` from a SHA256SUMS text. */
export function expectedDigest(sums: string, file: string): string | undefined {
  for (const line of sums.split("\n")) {
    const match = /^([0-9a-f]{64}) [ *]?(.+)$/.exec(line.trim());
    if (match?.[2] === file) {
      return match[1];
    }
  }
  return undefined;
}

/** Extracts a ZIP into `target`, refusing absolute paths and parent-directory entries. */
export function extractZip(bytes: Uint8Array, target: string): void {
  for (const [name, data] of Object.entries(unzipSync(bytes))) {
    const relative = normalize(name);
    if (relative.startsWith("..") || relative.startsWith("/") || name.includes("\\")) {
      throw Error("Unsafe path in archive: " + name);
    }
    if (name.endsWith("/")) {
      mkdirSync(join(target, relative), { recursive: true });
      continue;
    }
    mkdirSync(dirname(join(target, relative)), { recursive: true });
    writeFileSync(join(target, relative), data);
  }
}

async function fetchOk(url: string, accept?: string): Promise<Response> {
  const headers: Record<string, string> = { "User-Agent": "browser-extensions-local" };
  if (accept) {
    headers["Accept"] = accept;
  }
  const token = process.env["GITHUB_TOKEN"];
  if (token && url.startsWith("https://api.github.com/")) {
    headers["Authorization"] = "Bearer " + token;
  }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) {
    throw Error(`Request failed (${response.status}) for ${url}`);
  }
  return response;
}

async function publishedReleases(): Promise<Release[]> {
  const all: GitHubRelease[] = [];
  for (let page = 1; page <= 5; page += 1) {
    const response = await fetchOk(
      `https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`,
      "application/vnd.github+json",
    );
    const batch = (await response.json()) as GitHubRelease[];
    all.push(...batch);
    if (batch.length < 100) {
      break;
    }
  }
  return latestReleases(all, eligible);
}

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export function chromeProfiles(localState: unknown): Profile[] {
  const cache = (
    localState as { profile?: { info_cache?: Record<string, Record<string, unknown>> } }
  )?.profile?.info_cache;
  return Object.entries(cache ?? {}).map(([folder, info]) => {
    const domain = typeof info["hosted_domain"] === "string" ? info["hosted_domain"] : undefined;
    return {
      folder,
      name: typeof info["name"] === "string" ? info["name"] : folder,
      ...(domain && domain !== "NO_HOSTED_DOMAIN" ? { managedBy: domain } : {}),
    };
  });
}

function profileStatus(profile: Profile, folders: Record<string, string>) {
  const root = join(chromeData, profile.folder);
  type Prefs = {
    extensions?: {
      ui?: { developer_mode?: boolean };
      settings?: Record<string, { path?: string }>;
    };
  };
  const preferences = readJson<Prefs>(join(root, "Preferences"));
  const secure = readJson<Prefs>(join(root, "Secure Preferences"));
  const settings = { ...preferences?.extensions?.settings, ...secure?.extensions?.settings };
  const loadedPaths = new Set(Object.values(settings).map((entry) => entry.path));
  return {
    ...profile,
    developerMode:
      secure?.extensions?.ui?.developer_mode ??
      preferences?.extensions?.ui?.developer_mode ??
      false,
    loaded: Object.fromEntries(
      Object.entries(folders).map(([slug, folder]) => [slug, loadedPaths.has(folder)]),
    ),
  };
}

function chromeRunning(): boolean {
  try {
    execFileSync("pgrep", ["-x", "Google Chrome"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function confirm(question: string, assumeYes: boolean): Promise<boolean> {
  if (assumeYes) {
    return true;
  }
  if (!process.stdin.isTTY) {
    return false;
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(question + " [y/N] ");
  prompt.close();
  return /^y(es)?$/i.test(answer.trim());
}

async function restartChrome(): Promise<void> {
  execFileSync("osascript", ["-e", 'tell application "Google Chrome" to quit']);
  for (let attempt = 0; attempt < 60 && chromeRunning(); attempt += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  if (chromeRunning()) {
    throw Error("Chrome did not quit. Close it yourself, then open it again.");
  }
  execFileSync("open", ["-a", chromeApp]);
}

function openExtensionsPage(profile: Profile): void {
  spawn(chromeBinary, [`--profile-directory=${profile.folder}`, "chrome://extensions"], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

function parseArguments(argv: string[]) {
  const options = {
    check: false,
    json: false,
    setup: false,
    restart: false,
    yes: false,
    profiles: [] as string[],
    dir: process.env["BROWSER_EXTENSIONS_DIR"] ?? join(homedir(), "browser-extensions"),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = () => {
      const next = argv[(index += 1)];
      if (!next) {
        throw Error(`${argument} needs a value`);
      }
      return next;
    };
    switch (argument) {
      case "--check":
      case "--json":
      case "--setup":
      case "--restart":
      case "--yes":
        options[argument.slice(2) as "check" | "json" | "setup" | "restart" | "yes"] = true;
        break;
      case "--profile":
        options.profiles.push(value());
        break;
      case "--dir":
        options.dir = resolve(value());
        break;
      default:
        throw Error("Unknown option: " + argument);
    }
  }
  return options;
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  mkdirSync(options.dir, { recursive: true });
  const base = realpathSync(options.dir);
  const statePath = join(base, "installed.json");
  const state = readJson<InstalledState>(statePath) ?? {};
  const folders = Object.fromEntries(eligible.map((slug) => [slug, join(base, slug)]));

  const allProfiles = chromeProfiles(readJson(join(chromeData, "Local State")));
  const profiles = options.profiles.length
    ? allProfiles.filter((p) =>
        options.profiles.some((want) => want === p.name || want === p.folder),
      )
    : allProfiles;
  if (options.profiles.length && profiles.length !== options.profiles.length) {
    throw Error(
      "Unknown profile. Available: " + allProfiles.map((p) => `${p.name} (${p.folder})`).join(", "),
    );
  }

  const releases = await publishedReleases();
  const results = [];
  for (const release of releases) {
    const installed = state[release.slug];
    const folder = folders[release.slug]!;
    const upToDate =
      installed !== undefined &&
      existsSync(join(folder, "manifest.json")) &&
      compareVersions(version(installed.version), version(release.version)) >= 0;
    const changelogUrl = release.assets["CHANGELOG.md"];
    const changes =
      upToDate || !changelogUrl
        ? ""
        : changesSince(await (await fetchOk(changelogUrl)).text(), installed?.version);
    const result = {
      slug: release.slug,
      installed: installed?.version ?? null,
      latest: release.version,
      status: upToDate ? "up to date" : installed ? "update available" : "not installed",
      folder,
      id: unpackedExtensionId(folder),
      release: release.url,
      changes,
    };
    if (!upToDate && !options.check) {
      const zipName = `${release.slug}-${release.version}.zip`;
      const zipUrl = release.assets[zipName];
      const sumsUrl = release.assets["SHA256SUMS"];
      if (!zipUrl || !sumsUrl) {
        throw Error(`Release ${release.tag} is missing ${zipName} or SHA256SUMS`);
      }
      const bytes = new Uint8Array(await (await fetchOk(zipUrl)).arrayBuffer());
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (digest !== expectedDigest(await (await fetchOk(sumsUrl)).text(), zipName)) {
        throw Error(`Checksum mismatch for ${zipName}. Nothing was changed for ${release.slug}.`);
      }
      // Extract beside the target, then swap, so the folder path (and Chrome's extension ID) stays the same.
      const staging = folder + ".new";
      rmSync(staging, { recursive: true, force: true });
      extractZip(bytes, staging);
      const manifest = readJson<{ version?: string }>(join(staging, "manifest.json"));
      if (manifest?.version !== release.version) {
        rmSync(staging, { recursive: true, force: true });
        throw Error(`Manifest version in ${zipName} does not match ${release.tag}`);
      }
      rmSync(folder + ".old", { recursive: true, force: true });
      if (existsSync(folder)) {
        renameSync(folder, folder + ".old");
      }
      renameSync(staging, folder);
      rmSync(folder + ".old", { recursive: true, force: true });
      state[release.slug] = {
        version: release.version,
        tag: release.tag,
        sha256: digest,
        installedAt: new Date().toISOString(),
      };
      writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
      result.status = installed ? "updated" : "installed";
    }
    results.push(result);
  }

  const profileReport = profiles.map((profile) => profileStatus(profile, folders));
  const changed = results.some((r) => r.status === "updated" || r.status === "installed");

  if (options.json) {
    console.log(
      JSON.stringify({ directory: base, extensions: results, profiles: profileReport }, null, 2),
    );
  } else {
    console.log(`Extensions folder: ${base}\n`);
    for (const r of results) {
      console.log(
        `${r.slug.padEnd(34)} ${(r.installed ?? "-").padEnd(8)} → ${r.latest.padEnd(8)} ${r.status}`,
      );
    }
    for (const r of results.filter((item) => item.changes)) {
      console.log(`\n${r.slug} (${r.release})\n${r.changes}`);
    }
    for (const p of profileReport) {
      const missing = Object.entries(p.loaded)
        .filter(([, loaded]) => !loaded)
        .map(([slug]) => slug);
      console.log(
        `\nProfile "${p.name}" (${p.folder})${p.managedBy ? `, managed by ${p.managedBy}` : ""}`,
      );
      console.log(`  Developer mode: ${p.developerMode ? "on" : "off"}`);
      console.log(`  Not loaded yet: ${missing.length ? missing.join(", ") : "none"}`);
    }
  }

  if (options.setup) {
    console.log(`
One-time setup for each profile:
  1. On the Extensions page, turn on Developer mode (top right).
  2. Select Load unpacked. Press Shift+Command+G, paste a folder path from below and select Select.
  3. Repeat step 2 for each extension you want in that profile.
${Object.values(folders)
  .map((folder) => "     " + folder)
  .join("\n")}`);
    for (const profile of profiles) {
      openExtensionsPage(profile);
    }
  } else if (!options.json) {
    const unloaded = profileReport.filter((p) => Object.values(p.loaded).some((loaded) => !loaded));
    if (unloaded.length) {
      console.log(
        "\nSome extensions are not loaded in Chrome yet. Run again with --setup for the one-time steps.",
      );
    }
    if (changed && !options.check) {
      console.log(
        "\nTo load the new files, select Update on chrome://extensions in each profile, or restart Chrome.",
      );
    }
  }

  if (options.restart && chromeRunning()) {
    if (await confirm("Quit and reopen Chrome now to load the extension files?", options.yes)) {
      await restartChrome();
      if (!options.json) {
        console.log("Chrome restarted.");
      }
    }
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
