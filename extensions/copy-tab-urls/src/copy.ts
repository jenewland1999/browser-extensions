export async function copyTabUrls(
  tabs: {
    query(options: {
      currentWindow: true;
    }): Promise<Pick<chrome.tabs.Tab, "index" | "pendingUrl" | "url">[]>;
  } = chrome.tabs,
  clipboard: Pick<Clipboard, "writeText"> = navigator.clipboard,
) {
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
