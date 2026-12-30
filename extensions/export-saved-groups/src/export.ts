import { savedRecords } from "./leveldb.js";
import { countLabel, readGroups } from "./groups.js";

const folder = document.querySelector("input")!;
const status = document.querySelector<HTMLElement>("#status")!;
const section = document.querySelector("section")!;
const list = document.querySelector("#list")!;
const save = document.querySelector<HTMLButtonElement>("#save")!;
const copy = document.querySelector<HTMLButtonElement>("#copy")!;

folder.addEventListener("change", async () => {
  const files = Array.from(folder.files ?? []);
  section.hidden = true;
  list.replaceChildren();
  save.onclick = copy.onclick = null;
  folder.disabled = true;
  status.textContent = "Reading snapshot…";
  try {
    if (!files.length || files.some((file) => file.webkitRelativePath.split("/").length !== 2)) {
      status.textContent = "Select only the copied LevelDB folder.";
      return;
    }
    if (files.reduce((sum, file) => sum + file.size, 0) > 256 * 1024 * 1024) {
      status.textContent = "Snapshot exceeds the 256 MiB processing limit.";
      return;
    }
    const { groups, skipped, orphaned } = readGroups(await savedRecords(files));
    const urls = groups.flatMap((group) => group.tabs.map((tab) => tab.url));
    const warnings = [
      orphaned ? `Excluded ${countLabel(orphaned, "tab")} without a saved group.` : "",
      skipped ? `Skipped ${countLabel(skipped, "unreadable record")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (!urls.length) {
      status.textContent =
        "No saved tab URLs found. Check the profile and folder. This browser may use a different storage format. " +
        warnings;
      return;
    }
    status.textContent =
      `${countLabel(groups.length, "group")} · ${countLabel(urls.length, "URL")} ${warnings}`.trim();
    for (const group of groups) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = `${group.title || "Untitled group"} (${group.tabs.length})`;
      const items = document.createElement("ol");
      for (const tab of group.tabs) {
        const item = document.createElement("li");
        item.textContent = tab.url;
        items.append(item);
      }
      details.append(summary, items);
      list.append(details);
    }
    save.onclick = () => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(groups, null, 2)], { type: "application/json" }),
      );
      link.download = "saved-tab-groups.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(urls.join("\n"));
        status.textContent =
          `Copied ${countLabel(urls.length, "URL")} from ${countLabel(groups.length, "group")}. ${warnings}`.trim();
      } catch {
        status.textContent = "Clipboard unavailable. Save the grouped JSON instead. " + warnings;
      }
    };
    section.hidden = false;
  } catch {
    status.textContent =
      "Snapshot incomplete, damaged or unsupported. Quit Chrome and copy the entire LevelDB folder again. No export was created.";
  } finally {
    folder.disabled = false;
    folder.value = "";
  }
});
document.documentElement.dataset["extensionReady"] = "true";
