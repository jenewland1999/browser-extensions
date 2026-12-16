# Reading List Manager

**Unlisted candidate · pending publisher checks** | Productivity | [Source](../../extensions/reading-list-manager) | [Release notes](../../extensions/reading-list-manager/CHANGELOG.md)

## Listing

Import, export, and clear Chrome Reading List entries.

Back up your Chrome Reading List as bookmarks HTML with separate read and unread folders. Import web links from a bookmarks HTML file or clear your list after confirmation. Imports skip existing addresses. Keep the popup open until the operation finishes. Export before clearing, as changes can sync to your other devices.

## Single purpose and permissions

Import, export, and clear Chrome Reading List entries.

- `readingList` queries entries, adds imported links and removes entries after confirmation.
- `downloads` opens the save dialog for the HTML backup.

## Privacy practices

Web history and website content. Processes selected HTML, URLs, titles, creation dates and read status. Imports and deletions modify Chrome Reading List, which may sync. The exported HTML remains wherever saved.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

Add two example pages and mark one read. Export and inspect both folders. Cancel Clear and check the count. In the disposable profile only, confirm Clear, reimport the backup and check for duplicates on a second import.

## Audit and decision

`src/export.ts` parses in an inert template, accepts absolute HTTP(S) URLs and escapes exported text. Limits are 10 MiB and 10,000 links. `src/popup.ts` asks before deletion and reports partial failures. Closing the popup can interrupt processing. Verify a round trip and keyboard confirmation manually.

Run the [publication checklist](../README.md) before approving this item. Use the reading-list-manager folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
