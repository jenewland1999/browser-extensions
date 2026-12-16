async function refreshShortcuts() {
  const commands = await chrome.commands.getAll();
  for (const key of document.querySelectorAll("kbd")) {
    key.textContent = commands.find((command) => command.name === key.id)?.shortcut || "Unassigned";
  }
  document.documentElement.dataset["extensionReady"] = "true";
}
document
  .querySelector("button")!
  .addEventListener(
    "click",
    () => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" }),
  );
window.addEventListener("focus", () => void refreshShortcuts());
void refreshShortcuts();
