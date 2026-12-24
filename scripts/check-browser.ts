// Evaluated in a disposable profile. Do not read or write a personal clipboard.
async function exercise(slug: string) {
  const visible = [
    ...document.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("button,input,select,textarea"),
  ].filter((el) => !el.disabled && el.getClientRects().length);
  if (!visible.length || !document.documentElement.lang || !document.title) {
    throw Error("Missing document metadata or controls");
  }
  const first = visible.find((el) => el.tabIndex >= 0);
  first?.focus();
  if (!first || document.activeElement !== first) {
    throw Error("No focusable control");
  }
  first.blur();
  if (slug === "servicenow-advanced-service-view") {
    const granted = await chrome.permissions.getAll();
    if (
      granted.origins?.length ||
      (await chrome.declarativeNetRequest.getDynamicRules()).length ||
      (await chrome.scripting.getRegisteredContentScripts()).length
    ) {
      throw Error("Unexpected access on first use");
    }
    const path = "./settings.js";
    const {
      redirectRules,
    }: typeof import("../extensions/servicenow-advanced-service-view/src/settings.ts") =
      await import(path);
    for (const rule of redirectRules("https://instance.example.org")) {
      const regex = rule.condition.regexFilter;
      if (
        !regex ||
        !(await chrome.declarativeNetRequest.isRegexSupported({ regex, requireCapturing: true }))
          .isSupported
      ) {
        throw Error("Unsupported navigation pattern");
      }
    }
  }
  if (slug === "npmjs-to-npmx") {
    const dnr = chrome.declarativeNetRequest;
    if ((await dnr.getEnabledRulesets()).length) {
      throw Error("Redirects enabled on install");
    }
    const modulePath = "./settings.js";
    const { DEFAULT_SETTINGS }: typeof import("../extensions/npmjs-to-npmx/src/settings.ts") =
      await import(modulePath);
    for (const enabled of [true, false]) {
      const reply = await chrome.runtime.sendMessage({
        type: "save-settings",
        settings: { ...DEFAULT_SETTINGS, enabled },
      });
      if (
        reply.settings?.enabled !== enabled ||
        (await dnr.getEnabledRulesets()).length !== (enabled ? 4 : 0)
      ) {
        throw Error("Rule state differs from stored choice");
      }
    }
  }
  if (slug === "reading-list-manager") {
    const modulePath = "./export.js";
    const {
      parseBookmarksHtml,
      createBookmarksHtml,
    }: typeof import("../extensions/reading-list-manager/src/export.ts") = await import(modulePath);
    const entries = [
      {
        title: "News & <articles>",
        url: "https://example.org/",
        hasBeenRead: true,
        creationTime: 1000,
      },
    ];
    const parsed = parseBookmarksHtml(createBookmarksHtml(entries));
    if (parsed.length !== 1 || !parsed[0]?.hasBeenRead || parsed[0].title !== entries[0]?.title) {
      throw Error("Reading list HTML round trip failed");
    }
  }
  if (slug === "copy-page-url") {
    const keys = [...document.querySelectorAll("kbd")];
    if (keys.length !== 2 || keys.some((k) => !k.textContent)) {
      throw Error("Missing shortcut status");
    }
  }
  if (slug === "tessera" && !document.querySelector("[data-welcome=guide]")) {
    throw Error("Onboarding unavailable");
  }
  if (
    slug === "export-saved-groups" &&
    !document.querySelector<HTMLInputElement>("#folder")?.webkitdirectory
  ) {
    throw Error("Missing folder picker");
  }
  if (slug === "copy-tab-urls" && !document.querySelector("[role=status]")) {
    throw Error("Missing clipboard feedback");
  }
  if (
    slug === "page-screenshot" &&
    document.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("button[data-capture]").length !== 2
  ) {
    throw Error("Missing capture action");
  }
  if (performance.getEntriesByType("resource").some((e) => /^https?:/.test(e.name))) {
    throw Error("Unexpected remote startup resource");
  }
  return { readyMs: Math.round(performance.now()), controls: visible.length };
}

export async function checkBrowser(
  extension: string,
  socket: WebSocket,
  command: typeof import("./smoke-chromium.ts").command,
  evaluate: typeof import("./smoke-chromium.ts").evaluate,
) {
  const info = await evaluate(socket, `(${exercise.toString()})(${JSON.stringify(extension)})`);
  const { nodes } = await command(socket, "Accessibility.getFullAXTree", {});
  const unnamed = nodes.filter(
    (n) =>
      !n.ignored &&
      ["button", "checkbox", "combobox", "slider", "textbox", "switch"].includes(
        n.role?.value ?? "",
      ) &&
      !n.name?.value,
  );
  if (unnamed.length) {
    throw new Error(`${extension} has unnamed controls: ${unnamed.map((n) => n.role?.value)}`);
  }
  console.log(extension, info);
}
