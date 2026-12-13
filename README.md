# Easy Supply · Read-only bid tracker

Read-only mobile and desktop view of the Easy Supply LLC register. No editing, database, write endpoint, email, buyer contact or submission integration. This release displays the public GitHub snapshot without an account. The Worker rejects write methods. Search indexing is discouraged, but the data and documents are public.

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

The bid register is authoritative. Give changes in the Easy Supply chat. The web app reads a released snapshot, **not** the chat or the register directly. The displayed version identifies the published copy. Refresh fetches the current published copy. Publishing from GitHub depends on the connected Cloudflare build settings.

For the maintainer: update the approved register first. Reconcile the complete event set by agency and solicitation, preserve stable ES IDs, and replace src/snapshot.json with the reviewed projection (version, asOf, records). Recheck historical references and coverage; lines cite register v22 and update cites v23. Update evidence version labels if adding later citations. Retain prior history in private version control. Bundle only approved public sources in public/files, using distinct revision names, byte counts and SHA-256. Never put confidential agency material, credentials or correspondence here. Update snapshot count assertions for reviewed changes. Run tests and regenerate the offline copy. Release only after approval; a Git branch linked to Workers Builds can automate deployment of approved merges later. No user data entry in the tracker.

## Reading the numbers

The eight numbered priorities are review order from the Dec 13 register. Other open records follow by deadline. Use Size basis to group pools, indicative comparisons and historical benchmarks. None are Easy Supply revenue or credited offers. Deadlines show Eastern plus recorded local time inside each bid. An asterisk means verify the date. Check source versions before relying on any event. All 36 open records are review incomplete. The three declined aluminum bids are archived, excluded from deadline reminders. 29 distinct files are linked to 15 opportunities; the others have source references and review notes. Links may expire. Fonts and icons are local; licenses in public/.
