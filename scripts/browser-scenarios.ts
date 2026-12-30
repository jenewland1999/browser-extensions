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
  const {
    createBookmarksHtml,
    parseBookmarksHtml,
  }: typeof import("../extensions/reading-list-manager/src/export.ts") = await import(modulePath);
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
  const parsed = parseBookmarksHtml(
    '<a href="https://example.org/" reading_list_read="TRUE">A</a><a href="https://example.org/">B</a><a href="file:///test">C</a>',
  );
  if (parsed.total !== 3 || parsed.entries.length !== 1 || !parsed.entries[0]?.hasBeenRead) {
    throw Error("Incorrect import counts or read state");
  }
  async function clear(answer: boolean) {
    remove.click();
    const dialog = document.querySelector("dialog")!;
    await waitFor(() => dialog.open, "Missing clear prompt");
    if (document.activeElement !== dialog.querySelector("[value=cancel]")) {
      throw Error("Cancel should have focus");
    }
    dialog.querySelector<HTMLButtonElement>(answer ? "[value=clear]" : "[value=cancel]")!.click();
    await verify(answer ? [] : entries);
  }
  await clear(false);
  await clear(true);
  await restore(backup);
  await restore(backup);
  await clear(true);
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
  const viewportPath = "./viewport-elements.js";
  const {
    setViewportElementsForCapture,
    restoreViewportElements,
  }: typeof import("../extensions/page-screenshot/src/viewport-elements.ts") = await import(
    viewportPath
  );
  const container = document.createElement("div");
  container.style.cssText = "height:100px;overflow:auto";
  container.innerHTML =
    '<div style="height:200px"></div><div style="position:sticky;top:0;height:25px">Sticky</div><div style="height:300px"></div>';
  document.body.append(container);
  const sticky = container.children[1]!;
  const relativeTop = () =>
    sticky.getBoundingClientRect().top - container.getBoundingClientRect().top;
  try {
    container.scrollTop = 250;
    if (relativeTop() !== 0) {
      throw Error("Sticky fixture did not stick");
    }
    setViewportElementsForCapture("first");
    container.scrollTop = 175;
    setViewportElementsForCapture("middle");
    if (relativeTop() !== 25 || getComputedStyle(sticky).opacity !== "1") {
      throw Error("Missing sticky content");
    }
    container.scrollTop = 250;
    setViewportElementsForCapture("last");
    if (relativeTop() !== -50) {
      throw Error("Sticky content repeated");
    }
    restoreViewportElements();
    if (relativeTop() !== 0) {
      throw Error("Sticky positioning not restored");
    }
  } finally {
    restoreViewportElements();
    container.remove();
  }
  const frame = document.createElement("iframe");
  frame.width = "640";
  frame.height = "480";
  document.body.append(frame);
  try {
    const doc = frame.contentDocument!;
    doc.body.style.margin = "0";
    const limit = frame.clientHeight * 96;
    for (const height of [limit, limit + 1]) {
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
      if (height === limit) {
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
            error.message.includes("96") &&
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
  click("[data-welcome=guide]");
  for (let step = 0; step < 4; step++) {
    if (
      !document.querySelector<HTMLElement>(".welcome-copy")?.inert ||
      !document.activeElement?.matches("[data-guide=next]")
    ) {
      throw Error("Guide focus lost");
    }
    click("[data-guide=next]");
  }
  const inspector = document.querySelector<HTMLElement>("#panel")!;
  if (inspector.inert) {
    throw Error("Open inspector is inert");
  }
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
  const close = document.querySelector<HTMLButtonElement>("#close-panel")!;
  if (inspector.inert) {
    click("#settings");
  }
  close.focus();
  close.click();
  if (!inspector.inert || document.activeElement?.id !== "settings") {
    throw Error("Inspector focus not restored");
  }
  click("#settings");
  click("#import-data");
  let nested: unknown = { type: "link", url: "https://example.org/" };
  for (let i = 0; i < 17; i++) {
    nested = { type: "section", children: [nested] };
  }
  const deep = new DataTransfer();
  deep.items.add(
    new File([JSON.stringify({ version: 1, sections: [nested] })], "deep.json", {
      type: "application/json",
    }),
  );
  input.files = deep.files;
  input.dispatchEvent(new Event("change"));
  await waitFor(
    () =>
      document.querySelector("#import-error-message")?.textContent?.includes("16-level") === true,
    "Missing depth warning",
  );
  if (!apply.disabled || !(await stored("Example link"))) {
    throw Error("Deep import was not blocked");
  }
}
