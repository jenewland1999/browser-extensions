import { copyTabUrls } from "./copy.js";

const button = document.querySelector("button")!;
const status = document.querySelector<HTMLElement>("#status")!;

async function copy(): Promise<void> {
  if (button.ariaDisabled === "true") {
    return;
  }
  button.ariaDisabled = "true";
  status.textContent = "Copying URLs…";
  try {
    const { copied, skipped } = await copyTabUrls();
    if (copied === 0) {
      status.textContent = "No tab URLs available.";
      button.textContent = "Try again";
      return;
    }

    const summary = `Copied ${copied} ${copied === 1 ? "URL" : "URLs"}`;
    status.textContent = skipped
      ? `${summary}. Skipped ${skipped} ${skipped === 1 ? "tab" : "tabs"} without a URL.`
      : `${summary} from this window.`;
    button.textContent = "Copy again";
  } catch {
    status.textContent = "Couldn’t copy tab URLs.";
    button.textContent = "Try again";
  } finally {
    button.ariaDisabled = "false";
  }
}

button.addEventListener("click", copy);

// Opening popup.html as a regular tab should never overwrite the clipboard.
if (chrome.extension.getViews({ type: "popup" }).includes(window)) {
  if (document.hasFocus()) {
    void copy();
  } else {
    window.addEventListener("focus", copy, { once: true });
  }
}

document.documentElement.dataset["extensionReady"] = "true";
