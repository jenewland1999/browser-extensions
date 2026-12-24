# Advanced Service View for ServiceNow CMDB

Open simple application services in advanced view on one configured HTTPS instance. This independent tool works with compatible ServiceNow CMDB application service records. It is not affiliated with or endorsed by ServiceNow.

## Set up

1. Download the versioned ZIP and SHA256SUMS from the matching [GitHub release](https://github.com/jenewland1999/browser-extensions/releases) tagged `servicenow-advanced-service-view@<version>`. Verify the checksum with `shasum -a 256 -c SHA256SUMS` and extract the ZIP to a permanent folder. Alternatively, run `pnpm --filter @browser-extensions/servicenow-advanced-service-view build` from the repository root and use the extension's `dist` folder. At `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the folder containing manifest.json. GitHub-only installations require manual updates. Verify each new ZIP, replace the folder contents and select **Reload**.
2. Open the toolbar popup. By default no site is configured. Enter the HTTPS origin of an instance you are authorised to use, for example `https://instance.example.org`. Paths, ports, credentials and wildcards are rejected.
3. Choose whether to rewrite matching links and handle in-page navigation. Select **Enable redirects** and review Chrome's site permission prompt.
4. Reload open tabs. To change site, enter another origin and enable it. To reset, choose **Disable and forget**. Reload any existing tabs after changes because already injected scripts live until navigation.

## Access and limits

The manifest declares optional HTTPS access so that custom hostnames work. Only the configured host is requested. Local storage keeps the origin and two switches. Dynamic rules handle matching top-level GET requests. Optional document-start scripts rewrite matching links and history entries on the same origin. The record identifier is preserved and the destination is fixed to the advanced view. The extension does not grant access to records, synchronise settings or contact a developer service.

Treat a site grant as sensitive. Only enable it on a trusted instance. Never include real record URLs or identifiers in public issues, examples or tests.

## Live check before release

Use an authorised instance with non-sensitive test records. Confirm redirects start disabled. Enable the extension and open a supported record. Check the advanced view retains the record identifier and unrelated pages are unaffected. Test each switch separately. Select **Disable and forget**, reload and check site access and redirects are removed. Keep instance details private.

Select `servicenow-advanced-service-view` and `github-only` in the [stable release workflow](../../docs/releasing.md#independent-production-releases).
