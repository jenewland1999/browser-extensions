# Export Saved Groups

Read a local snapshot of Chromium’s saved tab groups, including closed groups,
without opening the tabs. Preview groups, save one JSON file with group names,
tab titles, positions and URLs, or copy all URLs, one per line in group order.
Duplicate URLs are retained. No browser permissions, uploads or persistent
extension storage are required.

## Install unpacked

1. From the repository root, run `pnpm --filter @browser-extensions/saved-group-exporter build`.
2. Enable **Developer mode** at `chrome://extensions` and click **Load unpacked**.
3. Choose `extensions/saved-group-exporter/dist`.

## Export from Google Chrome on macOS

1. Open `chrome://version` in the profile with your groups. Copy **Profile Path**.
2. In Finder press **Shift + Command + G**, paste that path and press Return.
3. Quit Chrome completely with **Command + Q**. Open **Sync Data** in Finder
   and copy the entire **LevelDB** folder to a private local folder outside
   the profile. Use **Command + C** and **Command + V** to leave the original in place.
4. Reopen Chrome and click the extension icon. Select the copied **LevelDB**
   folder. Chrome may call this an upload. The extension reads files locally.
5. Check the group and URL counts and expand a few groups before using
   **Save grouped JSON** or **Copy all URLs**.
6. Close the export tab and delete the temporary copy. Keep the original
   profile intact. Both the folder and the exported URLs may be sensitive.

## Limits

This is a best-effort export from a private Chromium format. It includes
ordinary saved groups, whether open or closed. Shared groups, unsaved tabs
and separate profiles are outside the scope of the export. Never rely on the
export as your only backup without checking the results.

The reader follows the LevelDB manifest and resolves writes and deletions by
sequence number. It supports uncompressed and Snappy tables. It only decodes
saved group payloads using Chromium's
[local wrapper](https://github.com/chromium/chromium/blob/main/components/saved_tab_groups/proto/saved_tab_group_data.proto)
and [group schema](https://github.com/chromium/chromium/blob/main/components/sync/protocol/saved_tab_group_specifics.proto).

The exporter checks for the transaction logs and tables named by the manifest,
verifies table sizes and footer signatures, and validates CRC32C checksums on
log records and table blocks. Missing required files or failed checks stop
the export. The preview reports tabs without a matching group separately and
excludes them from both outputs. A consistent snapshot can still be out of
date, so check the results against Chrome before deleting any groups.
