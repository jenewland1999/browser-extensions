import { pageUrl } from "./url.js";

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  // Older Chromium service workers need a document to perform the copy.
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.CLIPBOARD],
      justification: "Copy the requested page URL to the clipboard",
    });
  }
  try {
    if ((await chrome.runtime.sendMessage({ text })) !== true) {
      throw new Error("Copy failed");
    }
  } finally {
    await chrome.offscreen.closeDocument();
  }
}

const resets = new Map<number, ReturnType<typeof setTimeout>>();

async function checkShortcuts() {
  const commands = await chrome.commands.getAll();
  const missing = ["copy-url", "copy-full-url"].filter(
    (name) => !commands.some((command) => command.name === name && command.shortcut),
  );
  const title = missing.length
    ? "Assign " +
      missing
        .map(
          (name) =>
            commands.find((command) => command.name === name)?.description ||
            (name === "copy-url"
              ? "Copy page URL without the query string"
              : "Copy page URL with the query string"),
        )
        .join(" and ") +
      " at chrome://extensions/shortcuts"
    : "Copy Page URL";
  await chrome.action.setTitle({ title });
  await chrome.action.setBadgeText({ text: missing.length ? "?" : "" });
}

chrome.runtime.onInstalled.addListener(checkShortcuts);
chrome.runtime.onStartup.addListener(checkShortcuts);
chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(resets.get(tabId));
  resets.delete(tabId);
});

let pending = Promise.resolve();

function copy(tab: chrome.tabs.Tab | undefined, includeQuery: boolean): void {
  void checkShortcuts();
  // Serialise rapid shortcuts so they never compete for the offscreen document.
  pending = pending
    .then(async () => {
      const tabId = tab?.id;
      if (tabId === undefined) {
        return;
      }
      let badge = "!";
      try {
        if (tab?.url) {
          await writeClipboard(pageUrl(tab.url, includeQuery));
          badge = "✓";
        }
      } finally {
        clearTimeout(resets.get(tabId));
        resets.delete(tabId);
        await chrome.action.setBadgeText({ tabId, text: badge });
        resets.set(
          tabId,
          setTimeout(() => {
            resets.delete(tabId);
            void chrome.action.setBadgeText({ tabId }).catch(() => {});
          }, 1500),
        );
      }
    })
    .catch(() => {});
}

chrome.action.onClicked.addListener((tab) => copy(tab, false));
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "copy-url" || command === "copy-full-url") {
    copy(tab, command === "copy-full-url");
  }
});
