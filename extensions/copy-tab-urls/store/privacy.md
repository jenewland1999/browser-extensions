# Copy Tab URLs

## Single purpose and permissions

Copy all tab URLs in the current window to the clipboard, one per line.

- `tabs` reads addresses across this window, including background tabs. An active-tab grant would miss them.
- `clipboardWrite` writes the list when the popup opens and on retry.

## Privacy practices

Web history. Current or pending URLs can contain tokens, search terms or private document identifiers. The list passes through memory to the system clipboard. Clipboard history and device sync can retain copies.

[Privacy notice](../../../PRIVACY.md)
