"""Private queue retrieval. python scripts/batch.py /tmp/private-dir < work-all.json
Only configured public JAGGAER, IonWave, MCPS, Erie County, CivicEngage and NY OGS notices. Review all results manually.
A NY OGS budget stop permits one later pass after cooldown within three hours.
For each carried file, verify the current issuer alias and bytes independently.
Only then supply verifiedContinuation in issuer.json with receipt (resumedFrom)
and files (sourceId to checked sha256 for each carriedFrom document).
"""
import argparse, fcntl, hashlib, json, os, re, sys, tempfile, time
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from revisions import continuation_matches, read_metadata, read_regular, valid_hash
import texas_esbd, civic, retrieve, ogs, mcps, subprocess

config = {b['key']: b for b in json.loads((Path(__file__).resolve().parents[1]/'src/platform-pages.json').read_text())}
digest = lambda b: hashlib.sha256(b).hexdigest()


ERIE='https://www3.erie.gov/purchasing/retrieve-bids'


def erie_inventory(job,html):
    if len(html.encode())>2200000:
        raise ValueError('large listing')
    request=dict(html=html,id=job['id'],inventoryKey=job['inventoryKey'],opening=job['opening'])
    result=subprocess.run(['node',str(Path(__file__).with_name('erie.mjs'))],
        input=json.dumps(request).encode(),capture_output=True,check=True,timeout=8)
    return json.loads(result.stdout)


def route(job):
    if texas_esbd.accepts(job):return 'texas'
    if civic.accepts(job):
        return 'civic'
    b = config.get(job.get('feed'))
    code, page = job.get('id',''), job.get('href','')
    if (job.get('feed')=='county36029' and page==ERIE and job.get('type')=='verify date'
            and re.fullmatch(r'[A-Z]?[0-9]{6}-[0-9]{3}',code) and not job.get('due')
            and re.fullmatch('[a-f0-9]{24}',job.get('key') or '')
            and re.fullmatch('[a-f0-9]{24}',job.get('inventoryKey') or '')
            and re.fullmatch(r'20[0-9]{2}-[0-9]{2}-[0-9]{2} [0-9]{1,2}:[0-9]{2} [ap]m',job.get('opening') or '')):
        return 'erie'
    if (job.get('feed')=='nyogs' and job.get('type')=='verify date' and
            re.fullmatch('[a-f0-9]{24}',job.get('key','')) and ogs.accepts(page,code)):
        return 'nyogs'
    if not b or job.get('type') != 'screen' or not re.fullmatch('[a-f0-9]{24}',job.get('key','')):
        return
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._ /-]{0,79}',code):
        return
    if (job.get('feed')=='mdmcps' and b['format']=='mcps' and b['url']==mcps.site+'Bids'
            and mcps.accepts(page,code) and re.fullmatch('[0-9]{4}-[0-9]{2}-[0-9]{2}',job.get('due') or '')):
        return 'mcps'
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
    try:
        return read_metadata(path)
    except FileNotFoundError:
        return {}


def write(path,value):
    save(path,json.dumps(value,sort_keys=True,indent=2).encode())


class BudgetReached(ValueError):
    pass


def stop_archive(folder,prior):
    ref=digest(json.dumps(prior,sort_keys=True).encode())
    archive=read_metadata(folder/(ref+'.receipt.json'))
    if digest(json.dumps(archive,sort_keys=True).encode())!=ref:
        raise ValueError('missing original receipt')
    return ref


def verify_budget_stop(folder,prior,kind):
    # Validate the local prefix before opening even the public listing.
    # This cannot replace the live inventory and final listing recheck.
    if 'budgetStop' not in prior and prior.get('error')!='BudgetReached':
        return
    if kind!='nyogs':
        if 'budgetStop' in prior:
            raise ValueError('unexpected continuation')
        return
    if (prior.get('budgetStop') is not True or prior.get('error')!='BudgetReached'
            or prior.get('status')!='incomplete'):
        raise ValueError('invalid budget stop')
    stop_archive(folder,prior)
    ogs.check_snapshot(prior)
    docs=prior['documents']
    if 'resumedFrom' in prior or 'started' in prior:
        verify_second_stop(folder,prior)
    if not docs and 'listingHash' not in prior and 'sourceIds' not in prior:
        return  # The listing itself exceeded the remaining request budget.
    ids=[doc.get('sourceId') for doc in docs]
    if (not valid_hash(prior.get('listingHash')) or len(docs)>24
            or not all(map(ogs.source_id,ids)) or len(set(ids))!=len(ids)):
        raise ValueError('invalid stop inventory')
    # Older archives only recorded the completed IDs. The live table
    # remains mandatory for both formats, including the ordered prefix.
    if 'sourceIds' in prior:
        expected=prior['sourceIds']
        if (not isinstance(expected,list) or not 1<=len(expected)<=24
                or not all(map(ogs.source_id,expected)) or len(set(expected))!=len(expected)
                or 'solicitation' not in expected or expected[:len(ids)]!=ids):
            raise ValueError('invalid stop prefix')
    for n,doc in enumerate(docs,1):
        if (doc.get('label') not in ('Revision reference '+str(n),'Document '+str(n))
                or 'carriedFrom' in doc and 'resumedFrom' not in prior):
            raise ValueError('invalid stop document')
        cached_bytes(folder,doc)


def verify_second_stop(folder,stop):
    # A second interruption is evidence only. Verify both immutable
    # receipts and their common prefix even if the recheck ran out of
    # requests before it could read the first revision.
    ref=stop.get('resumedFrom')
    if not valid_hash(ref) or type(stop.get('started')) is not int:
        raise ValueError('invalid origin')
    original=read_metadata(folder/(ref+'.receipt.json'))
    if (digest(json.dumps(original,sort_keys=True).encode())!=ref
            or original.get('budgetStop') is not True or not original.get('documents')
            or 'resumedFrom' in original or 'started' in original
            or any(original.get(k)!=stop.get(k) for k in ('event','key','code','page','listingHash'))):
        raise ValueError('invalid origin')
    validate_receipt(folder,'attempt.json',dict(id=stop['code'],href=stop['page']),original)
    verify_budget_stop(folder,original,'nyogs')
    start=original['checked']
    # A transport error drops sourceIds but retains the checked snapshot.
    # It must prove the same lineage as a second budget interruption.
    ids=stop.get('sourceIds')
    if ids is None and not stop.get('budgetStop') and 'observedRows' in stop:
        ids=[row['id'] for row in stop['observedRows']]
    if ('inventoryDigest' in original and original['inventoryDigest']!=stop.get('inventoryDigest')
            or stop['started']!=start or not original['next']<=stop['checked']<=start+10800
            or 'sourceIds' in original and original['sourceIds']!=ids):
        raise ValueError('invalid second pass')
    old=original['documents']
    for n,doc in enumerate(stop['documents']):
        if n>=len(old):
            if 'carriedFrom' in doc:
                raise ValueError('unobserved carry')
            continue
        if any(old[n].get(k)!=doc.get(k) for k in ('sourceId','label','sha256','file','size')):
            raise ValueError('changed prefix')
        carried=doc['sourceId']!='solicitation' and doc.get('label')=='Document '+str(n+1)
        if (carried!=('carriedFrom' in doc) or carried and
                (type(doc['carriedFrom']) is not int or doc['carriedFrom']!=start)):
            raise ValueError('invalid carry')


def continuation(folder,receipt,rows,prior):
    # Only an intact, recent, first-pass budget stop may carry forward files.
    # Do not reuse revisions or the solicitation. Never trust cached routes.
    if (not prior.get('budgetStop') or prior.get('status')!='incomplete' or 'resumedFrom' in prior
            or any(receipt[k]!=prior.get(k) for k in ('event','key','code','page','listingHash'))
            or not prior['next']<=receipt['checked']<=prior['checked']+10800):
        return {}
    ref=stop_archive(folder,prior)
    if 'inventoryDigest' in prior and prior['inventoryDigest']!=ogs.inventory_digest(rows):
        raise ValueError('changed issuer revision evidence')
    if 'sourceIds' in prior and prior['sourceIds']!=[row['id'] for row in rows]:
        raise ValueError('inventory changed')
    docs=prior['documents']
    if not docs or len(docs)>len(rows):
        return {}
    if [d['sourceId'] for d in docs]!=[row['id'] for row in rows[:len(docs)]]:
        raise ValueError('inventory changed')
    if any(not ogs.matches_document(receipt['code'],row,n,doc,receipt['page'])
           for n,(row,doc) in enumerate(zip(rows,docs),1)):
        raise ValueError('changed prefix')
    receipt['resumedFrom']=ref
    receipt['started']=prior['checked']
    return {d['sourceId']:d for d in docs}


def cached_bytes(folder,doc):
    h=doc['sha256']
    if not re.fullmatch('[a-f0-9]{64}',h) or not re.fullmatch(h+r'\.(pdf|xlsx|docx|txt)',doc['file']):
        raise ValueError('bad cache identity')
    path=folder/doc['file']
    if path.is_symlink() or not path.is_file() or not 0<path.stat().st_size==doc['size']<=12000000:
        raise ValueError('missing cache')
    data=read_regular(path)
    if len(data)!=doc['size'] or digest(data)!=h:
        raise ValueError('corrupt cache')
    return data


def local_receipt(folder,name,job):
    try:
        data=read_metadata(folder/name)
    except FileNotFoundError:
        return {}
    return validate_receipt(folder,name,job,data)


def validate_receipt(folder,name,job,data):
    # A present but empty object is not a first retrieval. Only the
    # attempt can be incomplete; either file can refer to an older key.
    failed=data.get('status')=='incomplete'
    checked,until=data.get('checked'),data.get('next')
    docs=data.get('documents')
    if (data.get('event')!=folder.name or data.get('code')!=job['id'] or data.get('page')!=job['href']
            or data.get('reviewRequired') is not True or not isinstance(data.get('key'),str)
            or not re.fullmatch('[a-f0-9]{24}',data['key'])
            or type(checked) is not int or type(until) is not int or checked<0
            or until<checked+(1800 if failed else 21600)
            or not isinstance(docs,list) or len(docs)>36):
        raise ValueError('invalid event')
    if failed:
        if name!='attempt.json' or not isinstance(data.get('error'),str) or not data['error']:
            raise ValueError('invalid failure')
    elif (data.get('status') not in ('new','changed','unchanged') or not docs or 'error' in data
          or type(data.get('loginNotice')) is not bool or 'budgetStop' in data):
        raise ValueError('invalid manifest')
    for field in ('removed','previousHashes'):
        values=data.get(field,[])
        if not isinstance(values,list) or not all(valid_hash(x) for x in values):
            raise ValueError('invalid history')
    for doc in docs:
        if (not isinstance(doc,dict) or not valid_hash(doc.get('sha256'))
                or type(doc.get('size')) is not int or not 0<doc['size']<=12000000
                or not isinstance(doc.get('file'),str) or doc.get('url')!=job['href']
                or not re.fullmatch(doc['sha256']+r'\.(pdf|docx|xlsx|txt)',doc['file'])
                or ('sourceId' in doc and (not isinstance(doc['sourceId'],str) or not doc['sourceId']))
                or (folder/doc['file']).is_symlink()):
            raise ValueError('invalid document')
    return data


def verify_ogs_success(folder,receipt):
    # Two matching mutable copies do not establish the cached alias
    # order. Check the independent receipt and the same prefix evidence
    # used at final review. This is not an issuer recheck or a signoff.
    stop_archive(folder,receipt)
    try:
        inventory=receipt['suggestedInventory']
        rows=inventory['references']
        docs=receipt['documents']
        if (any(inventory[k]!=receipt[k] for k in ('event','key','code','page','listingHash'))
                or len(rows)!=len(docs) or any(r['sha256']!=d['sha256'] for r,d in zip(rows,docs))):
            raise ValueError('invalid cache')
        # Older successful receipts lack a separate inventory digest.
        # Still require each role, alias, extension and byte binding.
        snapshot=dict(receipt,observedRows=rows)
        snapshot.setdefault('inventoryDigest',ogs.inventory_digest(rows))
        ogs.check_snapshot(snapshot)
        carried={d['sourceId']:d['sha256'] for d in docs if 'carriedFrom' in d}
        if carried or 'started' in receipt or 'resumedFrom' in receipt:
            ref=receipt['resumedFrom']
            if not valid_hash(ref) or not continuation_matches(folder/(ref+'.receipt.json'),ref,receipt,carried):
                raise ValueError('invalid continuation')
    except (TypeError,AttributeError,KeyError) as exc:
        raise ValueError('invalid cache') from exc


def verify_ogs_baseline(folder,prior,before):
    # A new key or an elapsed cooldown authorizes a fresh read, never
    # replacement of inconsistent earlier evidence. The last successful
    # manifest can also coexist with a later incomplete attempt.
    if before and (not prior or prior['checked']<before['checked']):
        raise ValueError('missing or stale attempt')
    if prior and prior['status']!='incomplete' and json.dumps(before,sort_keys=True)!=json.dumps(prior,sort_keys=True):
        raise ValueError('mismatched successful retrieval')
    if prior.get('status')=='incomplete' and not prior.get('budgetStop'):
        # A failed new-key pass can have its own partial alias set.
        # Check the archived attempt independently of the last success,
        # including during the final listing read. Never carry its bytes.
        stop_archive(folder,prior)
        # A digest without its rows is damaged, even after the hold.
        # check_snapshot distinguishes this from a pre-inventory stop.
        ogs.check_snapshot(prior)
        if ('resumedFrom' in prior or 'started' in prior
                or any('carriedFrom' in doc for doc in prior['documents'])):
            verify_second_stop(folder,prior)
        for doc in prior['documents']:
            cached_bytes(folder,doc)
    if before:
        if not valid_hash(before.get('listingHash')) or before.get('recheckedHash')!=before['listingHash']:
            raise ValueError('unverified cached listing')
        verify_ogs_success(folder,before)
        for doc in before['documents']:
            cached_bytes(folder,doc)


def skip_cached(folder,prior,before,job,kind):
    if kind=='nyogs':
        verify_ogs_baseline(folder,prior,before)
    if not prior or prior['next']<=time.time():
        return False
    # A changed work key forbids carrying any old bytes. It cannot
    # shorten the interrupted event's cooldown at the same issuer URL.
    if kind=='nyogs' and prior['status']=='incomplete':
        return True
    if prior['key']!=job['key']:
        return False
    if prior['status']=='incomplete' or kind=='nyogs':
        return True
    if json.dumps(before,sort_keys=True)!=json.dumps(prior,sort_keys=True):
        raise ValueError('mismatched successful retrieval')
    if kind=='civic' and (not valid_hash(before.get('listingHash'))
            or before.get('recheckedHash')!=before['listingHash']):
        raise ValueError('unverified cached listing')
    for doc in before['documents']:
        cached_bytes(folder,doc)
    return True


class Batch:
    def __init__(self,root,fetch=retrieve.download):
        self.root,self.fetch=root,fetch
        self.pages={}
        self.requests=self.used=0
        self.retry={}
        self.refresh_holds()

    def refresh_holds(self):
        # A previously constructed batch may predate an issuer outage.
        # A reload can extend, but never shorten, a local cooldown.
        saved=load(self.root/'holds.json')
        if any(not re.fullmatch(r'[a-z0-9.-]+',host) or type(until) not in (int,float) or until<0
               for host,until in saved.items()):
            raise ValueError('verify local holds')
        for host,until in saved.items():
            self.retry[host]=max(until,self.retry.get(host,0))

    def exhausted(self):
        return self.requests>=36 or self.used+retrieve.READ_LIMIT>60_000_000

    def get(self,url,*,before_dispatch=None):
        host=urlsplit(url).hostname
        if self.retry.get(host,0)>time.time():
            raise ValueError('hold')
        if self.exhausted():
            raise BudgetReached('budget')
        if self.requests:
            time.sleep(2)
        if before_dispatch is not None and not before_dispatch():
            raise ValueError('local evidence changed')
        # Another retrieval can extend a host hold during pacing.
        # Recheck immediately before dispatch, outside the fetch handler.
        self.refresh_holds()
        if self.retry.get(host,0)>time.time():
            raise ValueError('hold')
        self.requests+=1
        try:
            data=self.fetch(url)
            self.used+=len(data)
            if len(data)>retrieve.MAX_FILE_BYTES:
                raise ValueError('large')
            if re.search(br'<title[^>]*>\s*(?:Just a moment|Access Denied|Verify you are human|Attention Required)',data[:4096],re.I):
                self.pause(host,86400)
                raise ValueError('challenge')
            return data
        except ValueError as e:
            if str(e)=='oversize':
                self.used+=retrieve.READ_LIMIT
            raise
        except HTTPError as e:
            alias=host=='ogs.ny.gov' and e.code==301 and urlsplit(url).path.startswith('/bid-')
            if (e.code not in (302,303) and not alias) or e.headers.get('Retry-After'):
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
        self.refresh_holds()
        self.retry[host]=max(self.retry.get(host,0),int(time.time())+seconds+1)
        write(self.root/'holds.json',self.retry)

    def fetch_event(self,j,kind,folder,receipt,prior,unchanged):
        code,page=j['id'],j['href']
        # Every paced OGS request can outlive its local baseline, including
        # the first lookup, an alias at the budget boundary and the final
        # reread. Check the immutable stop lineage before spending a slot.
        def read_ogs(href):
            return self.get(href,before_dispatch=unchanged)
        if kind=='nyogs':
            self.pages[page]=read_ogs(page).decode('utf8')
        elif kind in ('civic','texas'):
            self.pages[page]=self.get(page).decode('utf8')
        elif page not in self.pages:
            if kind in ('mcps','erie'):
                self.pages[page]=self.get(page).decode('utf8')
            else:
                self.pages[page]=retrieve.read(page,self.get).decode('utf8','replace')
        if kind!='nyogs' and not unchanged():
            raise ValueError('local evidence changed')
        html=self.pages[page]
        if kind=='civic':
            inventory=civic.inventory(j,html)
            rows=inventory['references']
            receipt.update({k:inventory[k] for k in ('listingHash','civicClose')})
            links={r['locator']:r['id'] for r in rows}
        elif kind=='erie':
            inventory=erie_inventory(j,html)
            rows=inventory['references']
            receipt.update({k:inventory[k] for k in ('listingHash','opening')})
            links={r['locator']:r['id'] for r in rows}
        elif kind=='texas':
            inventory,urls=texas_esbd.inventory(j,html)
            rows=inventory['references']
            receipt.update({k:inventory[k] for k in ('listingHash','marketplace','issuerLocal')})
            links={urls[r['id']]:r['id'] for r in rows}
        elif kind=='mcps':
            inventory=mcps.inventory(page,code,j['due'],html)
            rows=inventory['references']
            receipt.update({k:inventory[k] for k in ('listingHash','marketplace','issuerLocal')})
            links={r['locator']:r['id'] for r in rows}
        elif kind=='nyogs':
            rows=ogs.inventory(page,code,html)
            receipt['listingHash']=digest(html.encode())
            receipt['sourceIds']=[row['id'] for row in rows]
            receipt['observedRows']=rows
            receipt['inventoryDigest']=ogs.inventory_digest(rows)
            if not unchanged():
                raise ValueError('local evidence changed')
            previous=continuation(folder,receipt,rows,prior)
            links={r['locator']:r['id'] for r in rows}
        else:
            links=retrieve.discover(page,code,html)
        receipt['loginNotice']=bool(re.search('please login to view this document',html,re.I))
        if not 1<=len(links)<=24:
            raise ValueError('review inventory')

        def record(data,label,parent=None,notice=False):
            if not unchanged():
                raise ValueError('local evidence changed')
            name=digest(data)+'.'+('txt' if notice else retrieve.format_of(data))
            path=folder/name
            if path.is_symlink():
                raise ValueError('invalid cache')
            if path.exists():
                if digest(read_regular(path))!=name[:64]:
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
            if kind=='texas':
                row=rows[n-1]
                data=self.get(url)
                notice=row['extension']=='txt'
                if notice:texas_esbd.notice(data)
                elif retrieve.format_of(data)!=row['extension']:raise ValueError('file type changed')
                record(data,('Revision reference ' if row['revised'] else 'Document ')+str(n),notice=notice)
                receipt['documents'][-1]['sourceId']=row['id']
                continue
            if kind=='civic':
                row=rows[n-1]
                data=self.get(url)
                if row['extension'] and retrieve.format_of(data)!=row['extension']:
                    raise ValueError('attachment type changed')
                record(data,('Revision reference ' if row['revised'] else 'Document ')+str(n))
                receipt['documents'][-1]['sourceId']=row['id']
                continue
            if kind in ('mcps','erie'):
                row=rows[n-1]
                if kind=='erie':
                    prefix='https://www3.erie.gov/purchasing/sites/www3.erie.gov.purchasing/files/bids/'
                    if not re.fullmatch(re.escape(prefix)+r'20[0-9]{2}-[0-9]{2}/'+re.escape(code.lower())+r'-[a-z0-9_-]+\.pdf',url.lower()):
                        raise ValueError('unverified issuer link')
                    data=self.get(url)
                else:
                    data=retrieve.read(url,self.get)
                if retrieve.format_of(data)!=url.rsplit('.',1)[-1].lower():
                    raise ValueError('attachment type changed')
                record(data,('Revision reference ' if row['revised'] else 'Document ')+str(n))
                receipt['documents'][-1]['sourceId']=row['id']
                continue
            if kind=='nyogs':
                row=rows[n-1]
                old=previous.get(row['id'])
                carry=old is not None and not row['revised'] and row['kind']!='notice'
                data=cached_bytes(folder,old) if carry else ogs.read_file(url,code,read_ogs)
                if retrieve.format_of(data)!=row['extension']:
                    raise ValueError('attachment type changed')
                if old and digest(data)!=old['sha256']:
                    raise ValueError('revision changed between passes')
                record(data,('Revision reference ' if row['revised'] else 'Document ')+str(n))
                receipt['documents'][-1]['sourceId']=row['id']
                if carry:
                    receipt['documents'][-1]['carriedFrom']=receipt['started']
                continue
            amendment=bool(re.search(r'addend|amend|revis',label,re.I))
            path=record(retrieve.read(url,self.get),('Revision reference ' if amendment else 'Document ')+str(n))
            if kind=='jaggaer':
                event=urlsplit(url).path.split('/')[-1].split('-')[0]
                children=retrieve.attachments(path,code)
                receipt['linked']=len(children)
                for k,(link,(number,title)) in enumerate(children.items(),1):
                    prefix='Revision reference ' if re.search(r'addend|amend|revis',title,re.I) else 'Attachment '
                    record(retrieve.read_child(link,event,self.get),prefix+str(k),(path.name,number))

        if kind=='erie':
            if erie_inventory(j,self.get(page).decode('utf8'))!=inventory:
                raise ValueError('listing changed during retrieval')
            receipt['suggestedInventory']=dict(inventory,code=code,page=page,event=receipt['event'],
                key=j['key'],inventoryChecked=False,deadlineChecked=False,
                references=[dict(row,sha256=d['sha256']) for row,d in zip(rows,receipt['documents'],strict=True)])
        if kind=='civic':
            current=civic.inventory(j,self.get(page).decode('utf8'))
            if current!=inventory:
                raise ValueError('listing changed during retrieval')
            receipt['recheckedHash']=current['listingHash']
            receipt['suggestedInventory']=dict(inventory,code=code,page=page,event=receipt['event'],
                key=j['key'],inventoryChecked=False,deadlineChecked=False,supplementsChecked=False,
                references=[dict(row,sha256=d['sha256']) for row,d in zip(rows,receipt['documents'],strict=True)])
        if kind=='texas':
            if texas_esbd.inventory(j,self.get(page).decode('utf8'))[0]!=inventory:
                raise ValueError('listing changed during retrieval')
            receipt['recheckedHash']=inventory['listingHash']
            receipt['suggestedInventory']=dict(inventory,code=code,page=page,event=receipt['event'],
                key=j['key'],inventoryChecked=False,marketplaceChecked=False,deadlineChecked=False,
                references=[dict(row,sha256=d['sha256']) for row,d in zip(rows,receipt['documents'],strict=True)])
        if kind=='mcps':
            # Reconcile the issuer table again after the last attachment. No
            # auto-signoff of marketplace status, terms or supersession.
            if mcps.inventory(page,code,j['due'],self.get(page).decode('utf8'))!=inventory:
                raise ValueError('listing changed during retrieval')
            receipt['suggestedInventory']=dict(inventory,code=code,page=page,event=receipt['event'],
                key=j['key'],inventoryChecked=False,marketplaceChecked=False,
                references=[dict(row,sha256=d['sha256']) for row,d in zip(rows,receipt['documents'],strict=True)])
        if kind=='nyogs':
            # Recheck even on a single pass. The final GET shares the same
            # budget and host hold as the files, including on continuation.
            final=read_ogs(page)
            observed=digest(final)
            if observed!=receipt['listingHash']:
                # Record differences on the failed attempt only. Never
                # replace the original inventory, follow new links or
                # let an unreadable page imply that a file disappeared.
                drift=receipt['listingDrift']=dict(observedHash=observed)
                try:
                    current=ogs.inventory(page,code,final.decode('utf8'))
                except ValueError:
                    pass
                else:
                    first={r['id']:r for r in rows}
                    last={r['id']:r for r in current}
                    missing=first.keys()-last.keys()
                    added=last.keys()-first.keys()
                    common=first.keys()&last.keys()
                    # A constant file count can hide a replacement. Keep
                    # issuer date/action changes separate from new aliases.
                    drift.update(observedInventoryDigest=ogs.inventory_digest(current),
                                 missing=len(missing),added=len(added),
                                 addedSupplements=sum(last[k]['kind']=='amendment' for k in added),
                                 missingSupplements=sum(first[k]['kind']=='amendment' for k in missing),
                                 changedUpdates=sum(first[k].get('issuerUpdate')!=last[k].get('issuerUpdate')
                                                    for k in common),
                                 changed=sum(first[k]!=last[k] for k in common))
                raise ValueError('listing changed during retrieval')
            receipt['recheckedHash']=receipt['listingHash']
            receipt['suggestedInventory']=ogs.references(receipt,html)

    def dispatch(self,work,limit=3,only=None):
        """Schedule the real queue. Keep run() as the single-event transport."""
        from datetime import datetime, date
        from zoneinfo import ZoneInfo
        now=int(time.time())
        et=ZoneInfo('America/New_York')
        today=datetime.fromtimestamp(now,et).date()
        if work.get('day')!=today.isoformat():
            raise ValueError('refresh queue')
        failed={x.split()[0] for x in work['issues']}
        plan=[]
        self.schedule=[]
        self.refresh_holds()
        groups={}
        for job in work['jobs']:
            kind=route(job)
            if not kind or only and only!=kind:
                continue
            uid=digest(json.dumps([job['feed'],job['id'],job['href']],ensure_ascii=True).encode())
            groups.setdefault(uid,[]).append(job)
        for uid,rows in groups.items():
            job=rows[0]
            kind=route(job)
            info=dict(event=uid,code=job['id'],feed=job['feed'],key=job['key'])
            self.schedule.append(info)
            if any(any(j.get(f)!=job.get(f) for f in ('key','due','opening','clock','inventoryKey')) for j in rows):
                info.update(reason='conflicting listings')
                continue
            if job['feed'] in failed:
                info.update(reason='recheck feed')
                continue
            if self.retry.get(urlsplit(job['href']).hostname,0)>now:
                info.update(reason='host cooldown')
                continue
            # Opening times are sorting hints only. Never convert them into cutoffs.
            hint=job.get('due') or (job.get('opening') or '')[:10]
            try:
                day=date.fromisoformat(hint)
            except (TypeError,ValueError):
                day=None
            info.update(date=day.isoformat() if day else None,verifyDate=not job.get('due') or not day)
            if day and day<today and job.get('due'):
                info.update(reason='past listed date, verify extension')
                continue
            clock=(job.get('clock') or {}).get('utc')
            minute=-1
            if clock:
                try:
                    stamp=datetime.fromisoformat(clock.replace('Z','+00:00'))
                    if not stamp.tzinfo:raise ValueError()
                    if stamp.timestamp()<=now:
                        info.update(reason='verify elapsed clock')
                        continue
                    local=stamp.astimezone(et)
                    day=local.date()
                    minute=local.hour*60+local.minute
                except (TypeError,ValueError,AttributeError):
                    info.update(verifyDate=True)
            folder=self.root/uid
            try:
                if folder.is_symlink():raise ValueError()
                prior=local_receipt(folder,'attempt.json',job)
                before=local_receipt(folder,'manifest.json',job)
                if before and not prior:raise ValueError()
                verify_budget_stop(folder,prior,kind)
                if skip_cached(folder,prior,before,job,kind):
                    info.update(reason='cached or cooling down',next=prior['next'])
                    continue
            except (OSError,ValueError,RecursionError):
                info.update(reason='verify local metadata')
                continue
            same=prior.get('key')==job['key']
            age=now-prior['checked'] if same else 0
            resume=same and kind=='nyogs' and prior.get('budgetStop') and 'resumedFrom' not in prior and age<=10800
            # Rotate untouched events first. One final-day refresh may take
            # a slot after 12h. Older refreshes rotate by whole days waiting.
            urgent=day==today and same and age>=43200
            if same and not resume and not urgent and age<86400:
                info.update(reason='recent attempt',next=prior['checked']+(43200 if day==today else 86400))
                continue
            info.update(reason='resume' if resume else 'refresh' if same else 'changed' if prior else 'new')
            rank=(0 if resume or not same or urgent else 1,
                  -(age//86400) if same and not urgent and not resume else 0,
                  day or today,minute,int(bool(same and not resume)),
                  -getattr(self,'priorities',{}).get(job['key'],0),len(plan))
            plan.append((rank,job,info,urgent and not resume))
        results=[]
        refreshed=False
        for position,(_,job,info,urgent) in enumerate(sorted(plan),1):
            info.update(position=position)
            if len(results)>=limit or self.exhausted() or (urgent and refreshed):
                continue
            self.refresh_holds()
            if self.retry.get(urlsplit(job['href']).hostname,0)>time.time():
                info.update(reason='host cooldown')
                continue
            rows=self.run(dict(work,jobs=[job]),1,only)
            if not rows:continue
            row=rows[0]
            if row.get('error')=='verify local metadata':
                info.update(reason='verify local metadata')
                continue
            info.update(attempt=len(results)+1,status=row['status'])
            results.append(row)
            refreshed=refreshed or urgent
        self.schedule.sort(key=lambda x:x.get('position',float('inf')))
        return results

    def run(self,work,limit=3,only=None):
        self.refresh_holds()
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
            try:
                folder.mkdir(mode=0o700,exist_ok=True)
                if folder.is_symlink() or not folder.is_dir():
                    raise ValueError('invalid event directory')
                before=local_receipt(folder,'manifest.json',j)
                prior=local_receipt(folder,'attempt.json',j)
                verify_budget_stop(folder,prior,kind)
                if skip_cached(folder,prior,before,j,kind):
                    continue
            except (OSError,ValueError,RecursionError):
                # Preserve all existing evidence, including cooldowns.
                # A malformed file must not trigger a replacement fetch.
                results.append(dict(event=uid,key=j['key'],reviewRequired=True,
                                    status='incomplete',documents=[],error='verify local metadata'))
                continue
            r=dict(event=uid,key=j['key'],code=j['id'],page=j['href'],reviewRequired=True,
                   checked=int(time.time()),documents=[])
            # A held host or exhausted batch cannot even start a new
            # pass. Preserve the previous attempt and its original age,
            # even if the interruption was an outage rather than a stop.
            if kind=='nyogs' and prior:
                held=self.retry.get(urlsplit(j['href']).hostname,0)>time.time()
                if held or self.exhausted():
                    results.append(dict(r,status='incomplete',error='hold' if held else 'budget'))
                    continue
            # The CLI holds the batch lock. Also reject local evidence
            # replaced during an issuer read, including a new cooldown.
            conflicted=False
            def unchanged():
                nonlocal conflicted
                if conflicted:
                    return False
                conflicted=True
                try:
                    for name,expected in (('attempt.json',prior),('manifest.json',before)):
                        actual=local_receipt(folder,name,j)
                        if json.dumps(actual,sort_keys=True)!=json.dumps(expected,sort_keys=True):
                            return False
                    verify_budget_stop(folder,prior,kind)
                    if kind=='nyogs':
                        verify_ogs_baseline(folder,prior,before)
                        # The final listing reread can race both carried
                        # and newly downloaded files, including a suffix
                        # absent from the original budget stop.
                        for doc in r['documents']:
                            cached_bytes(folder,doc)
                    conflicted=False
                    return True
                except (OSError,ValueError,RecursionError):
                    return False
            try:
                self.fetch_event(j,kind,folder,r,prior,unchanged)
            except Exception as exc:
                if not isinstance(exc,BudgetReached):
                    r.pop('sourceIds',None)
                r['error']='HTTP '+str(exc.code) if isinstance(exc,HTTPError) else type(exc).__name__
                r['status']='incomplete'
                if kind=='nyogs' and isinstance(exc,BudgetReached):
                    r['budgetStop']=True
                r['next']=int(time.time())+1800
            # Preserve the listing's exact roles and revision stamps for
            # interrupted OGS reads too. A full success has its inventory.
            if kind!='nyogs' or 'error' not in r:
                r.pop('observedRows',None)
            if not unchanged():
                results.append(dict(event=uid,key=j['key'],reviewRequired=True,
                                    status='incomplete',documents=[],error='verify local metadata'))
                continue
            if 'error' not in r:
                r.pop('sourceIds',None)
                hashes=lambda m:sorted(d['sha256'] for d in m.get('documents',[]))
                r['previousKey']=before.get('key')
                r['previousHashes']=hashes(before)
                r['removed']=sorted((set(before.get('removed',[]))|set(hashes(before))|
                    set(before.get('previousHashes',[])))-set(hashes(r)))
                def binding(m):
                    return {d['sourceId']:d['sha256'] for d in m.get('documents',[]) if 'sourceId' in d}
                r['status']='new' if not before else 'changed' if (before['key']!=r['key'] or
                    before.get('listingHash')!=r.get('listingHash') or
                    binding(before)!=binding(r) or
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
    parser.add_argument('--only',choices=['jaggaer','ion','nyogs','mcps','erie','civic','texas'])
    parser.add_argument('--limit',type=int,choices=range(1,7),default=3)
    args=parser.parse_args()
    os.umask(0o077)
    args.root.mkdir(mode=0o700,exist_ok=True)
    if args.root.is_symlink() or args.root.stat().st_mode&0o077:
        sys.exit('Use a private local folder')
    with (args.root/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        batch=Batch(args.root)
        rows=batch.dispatch(json.load(sys.stdin),args.limit,args.only)
        print(json.dumps(dict(requests=batch.requests,bytes=batch.used,schedule=batch.schedule,
            events=[(r['event'],r['status'],len(r['documents'])) for r in rows])))
        if any('error' in r for r in rows):
            sys.exit(1)
