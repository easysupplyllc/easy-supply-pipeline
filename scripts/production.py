"""Private queue runner. One writer, transactional SQLite checkpoint, no release.

Run with a fresh private directory containing Easy-Supply-Production.sqlite.
Use --limit 0 to sync without public requests or --limit 3 for scheduled work.
Read exceptions.json before investigating holds. For each intake event use
<event>/intake/listing.html and <event>/intake/<issuer GUID>.pdf, .xlsx or
.docx. Confirm identity against the buyer link before assigning the GUID.
The inventory cannot establish authenticity, portal completeness or approval.

For automated retrieval events, keep reviewed issuer.json, request.json
(capabilities and mapping), costs.json and quotes/<sha256> in <event>/.
Keep supplier evidence in store/evidence/<sha256> with store/records.json.
Record revocations explicitly. Restore into an empty folder, never overlay an
older checkpoint. Verify current evidence and permissions on every bid.
"""
import argparse, fcntl, hashlib, json, os, sqlite3, subprocess, time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from clauses import file_identity
import portfolio, linked_files, source_scan, intake_iowa, batch, capabilities, draft_cells, packet, rerank, revisions, triage

HERE=Path(__file__).resolve().parent
def packed(value):
    return json.dumps(value,sort_keys=True,allow_nan=False,separators=(',',':'))
def digest(value):
    return hashlib.sha256(packed(value).encode()).hexdigest()
def database(path):
    db=sqlite3.connect(path)
    db.executescript("""
    CREATE TABLE IF NOT EXISTS inventories(event TEXT PRIMARY KEY, hash TEXT, inventory TEXT);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, fingerprint TEXT, payload TEXT, active INTEGER);
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, revision TEXT, payload TEXT);
    CREATE TABLE IF NOT EXISTS history(hash TEXT PRIMARY KEY, body TEXT);
    CREATE TABLE IF NOT EXISTS entries(hash TEXT, line INTEGER, body TEXT, PRIMARY KEY(hash,line));
    CREATE TABLE IF NOT EXISTS mentions(project TEXT, hash TEXT, line INTEGER, PRIMARY KEY(project,hash,line));
    CREATE TABLE IF NOT EXISTS reviews(event TEXT, fingerprint TEXT, report TEXT, PRIMARY KEY(event,fingerprint));
    CREATE TABLE IF NOT EXISTS catalog(id TEXT PRIMARY KEY, role TEXT, entity TEXT, sku TEXT, manufacturer TEXT, requirement TEXT, expires TEXT, payload TEXT);
    CREATE INDEX IF NOT EXISTS product ON catalog(sku,manufacturer,role);
    CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, checked INTEGER, summary TEXT);
    CREATE TABLE IF NOT EXISTS cache(path TEXT PRIMARY KEY, data BLOB, hash TEXT);
    """)
    portfolio.init(db)
    return db

def register(db,path):
    import re
    raw=path.read_bytes()
    h=hashlib.sha256(raw).hexdigest()
    if db.execute('SELECT 1 FROM history WHERE hash=?',(h,)).fetchone():return
    body=raw.decode()
    if not body.startswith('# Easy Supply LLC | Bid pipeline'):raise ValueError('wrong register')
    db.execute('INSERT INTO history VALUES (?,?)',(h,body))
    for n,line in enumerate(body.splitlines(),1):
        db.execute('INSERT OR IGNORE INTO entries VALUES (?,?,?)',(h,n,line))
        for ident in set(re.findall(r'\bES-\d{3,}\b',line)):
            db.execute('INSERT INTO mentions VALUES (?,?,?)',(ident,h,n))
    # Old versions stay in history. Only the latest has a searchable line index.
    for table in ('mentions','entries'):
        db.execute('DELETE FROM '+table+' WHERE hash<>?',(h,))

def sync(db,work,projects):
    if len(work['jobs'])!=work['total'] or projects['version']!=work['version']:
        raise ValueError('full matching snapshot required')
    prior=dict(db.execute('SELECT id,fingerprint FROM jobs WHERE active=1'))
    db.execute('UPDATE jobs SET active=0')
    changed=[]
    for job in work['jobs']:
        ident=job.get('key') or digest([job['type'],job.get('project'),job.get('revision')])
        h=digest(job)
        if prior.get(ident)!=h:changed.append(ident)
        db.execute('INSERT OR REPLACE INTO jobs VALUES (?,?,?,1)',(ident,h,packed(job)))
    for p in projects['records']:
        db.execute('INSERT OR REPLACE INTO projects VALUES (?,?,?)',(p['id'],p.get('revision'),packed(p)))
    return changed

def catalog(db,store):
    records=json.loads(revisions.read_regular(store/'records.json'),object_pairs_hook=capabilities.unique_fields) if (store/'records.json').exists() else []
    if not (store/'records.json').exists():return db.execute('SELECT COUNT(*) FROM catalog').fetchone()[0]
    db.execute('DELETE FROM catalog')
    for r in records:
        if not revisions.valid_hash(r['sha256']) or packet.digest(store/'evidence'/r['sha256'])!=r['sha256']:
            raise ValueError('verify catalog evidence')
        db.execute('INSERT INTO catalog VALUES (?,?,?,?,?,?,?,?)',
            (*[r[k] for k in ('id','role','entity','sku','manufacturer','requirement','expires')],packed(r)))
    return len(records)

def inspect(db,folder,job=None):
    # Parsing and even a cache hit can overlap a newer retrieval.
    # Pin the originals and both receipts before relying on their contents.
    # A new attempt must also invalidate a standalone manifest review.
    if folder.is_symlink():
        raise ValueError('verify event directory')
    manifest=folder/'manifest.json'
    attempt=folder/'attempt.json'
    def identity(path):
        try:
            return file_identity(path)
        except FileNotFoundError:
            if path!=attempt or job is not None:
                raise ValueError('missing retrieval input') from None
            return None
    pins={path:identity(path) for path in (manifest,attempt)}
    m=revisions.read_metadata(manifest)
    if not m or pins[attempt] is not None and packed(revisions.read_metadata(attempt))!=packed(m):
        raise ValueError('incomplete attempt')
    if job is not None:
        batch.validate_receipt(folder,manifest.name,job,m)
        if m['key']!=job['key'] or m['event']!=rerank.event_id(job):
            raise ValueError('refresh listing')
    for doc in m['documents']:
        f=folder/doc['file']
        if f.parent!=folder or f.name in (manifest.name,attempt.name,'review.json'):
            raise ValueError('invalid original')
        if f not in pins:
            pins[f]=identity(f)
        if job is not None:
            batch.cached_bytes(folder,doc)
        elif packet.digest(f)!=doc['sha256']:
            raise ValueError('changed original')
    if not m['documents']:raise ValueError('empty manifest')
    version=digest([m.get('revision'),m.get('key'),m.get('listingHash'),m.get('code'),m.get('page'),m['documents'],
        [packet.digest(HERE/x) for x in ('packet.py','triage.py','schedules.py','production.py')]])
    key=(folder.name,version)
    saved=db.execute('SELECT report FROM reviews WHERE event=? AND fingerprint=?',key).fetchone()
    report=json.loads(saved[0]) if saved else triage.screen(folder)
    if len(report['documents'])!=len(m['documents']) or any(
            not row.get('error') and row.get('sha256')!=doc['sha256']
            for row,doc in zip(report['documents'],m['documents'])):
        raise ValueError('review inventory mismatch')
    if folder.is_symlink() or any(identity(path)!=stamp for path,stamp in pins.items()):
        raise ValueError('retrieval changed during review')
    if not saved and not any(d.get('error') or d.get('incomplete') for d in report['documents']):
        db.execute('INSERT INTO reviews VALUES (?,?,?)',(*key,packed(report)))
    batch.write(folder/'review.json',report)
    signals={}
    for i,d in enumerate(report['documents'],1):
        for where,category,excerpt in d.get('evidence',[]):
            if category not in ('origin','leadTime','supplier','sample'):continue
            subset=signals.setdefault(category,[])
            if len(subset)<8:subset.append(dict(document=i,where=where,excerpt=excerpt))
    return dict(signals=signals,cached=bool(saved),fingerprint=version,documents=len(report['documents']),
        flags=[i for i,d in enumerate(report['documents'],1) if any(d.get(k) for k in
            ('error','incomplete','truncated','checkScans','verifyDigits','inspectMedia','checkStructure','compareText'))])

def advance(folder,store):
    # Re-evaluate permissions, deadlines, facts and quotes every time.
    if not (folder/'issuer.json').exists():return ['verify issuer inventory']
    matrix=revisions.matrix(folder,batch.load(folder/'issuer.json'))
    batch.write(folder/'matrix.json',matrix)
    if matrix['blockers'] or matrix['stale'] or matrix['unclassified']:return ['review revision']
    if not (folder/'request.json').exists():return ['review clauses and evidence']
    request=batch.load(folder/'request.json')
    result=capabilities.check(folder,store,request['capabilities'])
    batch.write(folder/'checks.json',result)
    if result['blockers']:return result['blockers']
    if not (folder/'costs.json').exists():return ['obtain reviewed costs']
    costs=json.loads(revisions.read_regular(folder/'costs.json'),object_pairs_hook=capabilities.unique_fields)
    out=json.loads(subprocess.run(['node',str(HERE/'review-costs.mjs'),str(folder)],
        input=packed(costs),text=True,capture_output=True,check=True,timeout=60).stdout)
    batch.write(folder/'economics.json',out)
    if out.get('unranked') or not out.get('modeled'):return ['review costs']
    if 'mapping' not in request:return ['review workbook mapping']
    receipt,data=draft_cells.prepare(folder,store,request)
    if data is None:return ['review draft fields']
    name=hashlib.sha256(data).hexdigest()
    batch.save(folder/(name+'.draft.xlsx'),data)
    batch.write(folder/(name+'.draft.json'),receipt)
    return ['human review of draft required']

def catalog_alerts(db,now):
    from datetime import timedelta
    alerts=[]
    for ident,raw in db.execute('SELECT id,payload FROM catalog ORDER BY id'):
        r=json.loads(raw)
        try:
            end=capabilities.instant(r['expires'])
            if r.get('revoked') is True:status='revoked'
            elif end<=now:status='expired'
            elif r.get('revoked') is not False or r.get('authenticated') is not True:status='verify evidence'
            elif end<=now+timedelta(days=30):status='expires within 30 days'
            else:continue
        except (TypeError,ValueError):status='verify expiry'
        alerts.append(dict(id=ident,status=status))
    return alerts

def checkpoint(db,root,restore=False):
    # Keep the caller's transaction open. A rejected late input must
    # not leave newer approvals mixed into the previous checkpoint.
    if root.is_symlink():
        raise ValueError('unsafe checkpoint root')
    if not db.in_transaction:
        db.execute('BEGIN')
    db.execute('SAVEPOINT portable_inputs')
    try:
        _checkpoint(db,root,restore)
    except BaseException:
        db.execute('ROLLBACK TO portable_inputs')
        raise
    finally:
        db.execute('RELEASE portable_inputs')

def _checkpoint(db,root,restore):
    # Only named inputs and unmodified originals travel with the private database.
    # Drafts, derived authorizations and execution results must be recreated.
    import re
    h=r'[a-f0-9]{64}'
    pattern=re.compile(r'(?:store/records\.json|store/evidence/'+h+r'|holds\.json|'+h+
        r'/(?:(?:attempt|manifest|issuer|request|costs)\.json|quotes/'+h+r'|'+h+
        r'\.(?:receipt\.json|pdf|xlsx|docx|txt)|intake/(?:listing\.html|'+intake_iowa.GUID+r'\.(?:pdf|xlsx|docx))))')
    def verify(rel,data):
        p=root/rel
        if not pattern.fullmatch(rel) or any(x.is_symlink() for x in (p,p.parent,root/p.relative_to(root).parts[0])):
            raise ValueError('unsafe cache')
        if not isinstance(data,bytes) or not 0<len(data)<=12000000:
            raise ValueError('invalid cache data')
        checksum=hashlib.sha256(data).hexdigest()
        # A database checksum alone cannot authenticate content filed
        # under a different original or archived retrieval receipt.
        if p.name.endswith('.receipt.json'):
            record=revisions.parse_metadata(data)
            if batch.digest(json.dumps(record,sort_keys=True).encode())!=p.name.removesuffix('.receipt.json'):
                raise ValueError('receipt hash mismatch')
        elif re.fullmatch(h+r'\.(?:pdf|xlsx|docx|txt)',p.name) and checksum!=p.stem:
            raise ValueError('original hash mismatch')
        if p.parent.name in ('quotes','evidence') and checksum!=p.name:
            raise ValueError('evidence hash mismatch')
        if p.name in ('issuer.json','request.json','costs.json'):
            revisions.parse_metadata(data)
        return checksum
    if restore:
        from contextlib import ExitStack
        from tempfile import TemporaryDirectory
        def present(p,checksum):
            if not p.exists():return False
            if not p.is_file():raise ValueError('invalid cache destination')
            # Issuer inputs can have newer local revisions. Immutable
            # originals and evidence must still match their names.
            if re.fullmatch(h+r'(?:\.(?:pdf|xlsx|docx|txt))?',p.name):
                if hashlib.sha256(revisions.read_regular(p)).hexdigest()!=checksum:
                    raise ValueError('damaged local original')
            elif p.name.endswith('.receipt.json'):
                verify(str(p.relative_to(root)),revisions.read_regular(p))
            return True
        def undo(staged,p):
            # The private writer lock spans restore. Keep the staged
            # inode alive to distinguish a replacement at the same path.
            try:
                if os.path.samestat(staged.lstat(),p.lstat()):p.unlink()
            except FileNotFoundError:
                pass
        # Validate the entire SQLite snapshot before creating even the
        # first file. Stream again in the same read transaction to bound
        # memory, checking the destination again before each write.
        query='SELECT path,data,hash FROM cache'
        missing=set()
        for rel,data,checksum in db.execute(query):
            if verify(rel,data)!=checksum:raise ValueError('invalid cache')
            if not present(root/rel,checksum):missing.add(rel)
        if not missing:return
        with TemporaryDirectory(dir=root) as tmp,ExitStack() as rollback:
            for i,(rel,data,checksum) in enumerate(db.execute(query)):
                p=root/rel
                if rel not in missing:
                    if not p.is_file() or p.is_symlink():raise ValueError('changed cache destination')
                    continue
                staged=Path(tmp)/str(i)
                batch.save(staged,data)
                if verify(rel,data)!=checksum:raise ValueError('invalid cache')
                p.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
                # Register before linking to cover interruption just
                # after publication. A racing file is never overwritten.
                rollback.callback(undo,staged,p)
                os.link(staged,p)
            rollback.pop_all()
    else:
        paths=[root/'holds.json']
        for d in root.iterdir():
            if d.name!='store' and not re.fullmatch(h,d.name):continue
            if d.is_symlink():raise ValueError('unsafe directory')
            paths.extend(d.iterdir())
            for sub in ('quotes','evidence','intake'):
                nested=d/sub
                if nested.is_symlink():raise ValueError('unsafe directory')
                if nested.is_dir():paths.extend(nested.iterdir())
        for p in paths:
            rel=str(p.relative_to(root))
            if pattern.fullmatch(rel) and p.exists():
                data=revisions.read_regular(p)
                checksum=verify(rel,data)
                db.execute('INSERT INTO cache VALUES (?,?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data,hash=excluded.hash WHERE cache.hash<>excluded.hash',(rel,data,checksum))

def intake(db,root,work):
    reports={}
    for j in work['jobs']:
        if not intake_iowa.accepts(j):continue
        event=rerank.event_id(j)
        folder=root/event/'intake'
        if not (folder/'listing.html').exists():
            reports[event]=dict(code=j['id'],holds=['obtain current Iowa listing'],release=False)
            continue
        try:
            result=intake_iowa.reconcile(j,folder)
            prior=db.execute('SELECT hash FROM inventories WHERE event=?',(event,)).fetchone()
            fingerprint=digest(result)
            db.execute('INSERT OR REPLACE INTO inventories VALUES (?,?,?)',(event,fingerprint,packed(result)))
            reports[event]=dict(result,changed=not prior or prior[0]!=fingerprint)
        except Exception as exc:
            reports[event]=dict(code=j['id'],holds=['verify Iowa inventory',type(exc).__name__],release=False)
    return reports

def review_order(work,changed):
    """Surface unsupported leads and active work separately from download slots."""
    et=ZoneInfo('America/New_York')
    day=datetime.fromisoformat(work['day']).date()
    ordered=[]
    verify=[]
    for i,j in enumerate(work['jobs']):
        if batch.route(j):continue
        key=j.get('key') or digest([j['type'],j.get('project'),j.get('revision')])
        row=dict(index=i,type=j['type'],code=j.get('id'),project=j.get('project'),
                 feed=j.get('feed'),due=j.get('due'),changed=key in changed,
                 verifyIssuer=j.get('feed') in ('gc','syndication'))
        try:
            when=datetime.fromisoformat((j.get('clock') or {}).get('utc') or j['due'])
            if when.tzinfo:when=when.astimezone(et).replace(tzinfo=None)
            if when.date()<day:raise ValueError()
        except (TypeError,ValueError,KeyError):
            verify.append(row)
            continue
        ordered.append(((when.date(),not bool(row['project']),when.time(),not row['changed'],i),row))
    return dict(byDeadline=[r for _,r in sorted(ordered)],verifyDates=verify)

def run(root,work,projects,ledger=None,limit=0,sources=0,decisions=None,watch=None):
    os.umask(0o077)
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    if root.is_symlink() or root.stat().st_mode&0o077 or root.resolve().is_relative_to(HERE.parent):
        raise ValueError('private directory outside repository required')
    with (root/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        db=database(root/'Easy-Supply-Production.sqlite')
        store=root/'store'
        with db:
            if ledger:register(db,ledger)
            changed=sync(db,work,projects)

            checkpoint(db,root,True)
            count=catalog(db,store)
        if limit and work['day']!=datetime.now(ZoneInfo('America/New_York')).date().isoformat():
            raise ValueError('refresh queue')
        policy=portfolio.terms(db)
        leads=portfolio.discovery(work,policy)
        with db:
            ranked=portfolio.export(db,root,work,projects,decisions,policy,watch) if decisions is not None else []
        worker=batch.Batch(root)
        worker.priorities={r['key']:r['score'] for r in leads}
        attempts=worker.dispatch(work,limit) if work.get("day")==datetime.now(ZoneInfo("America/New_York")).date().isoformat() else []
        report=dict(version=work['version'],jobs=work['total'],changed=changed,catalog=count,
            review=review_order(work,set(changed)),portfolio=ranked,discovery=leads,
            attempts=len(attempts),schedule=getattr(worker,'schedule',[]),events={},pendingChoices=work.get('pendingChoices',[]),release=False)
        blocked={row['event']:row['reason'] for row in report['schedule']
                 if row['reason'] in ('verify elapsed clock','past listed date, verify extension',
                     'verify local metadata','conflicting listings','recheck feed','host cooldown')}
        with db:
            checkpoint(db,root)
            report['intake']=intake(db,root,work)
            report['catalogAlerts']=catalog_alerts(db,datetime.now(ZoneInfo('UTC')))
            report['cacheHits']=0
            for job in work['jobs']:
                if not batch.route(job):continue
                event=rerank.event_id(job)
                if event in blocked:
                    report['events'][event]=dict(holds=[blocked[event]])
                    continue
                folder=root/event
                if not folder.exists():continue
                try:
                    result=inspect(db,folder,job)
                    report['cacheHits']+=int(result['cached'])
                    result['holds']=advance(folder,store) if not result['flags'] else ['inspect flagged originals']
                except Exception as exc:
                    result=dict(holds=['inspect retrieval or inputs',type(exc).__name__])
                report['events'][event]=result
            if sources:
                # Pinned project metadata supplies trusted hashes, independent of fetched bytes.
                js="import {projects} from './src/pipeline.js';console.log(JSON.stringify(projects))"
                pinned=json.loads(subprocess.run(['node','--input-type=module','-e',js],cwd=HERE.parent,
                    capture_output=True,text=True,check=True,timeout=30).stdout)
                if pinned['version']!=work['version']:raise ValueError('refresh repository')
                if decisions is not None:
                    positions={r['id']:r['rank'] for r in ranked}
                    pinned['records']=sorted((r for r in pinned['records'] if r['id'] in positions),key=lambda p:positions[p['id']])
                report['sources']=source_scan.index(db,pinned,work['day'],HERE.parent/'public',sources,online=True)
                if ranked and watch is not None:
                    js="import {projects} from './src/pipeline.js';import {targets} from './src/market-watch.js';console.log(JSON.stringify(targets(projects.records,[],process.argv[1])))"
                    targets=json.loads(subprocess.run(['node','--input-type=module','-e',js,work['day']],cwd=HERE.parent,
                        capture_output=True,text=True,check=True,timeout=30).stdout)
                    links=linked_files.collect(db,worker,targets,watch,ranked,min(6,limit))
                    checkpoint(db,root)
                    linked_files.analyze(db,links,report['sources']['engine'])
                    report['linked']=links
            if db.execute('PRAGMA quick_check').fetchone()!=('ok',):raise ValueError('invalid checkpoint')
            db.execute('INSERT INTO runs(checked,summary) VALUES (?,?)',(int(time.time()),packed(report)))
        db.close()
        batch.write(root/'exceptions.json',report)
        return report

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    for key in ('root','work','projects'):ap.add_argument(key,type=Path)
    ap.add_argument('--register',type=Path)
    ap.add_argument('--limit',type=int,choices=range(7),default=0)
    ap.add_argument('--sources',type=int,choices=range(201),default=0)
    ap.add_argument('--decisions',type=Path)
    ap.add_argument('--watch',type=Path)
    a=ap.parse_args()
    print(json.dumps(run(a.root,batch.load(a.work),batch.load(a.projects),a.register,a.limit,a.sources,
        batch.load(a.decisions) if a.decisions else None,batch.load(a.watch) if a.watch else None)))
