# Copy Page URL

Click the toolbar icon or use the shortcut to copy the current page URL without
its query string. Use the second shortcut to keep the complete URL.
Both forms preserve the fragment, including any question marks after `#`.

| Action        | macOS               | Windows and Linux |
| ------------- | ------------------- | ----------------- |
| Without query | Command + Shift + U | Alt + U           |
| With query    | Command + Shift + Y | Alt + Shift + U   |

The macOS defaults leave Command + U available for underline. A **?** badge
means a shortcut is unassigned. Hover over the icon for details and set
the shortcut at `chrome://extensions/shortcuts`. Check this page after
upgrading if Chrome has retained your previous shortcut assignments.
The toolbar badge shows ✓ for success or ! if copying failed. Use the full
URL for pages that rely on query parameters, such as search results.

## Install unpacked

1. Run `pnpm --filter @browser-extensions/page-url-copier build` from the repository root.
2. Enable **Developer mode** at `chrome://extensions` and select **Load unpacked**.
3. Select `extensions/page-url-copier/dist`.

The extension uses `activeTab` on invocation and `clipboardWrite` to copy.
Chromium versions without clipboard access in service workers use a temporary
`offscreen` document. No page scripts, storage or network requests are involved.
