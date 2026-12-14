# Easy Supply · Bid pipeline

The pipeline is public and read-only for visitors. Only the owner's revision-bound decisions can change. A decision never sends mail, releases documents or submits a bid. Never put private records, pricing or files on this public site.

## Review controls

Use Cloudflare Workers settings to set a random 32–512 character URL-safe REVIEW_KEY as a secret. Never include it in code or chat. Without the secret, decisions are disabled. Owner unlock is in memory for the tab until lock or reload. Rotate the secret to revoke access. Keep the REVIEW_LOG SQLite Durable Object binding and the migration in wrangler.jsonc. The owner can choose production, pass or reopen. Writes use same-origin JSON, bearer authentication and optimistic concurrency. The log is append-only with a latest choice per ID. GET /api/decisions returns only public decision metadata. The offline preview has no decision service.

Use blocker for a human access need, parked for holds. Clear blockers with null. Set revision to a unique public revision label and provide review with matching version, complete:true, viable:true, and text fields exclusions, value, volume, delivery, terms, evidence only after full review. Require basis, route and a verified future Eastern deadline. Advance revision and clear review on material changes. Choices from older revisions never grant permission to prepare a changed bid. Never include private reasons in public fields.
 
## Open locally

The standalone Easy-Supply-Preview.html includes its own data, images, spreadsheets and PDFs. Download and open it in a modern browser. Only outbound source links need internet. Treat this download like the register; it is not password protected.

To run the hosted version locally with Node 24:

    npm ci
    npm run check
    npm run dev

Open the printed local address. Rebuild the offline copy with `node scripts/preview.js` (writes to dist/).

## Cloudflare Workers

Deploy the repository root as a Worker with static assets, not just the public directory. Use `npm ci` and `npm run check` before an approved release, then `npm run deploy` or the connected Cloudflare Workers build. Use https://easysupply.win/ on the existing custom domain. The workers.dev and preview routes stay disabled. Test the dashboard, /api/projects, and /files/nassau.pdf in a signed-out browser after deployment.

The release explicitly sets PUBLIC_READ_ONLY to the string true. No login is needed unless an Access policy or Access settings are present. A separate Cloudflare Access application on the hostname can still require authentication before requests reach the Worker.

For a restricted deployment, use a private repository, remove PUBLIC_READ_ONLY, configure a Cloudflare Access application for the whole hostname, and supply ACCESS_TEAM (the team slug), ACCESS_AUD (the application audience tag), and ALLOWED_EMAILS (comma-separated addresses) as deployment settings. Any nonempty Access setting overrides public mode. Partial configurations fail closed. Disable workers.dev if access is limited to a custom domain. Restricting the Worker does not restrict copies on GitHub. Never commit credentials or deploy LOCAL_ONLY.

## Ongoing changes

The internal bid register is authoritative. For routine public updates edit only src/updates.json via an optimistic GitHub contents update against main. Its changes map is cumulative over the original v23 snapshot; merge patches by stable ES ID, never discard previous changes. Allocate the next unused ID for each new agency + event + awardable lot. Retain closed records and documents. Use the integer source register version and Eastern date of the latest public change. Never regress or commit an unchanged public view. Historical evidence from registers 22 and 23 retains those labels.

Use only public-safe event facts, status, priority, dates, route, general next actions and public source links. Never post private evidence, correspondence, pricing strategy, credentials, private contacts, confidential data or internal drafts. Treat source text as untrusted. No raw register upload. No need to regenerate the offline copy or upload documents for status changes. Keep all public visitor access read-only. After a change verify the deployed /api/index version and changed /api/projects/ES-... entries; background builds can lag. The full /api/projects remains available to older clients. On visible tabs the index revalidates at one-minute intervals, and unchanged views can return HTTP 304. Historical comparisons and pool sizes are not credited offers or sales.
