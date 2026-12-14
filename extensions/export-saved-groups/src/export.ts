import { savedRecords } from "./leveldb.js";
import { readGroups } from "./groups.js";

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
    const { groups, skipped } = readGroups(await savedRecords(files));
    const urls = groups.flatMap((group) => group.tabs.map((tab) => tab.url));
    if (!urls.length) {
      status.textContent =
        "No saved tab URLs found. Check the profile and folder. This browser may use a different storage format.";
      return;
    }
    status.textContent =
      `${groups.length} groups · ${urls.length} URLs` +
      (skipped ? ` · Skipped ${skipped} unreadable records` : "");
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
        status.textContent = `Copied ${urls.length} URLs from ${groups.length} groups.`;
      } catch {
        status.textContent = "Clipboard unavailable. Save the grouped JSON instead.";
      }
    };
    section.hidden = false;
  } catch {
    status.textContent =
      "Couldn’t read this snapshot. Check that the browser was closed when you copied the folder.";
  } finally {
    folder.disabled = false;
    folder.value = "";
  }
});
document.documentElement.dataset["extensionReady"] = "true";
