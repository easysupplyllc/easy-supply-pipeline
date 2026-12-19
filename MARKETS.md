# Easy Supply market research

The public Markets tab is read-only. It uses the existing Worker and isolated Durable Object names. It never posts to an agency or makes a purchasing decision. The original decision log lives under its own unchanged object name. The pricing calculator works in the current tab with network connections disabled. Reloading clears entered values. Public reference values may be passed in the URL fragment.

## Service checks

- GET /api/markets returns summary groups, source freshness, quote calculations, historical examples and links. GET /api/markets/{key} returns the normalized rows for one source. GET /api/market-watch reports selected file checks. No endpoint accepts a collection target or a refresh command. Loading a new feed initializes its first background check. A failed scheduled attempt gets one delayed retry.
- Cron runs at minute 47 UTC each hour, with a separate recovery alarm for failed attempts. Six notice feeds, selected issuer pages and up to three rotating public originals are checked on every attempt. Other feeds run at 10 and 19 UTC, plus initial checks in the first three hours following the seed snapshot. Check actual timestamps in Sources. Initial means the validated snapshot is being served. Failed, stale and offline are separate conditions.
- Each source keeps the last successful normalized batch, its previous changed batch and up to 30 change summaries. The deployment snapshot supplies fallback data. The sample is bounded. It does not provide a complete time series. Per-source health is independent. A schema failure, invalid shape or major drop in coverage does not erase the previous batch.
- Source types include NYC procurement goods notices, South Carolina SCBO supply titles, Montgomery County MD contracts, recent Austin purchase lines, a separate targeted Austin price sample, USAspending contract awards and the 2024, 2025 and 2026 Milwaukee award indexes. The price sample can overlap the general feed and is excluded from product counts. Use the source links and date fields. Federal awards can be small releases. An expiration, option or prior purchase is never a future solicitation. Refresh the Milwaukee year list and validate the next index format when published.
- Public file monitoring covers selected, allowlisted direct PDF and XLSX links up to 4 MiB for active cases. It skips passed, parked and expired records. Links behind authentication, dynamic listings, new URLs and addenda need independent checks. Checksum differences stay flagged until revision review. Production choices for a detected change on the same revision are held. A hash never certifies document completeness or eligibility.
- The pipeline remains authoritative. Review original files, all pages, sheets and addenda before an event may enter production. Keep contacts, logins, confidential material and nonpublic documents out of this public repository.

## Quote reuse

An optional top-level pricing array in src/updates.json is separate from changes. Preserve it when syncing. Include only owner-provided business inputs safe for public release. Never infer a compatible item from a category. Each entry combines a quote and explicitly verified buyer lines. Use decimal dollars and YYYY-MM-DD expiry. Percentages are 0 to 100. The reference is a comparable competing or historical unit price. The quote-level unit and specification identifiers must agree with each verified line. Internal identifiers are uppercase letters, numbers, underscores and hyphens. Use one quote per project line. An omitted probability leaves ranking blank.

~~~json
{
  "pricing": [{
    "spec": "EXAMPLE-SPEC", "unit": "CASE", "moq": 100, "factory": 30, "expires": "2000-01-01",
    "buyers": [{
      "id": "ES-000", "line": "L01", "revision": "EXAMPLE", "verified": false,
      "spec": "EXAMPLE-SPEC", "unit": "CASE", "release": 100, "other": 8,
      "reference": 100, "units": 200, "chance": 20, "hours": 4, "expense": 10
    }]
  }]
}
~~~

This is an inert format example. Other costs include delivery, inventory, financing, duties and other costs outside the factory quote, per unit. Release means the smallest confirmed release, units means realistic fulfilled units if won. No price is a bid approval. Target sale is 80% of reference, delivered cost at most 50% of that sale, rounded down to cents. The ranking charges pursuit expense on every outcome and divides expected dollars by combined pursuit hours. Expired, conflicting, unverified, mismatched or stale quotes are held. Recheck the current official deadline and award rules separately.

## Validation

Run npm ci and npm run check. The test suite includes the existing archived bid IDs and bundled asset hashes as well as source failure recovery, parsing, market grouping, calculator boundaries, quote expiry and file changes. Validate the deployed domain and the next successful cron timestamp separately. To roll back, restore the affected implementation and trigger configuration from the previous revision and keep subsequent updates.json and the existing review log.

## Daily USAspending backup

Only if the fed status is backup, failed, offline or stale, check the same official public API with Node 22+ from the daily pipeline environment. Inspect src/markets.js before using its public data functions. The input is a fixed award search with no secrets. In a temporary project with the current ES module, run the following code in module mode.

~~~js
import {feeds,collect} from './src/markets.js'
const result=await collect(feeds.find(x=>x.key==='fed'),new Date().toISOString())
if(result.items.length!==100||result.read!==100||result.matched!==100)throw Error('Verify partial batch')
console.log(JSON.stringify(result))
~~~

Use only that validated public JSON as top-level federal in the normal src/updates.json merge. Compare the hash and timestamp against /api/markets/fed. Sync only when the data changed or the previous official check is at least 20 hours old. A new verified freshness date is a visible change. Preserve pricing, all prior edits and concurrent changes. Check the deployment. Do not clear the existing batch on failure. The site labels this route separately, retains the worker status and stops treating it as current after 36 hours. Record unresolved gaps in the normal review. Never fabricate a timestamp or use a different source.

## Daily triage and source coverage

Use /api/markets review.queue for public notices outside this tracker. They can already be in the research register. Match event, issuer and lot there before counting anything. Exact event links and normalized code matches in review.known include prior screens and passes. Check issuer identity on code matches. Review.updates contains observed added, revised or missing matched notice IDs from the last 24 hours. Disappearance is not a cancellation. Same-day dates still require exact time confirmation. Full official review remains mandatory.

NYC, South Carolina, Iowa DAS (100-row cap), Delaware (500), Los Angeles RAMP (1,500) and Montgomery County active solicitations (500) are checked hourly. The sample count includes out-of-scope titles. Classified notice totals exclude missing and past dates from the queue. There are no supplier credentials or private invitations in these feeds.

Six specific pages are checked hourly alongside the rotating files. Look for kind listing in /api/market-watch. Review both added and removed paths, edited dates, unresolved checks and the current originals. Same-revision changes remain on hold. Update revision after reconciling the issuer source. Missing, failed or stale checks also pause the affected pricing and production action. Page selectors focus on a specific event and can miss unrelated posts or unlinked changes. Never automatically open links supplied by a new page.

Virginia eVA FY 2027 samples the most recent 2,400 Ordered lines in codes 03778, 20070, 20074, 66524 and 64010 from the public state extract. Refresh frequency does not imply the state publishes daily. Check the order date. The sample uses positive prices of at least one cent through $250 and minimum quantity 50 in EA, CS, CT or BX. This is a price research filter only, independent of bid eligibility. Require a reconciled quantity times price, skip obvious fee lines and retain up to 240 high-value representative lines, one per buyer, order and product label. Order links identify the line in the state extract. Freight indicators reflect explicit descriptions only. Same-buyer observations on separate orders and separate dates are research signals. They do not establish independent awards, future releases or interchangeable specifications.

Where available prioritize deadline and status verification before reading for a new bid. Resolve actionable public gaps before rotating. If a candidate was screened before, resume at the saved gap or move on. Report separate counts for changed cases, unique current notices, first screens, duplicate or expired results, completed packets and submissions. Do not count a raw match or an unsourced bid as value.
