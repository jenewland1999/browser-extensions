import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { zipSync } from "fflate";

import { archives } from "./archive-spec.ts";

// Constructed in local time because ZIP stores calendar fields without a time zone.
const timestamp = new Date(1980, 0, 1);

export function writeArchive(
  { archive, files }: (typeof archives)[number],
  outputDirectory: string,
) {
  const contents: Record<string, Uint8Array> = {};

  for (const file of files) {
    contents[file] = readFileSync(resolve(outputDirectory, file));
  }

  const data = zipSync(contents, { level: 9, mtime: timestamp });
  writeFileSync(resolve(outputDirectory, archive), data);
}

if (import.meta.main) {
  for (const spec of archives) {
    writeArchive(spec, resolve("extensions", spec.extension, "dist"));
  }
}
