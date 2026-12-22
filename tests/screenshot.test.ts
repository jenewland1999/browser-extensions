import assert from "node:assert/strict";
import test from "node:test";

type Response = { available?: boolean; error?: string };
type Listener = (
  message: { type: string; captureType?: string },
  sender: { url: string },
  respond: (result: Response) => void,
) => boolean;

test("full page rechecks the height before touching a page that has grown", async () => {
  const tab = { id: 1, windowId: 2, url: "https://example.org/", active: true };
  let height = 10_000;
  const scripts: string[] = [];
  let listener: Listener | undefined;
  const chrome = {
    tabs: { query: async () => [tab], get: async () => tab },
    scripting: {
      executeScript: async ({ func }: { func: { name: string } }) => {
        scripts.push(func.name);
        return [
          {
            result: {
              height,
              width: 1200,
              viewportWidth: 1200,
              viewportHeight: 800,
              scrollX: 0,
              scrollY: 0,
            },
          },
        ];
      },
    },
    runtime: {
      getURL: (path: string) => path,
      onMessage: {
        addListener: (handler: Listener) => {
          listener = handler;
        },
      },
    },
    commands: { onCommand: { addListener() {} } },
  };
  Object.defineProperty(globalThis, "chrome", { value: chrome, configurable: true });
  try {
    const worker = "../extensions/page-screenshot/dist/background.js";
    await import(worker);
    function send(type: string): Promise<Response> {
      return new Promise((resolve) => {
        assert.ok(listener);
        assert.equal(
          listener({ type, captureType: "full-page" }, { url: "popup.html" }, resolve),
          true,
        );
      });
    }
    assert.equal((await send("check-full-page")).available, true);
    height++;
    assert.match((await send("capture")).error ?? "", /10,001.*Viewport/);
    assert.equal((await send("check-full-page")).available, false);
    assert.deepEqual(scripts, ["readPageMetrics", "readPageMetrics", "readPageMetrics"]);
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});
