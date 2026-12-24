# Advanced Service View

Open simple application services in advanced view on one configured HTTPS instance. This independent tool requires a compatible application service interface.

## Set up

1. Unpack the ZIP, or run `pnpm --filter @browser-extensions/servicenow-advanced-service-view build` from the repository root and load the extension's `dist` folder at `chrome://extensions`.
2. Open the toolbar popup. By default no site is configured. Enter the HTTPS origin of an instance you are authorised to use, for example `https://instance.example.org`. Paths, ports, credentials and wildcards are rejected.
3. Choose whether to rewrite matching links and handle in-page navigation. Select **Enable redirects** and review Chrome's site permission prompt.
4. Reload open tabs. To change site, enter another origin and enable it. To reset, choose **Disable and forget**. Reload any existing tabs after changes because already injected scripts live until navigation.

## Access and limits

The manifest declares optional HTTPS access so that custom hostnames work. Only the configured host is requested. Local storage keeps the origin and two switches. Dynamic rules handle matching top-level GET requests. Optional document-start scripts rewrite matching links and history entries on the same origin. The record identifier is preserved and the destination is fixed to the advanced view. The extension does not grant access to records, synchronise settings or contact a developer service.

Treat a site grant as sensitive. Only enable it on a trusted instance. Never include real record URLs or identifiers in public issues, examples or tests.
