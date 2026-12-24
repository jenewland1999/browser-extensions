import { parseSettings, redirectRules, scripts, type Settings } from "./settings.js";

async function clearRegistrations() {
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1, 2] });
  await chrome.scripting.unregisterContentScripts();
}

async function removeOtherHosts(keep?: string) {
  const { origins = [] } = await chrome.permissions.getAll();
  const obsolete = origins.filter((origin) => origin !== keep);
  if (obsolete.length) {
    await chrome.permissions.remove({ origins: obsolete });
  }
}

async function apply(settings: Settings | null) {
  const host = settings ? settings.origin + "/*" : undefined;
  try {
    await clearRegistrations();
    await removeOtherHosts(host);
    if (!settings || !host) {
      await chrome.storage.local.remove("settings");
      return;
    }
    if (!(await chrome.permissions.contains({ origins: [host] }))) {
      throw Error("Permission required");
    }
    const registrations = scripts(settings);
    if (registrations.length) {
      await chrome.scripting.registerContentScripts(registrations);
    }
    await chrome.declarativeNetRequest.updateDynamicRules({
      addRules: redirectRules(settings.origin),
    });
    await chrome.storage.local.set({ settings });
  } catch (error) {
    await Promise.allSettled([
      clearRegistrations(),
      removeOtherHosts(),
      chrome.storage.local.remove("settings"),
    ]);
    throw error;
  }
}

// Serialise settings changes and permission notifications, including our own removals.
let pending = Promise.resolve();
function enqueue(task: () => Promise<void>) {
  const operation = pending.then(task);
  pending = operation.catch(() => {
    console.error("Could not apply instance access. Check site permissions.");
  });
  return operation;
}

async function restore() {
  const { settings } = await chrome.storage.local.get("settings");
  let saved: Settings | null = null;
  if (settings) {
    try {
      saved = parseSettings(settings);
    } catch {
      console.warn("Discarding invalid settings.");
    }
  }
  await apply(saved);
}
chrome.runtime.onInstalled.addListener(() => {
  void enqueue(restore);
});
chrome.runtime.onStartup.addListener(() => {
  void enqueue(restore);
});
chrome.permissions.onRemoved.addListener(({ origins }) => {
  if (origins?.length) {
    void enqueue(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      if (
        settings &&
        !(await chrome.permissions.contains({ origins: [parseSettings(settings).origin + "/*"] }))
      ) {
        await apply(null);
      }
    });
  }
});
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (
    sender.url !== chrome.runtime.getURL("popup.html") ||
    !message ||
    typeof message !== "object" ||
    !("settings" in message)
  ) {
    return false;
  }
  const value = message.settings;
  void enqueue(async () => apply(value === null ? null : parseSettings(value))).then(
    () => reply(true),
    () => reply(false),
  );
  return true;
});
