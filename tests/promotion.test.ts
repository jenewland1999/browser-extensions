import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  candidateTag,
  storeItems,
  selection,
  eligible,
  planItem,
  changelog,
} from "../scripts/promotion.ts";

test("selection restricts the release surface", () => {
  assert.deepEqual(selection("changed"), eligible);
  assert.deepEqual(selection("all"), eligible);
  for (const slug of eligible) {
    assert.deepEqual(selection(slug), [slug]);
  }
  for (const value of [
    "selected",
    "unknown",
    "tessera,copy-tab-urls",
    "unknown-package",
    null,
    true,
  ]) {
    assert.throws(() => selection(value));
  }
  const yaml = readFileSync(".github/workflows/release.yml", "utf8");
  const scope = yaml.split("      delivery:")[0] ?? "";
  assert.ok(
    scope
      .replace(/\s/g, "")
      .replace(",]", "]")
      .includes("options:[" + ["changed", "all", ...eligible].join(",") + "]"),
  );
  assert.ok(scope.includes("default: changed"));
  assert.doesNotMatch(scope, /type: (boolean|string)/);
});
test("only the seven Store extensions reach Google in bulk and individual releases", () => {
  const githubOnly = { slug: "servicenow-advanced-service-view" };
  assert.deepEqual(selection(githubOnly.slug), [githubOnly.slug]);
  assert.deepEqual(storeItems([githubOnly, { slug: "unknown" }]), []);
  for (const mode of ["all", "changed"]) {
    const items = selection(mode).map((slug) => ({ slug }));
    assert.ok(items.some((item) => item.slug === githubOnly.slug));
    assert.deepEqual(
      storeItems(items).map((item) => item.slug),
      [
        "copy-tab-urls",
        "copy-page-url",
        "npmjs-to-npmx",
        "page-screenshot",
        "reading-list-manager",
        "export-saved-groups",
        "tessera",
      ],
    );
  }
  const submit =
    readFileSync(".github/workflows/release.yml", "utf8").split("  submit:\n")[1] ?? "";
  assert.match(submit, /fromJSON\(needs\.plan\.outputs\.store_items\)/);
  assert.doesNotMatch(submit, /needs\.plan\.outputs\.items/);
});
test("requires exactly one canary at the dispatch commit", () => {
  assert.equal(candidateTag(["v1.4.1-canary.0"]), "v1.4.1-canary.0");
  const tag = "v1.4.0-canary.47";
  assert.equal(candidateTag(["tessera@1.4.0", tag]), tag);
  assert.throws(() => candidateTag([]));
  assert.throws(() => candidateTag(["v1.2.3-canary.invalid"]));
  assert.throws(() => candidateTag([tag, "v1.5.0-canary.47"]));
});
test("changelog requires descending Chrome versions and notes", () => {
  for (const input of ["", "## 1.0.0\n", "## 65536.0.0\ntext", "## 1.0.0\ntext\n## 2.0.0\ntext"]) {
    assert.throws(() => changelog(input));
  }
});
for (const slug of eligible) {
  test(slug + " promotion changes only version metadata and ignores version-only updates", () => {
    const bytes = readFileSync(`extensions/${slug}/dist/${slug}.zip`);
    const markdown = readFileSync(`extensions/${slug}/CHANGELOG.md`, "utf8");
    const source = unzipSync(bytes);
    assert.ok(source["manifest.json"]);
    const manifest = JSON.parse(strFromU8(source["manifest.json"]));
    source["manifest.json"] = strToU8(
      JSON.stringify({ ...manifest, version: "1.3.0.1", version_name: "1.4.0-canary.39" }),
    );
    const input = {
      previous: undefined,
      slug,
      sha: "a",
      markdown,
      bytes: zipSync(source),
      mode: "changed",
    };
    const first = planItem(input);
    assert.ok(first);
    assert.deepEqual(first.zip, planItem({ ...input, bytes })?.zip);
    const promoted = unzipSync(first.zip);
    for (const name of Object.keys(source)) {
      if (name !== "manifest.json") {
        assert.deepEqual(promoted[name], source[name]);
      }
    }
    assert.ok(promoted["manifest.json"]);
    assert.deepEqual(JSON.parse(strFromU8(promoted["manifest.json"])), {
      ...manifest,
      version: first.version,
    });
    const previous = { sha: "a", tag: first.tag, bytes: first.zip, version: first.version };
    assert.equal(planItem({ ...input, previous })?.hash, first.hash);
    const later = { ...input, sha: "b", previous };
    assert.equal(planItem(later), undefined);
    assert.throws(() => planItem({ ...later, mode: "all" }), /Increase/);
    const script = Object.keys(source).find((name) => name.endsWith(".js"));
    assert.ok(script);
    source[script] = strToU8("// updated");
    later.bytes = zipSync(source);
    assert.throws(() => planItem(later), /Increase/);
    const [major, minor, patch] = first.version.split(".").map(Number);
    assert.ok(patch !== undefined);
    const next = [major, minor, patch + 1].join(".");
    assert.equal(
      planItem({ ...later, markdown: `## ${next}\n- Updated\n` + markdown })?.version,
      next,
    );
    source["extra.js"] = new Uint8Array();
    assert.throws(() => planItem({ ...later, bytes: zipSync(source) }), /allowlist/);
  });
}

test("normalisation also detects removal of a previously shipped file", () => {
  const slug = "copy-tab-urls";
  const bytes = readFileSync(`extensions/${slug}/dist/${slug}.zip`);
  const previous = {
    sha: "prior",
    version: "1.0.0",
    bytes: zipSync({ ...unzipSync(bytes), "old.js": strToU8("old") }),
  };
  const item = planItem({
    slug,
    sha: "new",
    markdown: "## 1.1.0\n- Remove file",
    bytes,
    previous,
    mode: "changed",
  });
  assert.equal(item?.tag, "copy-tab-urls@1.1.0");
});

test("changing a version without changing payload is skipped unless forced", () => {
  const slug = "copy-tab-urls";
  const bytes = readFileSync(`extensions/${slug}/dist/${slug}.zip`);
  const previous = { sha: "prior", version: "1.0.0", bytes };
  const input = { slug, sha: "new", markdown: "## 1.1.0\n- Reissue package", bytes, previous };
  assert.equal(planItem({ ...input, mode: "changed" }), undefined);
  assert.equal(planItem({ ...input, mode: "all" })?.version, "1.1.0");
});
