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
| [Export Saved Groups](extensions/export-saved-groups)                                    | Export saved tab groups from a local Chromium snapshot.                       |
| [Tessera](extensions/tessera)                                                            | Build a nested, local-only new tab workspace.                                 |

## Requirements

- Node.js 26.13.0 or newer within the Node.js 26 LTS line
- pnpm 12.18.0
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

## Canary releases

```mermaid
flowchart TD
  A["Push to main after merge"] --> B["Validate and build all eight extensions"]
  B --> C["Package ZIPs and checksums"]
  B --> D["Collect changes since the previous canary"]
  C --> E["Create tag and immutable GitHub prerelease"]
  D --> E
```

A push to main tests and packages every workspace. The canary prerelease contains all eight ZIPs, SHA256SUMS and an immutable CHANGELOG.md covering the previous reachable canary up to this commit. The tag uses the existing shared Conventional Commit baseline and a unique commit count. The shared version prefix is a channel identifier. Production versions advance independently. Keep release immutability enabled. A retry checks all GitHub asset digests and refuses conflicting tags or drafts.

## Independent production releases

```mermaid
flowchart TD
  A["Manual Stable release on main"] --> B["Verify canary and select extensions"]
  B --> C{"Dry run or no changes?"}
  C -->|Yes| D["Report plan and stop"]
  C -->|No| E["Approve each GitHub release"]
  E --> F["Publish independent tag, ZIP and changelog"]
  F --> G{"Store eligible, delivery selected and Unlisted confirmed?"}
  G -->|No| H["Finish on GitHub"]
  G -->|Yes| I["Approve store job and verify release ZIP"]
  I --> J["Submit for Google review"]
```

See the [unlisted publication guide and eight readiness reports](store/README.md) for setup and the two optional store delivery modes. GitHub-only is the default. Advanced Service View for ServiceNow CMDB always stops at GitHub. The other seven extensions, including Tessera, are restricted to **Unlisted** distribution when using the Chrome Web Store.

Each eligible extension owns a CHANGELOG.md. Its newest numeric heading is the proposed production version. Previous sections document repository history, including the former shared release tags. The first independent release starts at 1.4.0. Add release notes and bump only the affected headings in a reviewed PR. Use a patch for fixes, a minor for features and a major for incompatible changes. This single version source avoids generated commits to main. A new version only becomes a release once its tag is published.

1. After the merge, inspect the successful Test run and canary artefacts. Use a canary produced after the new naming, packaging and changelog changes landed.
2. Run **Stable release** on main once the canary for the current main commit succeeds. The workflow pins the exact dispatch commit and refuses a missing or ambiguous canary. Leave dry run enabled first. The plan verifies the immutable prerelease, commit ancestry and asset digests. It repackages the downloaded ZIPs, changing only the manifest version fields. It never executes candidate code or builds a moving main checkout as the release payload.
3. Choose **changed** to compare the shipped files after normalising versions. An extension without an independent release is included on its first run. **Changed** is the default. For a first release, pick one extension from the scope dropdown. Choose **all** to force every eligible extension. Forced new releases require higher versions even for identical code.
4. Review the workflow summary, ZIP checksums and notes. To publish, rerun with dry run disabled. Protect the github-ga environment with main-only deployment rules and required reviewers. Set GA_RELEASE_ENABLED=true there only after protection is active. Approve the listed releases individually. Check branch protection and disable environment bypass.
5. Each publication creates an immutable tag such as tessera@1.4.0 at the candidate SHA and a GitHub Release with one ZIP, SHA256SUMS and its full changelog. The shared repository latest link is not advanced. The release summary uses the newest changelog section.

A newer release, incompatible file allowlist, missing version bump or conflicting tag stops promotion. Rerunning the same candidate verifies existing releases and never replaces assets. Select only failed extensions on a retry. Inspect any draft before retrying. For corrections, bump the extension’s version, merge a fix and promote a new canary. Independent GA runs are serialised separately so pending approvals cannot block canaries.
