import {
  tabWindows,
  until,
  readingList,
  pageUrlModes,
  screenshotLimits,
  tesseraWorkspace,
} from "./browser-scenarios.ts";
import { setTimeout as wait } from "node:timers/promises";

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
    for (const [enabled, packages] of [
      [true, true],
      [true, false],
      [false, true],
    ] as const) {
      const reply = await chrome.runtime.sendMessage({
        type: "save-settings",
        settings: { ...DEFAULT_SETTINGS, enabled, packages },
      });
      if (
        reply.settings?.enabled !== enabled ||
        (await dnr.getEnabledRulesets()).length !== (enabled ? (packages ? 4 : 3) : 0)
      ) {
        throw Error("Rule state differs from stored choice");
      }
      for (const [path, expected] of [
        ["/package/react", packages ? "packages" : undefined],
        ["/~example", "users"],
        ["/org/example", "organizations"],
        ["/search?q=example", "search"],
        ["/settings/profile", undefined],
      ] as const) {
        const { matchedRules } = await dnr.testMatchOutcome({
          url: "https://www.npmjs.com" + path,
          type: "main_frame",
        });
        if (
          matchedRules.map((rule) => rule.rulesetId).join(",") !==
          (enabled && expected ? expected : "")
        ) {
          throw Error("Incorrect npm match for " + path);
        }
      }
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
  const scenarios: Record<string, (waitFor: typeof until) => Promise<void>> = {
    "copy-tab-urls": tabWindows,
    "reading-list-manager": readingList,
    "copy-page-url": pageUrlModes,
    "page-screenshot": screenshotLimits,
    tessera: tesseraWorkspace,
  };
  const scenario = scenarios[extension];
  if (scenario) {
    await evaluate(socket, `(${scenario.toString()})(${until.toString()})`);
  }
  if (extension === "tessera") {
    await command(socket, "Page.reload", {});
    for (let i = 0; i < 100; i++) {
      await wait(50);
      if (
        await evaluate(
          socket,
          'document.documentElement.dataset.extensionReady==="true" && document.body.innerText.includes("Example link") && document.body.innerText.includes("Browser checks")',
        )
      ) {
        break;
      }
      if (i === 99) {
        throw Error("Tessera workspace missing after reload");
      }
    }
  }
  console.log(extension, info);
}
