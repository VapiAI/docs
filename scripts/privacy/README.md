# Docs consent

`fern/docs.yml` requires Fern native analytics consent. `fern/assets/privacy.js`
exports `window.vapiDocsConsent.getSnapshot()` and `subscribe(listener)` (returns
an unsubscribe function). A frozen snapshot contains `ready`, `analytics`,
`marketing`, `personalization`, and monotonically increasing `generation`.
Unresolved/malformed CMP state denies optional collection. Osano owns regional
rules and saved preferences; there are no public-site account lookups.

The adapter reconciles initialized/saved callbacks, including absent payloads
through `Osano.cm.getConsent()` (see the [official Osano API](https://developers.osano.com/cmp/javascript-api/developer-documentation-consent-javascript-api)). Unsaved acceptance does not grant permission;
a denial toggle stops immediately. Optional Analytics and Marketing both respect
GPC and Osano's explicit `OPT-OUT`/`OPT_OUT` Do Not Sell/Share choice. A plain
Marketing category denial leaves Analytics independent. Unsaved opt-out removal
cannot undo a pending restriction before save. Future asynchronous optional integrations must compare the initiating
snapshot generation with the current generation before startup/send; never
queue/replay denied events. Integrations without verified stop behavior stay off.

Fern 5.216.0's CLI schema documents `settings.require-analytics-consent` and
`window.fernAnalyticsConsent` followed by `window.dispatchEvent(new
Event('fern-analytics-consent'))`. The bridge writes the property before the
event. Initial/late grants activate collection; withdrawal sets false immediately
and latches Fern off until full reload, including withdrawal during SDK import.
The local Astro runtime implements a native denied transport guard and removes
PostHog cookies/local/session storage. Test that runtime on every Fern upgrade.
Necessary framework modules may load before Osano; their presence is not evidence
of optional SDK initialization. Fern emits remote head scripts ahead of local ones.
The beforeInteractive consent bridge therefore loads the existing Osano script after
the search guard and its preload listeners are installed. If Osano fails to load,
the denied defaults remain in effect.

`privacy-requests.js` stamps current effective consent at fetch/XHR dispatch only
to `https://api.vapi.ai` and `https://api.eu.vapi.ai`. Fern's
`settings.disable-explorer-proxy: true` sends native API playground requests
directly to those API origins so this adapter can stamp consent at dispatch.
Other origins, docs framework requests, and CDNs are untouched. Request/init
headers, auth, bodies, credentials, and signals retain native behavior. The two
consent headers are adapter-owned.
This is browser request context only; server optional dispatch enforcement belongs
to PRO-4276. No requests or account actions are created by this adapter.

Custom HockeyStack, Reo, HubSpot tracking, LinkedIn and cross-domain PostHog
configuration were removed. Native ungated GA4 was removed. GTM-MWQNDPQ2 and
unverified optional integrations remain disabled even after Accept All. Requested
subscription delivery and the existing disabled voice-widget flag are preserved.

`privacy-search.js` checks the effective Analytics snapshot before dispatch.
Eligible query analytics uses the native flat JSON multiquery POST from a fresh,
trusted edit in the Fern search dialog. The signed key must carry the observed
anonymous public scope for `docs.vapi.ai` and `fern_docs_search`. The adapter
reads the scope for this check and leaves the signed key intact. It preserves
native analytics flags, tags and the anonymous SDK token for eligible queries.
Delayed work from before consent, programmatic or history searches, unknown
credential scopes and other supported search encodings run with both flags
disabled. Necessary search keeps its query, filters, ranking, language,
authorization, signed key and `algolia-client-js-*` host cache. The exact
same-origin `/api/fern-docs/search/v2/key` continues to omit `X-User-Token`.
Unsupported search body encodings fail locally.

Insights accepts only a native result click from a trusted pointer or keyboard
selection with the matching query ID, result path, object ID, position and
anonymous token. The query ID must come from an eligible response that matches
the current trusted edit. The adapter keeps the admitted query, ID and up to
100 hit mappings per ID in memory for two minutes, capped at 16 query IDs. This
allows a fresh edit to select a consented result from Fern's response cache. A
response cached before consent remains unattributed when Fern reuses it after
grant. Other Insights attempts settle locally through beacon, fetch or XHR.
The adapter suppresses authenticated event identifiers. The SDK's click-query
cache accepts entries only during a matching trusted selection. The audited
`algolia-user-token` storage key only accepts anonymous-format values under
Analytics consent. Startup clears older values, and withdrawal clears both keys
and in-memory eligibility immediately. Regrant after withdrawal requires a full
reload. The native client defaults to in-memory Insights identity and
`_ALGOLIA` cookies remain suppressed.

Before optional Algolia dispatch, the adapter also compares the current
first-party Osano consent record with the one observed at grant. It uses the
record as an opaque change signal. A save in another tab pauses query analytics
and Insights in the open tab until reload, including edits to other categories
whose effect on Analytics that tab's CMP has yet to confirm. A local save
that confirms Analytics keeps attribution eligible, including when Osano writes
the local consent record after its saved callback. Unreadable consent storage
keeps necessary search available without attribution.

On every Fern upgrade, recheck the native selectors, app ID, retry hosts, key
scope, endpoints, authentication, request encodings, query IDs, storage, startup
order and fallback behavior. Hosted verification covers authenticated search,
live provider acceptance, and cross-tab withdrawal for each integration.
[PRO-4285](https://linear.app/vapi/issue/PRO-4285)

## Validation

Use Node 22 with the SHA-verified Fern installation from the repository setup:

```sh
npm ci --ignore-scripts
npx playwright install chromium
npm run test:privacy
node fern/custom.spec.js
npm run test:privacy:browser
```

The browser command starts a local Fern docs preview on ports 3212/3213 using
`FERN_CLI_PATH`; no hosted preview or publication is created. Optionally use
`DOCS_CONSENT_URL=http://localhost:3212` with an existing local preview. Browser
coverage includes denied/unresolved storage and request initiation, late/initial
acceptance, withdrawal/reload, delayed SDK import, GPC, API headers, navigation,
native search results and pointer or keyboard selection, and a requested
subscription against an exactly intercepted endpoint. API-header tests use
exactly intercepted synthetic paths;
they never exercise a call, payment, or account change. Local preview omits API
reference generation (`--skip-api`); full playground/auth/credential behavior and
search backend results require release preview verification.
The native search fixture enables the generated island's hosted key path, then
intercepts the key, facet, search and Insights requests. No fixture analytics
reach Algolia.

Osano decisions and collection responses are fixtures; actual generated Fern
HTML, consent runtime, bundled SDK and custom scripts run in Chromium. All request
initiations and failures are recorded, including fulfilled requests. Optional
request checks classify vendor hosts and the Fern analytics proxy; they do not
abort trackers. Synthetic collection/config responses and remote extension scripts (empty JS)
are narrowly fulfilled to avoid sending test telemetry to a live analytics project. Subscription and API service
responses are also local fixtures. These tests prove local runtime enforcement,
not live Osano regional configuration, provider classification, or hosted release
behavior; live session-recorder extension behavior is not certified. CI stores request evidence for seven days. Local artifacts stay in the
temporary directory.

## Release and safe disablement

1. Before publication, preserve the existing hosted request/storage baseline and
   the published Osano version, regional rules, classifications, and Strict-mode
   snapshot. Coordinate disabling Osano's automatic Google-consent bridge so this
   adapter is the sole Google-consent writer; this repository change does not
   publish Osano settings. No GTM or other disabled tracker may be re-enabled.
2. Validate a hosted preview with the actual published CMP in applicable opt-in
   and opt-out regions, saved choices, category combinations, GPC, withdrawal,
   regrant/reload, SPA routing, search results and API playground. Confirm necessary
   framework/CDN code is allowed by Osano without broad Essential vendor exemptions.
   Observe request initiation, failed requests and storage with positive controls;
   do not use blanket tracker aborts. Do not submit real forms/calls/payments or
   persist production account opt-outs during validation.
3. Release only after hosted/provider checks pass and owners approve the separate
   publication. Confirm the served native consent meta, script/config propagation,
   absent GA4/GTM/unverified loaders, and withdrawal behavior after caches update.
   Current local evidence does not complete hosted/provider acceptance.
4. If analytics enforcement fails, publish a protective docs configuration that
   removes the `analytics.posthog` block and changes the bridge's `allowFern` to
   unconditional `false`, retaining `require-analytics-consent: true`, Osano, both
   consent adapters and necessary functionality. If the generated runtime still
   includes internal analytics, verify it stays denied before that publication.
   Never revert to an old ungated build or restore removed trackers. Validate the
   served artifact and cache propagation; a deployment cannot remotely stop scripts
   in tabs already running an old release. Do not add telemetry to measure denials.
