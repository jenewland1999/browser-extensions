import assert from "node:assert/strict";
import test from "node:test";

type Response = {
  available?: boolean;
  scaled?: boolean;
  error?: string;
  cancelled?: boolean;
  running?: boolean;
};
type DownloadListener = (delta: {
  id: number;
  state?: { current: string };
  error?: { current: string };
}) => void;
type Listener = (
  message: { type: string; captureType?: string },
  sender: { url: string },
  respond: (result: Response) => void,
) => boolean;

test("full page checks scaled dimensions, rejects excessive growth and restores the page on cancellation", async () => {
  const tab = { id: 1, windowId: 2, url: "https://example.org/", active: true };
  let height = 96 * 800;
  let extra: Record<string, unknown> = {};
  const scripts: string[] = [];
  let listener: Listener | undefined;
  let downloadListener: DownloadListener | undefined;
  let popupOpen = false;
  const session = new Map<string, unknown>();
  const items = new Map<number, { byExtensionId: string; error?: string }>();
  const chrome = {
    downloads: {
      onChanged: {
        addListener: (handler: DownloadListener) => {
          downloadListener = handler;
        },
      },
      search: async ({ id }: { id: number }) => (items.has(id) ? [items.get(id)] : []),
    },
    storage: {
      session: {
        get: async (key: string) => (session.has(key) ? { [key]: session.get(key) } : {}),
        set: async (values: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(values)) {
            session.set(key, value);
          }
        },
        remove: async (key: string) => void session.delete(key),
      },
    },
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
              ...extra,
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
      id: "self",
      sendMessage: async () => {
        if (!popupOpen) {
          throw new Error("Receiving end does not exist.");
        }
      },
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
    extra = { innerScroller: true };
    const inner = await send("check-full-page");
    assert.equal(inner.available, false);
    assert.equal(inner.error, "This page scrolls inside an element. Use Viewport.");
    extra = {};
    const late = await new Promise<Response>((resolve) => {
      assert.ok(listener);
      listener({ type: "cancel" }, { url: "popup.html" }, resolve);
    });
    assert.deepEqual(
      late,
      { cancelled: false },
      "a cancel with no running capture reports that it was too late",
    );

    assert.ok(downloadListener);
    const resultOf = () =>
      new Promise<Response>((resolve) => {
        assert.ok(listener);
        listener({ type: "capture-result" }, { url: "popup.html" }, resolve);
      });
    const interrupt = async (id: number, code: string, owner = "self") => {
      items.set(id, { byExtensionId: owner });
      downloadListener?.({ id, state: { current: "interrupted" }, error: { current: code } });
      await new Promise((resolve) => setTimeout(resolve, 10));
    };
    await resultOf(); // drain the earlier capture error
    // A cancelled Save dialog while no popup is open is kept for the next popup.
    await interrupt(1, "USER_CANCELED");
    assert.deepEqual(await resultOf(), { cancelled: true, running: false });
    assert.deepEqual(await resultOf(), { running: false }, "the outcome is reported once");
    await interrupt(2, "DISK_FULL");
    assert.deepEqual(await resultOf(), {
      error: "The file could not be saved (DISK_FULL).",
      running: false,
    });
    // Other extensions' downloads and an open popup (which gets a message) store nothing.
    await interrupt(3, "USER_CANCELED", "other");
    popupOpen = true;
    await interrupt(4, "USER_CANCELED");
    assert.deepEqual(await resultOf(), { running: false });
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});
