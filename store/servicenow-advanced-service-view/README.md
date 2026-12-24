# Advanced Service View for ServiceNow CMDB

## GitHub-only release

No Chrome Web Store listing, reviewer account or Google credentials are required. Do not configure a Store environment for this extension. GitHub release assets are public. Keep instance settings, test records and screenshots private.

1. Follow the [installation guide](../../extensions/servicenow-advanced-service-view/) with the canary ZIP in a clean Chrome profile.
2. On an authorised instance, check that redirects start disabled. Enable them, verify a supported record opens in advanced view with its identifier intact and check unrelated pages are unaffected. Test each optional switch separately.
3. Select **Disable and forget**, reload the tabs and check that the site grant is gone and redirects stop. These live checks require access to a compatible instance.
4. Follow the [stable release guide](../../README.md#independent-production-releases). Select `servicenow-advanced-service-view` and `github-only`. Review the dry run before approving a release. Updates require manual installation.
