import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { unzipSync } from "fflate";
import { archives } from "../scripts/archive-spec.js";

const budgets = JSON.parse(readFileSync("tests/extension-budgets.json", "utf8"));
for (const { extension, archive } of archives) {
  test(`${extension} stays within reviewed size and access limits`, () => {
    const zip = readFileSync(`extensions/${extension}/dist/${archive}`);
    const files = unzipSync(zip);
    const { zipKiB, jsKiB, access } = budgets[extension];
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
    const fields = [
      "permissions",
      "optional_permissions",
      "host_permissions",
      "optional_host_permissions",
      "content_scripts",
      "externally_connectable",
      "web_accessible_resources",
      "content_security_policy",
      "chrome_url_overrides",
    ];
    assert.deepEqual(
      Object.fromEntries(fields.filter((k) => k in manifest).map((k) => [k, manifest[k]])),
      access,
    );
    let js = 0;
    for (const [path, bytes] of Object.entries(files)) {
      if (path.endsWith(".js")) {
        js += bytes.length;
      }
      if (path.endsWith(".html")) {
        assert.doesNotMatch(
          new TextDecoder().decode(bytes),
          /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i,
        );
      }
    }
    console.log(extension, "ZIP bytes", zip.length, "JS bytes", js);
    assert.ok(zip.length <= zipKiB * 1024, `ZIP exceeds ${zipKiB} KiB`);
    assert.ok(js <= jsKiB * 1024, `JS exceeds ${jsKiB} KiB`);
  });
}
