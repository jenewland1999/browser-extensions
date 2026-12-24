# npmjs to npmx

## Single purpose and permissions

Redirect npmjs.com page visits to npmx.dev.

- `declarativeNetRequestWithHostAccess` redirects selected top-level GET routes before loading.
- HTTP and HTTPS on npmjs.com and www.npmjs.com allow those rules and the matching content script. Registry and other subdomains are outside scope.
- `webNavigation` handles same-document history changes on the two filtered hosts.
- `storage` keeps the local master and route switches. The omnibox keyword handles explicit shortcuts.

## Privacy practices

Web history and user activity, including searches. Redirects start disabled on a fresh profile. Enabling them passes matching paths and queries to npmx.dev over HTTPS. Page scripts there can read fragments. Submitted keyword text becomes a package or search URL even with redirects off. Local settings persist until reset or removal. Destination logging is outside the extension’s control.

[Privacy notice](../../../PRIVACY.md)
