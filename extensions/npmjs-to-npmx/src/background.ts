import { getOmniboxUrl, escapeOmniboxText, getRedirectUrl } from "./redirect.js";
import { applySettings, getSettings, saveSettings, isSettings } from "./settings.js";

async function synchronizeRulesets() {
  await applySettings(await getSettings());
}

let settingsQueue = Promise.resolve();

function queueSettings<Result>(operation: () => Promise<Result>): Promise<Result> {
  const result = settingsQueue.then(operation, operation);
  settingsQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

chrome.runtime.onInstalled.addListener(
  () => void queueSettings(synchronizeRulesets).catch(() => undefined),
);
chrome.runtime.onStartup.addListener(
  () => void queueSettings(synchronizeRulesets).catch(() => undefined),
);

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (
    sender.url !== chrome.runtime.getURL("popup.html") ||
    !message ||
    typeof message !== "object" ||
    !("type" in message)
  ) {
    return false;
  }
  if (message.type === "health") {
    sendResponse({ ready: true });
    return false;
  }
  if (
    message.type !== "save-settings" ||
    !("settings" in message) ||
    !isSettings(message.settings)
  ) {
    return false;
  }
  void queueSettings(() => saveSettings(message.settings))
    .then((settings) => sendResponse({ settings }))
    .catch((error: unknown) =>
      sendResponse({
        error: error instanceof Error ? error.message : "Could not save settings.",
      }),
    );
  return true;
});

chrome.webNavigation.onHistoryStateUpdated.addListener(
  async ({ frameId, tabId, url, documentId }) => {
    if (frameId !== 0) {
      return;
    }

    const destination = getRedirectUrl(url, await getSettings());
    if (destination) {
      await chrome.tabs
        .sendMessage(tabId, { type: "redirect", url: destination, source: url }, { documentId })
        .catch(() => {});
    }
  },
  {
    url: ["npmjs.com", "www.npmjs.com"].map((hostEquals) => ({
      hostEquals,
      schemes: ["http", "https"],
    })),
  },
);

chrome.omnibox.setDefaultSuggestion({
  description: "Open npm packages on npmx. Prefix with search, s, or ? to search.",
});

chrome.omnibox.onInputChanged.addListener((value, suggest) => {
  const query = value.trim();
  if (!query) {
    return suggest([]);
  }

  const escaped = escapeOmniboxText(query);
  suggest([
    {
      content: query,
      description: `Open package <match>${escaped}</match> on npmx`,
    },
    {
      content: `search ${query}`,
      description: `Search npmx for <match>${escaped}</match>`,
    },
  ]);
});

chrome.omnibox.onInputEntered.addListener((value, disposition) => {
  const url = getOmniboxUrl(value);
  if (disposition === "currentTab") {
    chrome.tabs.update({ url });
  } else {
    chrome.tabs.create({ active: disposition !== "newBackgroundTab", url });
  }
});
