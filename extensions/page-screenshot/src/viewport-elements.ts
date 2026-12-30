export type ViewportCapturePhase = "single" | "first" | "middle" | "last";

// executeScript serialises each function separately. Share restoration state only
// in the extension's isolated world, never in page-controlled data attributes.
type CaptureWindow = Window & { screenshotStyles?: Map<HTMLElement, string | null> };

export function setViewportElementsForCapture(phase: ViewportCapturePhase): void {
  const styles = ((window as CaptureWindow).screenshotStyles ??= new Map());
  // Chromium resolves unused fixed insets to pixel values. Use rendered
  // bounds so tall rails stay with the header even when they touch the bottom.
  const isFooter = (element: HTMLElement): boolean => {
    const rect = element.getBoundingClientRect();
    const height = window.innerHeight;
    return rect.height < height * 0.75 && rect.bottom >= height - Math.max(64, height * 0.25);
  };

  for (const element of document.querySelectorAll<HTMLElement>("body *")) {
    const position = getComputedStyle(element).position;
    if (position !== "fixed" && position !== "sticky") {
      continue;
    }

    if (position === "sticky") {
      // Without an inset, sticky boxes keep their in-flow position and stacking context.
      if (phase !== "single" && !styles.has(element)) {
        styles.set(element, element.getAttribute("style"));
        element.style.setProperty("inset", "auto", "important");
      }
      continue;
    }
    if (phase === "single" || (isFooter(element) ? phase === "last" : phase === "first")) {
      const style = styles.get(element);
      if (style === undefined) {
        continue;
      }
      if (style === null) {
        element.removeAttribute("style");
      } else {
        element.setAttribute("style", style);
      }
      styles.delete(element);
    } else if (!styles.has(element)) {
      styles.set(element, element.getAttribute("style"));
      element.style.setProperty("transition", "none", "important");
      element.style.setProperty("opacity", "0", "important");
    }
  }
}

export function restoreViewportElements(): void {
  const scope = window as CaptureWindow;
  if (!scope.screenshotStyles) {
    return;
  }
  for (const [element, style] of scope.screenshotStyles) {
    if (style === null) {
      element.removeAttribute("style");
    } else {
      element.setAttribute("style", style);
    }
  }
  delete scope.screenshotStyles;
}
