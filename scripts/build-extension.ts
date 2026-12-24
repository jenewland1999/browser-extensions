import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { archives } from "./archive-spec.ts";
import { writeArchive } from "./normalize-archives.ts";

const spec = archives.find(({ extension }) => extension === basename(process.cwd()));
if (!spec || process.cwd() !== resolve(import.meta.dirname, "../extensions", spec.extension)) {
  throw new Error("Run from an extension workspace");
}
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
execFileSync("pnpm", ["exec", "tsc"], { stdio: "inherit" });
if (spec.extension === "tessera") {
  await import("../extensions/tessera/scripts/assets.ts");
}
for (const file of spec.files) {
  if (
    file.endsWith(".js") ||
    file.startsWith("fonts/") ||
    file.startsWith("licenses/") ||
    file === "emoji-data.json"
  ) {
    continue;
  }
  const target = resolve("dist", file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(file, target);
}
writeArchive(spec, resolve("dist"));
