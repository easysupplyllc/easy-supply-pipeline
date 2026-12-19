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
