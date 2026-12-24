import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const outputDirectory = resolve("dist");
const licenses = [
  ["@fontsource-variable/geist", "LICENSE-Geist-OFL.txt"],
  ["unicode-emoji-json", "LICENSE-unicode-emoji-json-MIT.txt"],
] as const;
const fonts = [
  ["@fontsource-variable/geist", "geist-latin-wght-normal.woff2"],
  ["@fontsource-variable/geist-mono", "geist-mono-latin-wght-normal.woff2"],
] as const;
mkdirSync(resolve(outputDirectory, "fonts"), { recursive: true });
mkdirSync(resolve(outputDirectory, "licenses"), { recursive: true });
for (const [fontPackage, font] of fonts) {
  cpSync(
    resolve("node_modules", fontPackage, "files", font),
    resolve(outputDirectory, "fonts", font),
  );
}
for (const [packageName, output] of licenses) {
  cpSync(
    resolve("node_modules", packageName, "LICENSE"),
    resolve(outputDirectory, "licenses", output),
  );
}

const emojiGroups: {
  name: string;
  emojis: { emoji: string; name: string; skin_tone_support?: boolean }[];
}[] = JSON.parse(
  readFileSync(resolve("node_modules/unicode-emoji-json/data-by-group.json"), "utf8"),
);
writeFileSync(
  resolve(outputDirectory, "emoji-data.json"),
  JSON.stringify(
    emojiGroups.map(({ name, emojis }) => ({
      name,
      emojis: emojis.map(({ emoji, name: emojiName, skin_tone_support: tone }) => [
        emoji,
        emojiName,
        tone === true ? 1 : 0,
      ]),
    })),
  ),
);
