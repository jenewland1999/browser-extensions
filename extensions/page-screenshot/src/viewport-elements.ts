export type ViewportCapturePhase = "single" | "first" | "middle" | "last";

// executeScript serialises each function separately, so both functions below
// must be self-contained. They share restoration callbacks only in the
// extension's isolated world, never in page-controlled data attributes.
type CaptureWindow = Window & { screenshotStyles?: Map<HTMLElement, () => void> };

export function setViewportElementsForCapture(phase: ViewportCapturePhase): void {
  const styles = ((window as CaptureWindow).screenshotStyles ??= new Map());

  // Save only the properties the extension overrides, so style changes the page
  // makes during capture survive the restore.
  const hold = (element: HTMLElement, applied: Record<string, string>, apply: () => void): void => {
    const originals = Object.keys(applied).map((name) => ({
      name,
      value: element.style.getPropertyValue(name),
      priority: element.style.getPropertyPriority(name),
    }));
    apply();
    styles.set(element, () => {
      for (const { name, value, priority } of originals) {
        // The page replaced our override during capture. Leave its value alone.
        if (
          element.style.getPropertyValue(name) !== applied[name] ||
          element.style.getPropertyPriority(name) !== "important"
        ) {
          continue;
        }
        if (value) {
          element.style.setProperty(name, value, priority);
        } else {
          element.style.removeProperty(name);
        }
      }
      if (element.getAttribute("style") === "") {
        element.removeAttribute("style");
      }
    });
  };

  // Chromium resolves unused fixed insets to pixels in getComputedStyle, but
  // computedStyleMap keeps the authored `auto`. A fixed box anchored only to the
  // bottom edge is a footer. Top-anchored boxes, side rails and boxes anchored
  // to both edges belong to the first screen.
  const isAuto = (element: HTMLElement, property: "top" | "bottom"): boolean => {
    const value = element.computedStyleMap?.().get(property);
    return value === undefined
      ? getComputedStyle(element)[property] === "auto"
      : String(value) === "auto";
  };

  for (const element of document.querySelectorAll<HTMLElement>("body *")) {
    const position = getComputedStyle(element).position;
    if (position !== "fixed" && position !== "sticky") {
      continue;
    }

    if (position === "sticky") {
      // Without an inset, sticky boxes keep their in-flow position and stacking context.
      if (phase !== "single" && !styles.has(element)) {
        hold(element, { top: "auto", right: "auto", bottom: "auto", left: "auto" }, () =>
          element.style.setProperty("inset", "auto", "important"),
        );
      }
      continue;
    }
    const footer = isAuto(element, "top") && !isAuto(element, "bottom");
    if (phase === "single" || (footer ? phase === "last" : phase === "first")) {
      styles.get(element)?.();
      styles.delete(element);
    } else if (!styles.has(element)) {
      hold(element, { transition: "none", opacity: "0" }, () => {
        element.style.setProperty("transition", "none", "important");
        element.style.setProperty("opacity", "0", "important");
      });
    }
  }
}

export function restoreViewportElements(): void {
  const scope = window as CaptureWindow;
  for (const restore of scope.screenshotStyles?.values() ?? []) {
    restore();
  }
  delete scope.screenshotStyles;
}
