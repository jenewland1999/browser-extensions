import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  instanceOrigin,
  parseSettings,
  redirectRules,
  scripts,
  type Settings,
} from "#built/settings.js";

const origin = "https://instance.example.org";
const id = "0123456789abcdef".repeat(2);
const path = "/now/nav/ui/classic/params/target/";
const raw = origin + "/$csdm_app_service.do?sys_id=" + id;
const wrapped = origin + path + "%24csdm_app_service.do%3Fsys_id%3D" + id;
const advanced =
  origin + path + "cmdb_ci_service_auto.do%3Fsys_id%3D" + id + "%26sysparm_stack%3Dno";
const settings = { origin, links: true, history: true };

test("accepts a single HTTPS hostname and rejects paths, wildcards, ports and credentials", () => {
  assert.equal(instanceOrigin(" HTTPS://Instance.EXAMPLE.org/ "), origin);
  for (const input of [
    "",
    "http://example.org",
    "https://*.example.org",
    "https://a@b.example.org",
    origin + ":8443",
    origin + "/x",
    origin + "?secret",
    origin + "#part",
    "https://127.0.0.1",
    "https://a..example.org",
  ]) {
    assert.throws(() => instanceOrigin(input));
  }
  assert.throws(() => parseSettings({ ...settings, history: 1 }));
  assert.throws(() => parseSettings({ origin }));
});

test("dynamic rules and classic scripts share the same exact-origin redirects", () => {
  const rewrite: (value: string) => string | null = runInNewContext(
    readFileSync("dist/redirect.js", "utf8") + "\ngetAdvancedApplicationServiceUrl;",
    { location: new URL(origin), URL, URLSearchParams },
  );
  const rules = redirectRules(origin);
  function redirect(input: string) {
    for (const rule of rules) {
      const expression = new RegExp(rule.condition.regexFilter ?? "(?!)", "i");
      const match = expression.exec(input);
      if (match?.[1]) {
        return rule.action.redirect?.regexSubstitution?.replace("\\1", match[1]);
      }
    }
    return null;
  }
  for (const source of [raw, wrapped, raw + "&extra=1", wrapped + "%26extra%3D1"]) {
    assert.equal(rewrite(source), advanced);
    assert.equal(redirect(source), advanced);
  }
  for (const source of [
    raw + "f",
    wrapped + "f",
    raw.replace("instance", "other"),
    advanced,
    raw.replace("https:", "http:"),
    raw.replace("example.org", "exampleXorg"),
    raw.replace(id, "bad"),
  ]) {
    assert.equal(rewrite(source), null);
    assert.equal(redirect(source), null);
  }
  for (const rule of rules) {
    assert.deepEqual(rule.condition.resourceTypes, ["main_frame"]);
    assert.deepEqual(rule.condition.requestMethods, ["get"]);
  }
});

test("each optional feature has an independent document-start registration", () => {
  assert.deepEqual(scripts({ ...settings, links: false, history: false }), []);
  assert.deepEqual(
    scripts({ ...settings, links: false }).map((s) => s.id),
    ["history"],
  );
  assert.deepEqual(
    scripts({ ...settings, history: false }).map((s) => s.id),
    ["links"],
  );
  for (const script of scripts(settings)) {
    assert.deepEqual(script.matches, [origin + "/*"]);
    assert.equal(script.runAt, "document_start");
    for (const file of script.js ?? []) {
      assert.doesNotMatch(readFileSync("dist/" + file, "utf8"), /\b(?:export|import)\b/);
    }
  }
});

test("replaces grants, clears revoked settings and rolls back a failed registration", async (t) => {
  let onMessage:
    | ((message: unknown, sender: { url: string }, reply: (value: boolean) => void) => boolean)
    | undefined;
  let onRemoved: ((change: { origins: string[] }) => void) | undefined;
  let saved: Settings | undefined;
  let registrations: chrome.scripting.RegisteredContentScript[] = [];
  let rules: chrome.declarativeNetRequest.Rule[] = [];
  let fail = false;
  const grants = new Set([origin + "/*"]);
  const noop = { addListener() {} };
  const mock = {
    runtime: {
      getURL: (path: string) => path,
      onStartup: noop,
      onInstalled: noop,
      onMessage: {
        addListener(listener: typeof onMessage) {
          onMessage = listener;
        },
      },
    },
    permissions: {
      getAll: async () => ({ origins: [...grants] }),
      contains: async ({ origins }: { origins: string[] }) => origins.every((o) => grants.has(o)),
      remove: async ({ origins }: { origins: string[] }) => {
        for (const host of origins) {
          grants.delete(host);
        }
        onRemoved?.({ origins });
        return true;
      },
      onRemoved: {
        addListener(listener: typeof onRemoved) {
          onRemoved = listener;
        },
      },
    },
    storage: {
      local: {
        get: async () => ({ settings: saved }),
        set: async (value: { settings: Settings }) => {
          saved = value.settings;
        },
        remove: async () => {
          saved = undefined;
        },
      },
    },
    scripting: {
      unregisterContentScripts: async () => {
        registrations = [];
      },
      registerContentScripts: async (list: typeof registrations) => {
        registrations = list;
      },
    },
    declarativeNetRequest: {
      updateDynamicRules: async ({ addRules }: { addRules?: typeof rules }) => {
        if (addRules && fail) {
          throw Error("Rejected");
        }
        rules = addRules ?? [];
      },
    },
  };
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: mock });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "chrome");
  });
  await import("#built/background.js");
  assert.ok(onMessage);
  assert.equal(
    onMessage({ settings }, { url: "other" }, () => assert.fail()),
    false,
  );
  const save = (value: Settings | null) =>
    new Promise<boolean>((resolve) =>
      onMessage?.({ settings: value }, { url: "popup.html" }, resolve),
    );
  assert.equal(await save(settings), true);
  const next = { ...settings, origin: "https://second.example.org" };
  grants.add(next.origin + "/*");
  assert.equal(await save(next), true);
  assert.deepEqual([...grants], [next.origin + "/*"]);
  assert.equal(registrations.length, 2);
  assert.equal(rules.length, 2);
  assert.deepEqual(saved, next);
  await mock.permissions.remove({ origins: [...grants] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved, undefined);
  assert.equal(rules.length, 0);
  assert.equal(registrations.length, 0);
  grants.add(origin + "/*");
  fail = true;
  assert.equal(await save(settings), false);
  assert.equal(grants.size, 0);
  assert.equal(registrations.length, 0);
  assert.equal(await save(null), true);
});

test("published metadata and popup use the independent product name", () => {
  const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
  const popup = readFileSync("dist/popup.html", "utf8");
  assert.equal(manifest.name, "Advanced Service View for ServiceNow CMDB");
  assert.match(popup, /<title>Advanced Service View for ServiceNow CMDB<\/title>/);
  assert.match(popup, /not affiliated with ServiceNow/);
});
