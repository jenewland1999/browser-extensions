# Tessera

**Unlisted candidate · pending publisher checks** | Productivity | [Source](../../extensions/tessera) | [Release notes](../../extensions/tessera/CHANGELOG.md)

## Listing

Replace your New Tab page with a workspace of nested sections and links.

Replace Chrome’s New Tab page with a personal workspace. Arrange links inside nested sections, change the layout, choose emoji or custom icons and export a JSON backup. A guided introduction helps you get started. The workspace stays in this browser profile. Back up before removing the extension.

## Single purpose and permissions

Replace your New Tab page with a workspace of nested sections and links.

- `favicon` displays icons through Chrome’s internal favicon endpoint.
- `storage` persists links, layouts, artwork and preferences locally.
- The newtab override provides the workspace itself. No search provider change is requested.

## Privacy practices

Website content and user-provided URLs. Local storage contains section names, addresses, icons, backgrounds, layout, recent emoji and preferences. Import reads selected files or pasted data. JSON backups may contain private links and images. Opening a tile navigates to the chosen site.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

Open a new tab, follow the guide, create a section and add an example.org link. Open another new tab to verify persistence. Export, review an import and cancel before replacing anything. Disable Tessera and check Chrome restores its new tab experience.

## Audit and decision

`src/model.ts` normalises imported data. `src/newtab.ts` checks navigation schemes, sanitises SVG and limits file reads. `src/persistence.ts` handles saves. Fonts and emoji data ship locally. Review keyboard access to sorting and import, storage quota errors and pattern attribution before release. No separate search function is advertised.

Run the [publication checklist](../README.md) before approving this item. Use the tessera folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
