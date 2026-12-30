# Browser extensions

Chromium extension monorepo managed with pnpm workspaces and
Turborepo.

## Extensions

| Extension                                                                                | Description                                                                   |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Advanced Service View for ServiceNow CMDB](extensions/servicenow-advanced-service-view) | Open application service records in advanced view on one configured instance. |
| [Copy Tab URLs](extensions/copy-tab-urls)                                                | Copy the current window’s tab URLs, one per line.                             |
| [npmjs to npmx](extensions/npmjs-to-npmx)                                                | Redirect compatible npmjs.com pages to npmx.dev.                              |
| [Page Screenshot](extensions/page-screenshot)                                            | Capture viewport and full-page screenshots.                                   |
| [Copy Page URL](extensions/copy-page-url)                                                | Copy the current URL with or without its query string.                        |
| [Reading List Manager](extensions/reading-list-manager)                                  | Import, export, and clear Chrome Reading List entries.                        |
| [Tessera](extensions/tessera)                                                            | Build a nested, local-only new tab workspace.                                 |

## Requirements

- Node.js 26.15.1 or newer within the Node.js 26 LTS line
- pnpm 12.30.1
- Chrome for Testing or Chromium for the unpacked-extension smoke test

## Commands

```sh
pnpm install --frozen-lockfile
pnpm validate
```

`pnpm validate` checks formatting without changing files, then runs lint, type
checking, build, tests, and exact ZIP-content checks. Run `pnpm format` to apply
formatting and `pnpm smoke:chromium` to launch Chrome for Testing or Chromium
with all built extensions loaded unpacked.

Workspace and root builds use the same allowlist in `scripts/archive-spec.ts` and write archives with fixed timestamps and entry
ordering for deterministic, cross-platform ZIP output.

Run one extension task with a workspace filter:

```sh
pnpm --filter @browser-extensions/npmjs-to-npmx build
```

See each extension directory for unpacked installation instructions.

To install a packaged stable or canary build, see
[Install an extension from a release](docs/install-from-release.md).

### Keep released extensions up to date in Chrome on macOS

`pnpm local:extensions` downloads the latest stable release of each extension into `~/browser-extensions/<slug>`. It verifies each ZIP against its `SHA256SUMS`. It replaces files in the same folder, so Chrome keeps each extension's ID and data. It also reports Developer mode and loaded extensions for each Chrome profile.

1. Run `pnpm local:extensions --setup` once. It installs the extensions and opens `chrome://extensions` in each profile. Turn on Developer mode, then load each folder with **Load unpacked**. Chrome does not allow a script to do these steps.
2. Later, run `pnpm local:extensions`. Then select **Update** on `chrome://extensions`, or add `--restart` to quit and reopen Chrome.

Other options: `--check` reports without changes, `--json` prints machine-readable output, `--profile <name>` limits which profiles are reported or opened and `--dir <path>` changes the folder. The [update-browser-extensions](skills/update-browser-extensions/SKILL.md) agent skill runs these steps and summarises the changes.

## Releases

See [Releasing extensions](docs/releasing.md) for automatic canaries, manual GitHub releases and unlisted Chrome Web Store distribution. Advanced Service View for ServiceNow CMDB is GitHub-only.

[Privacy notice](PRIVACY.md)
