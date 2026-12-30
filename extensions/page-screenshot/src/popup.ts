import {
  defaultSettings,
  normalizeSettings,
  type CaptureSettings,
  type ScreenshotFormat,
} from "./capture.js";

type CaptureType = "viewport" | "full-page";
function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing popup element: ${selector}`);
  }
  return element;
}

const status = requireElement<HTMLParagraphElement>("#status");
const askWhere = requireElement<HTMLInputElement>("#ask-where");
const format = requireElement<HTMLSelectElement>("#format");
const filenameTemplate = requireElement<HTMLInputElement>("#filename-template");
const qualityField = requireElement<HTMLLabelElement>("#quality-field");
const quality = requireElement<HTMLInputElement>("#quality");
const qualityValue = requireElement<HTMLOutputElement>("#quality-value");
const qualityNote = requireElement<HTMLElement>("#quality-note");
const configureShortcuts = requireElement<HTMLButtonElement>("#configure-shortcuts");
const buttons = [...document.querySelectorAll<HTMLButtonElement>("button[data-capture]")];

const cancel = requireElement<HTMLButtonElement>("#cancel");
cancel.addEventListener("click", async () => {
  cancel.hidden = true;
  const response = (await chrome.runtime.sendMessage({ type: "cancel" })) as
    | { cancelled?: boolean }
    | undefined;
  if (response?.cancelled === false) {
    status.classList.remove("error");
    status.textContent = "Too late to cancel. The image is already being saved.";
  }
});
let capturing = false;
let fullPageAvailable = false;

function updateButtons(): void {
  for (const button of buttons) {
    button.disabled =
      capturing || (button.dataset["capture"] === "full-page" && !fullPageAvailable);
  }
}

async function checkHeight(): Promise<void> {
  const note = requireElement<HTMLElement>("#height-note");
  if (!chrome.extension.getViews({ type: "popup" }).includes(window)) {
    note.textContent = "Open the toolbar popup on a website to check its height.";
    return;
  }
  try {
    const result: { available: boolean; scaled?: boolean; error?: string } =
      await chrome.runtime.sendMessage({
        type: "check-full-page",
        settings: { format: format.value },
      });
    fullPageAvailable = result.available === true;
    note.textContent = fullPageAvailable
      ? result.scaled
        ? "Scaled down to fit one image"
        : "Full resolution"
      : (result.error ?? "Cannot measure this page.");
  } catch {
    note.textContent = "Cannot measure this page. Reopen the popup to retry.";
  }
  updateButtons();
}

function renderSettings(settings: CaptureSettings): void {
  askWhere.checked = settings.askWhereToSave;
  format.value = settings.format;
  filenameTemplate.value = settings.filenameTemplate;
  quality.value = String(settings.quality);
  qualityValue.value = `${settings.quality}%`;
  const lossless = settings.format === "png";
  qualityField.hidden = lossless;
  quality.disabled = lossless;
  qualityNote.textContent = `Applied to ${settings.format === "jpeg" ? "JPEG" : "WebP"} files`;
}

async function loadSettings(): Promise<void> {
  const stored = (await chrome.storage.local.get(defaultSettings)) as CaptureSettings;
  renderSettings(normalizeSettings(stored));
}

async function saveSettings(): Promise<CaptureSettings> {
  const settings = normalizeSettings({
    askWhereToSave: askWhere.checked,
    filenameTemplate: filenameTemplate.value,
    format: format.value as ScreenshotFormat,
    quality: Number(quality.value),
  });
  await chrome.storage.local.set(settings);
  renderSettings(settings);
  return settings;
}

for (const button of buttons) {
  button.addEventListener("click", async () => {
    const captureType = button.dataset["capture"] as CaptureType;
    capturing = true;
    updateButtons();
    status.classList.remove("error");
    status.textContent = "Capturing...";

    try {
      const settings = await saveSettings();
      cancel.hidden = captureType !== "full-page";
      const response = (await chrome.runtime.sendMessage({
        type: "capture",
        captureType,
        settings,
      })) as { error?: string; started?: boolean };
      if (response.error) {
        throw new Error(response.error);
      }
      status.textContent = response.started ? "Download requested." : "Screenshot failed.";
    } catch (error) {
      status.classList.add("error");
      status.textContent = error instanceof Error ? error.message : "Screenshot failed.";
    } finally {
      cancel.hidden = true;
      capturing = false;
      updateButtons();
    }
  });
}

for (const control of [askWhere, format, quality, filenameTemplate]) {
  control.addEventListener("change", () => void saveSettings());
}
format.addEventListener("change", () => void checkHeight());
quality.addEventListener("input", () => void saveSettings());
configureShortcuts.addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});

void Promise.all([loadSettings().then(checkHeight), chrome.commands.getAll()]).then(
  ([, commands]) => {
    for (const command of commands) {
      const suffix = command.name === "capture-viewport" ? "viewport" : "full-page";
      const shortcut = requireElement<HTMLElement>(`#shortcut-${suffix}`);
      shortcut.textContent = command.shortcut ?? "";
      shortcut.hidden = !command.shortcut;
    }
    document.documentElement.dataset["extensionReady"] = "true";
  },
);

function showDownloadOutcome(outcome: { cancelled?: boolean; error?: string }): void {
  status.classList.toggle("error", !outcome.cancelled);
  status.textContent = outcome.cancelled
    ? "Save cancelled."
    : (outcome.error ?? "Screenshot failed.");
}

// A save can be cancelled or fail after the capture finished.
chrome.runtime.onMessage.addListener((message: { type?: string }, sender) => {
  if (sender.id === chrome.runtime.id && message?.type === "download-result") {
    showDownloadOutcome(message as { cancelled?: boolean; error?: string });
  }
  return false;
});

void chrome.runtime
  .sendMessage({ type: "capture-result" })
  .then(
    (response: { error?: string; started?: boolean; running?: boolean; cancelled?: boolean }) => {
      if (response.running) {
        cancel.hidden = false;
      }
      if (response.error || response.cancelled) {
        showDownloadOutcome(response);
      } else if (response.started) {
        status.textContent = "Download requested.";
      }
    },
  );
