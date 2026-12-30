# Page Screenshot

Lightweight Manifest V3 Chrome extension for timestamped viewport and full-page screenshots.

## Features

- Capture the visible viewport or stitch the full page in one downward pass.
- Show fixed overlays once and keep sticky content in its normal position.
- Save as lossless PNG or adjustable-quality JPEG and WebP.
- Save directly to `Downloads` or choose a location for each capture.
- Customize filenames with domain, capture type, date, and time tokens.
- Trigger either capture type with configurable browser shortcuts.

## Install unpacked

1. Run `pnpm --filter @browser-extensions/page-screenshot build` from repository root.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Choose `extensions/page-screenshot/dist`.

## Settings

Screenshots save automatically to `Downloads`. Enable **Choose each time** to select another location for each capture. Chrome does not allow extensions to silently save outside the browser's Downloads directory.

The popup keeps its compact toolbar size and scrolls when the controls exceed the browser's popup height limit.

Choose PNG, JPEG, or WebP in the popup. JPEG and WebP support adjustable quality.

Customize filenames with these tokens:

| Token      | Example       |
| ---------- | ------------- |
| `%domain%` | `example.com` |
| `%type%`   | `full-page`   |
| `%date%`   | `2026-07-25`  |
| `%time%`   | `09-08-07`    |

The default is `%domain%_%type%_%date%_%time%`. The selected file extension is appended automatically, and characters that are unsafe in filenames are sanitized.

## Shortcuts

Use `Ctrl+Shift+1` for the viewport and `Ctrl+Shift+2` for the full page. On macOS use Control, not Command. Chrome may retain your previous assignments. If another app intercepts a shortcut, change it at `chrome://extensions/shortcuts`.

## Full-page capture

Full-page capture scrolls down the page once, loading deferred content while stitching viewport captures. Use **Cancel capture** in the popup to stop before downloading. Closing the popup lets the capture continue. Capture uses the initial document size, even on infinite feeds. Up to 96 viewport tiles are supported. Large images are scaled down to fit a 256 MiB canvas and 32,767 pixels per side (16,383 for WebP). The popup indicates when scaling is expected. Zoom out to reduce the tile count or use Viewport for native detail.

Sticky elements stay in their normal document position. Fixed elements anchored to the top, such as headers and side rails, appear once at the start. Fixed elements anchored only to the bottom, such as footers, appear once at the end. Pages that scroll inside `<body>` are captured. When the body scrolls but does not fill the window, the popup shows "This page scrolls inside an element. Use Viewport." Dynamic content, other nested scrolling areas and embedded frames can still affect the result.

If you cancel the save dialog, the popup shows "Save cancelled."
