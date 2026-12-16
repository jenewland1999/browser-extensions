import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

test("warns about missing commands and resets feedback independently per tab", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const listeners = {};
  const listen = (name) => ({
    addListener(fn) {
      listeners[name] = fn;
    },
  });
  const badges = [];
  const commands = [
    { name: "copy-url", shortcut: "⌘⇧U" },
    { name: "copy-full-url", shortcut: "" },
  ];
  const titles = [];
  globalThis.chrome = {
    action: {
      onClicked: listen("click"),
      async setBadgeText(details) {
        badges.push(details);
      },
      async setTitle({ title }) {
        titles.push(title);
      },
    },
    commands: {
      onCommand: listen("command"),
      async getAll() {
        return commands;
      },
    },
    tabs: { onRemoved: listen("remove") },
    runtime: { onInstalled: listen("install"), onStartup: listen("startup") },
  };
  const writes = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      async writeText(text) {
        writes.push(text);
      },
    },
  });
  t.after(() => {
    delete globalThis.chrome;
    delete navigator.clipboard;
  });
  await import("../dist/background.js");
  await listeners.install();
  assert.equal(badges.at(-1).text, "?");
  assert.match(titles.at(-1), /copy-full-url.*chrome:\/\/extensions\/shortcuts/);
  commands[1].shortcut = "⌘⇧Y";
  await listeners.startup();
  assert.equal(badges.at(-1).text, "");
  const url = "https://example.org/?a=1";
  listeners.click({ id: 1, url });
  listeners.command("copy-full-url", { id: 2, url });
  await setImmediate();
  assert.deepEqual(writes, ["https://example.org/", url]);
  t.mock.timers.tick(1000);
  listeners.click({ id: 1 });
  await setImmediate();
  t.mock.timers.tick(500);
  assert.deepEqual(
    badges.filter((b) => b.tabId === 1),
    [
      { tabId: 1, text: "✓" },
      { tabId: 1, text: "!" },
    ],
  );
  assert.deepEqual(badges.at(-1), { tabId: 2 });
  t.mock.timers.tick(1000);
  assert.deepEqual(badges.at(-1), { tabId: 1 });
});
