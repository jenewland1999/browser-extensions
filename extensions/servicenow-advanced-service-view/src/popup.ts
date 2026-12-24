import { instanceOrigin, parseSettings, type Settings } from "./settings.js";

function field(id: string) {
  const input = document.getElementById(id);
  if (!(input instanceof HTMLInputElement)) {
    throw Error("Missing input");
  }
  return input;
}
const instance = field("instance");
const links = field("links");
const history = field("history");
const status = document.querySelector('[role="status"]');
const form = document.querySelector("form");
const remove = document.querySelector("#remove");
if (!form || !status || !(remove instanceof HTMLButtonElement)) {
  throw Error("Missing settings controls");
}

function display(saved: Settings | null) {
  instance.value = saved?.origin ?? "";
  links.checked = saved?.links ?? true;
  history.checked = saved?.history ?? true;
}
async function update(enable: boolean) {
  const controls = document.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input,button");
  try {
    const settings = enable
      ? { origin: instanceOrigin(instance.value), links: links.checked, history: history.checked }
      : null;
    for (const control of controls) {
      control.disabled = true;
    }
    if (settings && !(await chrome.permissions.request({ origins: [settings.origin + "/*"] }))) {
      return "Access declined. Your previous settings are unchanged.";
    }
    if ((await chrome.runtime.sendMessage({ settings })) !== true) {
      return "Could not save settings. Check site access in Chrome.";
    }
    display(settings);
    return (
      (settings ? "Enabled." : "Disabled and forgotten.") +
      " Reload open tabs to finish applying changes."
    );
  } catch {
    return "Check the HTTPS origin and Chrome site permissions, then try again.";
  } finally {
    for (const control of controls) {
      control.disabled = false;
    }
  }
}

try {
  const { settings } = await chrome.storage.local.get("settings");
  display(settings ? parseSettings(settings) : null);
  status.textContent = settings
    ? "Enabled for " + instance.value
    : "Disabled. No instance configured.";
} catch {
  status.textContent = "Could not read settings. Disable and forget to reset.";
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  status.textContent = await update(true);
});
remove.addEventListener("click", async () => {
  status.textContent = await update(false);
});
document.documentElement.dataset["extensionReady"] = "true";
