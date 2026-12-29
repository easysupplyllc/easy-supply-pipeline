"""Read-only private reconciliation. python scripts/revisions.py EVENT_FOLDER < issuer.json
Provide an independently checked listing and references. No automatic release.
"""
import json, math, os, re, stat, sys
from contextlib import contextmanager, ExitStack
from contextvars import ContextVar
from hashlib import sha256
from pathlib import Path


# The private workbook review reuses nested issuer and grant readers.
# Preserve the caller's approval checks without sharing them with an
# unrelated review, calling providers again, or changing standalone CLI use.
_review_checks=ContextVar('review_checks',default=())


@contextmanager
def reviewing(checks):
    lost=False
    def verify():
        nonlocal lost
        if lost:
            raise ValueError('interrupted review')
        lost=True
        for check in checks:
            check()
        lost=False
    token=_review_checks.set(_review_checks.get()+(verify,))
    try:
        yield
        verify()  # A nested parser may have caught the first exception.
    finally:
        _review_checks.reset(token)


def observed(value):
    for check in _review_checks.get():
        check()
    return value


def checked_call(fn,*args):
    # A caller may catch a failed lookup. Observe the original responses
    # before cleanup or the next lookup can conceal a withdrawal.
    observed(None)
    try:
        return fn(*args)
    finally:
        observed(None)


def valid_hash(h):
    return isinstance(h,str) and bool(re.fullmatch('[a-f0-9]{64}',h))


def parse_metadata(raw):
    # Reject ambiguous values before inventory reconciliation or cache reuse.
    def unique(pairs):
        obj=dict(pairs)
        if len(obj)!=len(pairs):
            raise ValueError('ambiguous metadata')
        return obj
    def finite(value):
        n=float(value)
        if not math.isfinite(n):
            raise ValueError('invalid metadata number')
        return n
    if len(raw)>12000000:
        raise ValueError('oversize metadata')
    data=json.loads(raw.decode('utf8'),object_pairs_hook=unique,parse_constant=finite,parse_float=finite)
    if not isinstance(data,dict):
        raise ValueError('invalid metadata')
    return data


def read_metadata(path):
    if not _review_checks.get():
        return parse_metadata(observed(read_regular(path)))
    # Equal bytes after cleanup cannot justify a changed issuer folder
    # or an in-place rewrite. Observe both sides of descriptor disposal
    # before moving on to the next file or consulting another provider.
    def stamp(source,kind):
        info=checked_call(source.lstat)
        if not kind(info.st_mode):
            raise ValueError('invalid issuer source')
        return info.st_dev,info.st_ino,info.st_size,info.st_ctime_ns,info.st_mtime_ns
    directory=stamp(path.parent,stat.S_ISDIR)
    original=stamp(path,stat.S_ISREG)
    data=observed(read_regular(path))
    if original!=stamp(path,stat.S_ISREG) or directory!=stamp(path.parent,stat.S_ISDIR):
        raise ValueError('metadata changed during review')
    return parse_metadata(data)


def read_regular(path):
    observed(None)
    # Register cleanup before each check. Closing the stream and its
    # descriptor are independent, even if one close or check fails.
    with ExitStack() as cleanup:
        cleanup.callback(observed,None)
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        cleanup.callback(os.close,fd)
        observed(None)
        cleanup.callback(observed,None)
        stream=os.fdopen(fd,'rb',closefd=False)
        cleanup.callback(stream.close)
        before=checked_call(os.fstat,fd)
        if not stat.S_ISREG(before.st_mode) or not 0<before.st_size<=12000000:
            raise ValueError('invalid metadata file')
        raw=checked_call(stream.read,before.st_size+1)
        try:
            after=checked_call(path.lstat)
        except FileNotFoundError as exc:
            # A disappearance after opening is not a first retrieval.
            raise ValueError('metadata disappeared') from exc
        if (len(raw)!=before.st_size or not os.path.samestat(before,after) or
                before.st_ctime_ns!=after.st_ctime_ns or before.st_size!=after.st_size):
            raise ValueError('metadata changed')
        return raw


def continuation_matches(archive,ref,manifest,carried):
    # Match the single prior budget stop used by batch.continuation.
    try:
        prior=observed(read_metadata(archive))
        if (sha256(json.dumps(prior,sort_keys=True,allow_nan=False).encode()).hexdigest()!=ref
                or prior.get('budgetStop') is not True or prior.get('status')!='incomplete'
                or 'resumedFrom' in prior or not valid_hash(prior.get('listingHash'))
                or any(prior.get(k)!=manifest.get(k) for k in ('event','page','code','key','listingHash'))):
            return False
        start=prior['checked']
        if (type(start) is not int or type(manifest['checked']) is not int
                or type(manifest['started']) is not int or manifest['started']!=start
                or not 0<=manifest['checked']-start<=10800):
            return False
        docs=prior['documents']
        current=manifest['documents']
        if not 0<len(docs)<=len(current)<=24:
            return False
        # Retrieval re-reads notices and revisions on the second pass.
        # Even those bytes must match the first pass, whether or not
        # any cached files were eligible to be carried.
        ids=[d['sourceId'] for d in current]
        if (len(set(ids))!=len(ids) or
                any(not isinstance(i,str) or not i or i.strip()!=i for i in ids)):
            return False
        for old,new in zip(docs,current):
            if ('carriedFrom' in old or type(old['size']) is not int or type(new['size']) is not int
                    or not 0<old['size']<=12000000 or not valid_hash(old['sha256']) or
                    any(old[k]!=new[k] for k in ('sourceId','file','size','sha256'))):
                return False
        if carried!={d['sourceId']:d['sha256'] for d in current[:len(docs)] if 'carriedFrom' in d}:
            return False
        if manifest['page'].startswith('https://ogs.ny.gov/procurement/biddocument/'):
            import ogs
            code,page=manifest['code'],manifest['page']
            suggested=manifest['suggestedInventory']
            refs=suggested['references']
            ogs.check_snapshot(prior)
            if 'inventoryDigest' in prior and prior['inventoryDigest']!=ogs.inventory_digest(refs):
                return False
            # A rehashed archive and matching signoff alone cannot prove
            # a resumable stop. Reconcile the entire observed alias order,
            # including the suffix that did not fit in the first pass.
            if (not ogs.accepts(page,code) or prior.get('error')!='BudgetReached'
                    or prior.get('reviewRequired') is not True or 'started' in prior
                    or start<0 or type(prior['next']) is not int
                    or not start+1800<=prior['next']<=manifest['checked']
                    or any(suggested[k]!=manifest[k] for k in ('event','key','code','page','listingHash'))
                    or 'solicitation' not in ids or prior.get('sourceIds',ids)!=ids
                    or ids!=[r['id'] for r in refs]):
                return False
            for n,(row,doc) in enumerate(zip(refs,current),1):
                if (row['sha256']!=doc['sha256'] or not ogs.matches_document(code,row,n,doc,page)
                        or n<=len(docs) and not ogs.matches_document(code,row,n,docs[n-1],page)):
                    return False
            eligible={r['id'] for r in refs[:len(docs)] if not r['revised'] and r['kind']!='notice'}
            if set(carried)!=eligible:
                return False
        return all(type(d['carriedFrom']) is int and d['carriedFrom']==start
                   for d in current if 'carriedFrom' in d)
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError,OSError):
        return False


def document_digest(path):
    if not _review_checks.get():
        return sha256(path.read_bytes()).hexdigest()
    # A buffered read can withdraw an approval that close then
    # restores. Observe each descriptor boundary, including cleanup.
    # Also pin the path across open and final close, where a swap
    # with byte-identical evidence would otherwise pass the digest.
    before=checked_call(path.lstat)
    data=observed(read_regular(path))
    after=checked_call(path.lstat)
    if (not os.path.samestat(before,after) or before.st_ctime_ns!=after.st_ctime_ns
            or before.st_size!=after.st_size or len(data)!=before.st_size):
        raise ValueError('document changed during review')
    return sha256(data).hexdigest()


def matrix(folder,issuer):
    outer=_review_checks.get()
    if not outer:
        return _matrix(folder,issuer)
    # The manifest and attempt form one retrieval. A later file can
    # change either in place without changing the directory timestamp.
    # Keep both identities live until this inventory finishes, including
    # on stream and descriptor cleanup. Never call a provider here.
    def identity(path):
        try:
            info=path.lstat()
        finally:
            # Run only the enclosing observations, not this new guard.
            for check in outer:
                check()
        if not stat.S_ISREG(info.st_mode):
            raise ValueError('invalid issuer metadata')
        return info.st_dev,info.st_ino,info.st_size,info.st_ctime_ns,info.st_mtime_ns
    observed(None)
    pins=[(path,identity(path)) for path in (folder/'manifest.json',folder/'attempt.json')]
    def stable():
        for path,before in pins:
            if identity(path)!=before:
                raise ValueError('metadata changed during review')
    def pin_receipt(archive):
        # Resolve the single continuation only from the checked manifest.
        # Keep it under the same guard through the remaining document
        # reads, even when no earlier file was carried into this attempt.
        pins.append((archive,identity(archive)))
        observed(None)
    with reviewing((stable,)):
        return _matrix(folder,issuer,pin_receipt)


def _matrix(folder,issuer,pin_receipt=None):
    manifest=observed(read_metadata(folder/'manifest.json'))
    attempt=observed(read_metadata(folder/'attempt.json'))
    event=manifest['event']
    key=manifest['key']
    if not valid_hash(event) or not re.fullmatch('[0-9a-f]{24}',key):
        raise ValueError('Invalid identity')
    blockers=[]
    if json.dumps(manifest,sort_keys=True)!=json.dumps(attempt,sort_keys=True) or manifest.get('status') not in ('new','changed','unchanged'):
        blockers.append('incomplete retrieval')
    if issuer.get('event')!=event or issuer.get('key')!=key or issuer.get('page')!=manifest['page'] or issuer.get('code')!=manifest['code']:
        blockers.append('listing mismatch')
    if issuer.get('status')!='open':
        blockers.append('withdrawn' if issuer.get('status')=='withdrawn' else 'verify status')
    if issuer.get('inventoryChecked') is not True or not valid_hash(issuer.get('listingHash')):
        blockers.append('verify issuer inventory')
    ogs=manifest['page'].startswith('https://ogs.ny.gov/procurement/biddocument/')
    civic='civicClose' in manifest
    if civic or ogs:
        if issuer.get('supplementsChecked') is not True:
            blockers.append('verify issuer supplements')
    if civic:
        if issuer.get('civicClose')!=manifest['civicClose']:
            blockers.append('verify issuer deadline')
    if ogs or civic:
        if not valid_hash(manifest.get('recheckedHash')) or manifest['recheckedHash']!=manifest.get('listingHash'):
            blockers.append('recheck issuer listing')
        expected=manifest.get('suggestedInventory',{}).get('references',[])
        if ogs:
            suggested=manifest.get('suggestedInventory',{})
            if 'inventoryDigest' in manifest:
                from ogs import inventory_digest
                if manifest['inventoryDigest']!=inventory_digest(expected):
                    blockers.append('verify issuer revision evidence')
            if 'issuerDates' not in suggested or issuer.get('issuerDates')!=suggested['issuerDates']:
                blockers.append('verify issuer dates')
        def routes(rows):
            return {r['id']:(r.get('locator'),r.get('kind'),r.get('revised'),r.get('extension'),r.get('issuerUpdate')) for r in rows}
        if not expected or routes(expected)!=routes(issuer.get('references',[])):
            blockers.append('verify issuer file links')
        if (issuer.get('deadlineChecked') is not True or not isinstance(issuer.get('deadlineEvidence'),str)
                or not issuer['deadlineEvidence'].strip()):
            blockers.append('verify issuer deadline')
    if 'opening' in manifest:
        # A published opening time never establishes a response deadline.
        if (issuer.get('opening')!=manifest['opening'] or issuer.get('deadlineChecked') is not True
                or not isinstance(issuer.get('deadlineEvidence'),str) or not issuer['deadlineEvidence'].strip()):
            blockers.append('verify issuer deadline')
        expected={r['id']:(r['locator'],r['kind']) for r in manifest['suggestedInventory']['references']}
        if {r['id']:(r.get('locator'),r.get('kind')) for r in issuer.get('references',[])}!=expected:
            blockers.append('verify issuer file links')
    if manifest['page'].startswith('https://www.txsmartbuy.gov/esbd/'):
        if (manifest.get('recheckedHash')!=manifest.get('listingHash') or not valid_hash(manifest.get('listingHash'))
            or issuer.get('deadlineChecked') is not True or not str(issuer.get('deadlineEvidence') or '').strip()):
            blockers.append('verify Texas deadline and listing')
    if 'marketplace' in manifest:
        if issuer.get('marketplace')!=manifest['marketplace'] or issuer.get('marketplaceChecked') is not True:
            blockers.append('verify marketplace addenda')
        if issuer.get('issuerLocal')!=manifest['issuerLocal']:
            blockers.append('verify issuer deadline')
        expected={r['id']:r['locator'] for r in manifest['suggestedInventory']['references']}
        if {r['id']:r.get('locator') for r in issuer.get('references',[])}!=expected:
            blockers.append('verify issuer file links')
    if manifest.get('loginNotice'):
        blockers.append('review restricted inventory')
    bound={}
    if 'listingHash' in manifest:
        if not valid_hash(manifest['listingHash']) or manifest['listingHash']!=issuer.get('listingHash'):
            blockers.append('listing changed')
        for d in manifest['documents']:
            source=d.get('sourceId')
            if not source or source in bound:
                blockers.append('verify file identity')
            bound[source]=d.get('sha256')
    # Prior-pass files need independent issuer confirmation for this exact
    # receipt. Inventory signoff alone does not settle changes behind aliases.
    if 'resumedFrom' in manifest or any('carriedFrom' in d for d in manifest['documents']):
        carried={d['sourceId']:d['sha256'] for d in manifest['documents'] if 'carriedFrom' in d}
        check=dict(receipt=manifest.get('resumedFrom'),files=carried)
        ref=check['receipt']
        if not valid_hash(ref) or issuer.get('verifiedContinuation')!=check:
            blockers.append('verify carried files at issuer')
        if valid_hash(ref):
            archive=folder/(ref+'.receipt.json')
            if checked_call(archive.is_symlink) or not checked_call(archive.is_file):
                blockers.append('missing continuation receipt')
            else:
                if pin_receipt is not None:
                    pin_receipt(archive)
                if not continuation_matches(archive,ref,manifest,carried):
                    blockers.append('continuation mismatch')
    docs={}
    for d in manifest['documents']:
        h=d.get('sha256')
        if not valid_hash(h) or not re.fullmatch(h+r'\.(?:pdf|docx|xlsx|txt)',d.get('file','')):
            raise ValueError('Unsafe file identity')
        f=folder/d['file']
        if h in docs:
            blockers.append('duplicate file reference')
        if checked_call(f.is_symlink) or not checked_call(f.is_file):
            docs[h]='missing'
        elif checked_call(f.stat).st_size!=d['size'] or d['size']>12_000_000 or document_digest(f)!=h:
            docs[h]='corrupt'
        else:
            docs[h]='matched'
    rows=[]
    keys=set()
    refs=set()
    controls=set()
    for ref in issuer.get('references',[]):
        ident=ref['id']
        if not isinstance(ident,str) or not ident.strip() or ident in keys:
            raise ValueError('Ambiguous reference')
        keys.add(ident)
        h=ref.get('sha256')
        if not valid_hash(h):
            state='unverified'
        else:
            refs.add(h)
            state=docs.get(h,'missing')
        if bound and bound.get(ident)!=h:
            blockers.append('reference does not match source')
        if ref.get('kind') not in ('notice','terms','schedule','amendment','attachment','form'):
            state='verify role'
        if not isinstance(ref.get('locator'),str) or not ref['locator'].strip():
            state='verify locator'
        if ref.get('controlling') is True:
            controls.add(ident)
        elif ref.get('controlling') is not False:
            state='verify precedence'
        if state!='matched':
            blockers.append('unresolved reference')
        rows.append(dict(id=ident,kind=ref.get('kind'),sha256=h,state=state,
                         controlling=ref.get('controlling'),locator=ref.get('locator')))
    if bound and set(bound)!=keys:
        blockers.append('unresolved inventory')
    if not docs or not controls:
        blockers.append('verify controls')
    if set(docs)-refs:
        blockers.append('unclassified files')
    if any(v!='matched' for v in docs.values()):
        blockers.append('damaged cache')
    removed=(set(manifest.get('removed',[]))|set(manifest.get('previousHashes',[])))-set(docs)
    # Disappearance is not evidence of withdrawal. Require explicit disposition.
    if removed and issuer.get('reviewedRemoved')!=sorted(removed):
        blockers.append('verify removed files')
    canonical=[event,key,issuer.get('listingHash'),sorted(rows,key=lambda r:r['id']),sorted(docs)]
    if ogs or civic or 'opening' in manifest:
        canonical.append(issuer.get('deadlineEvidence'))
    revision=sha256(json.dumps(canonical,sort_keys=True).encode()).hexdigest()
    stale=[o['id'] for o in issuer.get('outputs',[]) if o.get('event')==event and
           (blockers or o.get('revision')!=revision)]
    return dict(event=event,key=key,revision=revision,reviewRequired=True,
                controls=sorted(controls),rows=rows,removed=sorted(removed),unclassified=sorted(set(docs)-refs),
                blockers=sorted(set(blockers)),stale=stale)


if __name__=='__main__':
    result=matrix(Path(sys.argv[1]),parse_metadata(sys.stdin.buffer.read(12000001)))
    print(json.dumps(result,indent=2))
    if result['blockers'] or result['stale']:
        sys.exit(1)
