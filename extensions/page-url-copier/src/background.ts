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
    if ((await chrome.runtime.sendMessage({ text })) !== true) throw new Error("Copy failed");
  } finally {
    await chrome.offscreen.closeDocument();
  }
}

let pending = Promise.resolve();

function copy(tab: chrome.tabs.Tab | undefined, includeQuery: boolean): void {
  // Serialise rapid shortcuts so they never compete for the offscreen document.
  pending = pending
    .then(async () => {
      const tabId = tab?.id;
      if (tabId === undefined) return;
      let badge = "!";
      try {
        if (tab?.url) {
          await writeClipboard(pageUrl(tab.url, includeQuery));
          badge = "✓";
        }
      } finally {
        await chrome.action.setBadgeText({ tabId, text: badge });
        setTimeout(() => {
          void chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        }, 1500);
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
