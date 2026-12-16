# Export Saved Groups

**Unlisted candidate · pending publisher checks** | Productivity | [Source](../../extensions/export-saved-groups) | [Release notes](../../extensions/export-saved-groups/CHANGELOG.md)

## Listing

Export saved tab groups from a local Chromium snapshot.

Preview saved Chrome tab groups, including closed groups, from a copy of the Sync Data LevelDB folder. Save titles, positions and addresses as JSON or copy URLs in group order. Requires a private snapshot taken after quitting Chrome. Instructions focus on macOS. Shared groups and unsaved tabs are excluded. This is a best-effort export, not a complete backup.

## Single purpose and permissions

Export saved tab groups from a local Chromium snapshot.

No manifest or host permissions. The user selects a folder through the file picker. A download link saves JSON and an explicit button writes to the clipboard.

## Privacy practices

Web history and website content. The chosen database can contain unrelated sensitive sync records. Local parsing inspects database files and selects saved group records. Group names, tab titles, positions and URLs appear in memory and the chosen output. Delete the private snapshot after verification.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

Create a disposable Chrome profile and save a named group with two example sites. Close it, note Profile Path at chrome://version and fully quit Chrome. Copy Sync Data/LevelDB outside the profile. Reopen Chrome and select that copy. Compare the preview with JSON and clipboard order. Never submit a personal snapshot.

## Audit and decision

`src/leveldb.ts` reads live tables and logs, limits decoded blocks and filters saved group keys. `src/groups.ts` handles skipped records. `src/export.ts` uses textContent and limits input to 256 MiB. **Hold submission until a current Chrome snapshot passes a manual comparison.** Synthetic fixtures cannot establish compatibility with changing Chromium formats. Do not delete groups based solely on the export.

Run the [publication checklist](../README.md) before approving this item. Use the export-saved-groups folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
