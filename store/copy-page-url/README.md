# Copy Page URL

**Unlisted candidate · pending publisher checks** | Productivity | [Source](../../extensions/copy-page-url) | [Release notes](../../extensions/copy-page-url/CHANGELOG.md)

## Listing

Copy the current URL with or without its query string.

Click the toolbar button to copy the current address without its query string. Choose the full-address shortcut for links that rely on search parameters. Both keep the fragment after #. Open Extension options to check your shortcuts or reassign them in Chrome. Removing the query does not anonymise a link.

## Single purpose and permissions

Copy the current URL with or without its query string.

- `activeTab` reads the address of the tab you invoke the action on.
- `clipboardWrite` writes the chosen text.
- `offscreen` provides a temporary document when the service worker lacks clipboard access.

## Privacy practices

Web history. The active URL is processed transiently, including its query before removal. The resulting text goes to the system clipboard and may persist in clipboard history or sync. Shortcut settings come from Chrome.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

Visit https://example.org/?sample=yes#part. Click the icon and paste into a text editor. Expect https://example.org/#part. Open Extension options, check assignments and invoke the full shortcut. Verify that the query returns. A question mark badge means an assignment is missing.

## Audit and decision

`src/url.ts` retains fragment content. `src/background.ts` serialises writes and closes the offscreen document in finally. `src/shortcuts.ts` reads actual assignments. Test conflicting shortcuts on macOS and Windows and confirm clipboard success and failure badges. The single-page workflow is distinct from bulk tab export.

Run the [publication checklist](../README.md) before approving this item. Use the copy-page-url folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
