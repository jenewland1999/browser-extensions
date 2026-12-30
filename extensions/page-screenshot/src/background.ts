import {
  assertCaptureTabUnchanged,
  CaptureLock,
  captureWithVerification,
  createCaptureTiles,
  createFilename,
  defaultSettings,
  describeDownloadInterruption,
  innerScrollMessage,
  type DownloadOutcome,
  getCaptureTilePhase,
  getScaledCaptureTile,
  validateFullPage,
  normalizeCaptureMetrics,
  outputScale,
  normalizeSettings,
  validateCanvasDimensions,
  type CaptureSettings,
  type CaptureTabIdentity,
  type PageMetrics,
} from "./capture.js";
import { restoreViewportElements, setViewportElementsForCapture } from "./viewport-elements.js";

type CaptureType = "viewport" | "full-page";
interface CaptureResult {
  error?: string;
  started?: boolean;
  cancelled?: boolean;
}

let fullPageController: AbortController | undefined;
let captureResult: CaptureResult | undefined;
const downloadOutcomeKey = "downloadOutcome";
const captureLock = new CaptureLock();
const captureInProgressMessage = "A screenshot capture is already in progress.";

async function getActiveTab(): Promise<chrome.tabs.Tab & CaptureTabIdentity> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || tab.windowId === undefined) {
    throw new Error("No active browser tab found.");
  }
  if (!tab.url || tab.url?.startsWith("chrome://") || tab.url?.startsWith("edge://")) {
    throw new Error("Browser pages cannot be captured. Open a website first.");
  }
  return tab as chrome.tabs.Tab & CaptureTabIdentity;
}

async function verifyCaptureTab(tab: CaptureTabIdentity): Promise<void> {
  const current = await chrome.tabs.get(tab.id).catch(() => undefined);
  assertCaptureTabUnchanged(
    tab,
    current?.id === undefined || current.windowId === undefined || !current.url
      ? undefined
      : {
          id: current.id,
          windowId: current.windowId,
          url: current.url,
          active: current.active,
        },
  );
}

async function download(
  dataUrl: string,
  settings: CaptureSettings,
  tab: chrome.tabs.Tab,
  captureType: CaptureType,
): Promise<void> {
  let hostname = "page";
  try {
    if (tab.url) {
      hostname = new URL(tab.url).hostname;
    }
  } catch {
    // Keep the generic fallback for URLs without a standard hostname.
  }
  await chrome.downloads.download({
    url: dataUrl,
    filename: createFilename(
      new Date(),
      settings.format,
      hostname,
      captureType,
      settings.filenameTemplate,
    ),
    saveAs: settings.askWhereToSave,
  });
}

interface PageState {
  x: number;
  y: number;
  bodyScroller: boolean;
  scrollBehavior: string;
  scrollBehaviorPriority: string;
}

function preparePageForCapture(bodyScroller: boolean): PageState {
  const root = document.documentElement;
  const state = {
    x: window.scrollX,
    y: bodyScroller ? document.body.scrollTop : window.scrollY,
    bodyScroller,
    scrollBehavior: root.style.getPropertyValue("scroll-behavior"),
    scrollBehaviorPriority: root.style.getPropertyPriority("scroll-behavior"),
  };
  root.style.setProperty("scroll-behavior", "auto", "important");
  return state;
}

function restorePageState(state: PageState): void {
  const root = document.documentElement;
  if (state.bodyScroller) {
    window.scrollTo(state.x, 0);
    document.body.scrollTo({ top: state.y, behavior: "instant" });
  } else {
    window.scrollTo(state.x, state.y);
  }
  if (state.scrollBehavior) {
    root.style.setProperty("scroll-behavior", state.scrollBehavior, state.scrollBehaviorPriority);
  } else {
    root.style.removeProperty("scroll-behavior");
  }
}

function readPageMetrics(): PageMetrics {
  const root = document.documentElement;
  const body = document.body;
  const metrics: PageMetrics = {
    width: Math.max(root.scrollWidth, root.clientWidth, body?.scrollWidth ?? 0),
    height: Math.max(root.scrollHeight, root.clientHeight, body?.scrollHeight ?? 0),
    viewportWidth: root.clientWidth || window.innerWidth,
    imageViewportWidth: window.innerWidth,
    deviceScale: window.devicePixelRatio,
    viewportHeight: root.clientHeight || window.innerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
  };
  // With `html { overflow: hidden }` the body can be the real scroller.
  if (
    body &&
    root.scrollHeight <= root.clientHeight + 1 &&
    body.scrollHeight > body.clientHeight + 1 &&
    ["auto", "scroll"].includes(getComputedStyle(body).overflowY)
  ) {
    const bounds = body.getBoundingClientRect();
    // offsetWidth includes the body's own scrollbar, which clientWidth leaves out.
    if (
      Math.abs(body.clientHeight - root.clientHeight) <= 1 &&
      Math.abs(bounds.top) <= 1 &&
      Math.abs(bounds.left) <= 1 &&
      Math.abs(body.offsetWidth - root.clientWidth) <= 1
    ) {
      metrics.bodyScroller = true;
      metrics.width = Math.max(body.scrollWidth, body.clientWidth);
      metrics.height = body.scrollHeight;
      metrics.viewportWidth = body.clientWidth;
      metrics.viewportHeight = body.clientHeight;
      metrics.scrollY = body.scrollTop;
    } else {
      metrics.innerScroller = true;
    }
  }
  return metrics;
}

async function scrollPage(x: number, y: number, bodyScroller: boolean): Promise<void> {
  if (bodyScroller) {
    window.scrollTo(x, 0);
    document.body.scrollTo({ top: y, behavior: "instant" });
  } else {
    window.scrollTo(x, y);
  }
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 250))),
  );
}

async function executeOnTab<T>(
  tabId: number,
  func: (...args: never[]) => T | Promise<T>,
  args: never[] = [],
): Promise<T> {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  if (!result) {
    throw new Error("Could not access page content.");
  }
  return result.result as T;
}

async function captureViewport(settings: CaptureSettings): Promise<void> {
  const tab = await getActiveTab();
  const dataUrl = await captureWithVerification(
    () => verifyCaptureTab(tab),
    () => chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }),
  );
  const image = await dataUrlToImage(dataUrl);
  let canvas: OffscreenCanvas;
  try {
    validateCanvasDimensions(image.width, image.height);
    canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not create screenshot canvas.");
    }
    context.drawImage(image, 0, 0);
  } finally {
    image.close();
  }
  await download(await canvasToDataUrl(canvas, settings), settings, tab, "viewport");
}

async function dataUrlToImage(dataUrl: string): Promise<ImageBitmap> {
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  }
  return `data:${blob.type};base64,${btoa(chunks.join(""))}`;
}

async function canvasToDataUrl(
  canvas: OffscreenCanvas,
  settings: CaptureSettings,
): Promise<string> {
  const type = `image/${settings.format}`;
  const options: ImageEncodeOptions = { type };
  if (settings.format !== "png") {
    options.quality = settings.quality / 100;
  }
  return blobToDataUrl(await canvas.convertToBlob(options));
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function measureFullPage(tab: CaptureTabIdentity): Promise<PageMetrics> {
  const metrics = normalizeCaptureMetrics(await executeOnTab<PageMetrics>(tab.id, readPageMetrics));
  await verifyCaptureTab(tab);
  if (metrics.innerScroller) {
    throw new Error(innerScrollMessage);
  }
  validateFullPage(metrics);
  return metrics;
}

async function captureFullPage(settings: CaptureSettings, signal: AbortSignal): Promise<void> {
  const tab = await getActiveTab();
  const tabId = tab.id as number;
  const metrics = await measureFullPage(tab);
  const pageState = await executeOnTab<PageState>(tabId, preparePageForCapture, [
    metrics.bodyScroller === true,
  ] as never[]);
  let canvas: OffscreenCanvas | undefined;
  let context: OffscreenCanvasRenderingContext2D | null = null;

  try {
    const tiles = createCaptureTiles(metrics);
    const rows = (tiles.at(-1)?.row ?? 0) + 1;
    let scale = 1;
    let output = 1;
    let lastCaptureTime = 0;

    if (rows > 1) {
      // Hide bottom-attached viewport elements before the initial scroll and capture pass.
      await executeOnTab(tabId, setViewportElementsForCapture, ["first"] as never[]);
    }

    for (const tile of tiles) {
      await executeOnTab(tabId, scrollPage, [
        tile.scrollX,
        tile.scrollY,
        metrics.bodyScroller === true,
      ] as never[]);
      const phase = getCaptureTilePhase(tile.row, rows);
      await executeOnTab(tabId, setViewportElementsForCapture, [phase] as never[]);
      await wait(Math.max(50, 600 - (Date.now() - lastCaptureTime)));
      signal.throwIfAborted();
      const dataUrl = await captureWithVerification(
        () => verifyCaptureTab(tab),
        () => chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }),
      );
      const image = await dataUrlToImage(dataUrl);
      lastCaptureTime = Date.now();

      try {
        if (!canvas) {
          scale = image.width / (metrics.imageViewportWidth ?? metrics.viewportWidth);
          if (!Number.isFinite(scale) || scale <= 0) {
            throw new Error("The browser returned an invalid screenshot scale.");
          }
          output = outputScale(metrics, scale, settings.format);
          const canvasWidth = Math.round(metrics.width * output);
          const canvasHeight = Math.round(metrics.height * output);
          validateCanvasDimensions(canvasWidth, canvasHeight);
          canvas = new OffscreenCanvas(canvasWidth, canvasHeight);
          context = canvas.getContext("2d");
          if (!context) {
            throw new Error("Could not create screenshot canvas.");
          }
        }

        const scaledTile = getScaledCaptureTile(tile, scale, output);
        if (!scaledTile.destinationWidth || !scaledTile.destinationHeight) {
          continue;
        }
        const sourceWidth = Math.min(image.width - scaledTile.sourceX, scaledTile.sourceWidth);
        const sourceHeight = Math.min(image.height - scaledTile.sourceY, scaledTile.sourceHeight);
        if (sourceWidth <= 0 || sourceHeight <= 0) {
          throw new Error("The browser returned an invalid screenshot tile.");
        }
        context?.drawImage(
          image,
          scaledTile.sourceX,
          scaledTile.sourceY,
          sourceWidth,
          sourceHeight,
          scaledTile.destinationX,
          scaledTile.destinationY,
          scaledTile.destinationWidth,
          scaledTile.destinationHeight,
        );
      } finally {
        image.close();
      }
    }
  } finally {
    await executeOnTab(tabId, restoreViewportElements).catch(() => undefined);
    await executeOnTab(tabId, restorePageState, [pageState] as never[]).catch(() => undefined);
  }

  if (!canvas) {
    throw new Error("Page produced no screenshot data.");
  }
  const url = await canvasToDataUrl(canvas, settings);
  await verifyCaptureTab(tab);
  signal.throwIfAborted();
  fullPageController = undefined;
  await download(url, settings, tab, "full-page");
}

async function getSettings(): Promise<CaptureSettings> {
  return normalizeSettings((await chrome.storage.local.get(defaultSettings)) as CaptureSettings);
}

async function runCapture(captureType: CaptureType, settings: CaptureSettings): Promise<void> {
  if (captureType === "full-page") {
    fullPageController = new AbortController();
    await captureFullPage(settings, fullPageController.signal);
  } else {
    await captureViewport(settings);
  }
}

async function performCapture(
  captureType: CaptureType,
  settings?: CaptureSettings,
): Promise<CaptureResult> {
  const release = captureLock.tryAcquire();
  if (!release) {
    return { error: captureInProgressMessage };
  }
  try {
    captureResult = undefined;
    await chrome.storage.session.remove(downloadOutcomeKey);
    await runCapture(captureType, settings ?? (await getSettings()));
    return { started: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Screenshot failed." };
  } finally {
    fullPageController = undefined;
    release();
  }
}

// downloads.download() resolves when the download starts. A cancelled Save
// dialog or a failed write is only reported later, through onChanged.
async function reportDownloadOutcome(outcome: DownloadOutcome): Promise<void> {
  const delivered = await chrome.runtime.sendMessage({ type: "download-result", ...outcome }).then(
    () => true,
    () => false,
  );
  if (!delivered) {
    await chrome.storage.session.set({ [downloadOutcomeKey]: outcome });
  }
}

chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state?.current !== "interrupted") {
    return;
  }
  void chrome.downloads.search({ id: delta.id }).then(async ([item]) => {
    if (item?.byExtensionId !== chrome.runtime.id) {
      return;
    }
    await reportDownloadOutcome(describeDownloadInterruption(delta.error?.current ?? item.error));
  });
});

async function takeCaptureResult(): Promise<CaptureResult> {
  const stored = (await chrome.storage.session.get(downloadOutcomeKey))[downloadOutcomeKey] as
    | DownloadOutcome
    | undefined;
  await chrome.storage.session.remove(downloadOutcomeKey);
  // A save outcome arrives after the capture result, so it takes priority.
  const result = stored ?? captureResult;
  captureResult = undefined;
  return { ...result };
}

chrome.runtime.onMessage.addListener(
  (
    message: { type?: string; captureType?: CaptureType; settings?: CaptureSettings },
    sender,
    sendResponse,
  ) => {
    if (
      sender.url !== chrome.runtime.getURL("popup.html") ||
      !message ||
      typeof message !== "object"
    ) {
      return false;
    }
    if (message.type === "cancel") {
      // After the last check the download has already been requested and cannot be stopped.
      const cancelled = fullPageController !== undefined;
      fullPageController?.abort(new Error("Capture cancelled."));
      sendResponse({ cancelled });
      return false;
    }
    if (message.type === "capture-result") {
      void takeCaptureResult().then((result) =>
        sendResponse({ ...result, running: !!fullPageController }),
      );
      return true;
    }
    if (message.type === "check-full-page") {
      void getActiveTab()
        .then(measureFullPage)
        .then((metrics) => {
          const scale = metrics.deviceScale ?? 1;
          sendResponse({
            available: true,
            scaled: outputScale(metrics, scale, normalizeSettings(message.settings).format) < scale,
          });
        })
        .catch((error: unknown) =>
          sendResponse({
            available: false,
            error: error instanceof Error ? error.message : "Cannot measure this page.",
          }),
        );
      return true;
    }
    if (message.type !== "capture") {
      return false;
    }
    const settings = normalizeSettings(message.settings);
    const captureType = message.captureType === "full-page" ? "full-page" : "viewport";
    void performCapture(captureType, settings).then((result) => {
      if (result.error) {
        captureResult = result;
      }
      sendResponse(result);
    });
    return true;
  },
);

chrome.commands.onCommand.addListener((command) => {
  if (command !== "capture-viewport" && command !== "capture-full-page") {
    return;
  }
  const captureType = command === "capture-full-page" ? "full-page" : "viewport";
  void performCapture(captureType).then((result) => {
    captureResult = result;
    void chrome.action.openPopup().catch(() => undefined);
  });
});
