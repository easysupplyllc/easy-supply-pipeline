# Easy Supply · Private bid tracker

Read-only mobile and desktop view of the Easy Supply LLC register. No editing, database, write endpoint, email, buyer contact or submission integration. Data and documents are private: **keep the repository private**. Do not publish the offline HTML or expose the public/ folder separately.

## Open locally

The standalone Easy-Supply-Preview.html includes its own data, images, spreadsheets and PDFs. Download and open it in a modern browser. Only outbound source links need internet. Treat this download like the register; it is not password protected.

To run the hosted version locally with Node 24:

    npm ci
    npm run check
    printf 'LOCAL_ONLY=1\n' > .dev.vars
    npm run dev

Use the printed http://127.0.0.1 address. The development setting only works there; never put LOCAL_ONLY in deployed configuration. Rebuild the offline copy with `node scripts/preview.js` (writes to dist/).

## One-time Cloudflare setup · authorized maintainer only

1. Pick a free subdomain on an existing Cloudflare zone, e.g. bids.example.com. Use [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) to create a self-hosted application protecting the entire hostname including /api and /files. Allow only the two intended email addresses via your identity provider or one-time PIN. No bypass policy.
2. In wrangler.jsonc, fill in ACCESS_TEAM (the short name before .cloudflareaccess.com), ACCESS_AUD (the Access application's audience tag), and ALLOWED_EMAILS (comma-separated addresses matching the policy). Add a top-level property before vars, replacing the example domain:

       "routes": [{"pattern": "bids.example.com", "custom_domain": true}],

3. From the repository root, after approval, use `npx wrangler login`, `npm run check`, then `npm run deploy`. This is a Worker with [static assets](https://developers.cloudflare.com/workers/static-assets/) and a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), not Pages. The Worker runs first, checks the signed Access token, issuer, audience and approved email for every asset, and fails closed if unconfigured. Keep workers.dev and previews disabled. Do not configure any cache override.
4. Before sharing, confirm a signed-out private window cannot retrieve /, /api/projects or /files/nassau.pdf. Then test an allowed viewer, the project drawer, refresh and downloads. No production domain or Access credentials are included.

## Ongoing changes

The bid register is authoritative. Give changes in the Easy Supply chat. The web app reads a released snapshot, **not** the chat or the register directly. The displayed version identifies the published copy. Refresh fetches the current published copy. No automatic publishing is configured.

For the maintainer: update the approved register first. Reconcile the complete event set by agency and solicitation, preserve stable ES IDs, and replace src/snapshot.json with the reviewed projection (version, asOf, records). Recheck historical references and coverage; lines cite register v22 and update cites v23. Update evidence version labels if adding later citations. Retain prior history in private version control. Bundle only approved public sources in public/files, using distinct revision names, byte counts and SHA-256. Never put confidential agency material, credentials or correspondence here. Update snapshot count assertions for reviewed changes. Run tests and regenerate the offline copy. Release only after approval; a private Git branch linked to Workers Builds can automate deployment of approved merges later. No user data entry in the tracker.

## Reading the numbers

The eight numbered priorities are review order from the Dec 13 register. Other open records follow by deadline. Use Size basis to group pools, indicative comparisons and historical benchmarks. None are Easy Supply revenue or credited offers. Deadlines show Eastern plus recorded local time inside each bid. An asterisk means verify the date. Check source versions before relying on any event. All 36 open records are review incomplete. The three declined aluminum bids are archived, excluded from deadline reminders. 29 distinct files are linked to 15 opportunities; the others have source references and review notes. Links may expire. Fonts and icons are local; licenses in public/.
