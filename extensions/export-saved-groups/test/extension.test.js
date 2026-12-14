import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readGroups } from "../dist/groups.js";
import { savedRecords } from "../dist/leveldb.js";

test("requires no access to browser data or websites", async () => {
  const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
});

const join = (...parts) => Buffer.concat(parts.map((part) => Buffer.from(part)));
function field(id, data) {
  const bytes = Buffer.from(data);
  assert.ok(bytes.length < 128);
  return join([id * 8 + 2, bytes.length], bytes);
}
function entry(id, data) {
  return field(2, join(field(1, id), data));
}
function tab(id, index, url) {
  return entry(
    id,
    field(5, join(field(1, "group"), [16, index], field(3, url), field(4, "Title"))),
  );
}

test("joins tabs to their group independently of storage order, retaining duplicates", () => {
  const a = "https://example.org/?q=1#test";
  const b = "https://example.net/";
  const { groups, skipped } = readGroups([
    tab("c", 2, a),
    entry("group", field(4, field(2, "Research 🐈"))),
    tab("a", 0, a),
    tab("b", 1, b),
    Buffer.from([255]),
  ]);
  assert.equal(skipped, 1);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Research 🐈");
  assert.deepEqual(
    groups[0].tabs.map((t) => t.url),
    [a, b, a],
  );
});

function record(data) {
  const header = Buffer.alloc(7);
  header.writeUInt16LE(data.length, 4);
  header[6] = 1;
  return join(header, data);
}
function write(key, value) {
  return join([value ? 1 : 0, key.length], key, value ? [value.length] : [], value ?? []);
}
const metadata = [
  new File(["MANIFEST-000001\n"], "CURRENT"),
  new File([record([2, 3])], "MANIFEST-000001"),
];

test("uses the latest saved records across logs and respects deletions", async () => {
  const key = "saved_tab_group-dt-";
  const old = record(
    join(
      [1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
      write(key + "1", "old"),
      write(key + "2", "deleted"),
    ),
  );
  const recent = record(
    join(
      [3, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0],
      write(key + "1", "new"),
      write(key + "2"),
      write("unrelated", "ignore"),
    ),
  );
  const files = [
    ...metadata,
    new File([recent], "000004.log"),
    new File([old], "000003.log"),
    new File(["obsolete"], "000002.ldb"),
  ];
  const result = await savedRecords(files);
  assert.deepEqual(
    result.map((bytes) => new TextDecoder().decode(bytes)),
    ["new"],
  );
});
test("rejects incomplete snapshots and truncated writes", async () => {
  await assert.rejects(savedRecords([]), /Missing manifest/);
  await assert.rejects(
    savedRecords([...metadata, new File([record([1])], "000003.log")]),
    /Incomplete data/,
  );
});
