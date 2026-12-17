# Copy Tab URLs

Click the toolbar icon in the window you want to copy. Paste the list anywhere
that accepts plain text. Each URL appears on its own line in tab order,
including pinned tabs, duplicate URLs and browser pages.

The popup shows how many URLs were copied. It uses the last committed URL, falling back to
the pending destination only when no URL has committed. Tabs without a URL are skipped. If
there are no URLs to copy, the clipboard is left untouched.

## Install unpacked

1. Run `pnpm --filter @browser-extensions/copy-tab-urls build` from the repository root.
2. Open `chrome://extensions`, enable **Developer mode** and select **Load unpacked**.
3. Choose `extensions/copy-tab-urls/dist`.
4. Pin **Copy Tab URLs** in the extensions menu for one-click access.

## Privacy

The extension uses `tabs` to read URLs in the current window and
`clipboardWrite` to copy them when the toolbar popup opens. It never reads the
clipboard, stores URLs or sends them over the network. Check the list before
sharing it, as URLs can contain private information such as access tokens.
