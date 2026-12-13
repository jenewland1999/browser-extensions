export async function copyTabUrls(tabs = chrome.tabs, clipboard = navigator.clipboard) {
  const windowTabs = await tabs.query({ currentWindow: true });
  const urls = windowTabs
    .sort((a, b) => a.index - b.index)
    .map((tab) => tab.pendingUrl || tab.url)
    .filter((url) => url);

  if (urls.length > 0) {
    await clipboard.writeText(urls.join("\n"));
  }

  return { copied: urls.length, skipped: windowTabs.length - urls.length };
}
