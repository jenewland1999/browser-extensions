import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

import {
  assertCaptureTabUnchanged,
  CaptureLock,
  captureWithVerification,
  captureLimits,
  createCaptureTiles,
  createFilename,
  describeDownloadInterruption,
  getCaptureTilePhase,
  normalizeCaptureMetrics,
  getScaledCaptureTile,
  validateFullPage,
  outputScale,
  normalizeSettings,
  validateCanvasDimensions,
  validatePageMetrics,
} from "#built/capture.js";
import {
  restoreViewportElements,
  setViewportElementsForCapture,
} from "#built/viewport-elements.js";

const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));

test("build emits loadable extension files", async () => {
  const outputFiles = await readdir("dist", { recursive: true });
  assert.ok(outputFiles.includes("popup.js"));
  assert.ok(outputFiles.includes("manifest.json"));
  assert.ok(outputFiles.includes("viewport-elements.js"));
  assert.ok(outputFiles.every((path) => !path.endsWith(".ts")));
});

test("keeps the popup inside Chrome's action surface", async () => {
  const popupCss = await readFile("dist/popup.css", "utf8");
  const htmlLayout = popupCss.match(/html \{[\s\S]*?\n\}/)?.[0] ?? "";
  const bodyLayout = popupCss.match(/body \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(htmlLayout, /width: 360px/);
  assert.match(htmlLayout, /height: 580px/);
  assert.match(htmlLayout, /overflow-y: auto/);
  assert.match(bodyLayout, /width: 360px/);
  // One scroll container only. A second one shows two scrollbars at 200% zoom.
  assert.doesNotMatch(bodyLayout, /overflow|height/);
});

test("hides bottom overlays before the first scroll", async () => {
  const background = await readFile("dist/background.js", "utf8");
  const initialHide = background.indexOf('setViewportElementsForCapture, ["first"]');
  const firstScroll = background.search(/scrollPage,\s*\[\s*tile\.scrollX,\s*tile\.scrollY/);
  assert.ok(initialHide >= 0);
  assert.ok(firstScroll >= 0);
  assert.ok(initialHide < firstScroll);
});

test("uses only screenshot permissions", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["activeTab", "downloads", "scripting", "storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.background.service_worker, "background.js");
});

test("creates full-page tiles including partial edges", () => {
  const tiles = createCaptureTiles({
    width: 1000,
    height: 1500,
    viewportWidth: 1000,
    viewportHeight: 700,
    scrollX: 0,
    scrollY: 0,
  });
  assert.deepEqual(
    tiles.map(({ y, height, scrollY, sourceY }) => ({ y, height, scrollY, sourceY })),
    [
      { y: 0, height: 700, scrollY: 0, sourceY: 0 },
      { y: 700, height: 400, scrollY: 700, sourceY: 0 },
      { y: 1100, height: 400, scrollY: 800, sourceY: 300 },
    ],
  );
});

test("keeps scaled tile edges continuous", () => {
  const tiles = createCaptureTiles({
    width: 1280,
    height: 2_000,
    viewportWidth: 1280,
    viewportHeight: 577,
    scrollX: 0,
    scrollY: 0,
  });
  const scaledTiles = tiles.map((tile) => getScaledCaptureTile(tile, 2544 / 1280));

  for (let index = 1; index < scaledTiles.length; index += 1) {
    const previous = scaledTiles[index - 1];
    const current = scaledTiles[index];
    assert.ok(previous && current);
    assert.equal(previous.destinationY + previous.destinationHeight, current.destinationY);
  }
  assert.equal(scaledTiles.at(-1)!.destinationY + scaledTiles.at(-1)!.destinationHeight, 3975);
  const first = tiles[0];
  assert.ok(first);
  assert.throws(() => getScaledCaptureTile(first, 0), /Invalid screenshot scale/);
});

test("assigns the correct visibility phase to each capture tile", () => {
  assert.equal(getCaptureTilePhase(0, 1), "single");
  assert.equal(getCaptureTilePhase(0, 3), "first");
  assert.equal(getCaptureTilePhase(1, 3), "middle");
  assert.equal(getCaptureTilePhase(2, 3), "last");
  assert.throws(() => getCaptureTilePhase(3, 3), /Invalid capture tile position/);
});

test("gives every column in a row the same visibility phase", () => {
  const tiles = createCaptureTiles({
    width: 2500,
    height: 2000,
    viewportWidth: 1000,
    viewportHeight: 800,
    scrollX: 0,
    scrollY: 0,
  });
  const rows = tiles.at(-1)!.row + 1;
  assert.equal(rows, 3);
  assert.deepEqual(
    tiles.map((tile) => `${tile.row}:${tile.x}:${getCaptureTilePhase(tile.row, rows)}`),
    [
      "0:0:first",
      "0:1000:first",
      "0:2000:first",
      "1:0:middle",
      "1:1000:middle",
      "1:2000:middle",
      "2:0:last",
      "2:1000:last",
      "2:2000:last",
    ],
  );
});

test("ignores sub-pixel horizontal overflow from fractional zoom", () => {
  const metrics = {
    width: 1266,
    height: 4000,
    viewportWidth: 1265,
    viewportHeight: 657,
    scrollX: 0,
    scrollY: 0,
  };
  const normalized = normalizeCaptureMetrics(metrics);
  assert.equal(normalized.width, 1265);
  assert.ok(createCaptureTiles(normalized).every((tile) => tile.x === 0));
  assert.equal(normalizeCaptureMetrics({ ...metrics, width: 1267 }).width, 1265);
  assert.equal(normalizeCaptureMetrics({ ...metrics, width: 1268 }).width, 1268);
  assert.equal(normalizeCaptureMetrics({ ...metrics, width: 1000 }).width, 1000);
  assert.doesNotThrow(() =>
    validateFullPage(normalizeCaptureMetrics({ ...metrics, width: 1266, height: 657 * 96 })),
  );
});

interface StyleEntry {
  value: string;
  priority: string;
}

function createViewportElement({
  position,
  top,
  bottom,
  rect,
  style = {},
}: {
  position: string;
  /** Authored values. Chromium reports resolved pixels from getComputedStyle. */
  top: string;
  bottom: string;
  rect: Pick<DOMRect, "top" | "bottom" | "left" | "right" | "height">;
  style?: Record<string, string>;
}) {
  const properties = new Map<string, StyleEntry>(
    Object.entries(style).map(([name, value]) => [name, { value, priority: "" }]),
  );
  const longhands = ["top", "right", "bottom", "left"];
  const element = {
    computedStyle: {
      position,
      top: top === "auto" ? `${rect.top}px` : top,
      bottom: bottom === "auto" ? `${800 - rect.bottom}px` : bottom,
    },
    computedStyleMap: () => ({ get: (name: string) => (name === "top" ? top : bottom) }),
    style: {
      setProperty(name: string, value: string, priority = "") {
        for (const key of name === "inset" ? longhands : [name]) {
          properties.set(key, { value, priority });
        }
      },
      getPropertyValue: (name: string) => properties.get(name)?.value ?? "",
      getPropertyPriority: (name: string) => properties.get(name)?.priority ?? "",
      removeProperty(name: string) {
        properties.delete(name);
      },
    },
    getAttribute(name: string) {
      if (name !== "style" || properties.size === 0) {
        return null;
      }
      return [...properties]
        .map(([key, entry]) => `${key}: ${entry.value}${entry.priority ? " !important" : ""}`)
        .join("; ");
    },
    removeAttribute() {},
    isHidden: () => properties.get("opacity")?.value === "0",
    getBoundingClientRect() {
      return rect;
    },
  };
  return element;
}

// executeScript serialises only the function body. Rebuild each function without
// the module scope to prove it needs nothing else.
function isolated<T>(fn: T): T {
  return new Function(`return (${String(fn)})`)() as T;
}

const setForCapture = isolated(setViewportElementsForCapture);
const restoreAfterCapture = isolated(restoreViewportElements);

function withViewportElements(
  elements: ReturnType<typeof createViewportElement>[],
  run: () => void,
): void {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousGetComputedStyle = globalThis.getComputedStyle;
  Object.assign(globalThis, {
    document: { querySelectorAll: () => elements },
    window: { innerWidth: 1280, innerHeight: 800 },
    getComputedStyle: (element: (typeof elements)[number]) => element.computedStyle,
  });
  try {
    run();
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    globalThis.getComputedStyle = previousGetComputedStyle;
  }
}

test("handles viewport elements on all edges and restores their styles", () => {
  const top = createViewportElement({
    position: "fixed",
    top: "0px",
    bottom: "auto",
    rect: { top: 0, bottom: 48, left: 0, right: 1280, height: 48 },
    style: { color: "red" },
  });
  const stickyTop = createViewportElement({
    position: "sticky",
    top: "0px",
    bottom: "auto",
    rect: { top: 0, bottom: 56, left: 0, right: 1280, height: 56 },
  });
  const stickyRight = createViewportElement({
    position: "sticky",
    top: "auto",
    bottom: "auto",
    rect: { top: 100, bottom: 200, left: 1100, right: 1280, height: 100 },
    style: { right: "10px" },
  });
  const bottom = createViewportElement({
    position: "fixed",
    top: "auto",
    bottom: "0px",
    rect: { top: 760, bottom: 800, left: 0, right: 1280, height: 40 },
    style: { background: "black" },
  });
  const sideRail = createViewportElement({
    position: "fixed",
    top: "200px",
    bottom: "auto",
    rect: { top: 200, bottom: 500, left: 1220, right: 1280, height: 300 },
  });
  const left = createViewportElement({
    position: "fixed",
    top: "0px",
    bottom: "0px",
    rect: { top: 0, bottom: 800, left: 0, right: 240, height: 800 },
  });
  const staticElement = createViewportElement({
    position: "static",
    top: "auto",
    bottom: "auto",
    rect: { top: 100, bottom: 200, left: 100, right: 200, height: 100 },
  });
  const elements = [top, stickyTop, stickyRight, bottom, sideRail, left, staticElement];
  const originalStyles = elements.map((element) => element.getAttribute("style"));

  withViewportElements(elements, () => {
    setForCapture("first");
    assert.equal(top.isHidden(), false);
    assert.match(stickyTop.getAttribute("style") ?? "", /top: auto !important/);
    assert.match(stickyRight.getAttribute("style") ?? "", /right: auto !important/);
    assert.equal(bottom.isHidden(), true);
    assert.equal(sideRail.isHidden(), false, "a side rail is not a footer");
    assert.equal(left.isHidden(), false);
    assert.equal(staticElement.isHidden(), false);

    setForCapture("middle");
    assert.equal(top.isHidden(), true);
    assert.equal(bottom.isHidden(), true);
    assert.equal(sideRail.isHidden(), true);
    assert.equal(left.isHidden(), true);

    setForCapture("last");
    assert.equal(top.isHidden(), true);
    assert.equal(bottom.isHidden(), false);
    assert.equal(bottom.getAttribute("style"), "background: black");
    assert.equal(sideRail.isHidden(), true);
    assert.equal(left.isHidden(), true);

    restoreAfterCapture();
    assert.deepEqual(
      elements.map((element) => element.getAttribute("style")),
      originalStyles,
    );
    assert.equal(stickyRight.style.getPropertyValue("right"), "10px");
  });
});

test("keeps style changes the page makes during capture", () => {
  const fixed = createViewportElement({
    position: "fixed",
    top: "0px",
    bottom: "auto",
    rect: { top: 0, bottom: 48, left: 0, right: 1280, height: 48 },
    style: { color: "red", opacity: "0.5" },
  });
  const sticky = createViewportElement({
    position: "sticky",
    top: "0px",
    bottom: "auto",
    rect: { top: 0, bottom: 56, left: 0, right: 1280, height: 56 },
    style: { top: "4px" },
  });

  withViewportElements([fixed, sticky], () => {
    setForCapture("middle");
    assert.equal(fixed.isHidden(), true);
    // The page changes an unrelated property and takes over the opacity.
    fixed.style.setProperty("color", "blue");
    sticky.style.setProperty("background", "green");
    restoreAfterCapture();
    assert.equal(fixed.style.getPropertyValue("color"), "blue");
    assert.equal(fixed.style.getPropertyValue("opacity"), "0.5");
    assert.equal(sticky.style.getPropertyValue("background"), "green");
    assert.equal(sticky.style.getPropertyValue("top"), "4px");

    setForCapture("middle");
    fixed.style.setProperty("opacity", "0.9");
    restoreAfterCapture();
    assert.equal(fixed.style.getPropertyValue("opacity"), "0.9");
  });
});

test("describes interrupted downloads", () => {
  assert.deepEqual(describeDownloadInterruption("USER_CANCELED"), { cancelled: true });
  assert.deepEqual(describeDownloadInterruption("DISK_FULL"), {
    error: "The file could not be saved (DISK_FULL).",
  });
  assert.deepEqual(describeDownloadInterruption(undefined), {
    error: "The file could not be saved.",
  });
});

test("rejects invalid page metrics before creating tiles", () => {
  const metrics = {
    width: 1000,
    height: 1500,
    viewportWidth: 0,
    viewportHeight: 700,
    scrollX: 0,
    scrollY: 0,
  };
  assert.throws(() => validatePageMetrics(metrics), /Invalid viewport width/);
  assert.throws(() => createCaptureTiles(metrics), /Invalid viewport width/);
});

test("rejects oversized pages before capture without truncating them", () => {
  const metrics = {
    width: 1280,
    height: captureLimits.maxTiles * 800,
    viewportWidth: 1280,
    viewportHeight: 800,
    scrollX: 0,
    scrollY: 0,
  };
  for (const height of [9999, 10000]) {
    assert.doesNotThrow(() => validateFullPage({ ...metrics, height }));
  }
  assert.doesNotThrow(() => validateFullPage(metrics));
  assert.throws(() => validateFullPage({ ...metrics, height: metrics.height + 1 }), /96.*Viewport/);
  const retina = { ...metrics, width: 843, height: 10000 };
  const scale = outputScale(retina, 3, "png");
  assert.ok(scale > 2 && scale < 3);
  validateCanvasDimensions(Math.round(843 * scale), Math.round(10000 * scale));
  assert.ok(outputScale(retina, 3, "webp") <= 16383 / 10000);
  const tile = createCaptureTiles(retina).at(-1)!;
  const scaled = getScaledCaptureTile(tile, 3, scale);
  assert.equal(scaled.sourceHeight, tile.height * 3);
  assert.equal(scaled.destinationY + scaled.destinationHeight, Math.round(10000 * scale));
  assert.throws(() => validateFullPage({ ...metrics, height: NaN }), /Invalid page height/);
});

test("enforces canvas dimensions and estimated memory limits", () => {
  const limits = { maxCanvasDimension: 10_000, maxCanvasBytes: 400 };
  assert.equal(validateCanvasDimensions(10, 10, limits), 400);
  assert.throws(() => validateCanvasDimensions(10_001, 1, limits), /dimension must be 10000px/);
  assert.throws(() => validateCanvasDimensions(11, 10, limits), /canvas memory limit/);
  assert.throws(() => validateCanvasDimensions(Number.NaN, 10, limits), /Invalid screenshot/);
});

test("capture lock permits only one operation until released", () => {
  const lock = new CaptureLock();
  const release = lock.tryAcquire();
  assert.ok(release);
  assert.equal(lock.tryAcquire(), undefined);
  release();
  release();
  assert.equal(typeof lock.tryAcquire(), "function");
});

test("detects active tab, window, and URL changes", () => {
  const original = { id: 1, windowId: 2, url: "https://example.com/page", active: true };
  assert.doesNotThrow(() => assertCaptureTabUnchanged(original, { ...original }));
  assert.throws(
    () => assertCaptureTabUnchanged(original, { ...original, active: false }),
    /not active/,
  );
  assert.throws(
    () => assertCaptureTabUnchanged(original, { ...original, windowId: 3 }),
    /changed windows/,
  );
  assert.throws(
    () => assertCaptureTabUnchanged(original, { ...original, url: "https://example.com/next" }),
    /URL changed/,
  );
});

test("verifies immediately before and after capturing data", async () => {
  const events: string[] = [];
  const result = await captureWithVerification(
    async () => {
      events.push("verify");
    },
    async () => {
      events.push("capture");
      return "captured-data";
    },
  );
  assert.equal(result, "captured-data");
  assert.deepEqual(events, ["verify", "capture", "verify"]);
});

test("rejects captured data when post-capture verification fails", async () => {
  let verification = 0;
  await assert.rejects(
    captureWithVerification(
      async () => {
        verification += 1;
        if (verification === 2) {
          throw new Error("tab changed");
        }
      },
      async () => "untrusted-captured-data",
    ),
    /tab changed/,
  );
});

test("creates timestamped screenshot path", () => {
  assert.equal(
    createFilename(new Date(2026, 6, 25, 9, 8, 7), "png", "www.example.com", "viewport"),
    "example.com_viewport_2026-07-25_09-08-07.png",
  );
  assert.equal(
    createFilename(new Date(2026, 6, 25, 9, 8, 7), "jpeg", "docs.example.com", "full-page"),
    "docs.example.com_full-page_2026-07-25_09-08-07.jpg",
  );
  assert.equal(createFilename(new Date(2026, 6, 25, 9, 8, 7), "webp").endsWith(".webp"), true);
  assert.equal(
    createFilename(
      new Date(2026, 6, 25, 9, 8, 7),
      "png",
      "www.example.com",
      "full-page",
      "%date%--%domain%--%type%",
    ),
    "2026-07-25--example.com--full-page.png",
  );
});

test("normalizes screenshot settings", () => {
  assert.deepEqual(normalizeSettings({ format: "jpeg", quality: 120, askWhereToSave: true }), {
    format: "jpeg",
    quality: 100,
    askWhereToSave: true,
    filenameTemplate: "%domain%_%type%_%date%_%time%",
  });
  assert.deepEqual(normalizeSettings({ quality: 0 }), {
    format: "png",
    quality: 1,
    askWhereToSave: false,
    filenameTemplate: "%domain%_%type%_%date%_%time%",
  });
});

test("declares shortcuts for both capture types", () => {
  assert.equal(manifest.commands["capture-viewport"].suggested_key.mac, "MacCtrl+Shift+1");
  assert.equal(manifest.commands["capture-full-page"].suggested_key.mac, "MacCtrl+Shift+2");
});
