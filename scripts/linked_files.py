"""Read only pinned tracker links with a matching recent public watch."""
from datetime import datetime
from urllib.parse import urlsplit
import hashlib,json,subprocess,time,sys
import revisions,source_scan

def collect(db,worker,targets,watch,items,limit,now=None):
    now=time.time() if now is None else now
    db.execute('CREATE TABLE IF NOT EXISTS linked_files(hash TEXT PRIMARY KEY, content BLOB)')
    db.execute('CREATE TABLE IF NOT EXISTS linked_checks(project TEXT, url TEXT, hash TEXT, retry INTEGER, PRIMARY KEY(project,url))')
    order={p['id']:i for i,p in enumerate(items)}
    report=[]
    used=0
    for t in sorted(targets,key=lambda t:order.get(t['id'],99999)):
        if t['id'] not in order or t.get('kind')=='listing':continue
        url=t['url']
        matches=[r for r in watch['records'] if all(r.get(k)==t.get(k) for k in ('id','revision','url'))]
        row=dict(project=t['id'],url=url,status='check issuer',reviewRequired=True)
        report.append(row)
        if len(matches)!=1:continue
        r=matches[0]
        h=r.get('hash')
        try:age=now-datetime.fromisoformat(r['checked'].replace('Z','+00:00')).timestamp()
        except (ValueError,KeyError,AttributeError):continue
        if (r.get('failed') is not False or r.get('changed') or not 0<=age<=21600 or
            not revisions.valid_hash(h) or url.rsplit('.',1)[-1].lower() not in ('pdf','xlsx')):continue
        row['sha256']=h
        old=db.execute('SELECT content FROM linked_files WHERE hash=?',(h,)).fetchone()
        if old and hashlib.sha256(old[0]).hexdigest()==h:
            row['status']='cached'
            continue
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='scans'").fetchone() and db.execute(
                'SELECT 1 FROM scans WHERE hash=?',(h,)).fetchone():
            row['status']='already indexed'
            continue
        retry=db.execute('SELECT retry FROM linked_checks WHERE project=? AND url=? AND hash=?',(t['id'],url,h)).fetchone()
        if (retry and retry[0]>now) or worker.retry.get(urlsplit(url).hostname,0)>now:
            row['status']='cooldown'
            continue
        if used>=limit or worker.exhausted():
            row['status']='queued'
            continue
        used+=1
        try:
            data=worker.get(url)
            if hashlib.sha256(data).hexdigest()!=h:raise ValueError('check version')
            db.execute('INSERT OR REPLACE INTO linked_files VALUES (?,?)',(h,data))
            row['status']='downloaded'
        except Exception:
            row['status']='verify download'
            db.execute('INSERT OR REPLACE INTO linked_checks VALUES (?,?,?,?)',(t['id'],url,h,int(now+86400)))
    return report

def analyze(db,rows,engine):
    for r in rows:
        if r['status'] not in ('downloaded','cached','already indexed'):continue
        h=r['sha256']
        saved=db.execute('SELECT report FROM scans WHERE hash=? AND engine=?',(h,engine)).fetchone()
        if saved:doc=json.loads(saved[0])
        else:
            old=db.execute('SELECT content FROM linked_files WHERE hash=?',(h,)).fetchone()
            if not old:
                r['status']='verify current extraction'
                continue
            try:
                out=subprocess.run([sys.executable,str(source_scan.HERE/'source_scan.py'),r['url'].rsplit('.',1)[-1].lower()],
                    input=old[0],capture_output=True,timeout=150,check=True)
                doc=json.loads(out.stdout.split(b'\nES_REPORT\n',1)[1])
                if doc['sha256']!=h:raise ValueError('identity')
            except Exception:
                r['status']='check extraction'
                continue
            db.execute('INSERT OR REPLACE INTO scans VALUES (?,?,?)',(h,engine,json.dumps(doc)))
        r['pages']=doc.get('pages',0)
        r['flags']=[k for k in ('truncated','incomplete','checkScans','verifyDigits','checkStructure','compareText','inspectMedia') if doc.get(k)]
        r['signals']=[e for e in doc['evidence'] if e[1] in ('origin','leadTime','supplier','sample')][:16]
