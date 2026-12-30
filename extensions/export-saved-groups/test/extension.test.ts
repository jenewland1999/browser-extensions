import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { countLabel, readGroups } from "#built/groups.js";
import { savedRecords } from "#built/leveldb.js";

test("requires no access to browser data or websites", async () => {
  const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
});

type Part = string | number[] | Uint8Array;
function bytesOf(part: Part) {
  return typeof part === "string" ? Buffer.from(part) : Buffer.from(part);
}
const join = (...parts: Part[]) => Buffer.concat(parts.map(bytesOf));
function field(id: number, data: Part) {
  const bytes = bytesOf(data);
  assert.ok(bytes.length < 128);
  return join([id * 8 + 2, bytes.length], bytes);
}
function entry(id: string, data: Part) {
  return field(2, join(field(1, id), data));
}
function tab(id: string, index: number, url: string) {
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
  assert.ok(groups[0]);
  assert.equal(groups[0].title, "Research 🐈");
  assert.deepEqual(
    groups[0].tabs.map((t) => t.url),
    [a, b, a],
  );
});

// Independent, bit-by-bit CRC32C for synthetic log fixtures.
function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0x82f63b78 : crc >>> 1;
    }
  }
  crc = ~crc;
  return (((crc >>> 15) | (crc << 17)) + 0xa282ead8) >>> 0;
}

function record(data: Part) {
  const header = Buffer.alloc(7);
  header.writeUInt16LE(data.length, 4);
  header[6] = 1;
  header.writeUInt32LE(checksum(join([1], data)), 0);
  return join(header, data);
}
function write(key: string, value?: string) {
  return join([value ? 1 : 0, key.length], key, value ? [value.length] : [], value ?? []);
}
const metadata = [
  new File(["MANIFEST-000001\n"], "CURRENT"),
  new File([record([2, 3])], "MANIFEST-000001"),
] as const;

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

test("excludes orphan tabs but preserves genuinely unnamed groups", () => {
  const orphan = tab("orphan", 0, "https://orphan.example/");
  const { groups, orphaned, skipped } = readGroups([orphan, entry("other", field(4, []))]);
  assert.deepEqual(groups, [{ title: "", tabs: [] }]);
  assert.equal(orphaned, 1);
  assert.equal(skipped, 0);
});

test("requires the current and nonzero previous log even when a newer log is present", async () => {
  const later = new File([], "000004.log");
  await assert.rejects(savedRecords([...metadata, later]), /Missing transaction log/);
  const manifest = new File([record([2, 4, 9, 3])], "MANIFEST-000001");
  await assert.rejects(savedRecords([metadata[0], manifest, later]), /Missing transaction log/);
});

test("rejects corrupt manifest and write checksums", async () => {
  const manifest = record([2, 3]);
  manifest.writeUInt8(manifest.readUInt8(0) ^ 1, 0);
  await assert.rejects(
    savedRecords([metadata[0], new File([manifest], "MANIFEST-000001")]),
    /Checksum mismatch/,
  );
  const batch = record(Buffer.alloc(12));
  batch.writeUInt8(batch.readUInt8(8) ^ 1, 8);
  await assert.rejects(
    savedRecords([...metadata, new File([batch], "000003.log")]),
    /Checksum mismatch/,
  );
});

// Generated with classic-level 3.0.0 by writing one key and compacting the database.
// Includes a Snappy block, Bloom filter and an empty active log.
const table = Buffer.from(
  "uANoAByQA3NhdmVkX3RhYl9ncm91cC1kdC1hAQEABQEMdGVzdP4EAP4EAP4EAP4EAP4EAP4EAC4EABwAAAAAAQAAAAEiAw+XACAAIAAgACAGAAAAAAkAAAALAGFknJsAIgJmaWx0ZXIubGV2ZWxkYi5CdWlsdGluQmxvb21GaWx0ZXIySBIAAAAAAQAAAAAImmUeAAkCdAH/////////AEMAAAAAAQAAAABjYhlJXy+TARYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFf7gIskdUfb",
  "base64",
);
function snapshot(bytes: Uint8Array<ArrayBuffer>) {
  return [
    new File(["MANIFEST-000002\n"], "CURRENT"),
    new File(
      [
        Buffer.from(
          "Vvm4+BwAAQEabGV2ZWxkYi5CeXRld2lzZUNvbXBhcmF0b3KknIu+CAABAgMJAAMEBADiwbcuRwABAgQJAAMGBAEHAgXeARxzYXZlZF90YWJfZ3JvdXAtZHQtYQEBAAAAAAAAHHNhdmVkX3RhYl9ncm91cC1kdC1hAQEAAAAAAAA=",
          "base64",
        ),
      ],
      "MANIFEST-000002",
    ),
    new File([bytes], "000005.ldb"),
    new File([], "000004.log"),
  ];
}

test("reads a compacted table and refuses to fall back to stale data without its log", async () => {
  const files = snapshot(table);
  const values = await savedRecords(files);
  assert.deepEqual(
    values.map((v) => new TextDecoder().decode(v)),
    ["test".repeat(100)],
  );
  await assert.rejects(savedRecords(files.slice(0, -1)), /Missing transaction log/);
});
test("rejects damaged table blocks, footer and file lengths", async () => {
  const changed = Buffer.from(table);
  changed.writeUInt8(changed.readUInt8(9) ^ 1, 9);
  await assert.rejects(savedRecords(snapshot(changed)), /Checksum mismatch/);
  const footer = Buffer.from(table);
  footer.writeUInt8(footer.readUInt8(footer.length - 1) ^ 1, footer.length - 1);
  await assert.rejects(savedRecords(snapshot(footer)), /Invalid table magic/);
  await assert.rejects(savedRecords(snapshot(table.subarray(1))), /Incorrect table size/);
});

test("pluralises group and URL counts", () => {
  assert.equal(countLabel(1, "group"), "1 group");
  assert.equal(countLabel(2, "URL"), "2 URLs");
  assert.equal(countLabel(0, "group"), "0 groups");
  assert.equal(`${countLabel(1, "group")} · ${countLabel(2, "URL")}`, "1 group · 2 URLs");
});
