# npmjs to npmx

**Unlisted candidate · pending publisher checks** | Developer Tools | [Source](../../extensions/npmjs-to-npmx) | [Release notes](../../extensions/npmjs-to-npmx/CHANGELOG.md)

## Listing

Redirect npmjs.com page visits to npmx.dev.

Open supported npm packages, searches, user profiles and organisations on npmx.dev. Switch on Redirects and choose the routes you want. Matching URLs, including search terms and fragments, go to npmx.dev. You can also type npmx and press Tab in the address bar to open a package or enter search followed by a term. This independent tool is unaffiliated with npm and npmx.

## Single purpose and permissions

Redirect npmjs.com page visits to npmx.dev.

- `declarativeNetRequestWithHostAccess` redirects selected top-level GET routes before loading.
- HTTP and HTTPS on npmjs.com and www.npmjs.com allow those rules and the matching content script. Registry and other subdomains are outside scope.
- `webNavigation` handles same-document history changes on the two filtered hosts.
- `storage` keeps the local master and route switches. The omnibox keyword handles explicit shortcuts.

## Privacy practices

Web history and user activity, including searches. Redirects start disabled on a fresh profile. Enabling them passes matching paths and queries to npmx.dev over HTTPS. Page scripts there can read fragments. Submitted keyword text becomes a package or search URL even with redirects off. Local settings persist until reset or removal. Destination logging is outside the extension’s control.

The packaged logic contains no identified remote code. Use the [privacy notice](../PRIVACY.md) alongside this disclosure. Check the live form against the exact build before signing the Limited Use declaration.

## Reviewer instructions

Use a fresh Chrome profile without personal or company data. No extension account is needed.

Before enabling redirects visit https://www.npmjs.com/package/react. Enable Redirects and revisit to check the npmx.dev destination. Disable Packages and repeat. Try npmx followed by Tab and search react. Check unsupported settings pages stay on npm.

## Audit and decision

`rules/*.json` defaults off in the manifest. `src/background.ts` filters history by host and targets the originating document. `src/content.ts` requires a matching source and HTTPS destination. `src/settings.ts` rolls back failed writes. Saved enabled settings may persist on update. Check both direct and in-page navigation, consent copy, and logo rights before submission. THIRD_PARTY_NOTICES.md includes the MIT attribution. Review trademark use separately.

Run the [publication checklist](../README.md) before approving this item. Use the npmjs-to-npmx folder in the store-listings artefact for the 128 px icon, product screenshot and small promotional tile.
