# ServiceNow Advanced Service View

**Excluded from GA.** This utility is tied to one employer’s authenticated instance. An unlisted link permits installation by anyone who obtains it. No approval for wider distribution, authorised reviewer account or equivalent test environment has been established. The store workflow has no entry for this extension. Existing unpacked builds remain available.

## Evidence and privacy

The [manifest](../../extensions/servicenow-advanced-service-view/manifest.json) grants declarativeNetRequestWithHostAccess on one HTTPS host. The static rules redirect application-service routes on that host. The MAIN-world history hooks and isolated all-frame content script support in-app navigation and link rewriting. This exposes the integration to page changes and frame interactions.

The code handles internal record identifiers, links and navigation URLs to open the advanced view on the same instance. These are potentially confidential web history and website content. No extension storage or external reporting endpoint was identified. The enterprise application may record requests. Review the organisation’s information handling, branding and authorisation requirements before any distribution decision.

## Reassessment

Obtain owner authorisation and a reviewer-safe test instance with synthetic data. Check direct, embedded and history navigation, Back behaviour and unrelated pages against the host-specific rules. Review the need for MAIN world and all frames. Do not submit internal screenshots, credentials or production records. Any approved store proposal must remain Unlisted and receive a separate review.
