export interface Settings {
  origin: string;
  links: boolean;
  history: boolean;
}

export function instanceOrigin(value: string): string {
  const input = value.trim();
  const error = new Error("Enter an HTTPS hostname without a path, port, credentials or wildcard.");
  if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(input)) {
    throw error;
  }
  const host = input
    .replace(/^https:\/\//i, "")
    .replace(/\/$/, "")
    .toLowerCase();
  const labels = host.split(".");
  if (
    host.length > 253 ||
    labels.length < 2 ||
    !/[a-z]/.test(labels.at(-1) ?? "") ||
    labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  ) {
    throw error;
  }
  const url = new URL(input);
  if (url.hostname !== host) {
    throw error;
  }
  return url.origin;
}

export function parseSettings(value: unknown): Settings {
  if (
    !value ||
    typeof value !== "object" ||
    !("origin" in value) ||
    typeof value.origin !== "string" ||
    !("links" in value) ||
    typeof value.links !== "boolean" ||
    !("history" in value) ||
    typeof value.history !== "boolean"
  ) {
    throw Error("Invalid settings");
  }
  return { origin: instanceOrigin(value.origin), links: value.links, history: value.history };
}

export function redirectRules(origin: string): chrome.declarativeNetRequest.Rule[] {
  const site = instanceOrigin(origin);
  const prefix = "^" + site.replaceAll(".", "\\.") + "/";
  const regexSubstitution =
    site +
    "/now/nav/ui/classic/params/target/cmdb_ci_service_auto.do%3Fsys_id%3D\\1%26sysparm_stack%3Dno";
  return [
    "now/nav/ui/classic/params/target/%24csdm_app_service\\.do%3Fsys_id%3D([0-9a-fA-F]{32})(%26|$)",
    "\\$csdm_app_service\\.do\\?sys_id=([0-9a-fA-F]{32})(&|$)",
  ].map((pattern, index) => ({
    id: index + 1,
    priority: 1,
    action: { type: "redirect", redirect: { regexSubstitution } },
    condition: {
      regexFilter: prefix + pattern,
      resourceTypes: ["main_frame"],
      requestMethods: ["get"],
    },
  }));
}

export function scripts(settings: Settings): chrome.scripting.RegisteredContentScript[] {
  const matches = [instanceOrigin(settings.origin) + "/*"];
  const result: chrome.scripting.RegisteredContentScript[] = [];
  if (settings.history) {
    result.push({
      id: "history",
      js: ["redirect.js", "history.js"],
      matches,
      world: "MAIN",
      runAt: "document_start",
    });
  }
  if (settings.links) {
    result.push({
      id: "links",
      js: ["redirect.js", "content.js"],
      matches,
      allFrames: true,
      runAt: "document_start",
    });
  }
  return result;
}
