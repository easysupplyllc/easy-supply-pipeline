"""Private source-copy index. Never confers approval or replaces current issuer checks."""
import hashlib,json,re,os,sys,tempfile,subprocess
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
import triage,packet,revisions,retrieve

HERE=Path(__file__).resolve().parent
def scan_one(raw,ext):
    if ext not in ('pdf','docx','xlsx') or retrieve.format_of(raw)!=ext:
        raise ValueError('verify type')
    h=hashlib.sha256(raw).hexdigest()
    with tempfile.TemporaryDirectory() as t:
        folder=Path(t)
        name=h+'.'+ext
        (folder/name).write_bytes(raw)
        m=dict(code='source',documents=[dict(file=name,sha256=h,label='Original')])
        (folder/'manifest.json').write_text(json.dumps(m))
        doc=triage.screen(folder)['documents'][0]
        if doc.get('error') or doc.get('sha256')!=h:raise ValueError('extract failed')
        data=json.loads(next((folder/'cache').glob(h+'.*.json')).read_text())
        doc['pages']=len(data.get('pages',[]))
        doc['sheets']=len(data.get('sheets',[]))
        doc['ocrPages']=sum(bool(p.get('ocrText')) for p in data.get('pages',[]))
        return doc

def fetch_one(args):
    f,web,online=args
    try:
        p=web/f['path'][1:]
        if p.exists():
            data=revisions.read_regular(p)
        elif online:
            data=retrieve.download('https://easysupply.win'+f['path'])
        else:return dict(error='missing local copy')
        if len(data)!=f['size'] or hashlib.sha256(data).hexdigest()!=f['sha256']:
            return dict(error='source mismatch')
        ext=p.suffix[1:].lower()
        r=subprocess.run([sys.executable,str(Path(__file__).resolve()),ext],input=data,
            capture_output=True,timeout=150,env=dict(os.environ,OMP_THREAD_LIMIT='1'))
        if r.returncode:return dict(error='inspect extraction')
        return json.loads(r.stdout.split(b'\nES_REPORT\n',1)[1])
    except Exception as e:return dict(error=type(e).__name__)

def index(db,projects,day,web,limit=12,online=False):
    db.execute('CREATE TABLE IF NOT EXISTS scans(hash TEXT, engine TEXT, report TEXT, PRIMARY KEY(hash,engine))')
    db.execute('CREATE TABLE IF NOT EXISTS sources(project TEXT, revision TEXT, path TEXT, hash TEXT, PRIMARY KEY(project,revision,path))')
    engine=hashlib.sha256(b''.join((HERE/n).read_bytes() for n in ('source_scan.py','triage.py','packet.py','schedules.py'))).hexdigest()
    rows={}
    refs=[]
    errors=[]
    for p in sorted(projects['records'],key=lambda p:p.get('due') or ''):
        if p.get('stage') not in ('Preparing','Active review','Research hold') or (p.get('due') or '')[:10]<day:continue
        ident=p['id']
        for f in p.get('files',[]):
            if f.get('sourceCopy') is not True:continue
            if not p.get('revision') or f.get('revision')!=p['revision']:
                errors.append([ident,f.get('path'),'verify revision'])
                continue
            if (not re.fullmatch(r'ES-\d+',ident) or not re.fullmatch('/files/'+ident+r'/[A-Za-z0-9_.-]+\.(pdf|xlsx|docx)',f['path'],re.I)
                or not revisions.valid_hash(f['sha256']) or not 0<f['size']<=12000000):
                errors.append([ident,f.get('path'),'verify format'])
                continue
            key=f['sha256']
            rows.setdefault(key,f)
            refs.append((ident,p['revision'],f['path'],key))
    db.executemany('INSERT OR REPLACE INTO sources VALUES (?,?,?,?)',refs)
    results={h:json.loads(s) for h,s in db.execute('SELECT hash,report FROM scans WHERE engine=?',(engine,)) if h in rows}
    reused=len(results)
    queue=[h for h in rows if h not in results][:limit]
    with ThreadPoolExecutor(max_workers=3) as pool:
        for h,r in zip(queue,pool.map(fetch_one,[(rows[h],web,online) for h in queue])):
            if r.get('sha256')==h and not r.get('error'):
                db.execute('INSERT OR REPLACE INTO scans VALUES (?,?,?)',(h,engine,json.dumps(r)))
            results[h]=r
    counts=Counter()
    alerts=[]
    for h,r in results.items():
        if r.get('error'):errors.append([h,rows[h]['path'],r['error']]);continue
        counts['scanned']+=1
        for key in ('pages','sheets','ocrPages'):counts[key]+=r[key]
        for key in set(e[1] for e in r['evidence']):counts[key]+=1
        flags=[k for k in ('incomplete','truncated','checkScans','verifyDigits','inspectMedia','checkStructure','compareText') if r.get(k)]
        if flags:alerts.append([h,flags])
    signals={}
    for ident,rev,path,h in refs:
        doc=results.get(h,{})
        for where,category,excerpt in doc.get('evidence',[]):
            if category not in ('origin','leadTime','supplier','sample'):continue
            subset=signals.setdefault(ident,{}).setdefault(category,[])
            if len(subset)<5:subset.append(dict(path=path,where=where,excerpt=excerpt))
    return dict(signals=signals,engine=engine,originals=len(refs),unique=len(rows),cached=reused,pending=len(rows)-len(results),
        counts=dict(counts),holds=alerts,errors=errors,reviewRequired=True,release=False)

if __name__=='__main__':
    report=scan_one(sys.stdin.buffer.read(),sys.argv[1])
    sys.stdout.flush()
    print('\nES_REPORT\n'+json.dumps(report))
