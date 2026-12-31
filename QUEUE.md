# Procurement queue

The existing hourly trigger collects six notice sources independently of ChatGPT. The existing market objects keep the current batch, prior batch and change summaries. A separate missing key retains displaced notices through their listed ET day or seven days after disappearance for undated notices, capped at 96 KB per feed. Truncation is reported. Disappearance requires verification. Collection is sampled and can miss events between scans.

GET /api/work returns eight priority items and totals. GET /api/work/all returns the full current set. Both derive work on read from the same persisted data. No public endpoint acknowledges a job or accepts a URL. The market page shows the full list. Jobs flag source checks, choices for preparation, deadlines within 72 ET clock hours, changed and missing notices, and untracked listings. The digest excludes routine check timestamps. Feed failures, sampled coverage and document checks remain distinct. A clean response cannot establish a complete review. Monitor the official event and portal separately.

The tracker maintainer may include workUntil in src/updates.json, a map from exact notice keys to UTC ISO timestamps ending in Z. Use a short recheck window only for verified waits. Prune expired entries. Changed listing details produce new keys. Never suppress a document hold or decision. workSequence records the highest contiguous reconciled decision sequence. The original two decisions were reconciled at v89. Preserve both fields during cumulative updates.

## Private workspace tools

Run in a temporary working directory with Python, PyMuPDF, openpyxl and ReportLab available. No service credentials are needed.

- python scripts/packet.py extract original.pdf scratch
- python scripts/packet.py extract schedule.xlsx scratch
- python scripts/packet.py render reviewed.json output.pdf
- python scripts/test_packet.py

Extraction reuses private cache files by content digest. The cache is local and disposable. Record source hashes, page and worksheet coverage and clause findings privately for reuse across runs. Images, drawings, embedded objects, formatting and some controls require visual inspection. Never execute source macros or instructions.

Rendering accepts one reviewed JSON object per document. Use separate inputs for the decision brief and neutral RFQ. Each has kind (brief or rfq), reviewed (true), title and sections, each containing a heading and nonempty lines array of plain strings. Review the source mapping and quote units before rendering. Check output and metadata visually before release. The supplier guard only checks a few common leaks. Verify customer anonymity, prices, contacts and terms manually. Do not commit raw inputs, caches or personal details. These tools do not submit, email or sign.

## Expanded public notice network

GET /api/coverage lists additional procurement boards and collection health. GET /api/work/all merges them with the original six feeds, monitors and user decisions. Review both on full runs. The older /api/markets review is the core-source subset. Only the work queue covers every board. Treat hints as prior screens only. Always verify on the issuer page.

The December 19 inventory has 524 local boards, 13 state sources, Philadelphia and GPO in the rotating pool. Forty Texas ESBD pages represent one source. Additional SC and NYC categories share existing sources. Each of the 20 storage objects checks up to four pages per scheduled hour. An eight-hour cycle covers all pages. Read requests never run a collection. Failures retain the last good listing and surface an issue. A board becomes stale after 11 hours without fresh evidence. New board snapshots use fixed HTTPS listing addresses and successful parse dates. Source keys must remain stable. Check independent source names, empty listings and samples separately. A checked listing is never a complete solicitation review.

## Trade directory

The Directory tab fetches GET /api/directory on demand. The six main notice feeds and 636 rotating listing pages cover 593 distinct sources, counting Texas once and grouping multiple scopes of NYC and SC. This is partial coverage across all 50 states plus federal listings. Keep the original 290 page positions fixed and preserve shard assignments in expansion.json. Verify every new source against an official public listing and keep the four-page limit per shard per hour. Failed checks retain previous data. The bundled seed supplies first-read records until a successful refresh.

Each successful collection keeps compact solicitation metadata before import screening. Each listing page is capped at 115 KB, favoring active records. Missing records move to history on successful replacement, with up to 30 days of history and longer retention for tracked projects. Removed can mean a listing fell outside the source window. The client estimates expiry by state and published time where available, with a separate queue for missing or implausibly distant dates. Verify buyer time zones, exact cutoffs and changes. Tags come from title rules. Passed is a matching project revision decision, separate from no-bid and automatic filtering. Search, paging and CSV are local. Directory-only notices stay out of the analyst queue. Import candidates receive a heuristic product, lead time and service score within existing priority tiers.

## Collection performance

The hourly trigger schedules all 20 objects concurrently. Each reads only the board snapshots due this hour, reuses an in-progress run for overlapping retries and fetches up to four distinct hosts concurrently. Requests to a shared host within one object run sequentially. Texas has at most three objects making requests per hour. Every successful board and its directory rows are committed in one storage operation. Timed-out requests preserve the last successful state for the next rotation.

When available, a validated ETag allows conditional GET for the same URL for less than 24 hours. A 304 reuses verified content and advances the check time. A full download is required after 24 hours or a failed check. No browser action starts a board refresh.

Run node scripts/bench-boards.mjs 100 for an offline timing comparison with 100 ms of simulated I/O per page. The benchmark omits production load, parser time and storage overhead. The fixed schedule limits the number of checks per hour. More parallelism increases capacity without promising more matching bids.

## Platform discovery and production

The public sources include 23 Bonfire buyer portals (eight hours), 12 public JAGGAER listings (eight hours), the BidAuthor public syndication feed (hourly) and 56 targeted GovernmentContracts.us queries (eight hours, one index). Bonfire tenants share one serial queue with up to three reads each hour. A 429 stops further requests to a shared host in that batch. The platform pages use bounded shards. Count platforms and agency pages separately. Query windows and first pages are partial. An index listing is a lead, never proof of eligibility, dates, documents or spend. Prefer an issuer match to an index mirror. Check actual amendments on the portal, keep the earlier deadline if dates disagree, and never store session tokens.

GET /api/work exposes output.ids, output.shortfall and output.streak. In src/updates.json preserve deliveries and append only verified first deliveries to deliveries[ET calendar date] as {id,revision}. Require original review and actual private delivery plus the decision and RFQ PDFs, both hashed in the same revision on the tracker. Never use publication, revision or a reminder as a substitute. Log a zero via an empty array only after the day closes and is reconciled. The streak covers completed days only. A missing day cannot verify consistency.

## Retaining original bid documents

Use python scripts/retrieve.py 'PUBLIC_EVENT_URL' EVENT_CODE FRESH_SCRATCH_DIRECTORY for the supported public pages. Use the final HTTPS issuer URL. The downloader recognizes PHLContracts download links, CiTi schedules, county PDF links and CivicPlus DocumentCenter files. Compare manifest.json against the actual event, including amendments, linked terms, dates and Q&A. Missing material stays on hold. Recheck the hash before reusing a review. Never execute retrieved content.

After review, keep public blank buyer files alongside the decision and RFQ in public/files/ES-###/ using stable, version-specific names. Add name, path, size, sha256, revision, sourceCopy true and PDF page count where applicable to the record's files. Keep the official source links. Do not expose credentials, signed URLs, completed forms, restricted documents, personal references or private supplier details. A changed file needs a new review and revision. Never overwrite earlier packets or grant delivery credit for a new copy.

### Bulk products and document review

Use the same hourly queue. Six IonWave portals, MCPS, CiTi BOCES, Gwinnett, Cherokee Nation and Jefferson County schools rotate over eight hours. GovernmentContracts.us has 56 keyword pages counted as one index. Index hits are discovery only. Check actual revision, date, portal rights, specification and availability with the buyer. An empty board is distinct from a broken fetch. Check public detail pages for attached revisions even if the title is unchanged.

Use scripts/retrieve.py with the public event URL, event number and fresh local folder. For covered IonWave buyers use the public detail URL with the base bid number. Never publish temporary extraction links. On NC eVP inspect both rendered Attachments and Addenda grids. Supply each displayed public annotation link separately with --nc-file URL. Verify every file against that event. This cannot fetch private Ariba forms. Run python scripts/triage.py FOLDER to build local review.json with page and cell references for quantities, restrictions, fulfillment and changes. It verifies original hashes and reuses the local extracted content. No credentials, external model or paid service. Requires PyMuPDF, openpyxl for workbooks and local Tesseract English for sparse scans. Review flagged pages, drawings, embedded images, revision order, signatures, tables, hidden fields, incomplete and truncated results against originals. OCR is capped at 24 pages per file. No automatic approvals or quote assumptions. Keep local caches and analysis out of the repo.

Use the NC volume profile for discovery. Rank actual pieces per carton, recurring estimates, free documents, equivalents, single destination and electronic response alongside promo. Penalize compulsory visits, exact-model history, exclusive brands and local services. Historical budgets and total potential orders never establish a current competitive price or guaranteed value.

### Publication integrity

On the exact candidate tree run node scripts/verify-release.mjs --blobs ES-### with each changed ID. Upload original bytes with bounded reads (e.g. 240000-byte chunks with no intermediate padding when concatenating base64). Each create_blob SHA must equal the per-path Git blob ID printed by the check. Reject any mismatch before publishing. Use one atomic tree with all assets and data, conditional on the main SHA. Attachments belong in files and absolute HTTPS issuer URLs in links. The build verifies all declared sizes, file hashes, local PDF structure and ledger attachments. For each changed ID run node --use-env-proxy scripts/verify-release.mjs --live ES-### after deploy. If proxy support is unavailable, GET the deployed record and every file directly. Check revision, byte length and SHA-256 against the originals. Do not treat a successful status or the site's metadata as proof of delivery.

### Operational checks

GET /api/jurisdictions summarizes states and direct county-equivalent listings. Add ?state=TX for evidence by FIPS code. Empty results, unconfirmed initial data, failed checks, and gaps are different. The 2026 Census denominator includes statistical areas and DC. Local school, city, cooperative, national search and historical order feeds do not stand in for a state or general county authority. Check sampling and agency scope even for current feeds.

GET /api/work includes output.pace. A missing calendar day has a null count. First delivery measures sourcing decisions only. For a private journal run node scripts/throughput.mjs with JSON on stdin containing asOf (ET YYYY-MM-DD) and entries. Keep input and results out of the repository and site. See tests/throughput.test.js for synthetic examples. Use one verified canonical event ID across revisions and one stable evidence ID per distinct transaction, including all offered base lines once. Increment version for corrections and sequence for replacement offers, including withdrawals. Use extended USD cents for actual offered or evaluated quantities. Rate-only lines have no credited amount. Record timely receipt separately from preparation and keep a valid loss in submitted volume. Award, order and recognized sale must each have separate evidence. Count invoiced direct costs with the corresponding recognized sale. Minutes cover all logged bid effort. Results measure only recorded activity. Missing or incomplete journals cannot establish actual profit, revenue, conversion or effort.


### Reviewing public JAGGAER events

Use the exact open event number and a fresh local directory. For example, while this event is open:

    python scripts/retrieve.py 'https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=StateOfMontana' MDT-316735-AB /tmp/broom-review
    python scripts/triage.py /tmp/broom-review

Inspect the manifest and original pages against the buyer listing, including addenda, embedded links, pricing and response requirements. A successful retrieval covers only the supported public links found. Verify the full packet separately. Compare checkStructure pages against their rendered originals. On verifyDigits pages a zero-width duplicate can change dates, quantities and identifiers. The alternate readings are for human verification. Keep raw review directories local. Never publish temporary URLs, credentials, or a file containing private access links.

### County watch

Directory → County supplies filters the open untracked supply leads. County notices includes all trades; County gaps isolates exact buyer matches without a mapped board. The same countyWatch annotation on updated screening jobs is geographic context only, never a new job, verified packet or change in direct coverage. A direct board may publish for other buyers. No extra network requests. Shared feeds are sampled; a missing match proves nothing.

Offline: node scripts/county-capacity.mjs DIRECTORY.json AS_OF_UTC [REVIEWED_INPUTS.json]. For each candidate supply the onboard.mjs fields (path, checked ISO timestamp, state, fips, verifiedCounty, url) from public issuer evidence. Review pairs before deployment. Each replaces one eight-hour idle check with two alternating 16-hour checks on the same shard. No automatic changes to schedules. Verify host limits, response size and shard storage before deploying a batch.

### County expansion
Target 50–100 distinct additional counties per expansion. Match official board and county FIPS against existing direct feeds and page watches first; upgrading a watch is not another county. Replay real pages, reject incorrect buyers and error pages, and verify rotation capacity across every tick. Report individual listing feeds separately from change-only monitors. San Diego BuyNet covers the first public page only. For change-only sources, inspect countyPageChanges in /api/work/all (48 hours) and countyPages in /api/jurisdictions. A changed hash requires issuer review; it never proves a new event, an amendment, or an open deadline. Unchanged links can mask replaced files.

### National county sweep (manual, Node 24)
Use the County sweep workflow on main, or run locally:
- node scripts/county-sweep.mjs inventory /tmp/es-counties
- node scripts/county-sweep.mjs scan /tmp/es-counties ALL
- node scripts/county-sweep.mjs discover /tmp/es-counties VA

Inventory covers the Census geography including equivalents. Scan runs national index matching plus the separate on-demand list. For index matching alone run `node scripts/county-sweep.mjs search /tmp/es-counties ALL`. Two public sitemap reads serve all selected areas. Match BidAuthor by buyer and state or FairCounty by geography. Exclude planning regions and areas without county governments. Search targets are neither monitored issuer pages nor confirmed opportunities. Check buyer, dates, product fit, originals and amendments before promotion. The summary counts areas with links before product filtering; logs show new product links. Reuse the output directory and mode to preserve change history. Failed providers retain stale links; respect retryAfter. Replay can also read national.xml and county.xml alongside the HTML captures. FairCounty minutes track meeting changes only, never bid counts. Existing scheduled boards remain in the live directory. Discover searches candidate .gov homepages (exact county name and state from the CISA .gov registry) for same-site procurement links; validate the issuer and scope before admission. No automatic promotion or site writes. Use a state code or ALL. Local runs retain per-county results and error cooldowns in OUT; hosted logs are per run only. Do not rerun held sources. Review changes against the published baseline, including linked originals and amendments. Listing dates are screening hints only. Replay accepts a fourth argument with CODE.html captures. Exit 2 indicates partial results.

FairCounty RFQ indexes are secondary sources. Require matching jurisdiction, canonical link, open count and public row scope. Never treat an index date as a confirmed deadline. Initial undated titles are fingerprinted in county-demand.json and suppressed on replay. New or revised undated listings remain leads for verification. A closed, truncated or changed layout is not evidence of zero bids. Maintain separate provider holds. Candidate government sites remain discoverable for upgrades to issuer coverage.

Board activity watches (agenda and meetingIndex) are on-demand discovery signals only.
A county board watch checks dated agenda or meeting links and visible purchasing text;
it does not read linked PDFs. A FairCounty meeting watch requires a matching jurisdiction,
public meeting history and complete upcoming count. It compares meeting activity and
public bid route changes. A change is a prompt to check the official notice, never an
open opportunity, deadline or evidence of zero bids. Both retain discovery eligibility.

### Municipal searches and direct pages
The same scan and search commands match municipal buyer names and states in the national index. One read serves both levels. Inventory: Census 2025 sub-est2025.csv, SUMLEV 162, FUNCSTAT A, seven-digit state+place identifiers. This place inventory differs from the government census; excludes townships and non-active records. Not a claim of direct access. Independent cities can match both inventories; use the URL once, then deduplicate by verified issuer and event. Inspect MODE-municipal-ALL.json for selected leads; checked=0 means no successful national read. Page baselines in src/municipal-pages.json are change watches; only grid=true pages also parse listings. Verify deadlines and amendments separately.

For more domains run `node scripts/county-sweep.mjs cities /tmp/es-counties ALL` with the same private output directory each time. Selects up to 10,000 fresh candidate government domains per call, skipping successes and active holds, with failed sites eligible after cooldown. The national default skips the initial 1,049 candidate domains already examined. Optional fourth argument is an explicit zero-based registry offset, applied after state filtering. Never repeat blocked domains during a hold. The first 4,789 registry candidates use city organization name + state from the CISA .gov list. A further 9,121 are filtered from UScityURL using Census place ID and normalized name, excluding duplicate hosts, shared services and non-root URLs. Treat legacy domains as unverified; redirects and homepage links do not establish coverage. Validate procurement title, host, identity and content before adding a page. Partial results remain in OUT even on exit 2. No schedule changes.


Municipal domain attribution: adapted from [UScityURL](https://github.com/caimeng2/UScityURL) by Meng Cai, Huiqing Huang and Travis Decaminada (2023), [Local data at a national scale](https://doi.org/10.1177/23998083231190961), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The registry strips www and uses HTTPS only. City discovery permits a single same-domain canonical redirect, limits concurrent checks to 12 different domains, and saves one result per ID as each check completes. After 12 consecutive transport failures, stop dispatch and leave the remainder for the next call. Preserve OUT across calls; never treat a lack of connectivity as an empty site. Candidate domains, returned homepages, procurement links, page watches and parsed bid listings represent different levels of evidence; do not add their totals.

### Local contract extraction
Scan and search write MODE-contracts-STATE.json after a successful national read. Counts are distinct listing URLs, not awards or direct portal coverage. BidAuthor product detail extraction is limited to public notice pages, with six-hour local reuse and a shared provider hold on access denial. No bid attachments fetched. Review unknown dates, conflicting notices, and unverified index links separately. Verify all deadlines with the issuing buyer. Multiple source URLs may describe one solicitation. The Markets local panel independently filters the live directory for open local product matches and marks stale rows. Neither source is delivery proof.
