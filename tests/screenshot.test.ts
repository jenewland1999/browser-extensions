import assert from "node:assert/strict";
import test from "node:test";

type Response = { available?: boolean; scaled?: boolean; error?: string; cancelled?: boolean };
type Listener = (
  message: { type: string; captureType?: string },
  sender: { url: string },
  respond: (result: Response) => void,
) => boolean;

test("full page checks scaled dimensions, rejects excessive growth and restores the page on cancellation", async () => {
  const tab = { id: 1, windowId: 2, url: "https://example.org/", active: true };
  let height = 96 * 800;
  const scripts: string[] = [];
  let listener: Listener | undefined;
  const chrome = {
    tabs: { query: async () => [tab], get: async () => tab },
    scripting: {
      executeScript: async ({ func }: { func: { name: string } }) => {
        scripts.push(func.name);
        if (func.name === "scrollPage") {
          assert.ok(listener);
          listener({ type: "cancel" }, { url: "popup.html" }, () => {});
        }
        return [
          {
            result: {
              height,
              deviceScale: 3,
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
    assert.deepEqual(await send("check-full-page"), { available: true, scaled: true });
    height++;
    assert.match((await send("capture")).error ?? "", /97.*Viewport/);
    assert.equal((await send("check-full-page")).available, false);
    assert.deepEqual(scripts, ["readPageMetrics", "readPageMetrics", "readPageMetrics"]);
    height = 10000;
    assert.match((await send("capture")).error ?? "", /cancelled/);
    assert.deepEqual(scripts.slice(-2), ["restoreViewportElements", "restorePageState"]);
    const late = await new Promise<Response>((resolve) => {
      assert.ok(listener);
      listener({ type: "cancel" }, { url: "popup.html" }, resolve);
    });
    assert.deepEqual(
      late,
      { cancelled: false },
      "a cancel with no running capture reports that it was too late",
    );
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});
