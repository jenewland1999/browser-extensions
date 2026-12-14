// Read only a user-selected snapshot. Formats: google/leveldb doc/{log_format,table_format}.md.
export class Reader {
  offset = 0;
  constructor(readonly bytes: Uint8Array) {}
  get left() {
    return this.bytes.length - this.offset;
  }
  take(n: number) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.left) throw new Error("Incomplete data");
    const start = this.offset;
    this.offset += n;
    return this.bytes.subarray(start, this.offset);
  }
  byte() {
    return this.take(1)[0]!;
  }
  uint(n: number) {
    return this.take(n).reduceRight((value, b) => value * 256 + b, 0);
  }
  varint() {
    let value = 0;
    for (let i = 0; i < 10; i++) {
      const b = this.byte();
      value += (b & 127) * 128 ** i;
      if (b < 128) return value;
    }
    throw new Error("Invalid varint");
  }
  field() {
    return this.take(this.varint());
  }
}

function join(parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

// A logical write can span several 32 KiB physical log blocks.
function* records(bytes: Uint8Array) {
  const file = new Reader(bytes);
  let parts: Uint8Array[] = [];
  while (file.left) {
    const block = new Reader(file.take(Math.min(file.left, 32768)));
    while (block.left >= 7) {
      block.take(4);
      const length = block.uint(2);
      const type = block.byte();
      if (!type && !length) break;
      const fragment = block.take(length);
      if (type === 1) yield fragment;
      else if (type === 2) parts = [fragment];
      else if ((type === 3 || type === 4) && parts.length) {
        parts.push(fragment);
        if (type === 4) {
          yield join(parts);
          parts = [];
        }
      } else throw new Error("Invalid log");
    }
  }
  if (parts.length) throw new Error("Incomplete log");
}

// Snappy raw blocks contain literals and overlapping back-references.
function decompress(input: Reader) {
  const size = input.varint();
  if (size > 32 * 1024 * 1024) throw new Error("Oversized block");
  const output = new Uint8Array(size);
  let pos = 0;
  while (input.left) {
    const tag = input.byte(),
      kind = tag & 3,
      n = tag >> 2;
    if (!kind) {
      const length = 1 + (n < 60 ? n : input.uint(n - 59));
      output.set(input.take(length), pos);
      pos += length;
    } else {
      const length = kind === 1 ? 4 + (n & 7) : n + 1;
      const distance = kind === 1 ? (n >> 3) * 256 + input.byte() : input.uint(kind === 2 ? 2 : 4);
      if (!distance || distance > pos || pos + length > size) throw new Error("Invalid copy");
      for (let i = 0; i < length; i++) {
        output[pos] = output[pos - distance]!;
        pos++;
      }
    }
  }
  if (pos !== size) throw new Error("Incomplete block");
  return output;
}

function* blockEntries(file: Uint8Array, handle: Reader) {
  const offset = handle.varint(),
    size = handle.varint();
  const type = file[offset + size];
  if (type !== 0 && type !== 1) throw new Error("Unsupported compression");
  const raw = file.subarray(offset, offset + size);
  const bytes = type === 1 ? decompress(new Reader(raw)) : raw;
  const restarts = new Reader(bytes.slice(-4)).uint(4);
  const end = bytes.length - 4 * (1 + restarts);
  if (end < 0) throw new Error("Invalid restart table");
  const block = new Reader(bytes.subarray(0, end));
  let key = new Uint8Array();
  while (block.left) {
    const shared = block.varint(),
      suffix = block.varint(),
      length = block.varint();
    if (shared > key.length) throw new Error("Invalid key");
    key = join([key.subarray(0, shared), block.take(suffix)]);
    yield { key, value: block.take(length) };
  }
}

function* table(bytes: Uint8Array) {
  const footer = new Reader(bytes.slice(-48));
  footer.varint();
  footer.varint(); // Skip the metaindex handle.
  for (const index of blockEntries(bytes, footer)) {
    for (const { key, value } of blockEntries(bytes, new Reader(index.value))) {
      const trailer = new Reader(key.slice(-8));
      const kind = trailer.byte();
      yield {
        key: key.subarray(0, -8),
        sequence: trailer.uint(7),
        value: kind === 1 ? value : null,
      };
    }
  }
}

function* log(bytes: Uint8Array) {
  for (const record of records(bytes)) {
    const batch = new Reader(record);
    const start = batch.uint(8),
      count = batch.uint(4);
    for (let i = 0; i < count; i++) {
      const kind = batch.byte();
      if (kind > 1) throw new Error("Invalid write");
      yield { key: batch.field(), sequence: start + i, value: kind === 1 ? batch.field() : null };
    }
  }
}

// Replay the current manifest so obsolete tables cannot resurrect deleted groups.
async function liveFiles(files: File[]) {
  const current = await files.find((file) => file.name === "CURRENT")?.text();
  const manifest = files.find((file) => file.name === current?.trim());
  if (!manifest || !/^MANIFEST-\d+$/.test(manifest.name)) throw new Error("Missing manifest");
  const tables = new Set<number>();
  let logNumber = 0,
    previousLog = 0;
  for (const bytes of records(new Uint8Array(await manifest.arrayBuffer()))) {
    const edit = new Reader(bytes);
    while (edit.left) {
      switch (edit.varint()) {
        case 1:
          edit.field();
          break; // comparator
        case 2:
          logNumber = edit.varint();
          break;
        case 3:
        case 4:
          edit.varint();
          break; // next file, last sequence
        case 5:
          edit.varint();
          edit.field();
          break; // compaction pointer
        case 6:
          edit.varint();
          tables.delete(edit.varint());
          break;
        case 7: {
          edit.varint(); // level
          tables.add(edit.varint());
          edit.varint();
          edit.field();
          edit.field(); // size, smallest and largest keys
          break;
        }
        case 9:
          previousLog = edit.varint();
          break;
        default:
          throw new Error("Unknown manifest entry");
      }
    }
  }
  const live = files.filter((file) => {
    const match = /^(\d+)\.(log|ldb|sst)$/.exec(file.name);
    if (!match) return false;
    const number = Number(match[1]);
    if (match[2] === "log") return number >= logNumber || number === previousLog;
    return tables.delete(number);
  });
  if (tables.size) throw new Error("Missing tables");
  return live;
}

export async function savedRecords(files: File[]) {
  const decoder = new TextDecoder();
  const latest = new Map<string, { sequence: number; value: Uint8Array | null }>();
  for (const file of await liveFiles(files)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    for (const row of file.name.endsWith(".log") ? log(bytes) : table(bytes)) {
      const key = decoder.decode(row.key);
      if (!/^(A-)?saved_tab_group-dt-/.test(key)) continue;
      if (row.sequence > (latest.get(key)?.sequence ?? -1)) {
        latest.set(key, { sequence: row.sequence, value: row.value?.slice() ?? null });
      }
    }
  }
  return [...latest.values()].flatMap(({ value }) => (value ? [value] : []));
}
