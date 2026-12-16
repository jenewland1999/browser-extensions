# Page Screenshot

**Unlisted candidate · pending publisher checks** | Productivity | [Source](../../extensions/page-screenshot) | [Release notes](../../extensions/page-screenshot/CHANGELOG.md)

## Listing

Save viewport or full-page screenshots in PNG, JPEG, or WebP format.

Capture the visible area or scroll through a longer page and save the result as PNG, JPEG or WebP. Choose a filename template and whether to ask where to save. Scrolling capture normally stops at 10,000 CSS pixels. Very wide, changing or protected pages may give incomplete results or fail. Check the image for private information before sharing.

## Single purpose and permissions

Save viewport or full-page screenshots in PNG, JPEG, or WebP format.

- `activeTab` gives temporary access to capture the invoked tab.
- `scripting` measures and scrolls the page and manages fixed elements during stitching.
- `downloads` saves the image.
- `storage` keeps local format, quality, filename and save preferences.

## Privacy practices

Website content and web history. Visible pixels may contain personal communications, financial, authentication or health information. Tab URL checks protect capture continuity. The hostname may appear in filenames. Images are processed in memory and saved via Chrome downloads. Settings persist locally.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

On a long non-sensitive test page, compare Viewport with Full page. Save in two formats and check the filename, scroll restoration and fixed headers. Change tabs mid-capture and verify that a changed tab cancels the capture. Try a restricted browser page.

## Audit and decision

`src/background.ts` checks tab identity and uses a capture lock. Its fetch decodes a capture data URL. `src/capture.ts` bounds canvas size and height. Chrome 127 is the floor for general action.openPopup support. Manually test large displays, lazy content, cancellation and download prompts. Browser smoke checks do not establish pixel fidelity.

Run the [publication checklist](../README.md) before approving this item. Use the page-screenshot folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
