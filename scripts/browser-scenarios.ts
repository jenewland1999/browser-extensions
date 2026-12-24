// Each function runs in a built extension page inside a fresh, disposable Chrome profile.
// Keep browser-side helpers inside the function so Runtime.evaluate can serialise them.
export async function until(condition: () => boolean | Promise<boolean>, message: string) {
  const deadline = performance.now() + 3000;
  do {
    if (await condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (performance.now() < deadline);
  throw Error(message);
}

export async function tabWindows() {
  const modulePath = "./copy.js";
  const { copyTabUrls }: typeof import("../extensions/copy-tab-urls/src/copy.ts") = await import(
    modulePath
  );
  const urls = ["https://first.test/", "https://second.test/"];
  const other = await chrome.windows.create({ url: "https://other.test/", focused: false });
  const current = await chrome.windows.getCurrent();
  const first = await chrome.tabs.create({ windowId: current.id, url: urls[0], active: false });
  const second = await chrome.tabs.create({ windowId: current.id, url: urls[1], active: false });
  if (first.id === undefined || second.id === undefined || other?.id === undefined) {
    throw Error("Cannot create tab fixtures");
  }
  async function verify(expected: string[]) {
    let text = "";
    await copyTabUrls(chrome.tabs, {
      writeText: async (value) => {
        text = value;
      },
    });
    const actual = text.split("\n").filter((url) => url.endsWith(".test/"));
    if (actual.join() !== expected.join()) {
      throw Error("Unexpected tab order or cross-window URL: " + actual.join());
    }
  }
  await verify(urls);
  await chrome.tabs.move(second.id, { index: first.index });
  await verify([...urls].reverse());
  await chrome.windows.remove(other.id);
  // Chrome persists this group in its own format. Verify it after shutdown.
  await chrome.tabs.group({ tabIds: [second.id, first.id] });
}

export async function readingList(waitFor: typeof until) {
  const modulePath = "./export.js";
  const { createBookmarksHtml }: typeof import("../extensions/reading-list-manager/src/export.ts") =
    await import(modulePath);
  const entries = [true, false].map((hasBeenRead, index) => ({
    url: "https://example.org/" + index,
    title: "Example " + index,
    hasBeenRead,
  }));
  const remove = document.querySelector<HTMLButtonElement>("#delete")!;
  const input = document.querySelector<HTMLInputElement>("#import-file")!;
  const importButton = document.querySelector<HTMLButtonElement>("#import")!;
  async function verify(expected: typeof entries) {
    await waitFor(() => !importButton.disabled, "Reading List action did not finish");
    const actual = await chrome.readingList.query({});
    if (
      actual.length !== expected.length ||
      expected.some(
        (e) =>
          !actual.some(
            (a) => a.url === e.url && a.title === e.title && a.hasBeenRead === e.hasBeenRead,
          ),
      )
    ) {
      throw Error("Unexpected Reading List contents");
    }
  }
  await verify([]);
  const initial = new File(
    [createBookmarksHtml(entries.map((entry) => ({ ...entry, creationTime: 1000 })))],
    "initial.html",
    { type: "text/html" },
  );
  async function restore(file: File) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
    await verify(entries);
  }
  await restore(initial);
  const backup = new File(
    [createBookmarksHtml(await chrome.readingList.query({}))],
    "backup.html",
    { type: "text/html" },
  );
  const confirm = window.confirm;
  try {
    let prompts = 0;
    for (const answer of [false, true]) {
      window.confirm = () => {
        prompts++;
        return answer;
      };
      remove.click();
      await verify(answer ? [] : entries);
    }
    if (prompts !== 2) {
      throw Error("Expected confirmation before each clear");
    }
    await restore(backup);
    await restore(backup);
    remove.click();
    await verify([]);
  } finally {
    window.confirm = confirm;
  }
}

export async function pageUrlModes() {
  const path = "./url.js";
  const { pageUrl }: typeof import("../extensions/copy-page-url/src/url.ts") = await import(path);
  const url = "https://example.org/?sample=yes#part?keep";
  if (pageUrl(url, false) !== "https://example.org/#part?keep" || pageUrl(url, true) !== url) {
    throw Error("Unexpected URL copied");
  }
  const commands = await chrome.commands.getAll();
  for (const id of ["copy-url", "copy-full-url"]) {
    const command = commands.find((c) => c.name === id);
    if (
      !command ||
      document.getElementById(id)?.textContent !== (command.shortcut || "Unassigned")
    ) {
      throw Error("Incorrect shortcut assignment");
    }
  }
}

export async function screenshotLimits(waitFor: typeof until) {
  const path = "./capture.js";
  const {
    validateFullPage,
    createCaptureTiles,
  }: typeof import("../extensions/page-screenshot/src/capture.ts") = await import(path);
  const frame = document.createElement("iframe");
  frame.width = "640";
  frame.height = "480";
  document.body.append(frame);
  try {
    const doc = frame.contentDocument!;
    doc.body.style.margin = "0";
    for (const height of [10000, 10001]) {
      doc.body.style.height = height + "px";
      const metrics = {
        width: doc.documentElement.scrollWidth,
        height: doc.documentElement.scrollHeight,
        viewportWidth: frame.clientWidth,
        viewportHeight: frame.clientHeight,
        scrollX: 0,
        scrollY: 0,
      };
      if (metrics.height !== height) {
        throw Error("Incorrect fixture height");
      }
      if (height === 10000) {
        validateFullPage(metrics);
        if (createCaptureTiles(metrics).length < 2) {
          throw Error("Missing full-page tiles");
        }
      } else {
        try {
          validateFullPage(metrics);
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.includes("10,000") &&
            error.message.includes("Viewport")
          ) {
            continue;
          }
          throw error;
        }
        throw Error("Oversized capture accepted");
      }
    }
  } finally {
    frame.remove();
  }
  const format = document.querySelector<HTMLSelectElement>("#format")!;
  for (const value of ["jpeg", "webp", "png"]) {
    format.value = value;
    format.dispatchEvent(new Event("change"));
    const quality = document.querySelector<HTMLInputElement>("#quality")!;
    await waitFor(
      async () =>
        quality.disabled === (value === "png") &&
        (await chrome.storage.local.get("format"))["format"] === value,
      "Incorrect quality control for " + value,
    );
  }
}

export async function tesseraWorkspace(waitFor: typeof until) {
  function click(selector: string) {
    document.querySelector<HTMLButtonElement>(selector)!.click();
  }
  function enter(name: string, value: string) {
    const field = document.querySelector<HTMLInputElement>('input[name="' + name + '"]')!;
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  click("[data-welcome=choices]");
  click("[data-welcome=create]");
  enter("name", "Browser checks");
  click("#add-link");
  enter("url", "https://example.org/");
  enter("name", "Example link");
  async function stored(name: string) {
    const data = JSON.stringify(await chrome.storage.local.get("structuredStartData"));
    return (
      data.includes("Browser checks") &&
      data.includes(name) &&
      data.includes("https://example.org/")
    );
  }
  await waitFor(() => stored("Example link"), "Workspace was not saved");

  // Intercept the generated download in this tab, keeping the real JSON and importer.
  let url = "";
  const clickLink = HTMLAnchorElement.prototype.click;
  try {
    HTMLAnchorElement.prototype.click = function () {
      url = this.href;
    };
    click("#export-data");
  } finally {
    HTMLAnchorElement.prototype.click = clickLink;
  }
  if (!url.startsWith("blob:")) {
    throw Error("Missing Tessera backup");
  }
  const backup = await (await fetch(url)).blob();
  enter("name", "After export");
  await waitFor(() => stored("After export"), "Workspace edit missing");
  click("#import-data");
  const input = document.querySelector<HTMLInputElement>("#import-file")!;
  const transfer = new DataTransfer();
  transfer.items.add(new File([backup], "workspace.json", { type: "application/json" }));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change"));
  const apply = document.querySelector<HTMLButtonElement>("#confirm-import")!;
  await waitFor(() => !apply.disabled, "Backup preview failed");
  const confirm = window.confirm;
  try {
    let prompted = false;
    window.confirm = () => {
      prompted = true;
      return false;
    };
    apply.click();
    if (!prompted || !(await stored("After export"))) {
      throw Error("Cancelled import changed workspace");
    }
    window.confirm = () => true;
    apply.click();
    await waitFor(() => stored("Example link"), "Backup was not restored");
  } finally {
    window.confirm = confirm;
  }
}
