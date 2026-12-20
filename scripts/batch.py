"""Private queue retrieval. python scripts/batch.py /tmp/private-dir < work-all.json
Only configured public JAGGAER and IonWave notices. Review all results manually.
"""
import argparse, fcntl, hashlib, json, os, re, sys, tempfile, time
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
import retrieve

config = {b['key']: b for b in json.loads((Path(__file__).resolve().parents[1]/'src/platform-pages.json').read_text())}
digest = lambda b: hashlib.sha256(b).hexdigest()


def route(job):
    b = config.get(job.get('feed'))
    code, page = job.get('id',''), job.get('href','')
    if not b or job.get('type') != 'screen' or not re.fullmatch('[a-f0-9]{24}',job.get('key','')):
        return
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._ /-]{0,79}',code):
        return
    if b['format']=='jaggaer' and b['url']==page and urlsplit(page).hostname==retrieve.JAG:
        return 'jaggaer'
    origin=urlsplit(b['url']).hostname
    if b['format']=='ion' and origin in retrieve.ION and re.fullmatch(
            'https://'+re.escape(origin)+r'/PublicDetail\.aspx\?bidID=\d+&SourceType=1',page):
        return 'ion'


def save(path,data):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as tmp:
        tmp.write(data)
    os.replace(tmp.name,path)


def load(path):
    return json.loads(path.read_bytes()) if path.exists() else {}


def write(path,value):
    save(path,json.dumps(value,sort_keys=True,indent=2).encode())


class Batch:
    def __init__(self,root,fetch=retrieve.download):
        self.root,self.fetch=root,fetch
        self.pages={}
        self.requests=self.used=0
        self.retry=load(root/'holds.json')

    def get(self,url):
        host=urlsplit(url).hostname
        if self.retry.get(host,0)>time.time():
            raise ValueError('hold')
        if self.requests>=36 or self.used+12_000_000>60_000_000:
            raise ValueError('budget')
        if self.requests:
            time.sleep(2)
        self.requests+=1
        try:
            data=self.fetch(url)
            self.used+=len(data)
            if len(data)>12_000_000:
                raise ValueError('large')
            if re.search(br'<title[^>]*>\s*(?:Just a moment|Access Denied|Verify you are human|Attention Required)',data[:4096],re.I):
                self.pause(host,86400)
                raise ValueError('challenge')
            return data
        except ValueError as e:
            if str(e)=='oversize':
                self.used+=12_000_001
            raise
        except HTTPError as e:
            if e.code not in (302,303):
                wait=86400 if e.code in (401,403) else 14400 if e.code==429 else 1800
                value=e.headers.get('Retry-After','')
                try:
                    wait=max(wait,int(value) if value.isdigit() else parsedate_to_datetime(value).timestamp()-time.time())
                except (ValueError,TypeError,OverflowError):
                    pass
                self.pause(host,wait)
            raise
        except OSError:
            self.pause(host,1800)
            raise

    def pause(self,host,seconds):
        self.retry[host]=int(time.time())+seconds+1
        write(self.root/'holds.json',self.retry)

    def fetch_event(self,j,kind,folder,receipt):
        code,page=j['id'],j['href']
        if page not in self.pages:
            self.pages[page]=retrieve.read(page,self.get).decode('utf8','replace')
        html=self.pages[page]
        links=retrieve.discover(page,code,html)
        receipt['loginNotice']=bool(re.search('please login to view this document',html,re.I))
        if not 1<=len(links)<=24:
            raise ValueError('review inventory')

        def record(data,label,parent=None):
            name=digest(data)+'.'+retrieve.format_of(data)
            path=folder/name
            if path.exists():
                if digest(path.read_bytes())!=name[:64]:
                    raise ValueError('corrupt cache')
            else:
                save(path,data)
            # Do not persist temporary URLs or untrusted attachment names.
            row=dict(label=label,file=name,size=len(data),sha256=name[:64],url=page)
            if parent:
                row.update(parentFile=parent[0],parentPage=parent[1])
            receipt['documents'].append(row)
            return path

        for n,(url,label) in enumerate(links.items(),1):
            amendment=bool(re.search(r'addend|amend|revis',label,re.I))
            path=record(retrieve.read(url,self.get),('Revision reference ' if amendment else 'Document ')+str(n))
            if kind=='jaggaer':
                event=urlsplit(url).path.split('/')[-1].split('-')[0]
                children=retrieve.attachments(path,code)
                receipt['linked']=len(children)
                for k,(link,(number,title)) in enumerate(children.items(),1):
                    prefix='Revision reference ' if re.search(r'addend|amend|revis',title,re.I) else 'Attachment '
                    record(retrieve.read_child(link,event,self.get),prefix+str(k),(path.name,number))

    def run(self,work,limit=3,only=None):
        results=[]
        seen=set()
        failed={s.split()[0] for s in work['issues']}
        for j in work['jobs']:
            if len(results)>=limit:
                break
            kind=route(j)
            if not kind or j['feed'] in failed or only and kind!=only:
                continue
            uid=digest(json.dumps([j['feed'],j['id'],j['href']],ensure_ascii=True).encode())
            if uid in seen:
                continue
            seen.add(uid)
            folder=self.root/uid
            folder.mkdir(mode=0o700,exist_ok=True)
            before=load(folder/'manifest.json')
            prior=load(folder/'attempt.json')
            if prior.get('key')==j['key'] and prior.get('next',0)>time.time():
                if prior.get('error'):
                    continue
                if before==prior and all(
                    re.fullmatch(r'[a-f0-9]{64}\.(?:pdf|xlsx|docx)',d['file']) and
                    (folder/d['file']).is_file() and (folder/d['file']).stat().st_size==d['size'] and
                    digest((folder/d['file']).read_bytes())==d['sha256'] for d in before['documents']):
                    continue
            r=dict(event=uid,key=j['key'],code=j['id'],page=j['href'],reviewRequired=True,
                   checked=int(time.time()),documents=[])
            try:
                self.fetch_event(j,kind,folder,r)
            except Exception as exc:
                r['error']='HTTP '+str(exc.code) if isinstance(exc,HTTPError) else type(exc).__name__
                r['status']='incomplete'
                r['next']=int(time.time())+1800
            else:
                hashes=lambda m:sorted(d['sha256'] for d in m.get('documents',[]))
                r['previousKey']=before.get('key')
                r['previousHashes']=hashes(before)
                r['removed']=sorted((set(before.get('removed',[]))|set(hashes(before))|
                    set(before.get('previousHashes',[])))-set(hashes(r)))
                r['status']='new' if not before else 'changed' if (before['key']!=r['key'] or
                    hashes(before)!=hashes(r) or before.get('loginNotice')!=r['loginNotice']) else 'unchanged'
                r['next']=int(time.time())+21600
                write(folder/'manifest.json',r)
            write(folder/'attempt.json',r)
            write(folder/(digest(json.dumps(r,sort_keys=True).encode())+'.receipt.json'),r)
            results.append(r)
        return results


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--only',choices=['jaggaer','ion'])
    parser.add_argument('--limit',type=int,choices=range(1,7),default=3)
    args=parser.parse_args()
    os.umask(0o077)
    args.root.mkdir(mode=0o700,exist_ok=True)
    if args.root.is_symlink() or args.root.stat().st_mode&0o077:
        sys.exit('Use a private local folder')
    with (args.root/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        batch=Batch(args.root)
        rows=batch.run(json.load(sys.stdin),args.limit,args.only)
        print(json.dumps(dict(requests=batch.requests,bytes=batch.used,
            events=[(r['event'],r['status'],len(r['documents'])) for r in rows])))
        if any('error' in r for r in rows):
            sys.exit(1)
