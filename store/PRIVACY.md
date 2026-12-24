# Browser extensions privacy notice

Updated 24 December 2026 for the eight extensions below. Each extension works independently. Installing one does not install the others.

## What happens to your data

- **Advanced Service View** stores the chosen HTTPS origin and feature switches locally. Chrome retains the site grant, redirect rules and script registrations. On that site the extension processes navigation URLs, record identifiers and page links to open the advanced view on the same site. The site receives the resulting requests. Use **Disable and forget** to remove the configuration and site access, then reload open tabs. This does not clear browser history or site logs.
- **Copy Tab URLs** reads available addresses in the current window, including pending addresses. Opening the toolbar popup copies the list to your clipboard. It does not read existing clipboard contents.
- **Copy Page URL** reads the address of the tab where you trigger it, optionally removes the query and writes the result to the clipboard. Both modes retain fragments. Its options page reads Chrome’s shortcut assignments.
- **npmjs to npmx** stores your route choices in local Chrome storage. Automatic redirects are off for a fresh installation. If enabled, matching npmjs.com page visits open on [npmx.dev](https://npmx.dev/) instead. The destination receives your network request, including the path and query, and can read the fragment in the browser. Package names, usernames, organisation names and searches may be sensitive. Using the npmx keyword sends the submitted package or search via navigation even with automatic redirects off. Disable Redirects to stop automatic forwarding. The destination operates independently and controls its own records.
- **Page Screenshot** uses the active tab’s address, page geometry and pixels to produce your requested image. This may include private material visible on the page. The default filename includes the host. Capture data is processed in memory. Save preferences, including your filename template, are stored in local Chrome storage.
- **Reading List Manager** reads addresses, titles, creation dates and read status. It reads a selected bookmarks file to add web links, saves HTML on export and removes entries after confirmation. Changes remain in Chrome Reading List and may sync to other devices according to your browser settings.
- **Export Saved Groups** reads files in the copied database folder you choose. Those files can contain other sensitive browser records. The extension processes the snapshot in memory to find group names, titles, positions and links. It displays a preview and lets you save JSON or copy links. Close the export tab and delete the temporary folder when finished.
- **Tessera** stores your links, titles, layout, images, recent emoji and preferences in local Chrome storage to display your New Tab workspace. It uses Chrome’s favicon service, reads files or content you choose to import or paste and can export a JSON backup. Opening a link contacts the site you select. Use reset to clear the workspace or remove the extension to clear extension storage.

## Retention, sharing and control

The extension code does not send these records to a developer-operated service or include advertising or analytics. It uses data for the features described here. There is no sale of data or use for credit decisions or personalised advertising in the reviewed code. The use of information received from Chrome APIs follows the Chrome Web Store User Data Policy, including Limited Use requirements.

Local extension preferences remain until changed or the extension is removed. Temporary processing ends as the relevant operation, document or worker ends. Removing an extension does not delete Reading List entries, snapshots, downloads, external site records, browser history, clipboard history or backups. Check these separately, including any devices or services that sync them. Treat exported files, screenshots and copied links as private. They can reveal identifiers, tokens or personal information.

For privacy questions use the developer contact on the extension’s Chrome Web Store listing. Please do not post personal URLs, database files or screenshots in public issues.
