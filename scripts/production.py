"""Private queue runner. One writer, transactional SQLite checkpoint, no release."""
import argparse, fcntl, hashlib, json, os, sqlite3, subprocess, time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import batch, capabilities, draft_cells, packet, rerank, revisions, triage

HERE=Path(__file__).resolve().parent
def packed(value):
    return json.dumps(value,sort_keys=True,allow_nan=False,separators=(',',':'))
def digest(value):
    return hashlib.sha256(packed(value).encode()).hexdigest()
def database(path):
    db=sqlite3.connect(path)
    db.executescript("""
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

def inspect(db,folder):
    m=batch.load(folder/'manifest.json')
    if not m or (folder/'attempt.json').exists() and batch.load(folder/'attempt.json')!=m:
        raise ValueError('incomplete attempt')
    for doc in m['documents']:
        f=folder/doc['file']
        if f.is_symlink() or f.resolve().parent!=folder.resolve() or packet.digest(f)!=doc['sha256']:
            raise ValueError('changed original')
    if not m['documents']:raise ValueError('empty manifest')
    version=digest([m.get('revision'),m.get('key'),m.get('listingHash'),m.get('code'),m.get('page'),m['documents'],
        [packet.digest(HERE/x) for x in ('packet.py','triage.py','schedules.py','production.py')]])
    key=(folder.name,version)
    saved=db.execute('SELECT report FROM reviews WHERE event=? AND fingerprint=?',key).fetchone()
    report=json.loads(saved[0]) if saved else triage.screen(folder)
    if not saved and not any(d.get('error') or d.get('incomplete') for d in report['documents']):
        db.execute('INSERT INTO reviews VALUES (?,?,?)',(*key,packed(report)))
    batch.write(folder/'review.json',report)
    return dict(cached=bool(saved),fingerprint=version,documents=len(report['documents']),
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

def checkpoint(db,root,restore=False):
    # Only batch-owned evidence is portable. Never restore executables or input forms.
    import re
    pattern=r'(?:store/records\.json|store/evidence/[a-f0-9]{64}|holds\.json|[a-f0-9]{64}/(?:attempt\.json|manifest\.json|[a-f0-9]{64}\.(?:receipt\.json|pdf|xlsx|docx)))'
    if (root/'store').is_symlink():raise ValueError('unsafe store')
    if restore:
        for rel,data,h in db.execute('SELECT path,data,hash FROM cache'):
            if not re.fullmatch(pattern,rel) or hashlib.sha256(data).hexdigest()!=h:raise ValueError('invalid cache')
            p=root/rel
            if p.parent.is_symlink() or p.is_symlink():raise ValueError('unsafe cache')
            p.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
            if not p.exists():batch.save(p,data)
    else:
        for p in [root/'holds.json',*root.glob('*/*'),*root.glob('store/evidence/*')]:
            rel=str(p.relative_to(root))
            if re.fullmatch(pattern,rel) and p.exists():
                if p.parent.is_symlink() or p.is_symlink():raise ValueError('unsafe cache')
                data=p.read_bytes()
                db.execute('INSERT OR REPLACE INTO cache VALUES (?,?,?)',(rel,data,hashlib.sha256(data).hexdigest()))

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

def run(root,work,projects,ledger=None,limit=0):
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
        worker=batch.Batch(root)
        attempts=worker.dispatch(work,limit) if work.get("day")==datetime.now(ZoneInfo("America/New_York")).date().isoformat() else []
        report=dict(version=work['version'],jobs=work['total'],changed=changed,catalog=count,
            review=review_order(work,set(changed)),
            attempts=len(attempts),schedule=getattr(worker,'schedule',[]),events={},pendingChoices=work.get('pendingChoices',[]),release=False)
        blocked={row['event']:row['reason'] for row in report['schedule']
                 if row['reason'] in ('verify elapsed clock','past listed date, verify extension',
                     'verify local metadata','conflicting listings','recheck feed','host cooldown')}
        with db:
            checkpoint(db,root)
            for job in work['jobs']:
                if not batch.route(job):continue
                event=rerank.event_id(job)
                if event in blocked:
                    report['events'][event]=dict(holds=[blocked[event]])
                    continue
                folder=root/event
                if not folder.exists():continue
                try:
                    if folder.is_symlink() or batch.load(folder/'manifest.json').get('key')!=job['key']:
                        raise ValueError('refresh listing')
                    result=inspect(db,folder)
                    result['holds']=advance(folder,store) if not result['flags'] else ['inspect flagged originals']
                except Exception as exc:
                    result=dict(holds=['inspect retrieval or inputs',type(exc).__name__])
                report['events'][event]=result
            db.execute('INSERT INTO runs(checked,summary) VALUES (?,?)',(int(time.time()),packed(report)))
        db.close()
        batch.write(root/'exceptions.json',report)
        return report

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    for key in ('root','work','projects'):ap.add_argument(key,type=Path)
    ap.add_argument('--register',type=Path)
    ap.add_argument('--limit',type=int,choices=range(7),default=0)
    a=ap.parse_args()
    print(json.dumps(run(a.root,batch.load(a.work),batch.load(a.projects),a.register,a.limit)))
