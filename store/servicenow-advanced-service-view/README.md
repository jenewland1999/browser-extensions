# Advanced Service View

**Unlisted candidate · live verification required** | Productivity | [Source](../../extensions/servicenow-advanced-service-view)

## Listing

Open supported application service records in advanced view on one HTTPS instance you choose.

Set your instance URL, approve access to that site and open application service records directly in advanced view. Choose whether to rewrite matching links and handle in-page navigation. Disable and forget the instance at any time.

Requires an existing account on a compatible instance with the classic application service interface. The extension converts supported simple application service links to the advanced view of the same record. It cannot grant access to records. This is an independent extension with no affiliation to the platform vendor.

## Single purpose and permissions

Open supported application service records in advanced view on the chosen site.

- Optional HTTPS host access supports custom domains unknown at installation. The extension requests one specific host when the user enables redirects.
- `declarativeNetRequestWithHostAccess` redirects matching main-frame GET requests on that host.
- `scripting` registers optional document-start scripts on that site for matching links and history navigation.
- `storage` remembers the origin and two preferences locally.

## Privacy practices

Review web history, website content and user activity disclosures. The extension processes matching navigation URLs, record identifiers, link destinations and link activation on the configured site. These may be sensitive. It opens records on the same site. No developer-operated endpoint is involved. See the [privacy notice](../PRIVACY.md).

## Reviewer instructions

Use the authorised test instance and non-production account provided privately in the dashboard. No separate extension account is needed. Start in a clean Chrome profile and confirm no site access on installation. Open the toolbar popup, enter the supplied HTTPS origin and select **Enable redirects**. Decline first, then retry and grant access. Reload the test site.

Open the supplied example application service from its table. Verify that the advanced view opens for the same record. Check Back, a modified click and in-page navigation. Disable link rewriting and history handling separately and reload after each change. Check an unrelated site is unaffected. Choose **Disable and forget**, reload and confirm the original behaviour and removal of the site grant.

## Publisher checks before submission

- Verify those steps with a non-sensitive test record and arrange reviewer access. Supply the URL, login procedure and test record in the dashboard only. Never put credentials or private URLs in this repository.
- Use the independent name and icon. Do not claim certification or endorsement. The listing above avoids third-party marks. If a compatibility reference is needed, verify it first and follow the [vendor’s trademark rules](https://www.servicenow.com/trademarks.html), including the prescribed attribution in full.
- Review the generated screenshot and permissions, confirm **Unlisted** and follow the [publication checklist](../README.md). A GitHub release is independent of store approval.
