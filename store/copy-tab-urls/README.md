# Copy Tab URLs

**Unlisted candidate · pending publisher checks** | Productivity | [Source](../../extensions/copy-tab-urls) | [Release notes](../../extensions/copy-tab-urls/CHANGELOG.md)

## Listing

Copy all tab URLs in the current window to the clipboard, one per line.

Open the toolbar popup to copy the URLs in this window in tab order, one per line. The popup reports how many it copied and how many lacked an address. Use Copy again to repeat. Opening the popup replaces your clipboard. Check the list for private links before sharing.

## Single purpose and permissions

Copy all tab URLs in the current window to the clipboard, one per line.

- `tabs` reads addresses across this window, including background tabs. An active-tab grant would miss them.
- `clipboardWrite` writes the list when the popup opens and on retry.

## Privacy practices

Web history. Current or pending URLs can contain tokens, search terms or private document identifiers. The list passes through memory to the system clipboard. Clipboard history and device sync can retain copies.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

Open example.org and example.com in one window and a third site in a separate window. Click the toolbar icon. Paste into a plain text editor, verify order and window isolation, then reorder and repeat.

## Audit and decision

`src/copy.ts` queries currentWindow and sorts by index. `src/popup.ts` checks the popup context and focus before automatic copying and reports errors via a status region. No host grants. Check clipboard denial and first-click behaviour manually. Distinguish this bulk operation from Copy Page URL in listing review to reduce repetitive-content risk.

Run the [publication checklist](../README.md) before approving this item. Use the copy-tab-urls folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
