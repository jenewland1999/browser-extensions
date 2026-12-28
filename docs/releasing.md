# Releasing extensions

## Browser tests

Run `pnpm install --frozen-lockfile`, `pnpm validate` and `pnpm smoke:chromium` from the repository root. Set `CHROME_PATH` to a Chrome for Testing or Chromium executable if it is outside the default locations. The browser runs headlessly in a temporary profile. The [Test workflow](https://github.com/jenewland1999/browser-extensions/actions/workflows/test.yml) runs the same scenarios on pushes and pull requests.

Chrome checks tab ordering and window isolation, shortcut assignments and URL handling, npm rule matches, screenshot height limits and format controls, Reading List clear and restore, Tessera backup, import cancellation, restoration and persistence and the saved group format written by Chrome. The checks use synthetic data and substitute the clipboard and confirmation prompts. They do not certify operating system shortcuts, native download dialogues, visual fidelity or third-party sites. Investigate any failure before release.

For [Advanced Service View](../extensions/servicenow-advanced-service-view/README.md#live-check-before-release), verify redirects on an authorised instance. Never put company data or credentials into CI.

## Canary releases

```mermaid
flowchart TD
  A["Push to main after merge"] --> B["Validate and build all eight extensions"]
  B --> C["Package ZIPs and checksums"]
  B --> D["Collect changes since the previous canary"]
  C --> E["Create tag and immutable GitHub prerelease"]
  D --> E
```

A push to main tests and packages every workspace. The canary prerelease contains all eight ZIPs, SHA256SUMS and an immutable CHANGELOG.md covering the previous reachable canary up to this commit. The shared canary starts at the highest reachable stable version across the extensions and historical repository releases. Conventional Commits determine the next patch, minor or major version. Each new version starts at `canary.0` and advances once per tagged build. For example, after releasing 1.4.0, two fixes produce `v1.4.1-canary.0` and `v1.4.1-canary.1`. A subsequent feature starts `v1.5.0-canary.0`.

Chrome’s numeric manifest version uses the stable baseline and the number of commits since that release. This keeps builds increasing when the display counter resets. Another extension reaching the same version does not reset the baseline. Stable versions remain independent. Keep release immutability enabled. A retry checks all GitHub asset digests and refuses conflicting tags or drafts.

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

See the [Chrome Web Store instructions](#chrome-web-store) and [privacy notice](../PRIVACY.md). GitHub-only is the default. Advanced Service View for ServiceNow CMDB always stops at GitHub. The other seven extensions, including Tessera, are restricted to **Unlisted** distribution when using the Chrome Web Store.

Each eligible extension owns a CHANGELOG.md. Its newest numeric heading is the proposed production version. Add release notes and bump only the affected headings in a reviewed PR. Use a patch for fixes, a minor for features and a major for incompatible changes. This single version source avoids generated commits to main. A new version only becomes a release once its tag is published.

1. After the merge, inspect the successful Test run and canary artefacts.
2. Run **Stable release** on main once the canary for the current main commit succeeds. The workflow pins the exact dispatch commit and refuses a missing or ambiguous canary. Leave dry run enabled first. The plan verifies the immutable prerelease, commit ancestry and asset digests. It repackages the downloaded ZIPs, changing only the manifest version fields. It never executes candidate code or builds a moving main checkout as the release payload.
3. Choose **changed** to compare the shipped files after normalising versions. An extension without an independent release is included on its first run. **Changed** is the default. For a first release, pick one extension from the scope dropdown. Choose **all** to force every eligible extension. Forced new releases require higher versions even for identical code.
4. Review the workflow summary, ZIP checksums and notes. To publish, rerun with dry run disabled. Protect the github-ga environment with main-only deployment rules and required reviewers. Set GA_RELEASE_ENABLED=true there only after protection is active. Approve the listed releases individually. Check branch protection and disable environment bypass.
5. Each publication creates an immutable tag such as tessera@1.4.0 at the candidate SHA and a GitHub Release with one ZIP, SHA256SUMS and its full changelog. The shared repository latest link is not advanced. The release summary uses the newest changelog section.

A newer release, incompatible file allowlist, missing version bump or conflicting tag stops promotion. Rerunning the same candidate verifies existing releases and never replaces assets. Select only failed extensions on a retry. Inspect any draft before retrying. For corrections, bump the extension’s version, merge a fix and promote a new canary. Independent GA runs are serialised separately so pending approvals cannot block canaries.

## Chrome Web Store

Use the matching folder under `extensions/<slug>/store/` for each listing. Update the text when behaviour or permissions change.

- [Copy Page URL](../extensions/copy-page-url/store/listing.md)
- [Copy Tab URLs](../extensions/copy-tab-urls/store/listing.md)
- [Export Saved Groups](../extensions/export-saved-groups/store/listing.md)
- [npmjs to npmx](../extensions/npmjs-to-npmx/store/listing.md)
- [Page Screenshot](../extensions/page-screenshot/store/listing.md)
- [Reading List Manager](../extensions/reading-list-manager/store/listing.md)
- [Tessera](../extensions/tessera/store/listing.md)

### Submission materials

Download **store-handoff** from the successful Test run for the release commit. Extract it once. Each folder includes a preview ZIP, checksums, changelog, icon, screenshot, promotional tile and dashboard text. Regenerate images with `node scripts/smoke-chromium.ts --store-images` and preview packages with `node scripts/promotion.ts preview` after building.

1. For a new item, approve a **github-only** stable release for that extension first. Verify the GitHub ZIP against its SHA256SUMS with `shasum -a 256 -c SHA256SUMS`. Compare its digest with the preview. Upload only the approved extension ZIP in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
2. Use `listing.md` and the matching images for Store listing. Confirm support details, branding, attribution and rights. Use `privacy.md` for permission justifications and data disclosures. Review against the build before certifying. Supply the [public privacy URL](https://github.com/jenewland1999/browser-extensions/blob/main/PRIVACY.md). Provide `reviewer-instructions.md` text where needed.
3. Save **Unlisted** distribution and reopen the dashboard to verify it. Anyone with the link can install. Request deferred publication for review once authorised. Verify visibility and version before publishing. Check installation from the direct link in a clean profile. Configure automated updates only after the initial listing is published.

## Configure protected updates

- Protect main, require review of workflow and release scripts, and restrict Actions. In repository Settings → Environments create github-ga and cws-EXTENSION for each eligible directory slug. Restrict deployments to main, require trusted reviewers and disable bypass. Prevent self-review if another reviewer is available. Set GA_RELEASE_ENABLED=true only in github-ga after protection is configured. A newly created empty environment is insufficient.
- Enable Chrome Web Store API in a dedicated Google Cloud project. Follow [Google’s OAuth setup](https://developer.chrome.com/docs/webstore/using-api/) for the authorised publisher. Request only `https://www.googleapis.com/auth/chromewebstore` with offline access. Keep the refresh token and client secret out of logs, files and chat. Account for expiry of test-mode consent. The grant may cover other publisher items. Revoke and replace it on exposure.
- In each protected cws-EXTENSION environment set variables CWS_PUBLISHER_ID, CWS_EXTENSION (exact slug) and CWS_ITEM_ID. Store CWS_CLIENT_ID, CWS_CLIENT_SECRET and CWS_REFRESH_TOKEN as environment secrets. Verify the ID belongs to this extension in the dashboard. No repository-wide credentials. Withhold configuration and approval until the item ID and visibility are verified.
- Wait for the canary on main and inspect the dry-run plan. For every selected Store item independently check the configured ID, last published visibility, pending submissions and unsaved edits. Select **confirmed_unlisted** only after verifying Unlisted in Distribution. API v2 reuses the last published visibility and fetchStatus cannot independently prove it. Do not change dashboard state while a release runs. Do not automate an item whose visibility has changed.
- For updates select **staged-review** to hold publication after Google review, or **publish-after-review** to release automatically when Google approves. Turn off dry run only with owner approval. After the GitHub jobs succeed, approve each protected store job separately. Only the final step receives Google credentials. It verifies the asset digest, refreshes OAuth, checks status and version, uploads, waits for success, submits with review enabled and checks the submitted version. Final Google approval can take longer than the workflow.
- For staged updates verify version, identity and distribution in the dashboard again before the owner publishes. For automatic delivery, monitor the review outcome there. Confirm the installed version from the unlisted link. Anyone who knows that URL can install the extension.

## Recovery and references

Only a push to main generates the shared GitHub canary. GA runs queue separately. If one GitHub job fails, the store jobs wait for a successful run. Retry the failed jobs or select the remaining extensions. A rerun for the same candidate verifies identical assets. Never substitute a different package under a published version. If a submission times out or has an unclear outcome, check the dashboard before retrying. A staged item can go live on another publish call. Cancel an incorrect submission in the dashboard if possible, then fix forward with a new version.

Google guidance covers [programme policies](https://developer.chrome.com/docs/webstore/program-policies/policies), [local data handling](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), [listing images](https://developer.chrome.com/docs/webstore/best-listing), [distribution](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution), [upload](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/media/upload), [status](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus) and [staged review](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish).
