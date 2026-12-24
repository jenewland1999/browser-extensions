# Copy Page URL

## Single purpose and permissions

Copy the current URL with or without its query string.

- `activeTab` reads the address of the tab you invoke the action on.
- `clipboardWrite` writes the chosen text.
- `offscreen` provides a temporary document when the service worker lacks clipboard access.

## Privacy practices

Web history. The active URL is processed transiently, including its query before removal. The resulting text goes to the system clipboard and may persist in clipboard history or sync. Shortcut settings come from Chrome.

[Privacy notice](../../../PRIVACY.md)
