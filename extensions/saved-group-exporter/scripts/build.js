import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const outputDirectory = resolve("dist");
const staticPaths = ["manifest.json", "export.html", "export.css", "icons"];
const archiveFiles = [
  "manifest.json",
  "background.js",
  "export.html",
  "export.css",
  "export.js",
  "groups.js",
  "leveldb.js",
  "icons/icon.svg",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
];

rmSync(outputDirectory, { recursive: true, force: true });
mkdirSync(outputDirectory, { recursive: true });
execFileSync("pnpm", ["exec", "tsc"], { stdio: "inherit" });

for (const path of staticPaths) {
  cpSync(path, resolve(outputDirectory, path), { recursive: true });
}

execFileSync("zip", ["-X", "saved-group-exporter.zip", ...archiveFiles], {
  cwd: outputDirectory,
  stdio: "inherit",
});
