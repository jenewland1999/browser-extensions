import { Reader } from "./leveldb.js";

export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

// Chromium saved_tab_group_data.proto wraps saved_tab_group_specifics.proto.
function fields(bytes: Uint8Array) {
  const input = new Reader(bytes);
  const strings = new Map<number, Uint8Array>();
  const numbers = new Map<number, number>();
  while (input.left) {
    const tag = input.varint(),
      field = tag >> 3;
    switch (tag & 7) {
      case 0:
        numbers.set(field, input.varint());
        break;
      case 1:
        input.take(8);
        break;
      case 2:
        strings.set(field, input.field());
        break;
      case 5:
        input.take(4);
        break;
      default:
        throw new Error("Unsupported field");
    }
  }
  return { strings, numbers, text: (key: number) => new TextDecoder().decode(strings.get(key)) };
}

interface Tab {
  position: number;
  title: string;
  url: string;
}

export function readGroups(records: Uint8Array[]) {
  const groups = new Map<string, { title: string; tabs: Tab[] }>();
  const headers = new Set<string>();
  let skipped = 0;
  function group(id: string) {
    if (!id) {
      throw new Error("Missing group ID");
    }
    if (!groups.has(id)) {
      groups.set(id, { title: "", tabs: [] });
    }
    return groups.get(id)!;
  }
  for (const record of records) {
    try {
      const payload = fields(record).strings.get(2);
      if (!payload) {
        throw new Error("Missing specifics");
      }
      const entity = fields(payload);
      const header = entity.strings.get(4),
        entry = entity.strings.get(5);
      if (header) {
        const id = entity.text(1);
        group(id).title = fields(header).text(2);
        headers.add(id);
      } else if (entry) {
        const tab = fields(entry);
        const url = tab.text(3);
        if (!url || /[\r\n]/.test(url)) {
          throw new Error("Missing URL");
        }
        group(tab.text(1)).tabs.push({
          position: tab.numbers.get(2) ?? 0,
          title: tab.text(4),
          url,
        });
      } else {
        skipped++;
      }
    } catch {
      skipped++;
    }
  }
  // A tab can precede its parent in storage. Resolve orphans only after the last record.
  let orphaned = 0;
  for (const [id, item] of groups) {
    if (!headers.has(id)) {
      orphaned += item.tabs.length;
      groups.delete(id);
    }
  }
  const result = [...groups.values()];
  for (const item of result) {
    item.tabs.sort((a, b) => a.position - b.position);
  }
  return { groups: result, skipped, orphaned };
}
