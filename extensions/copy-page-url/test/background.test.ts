import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

test("warns about missing commands and resets feedback independently per tab", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  type Tab = { id: number; url?: string };
  interface Handlers {
    click: (tab: Tab) => void;
    command: (command: string, tab: Tab) => void;
    install: () => Promise<void>;
    startup: () => Promise<void>;
    remove: (id: number) => void;
  }
  const listeners: Partial<Handlers> = {};
  const listen = <K extends keyof Handlers>(name: K) => ({
    addListener(fn: Handlers[K]) {
      listeners[name] = fn;
    },
  });
  const badges: { tabId?: number; text?: string }[] = [];
  const commands = [
    { name: "copy-url", shortcut: "⌘⇧U" },
    { name: "copy-full-url", shortcut: "" },
  ];
  const titles: string[] = [];
  const mockChrome = {
    action: {
      onClicked: listen("click"),
      async setBadgeText(details: (typeof badges)[number]) {
        badges.push(details);
      },
      async setTitle({ title }: { title: string }) {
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
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: mockChrome });
  const writes: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      async writeText(text: string) {
        writes.push(text);
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "chrome");
    Reflect.deleteProperty(navigator, "clipboard");
  });
  await import("#built/background.js");
  assert.ok(
    listeners.install && listeners.startup && listeners.click && listeners.command && commands[1],
  );
  await listeners.install();
  assert.equal(badges.at(-1)?.text, "?");
  assert.match(
    titles.at(-1) ?? "",
    /Copy page URL with the query string.*chrome:\/\/extensions\/shortcuts/,
  );
  commands[1].shortcut = "⌘⇧Y";
  await listeners.startup();
  assert.equal(badges.at(-1)?.text, "");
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
