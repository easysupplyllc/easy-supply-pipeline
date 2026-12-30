"""Private evidence check. python scripts/clauses.py EVENT_FOLDER < clauses.json

Separate reviewed clause rows per line, scope and entity. No answer is an
approval. Citations must match original PDF pages, workbook cells or
Word table cells. Scan-only pages require separate review. See test_clauses.py.
"""
import json
import math
import sys
import stat
import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from collections import Counter
from contextlib import contextmanager
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from weakref import ref

import fitz
import revisions
import scan_evidence

scopes=('bidder','partner','sku','manufacturer','samples','domestic','approvals','special','deadline','route')
parties=scopes[:4]


def text(value):
    return isinstance(value,str) and bool(value.strip())


def normalized(value):
    return ' '.join(value.split())


def current_scan(scan,number,pair,excerpt,renders,doc,read):
    """Cheap rejection only. Every surviving locator still needs full replay."""
    if not isinstance(scan,dict) or not isinstance(excerpt,str):
        return False
    # Every supplied confirmation must survive. This only rejects
    # revoked evidence. Full locator replay still detects missing flags.
    def revoked(locator):
        return any(k.endswith('Confirmed') and v is not True for k,v in locator.items())
    if revoked(scan):
        return False
    quotes=excerpt.split('\f')
    parts=scan.get('pages') if pair else [scan]
    if (not isinstance(parts,list) or len(parts)!=(2 if pair else 1) or
            len(quotes)!=len(parts) or len(normalized(excerpt))>1000):
        return False
    if pair and (scan.get('dimensions')!=list(scan_evidence.original_size(doc,number,read)) or
                 any(scan.get(k) is not True for k in ('sequenceConfirmed','continuationConfirmed','qualifiersConfirmed'))):
        return False
    for page,(part,quote) in enumerate(zip(parts,quotes),number):
        words=normalized(quote)
        if (not isinstance(part,dict) or revoked(part) or part.get('renderHash')!=renders[page] or
                not 16<=len(words)<=1000 or part.get('excerptHash')!=sha256(words.encode()).hexdigest() or
                part.get('visualConfirmed') is not True or part.get('transcriptionConfirmed') is not True or
                pair and (type(part.get('page')) is not int or part['page']!=page)):
            return False
    return True


def response_cutoff(request,issuer,manifest,now):
    """Only an explicit reviewed response deadline, separate from openings or sample dates.
    Each route/deadline row must use the same verified facts. No inferred timezone.
    """
    facts=request.get('response')
    if (not isinstance(facts,dict) or facts.get('verified') is not True or
            facts.get('revision')!=request['revision'] or facts.get('event')!=request['event'] or
            facts.get('kind')!='response deadline' or facts.get('method') not in ('portal','email','physical') or
            facts.get('rule') not in ('before','by') or not text(facts.get('destinationEvidence')) or
            not text(facts.get('timezoneEvidence')) or not text(facts.get('deadlineEvidence')) or
            ('deadlineEvidence' in issuer and facts['deadlineEvidence']!=issuer['deadlineEvidence'])):
        raise ValueError()
    zone=facts['zone']
    if not re.fullmatch(r'(?:America|Pacific)/[A-Za-z_]+(?:/[A-Za-z_]+)?|UTC',zone):
        raise ValueError()
    tz=ZoneInfo(zone)
    stamp=facts['local']
    local=datetime.fromisoformat(stamp)
    if local.tzinfo or local.isoformat(timespec='seconds')!=stamp:
        raise ValueError()
    possibilities=set()
    for fold in (0,1):
        instant=local.replace(tzinfo=tz,fold=fold).astimezone(timezone.utc)
        if instant.astimezone(tz).replace(tzinfo=None)==local:
            possibilities.add(instant)
    # Zero matches is a spring gap. Two matches is an unresolved fall fold.
    due,=possibilities
    if (due.strftime('%Y-%m-%dT%H:%M:%SZ')!=facts['utc'] or now>=due or
            ('civicClose' in manifest and datetime.strptime(manifest['civicClose'],'%m/%d/%Y %I:%M %p')!=local)):
        raise ValueError()
    dates=manifest.get('suggestedInventory',{}).get('issuerDates')
    if dates and datetime.strptime(dates['submissionLocal'],'%Y-%m-%d %I:%M %p')!=local:
        raise ValueError()
    return facts['utc']


def file_identity(path):
    info=path.lstat()
    if not stat.S_ISREG(info.st_mode):
        raise ValueError('review regular evidence only')
    return (info.st_dev,info.st_ino,info.st_size,info.st_ctime_ns,info.st_mtime_ns)


def check(folder,request,now=None):
    # Direct callers need the same closed failure as the private CLI.
    try:
        return check_inventory(folder,request,now)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,RecursionError):
        return dict(reviewRequired=True,blockers=['invalid private inputs'],rows=[])


def check_inventory(folder,request,now):
    # Review one snapshot. A caller can withdraw a nested confirmation
    # during OCR or the final issuer check. Python equality alone treats
    # True and 1 as identical, though only a boolean confirms evidence.
    original=request
    request=deepcopy(original)
    def digest(value):
        return sha256(json.dumps(value,sort_keys=True,allow_nan=False).encode()).hexdigest()
    pin=digest(request)
    files={folder/name:file_identity(folder/name) for name in ('issuer.json','manifest.json','attempt.json')}
    issuer=revisions.observed(revisions.read_metadata(folder/'issuer.json'))
    # Capture every reviewed path before the first matrix reads it.
    # Even a fully re-downloaded continuation relies on its prior
    # receipt. A later identical replacement is a different snapshot.
    manifest=revisions.observed(revisions.read_metadata(folder/'manifest.json'))
    paths=set()
    for document in manifest['documents']:
        name=document['file']
        if not re.fullmatch(r'[0-9a-f]{64}\.(pdf|docx|xlsx|txt)',name):
            raise ValueError()
        paths.add(folder/name)
    receipt=manifest.get('resumedFrom')
    if revisions.valid_hash(receipt):
        paths.add(folder/(receipt+'.receipt.json'))
    for path in paths:
        # Preserve specific matrix blockers for pre-existing gaps.
        try:
            files[path]=file_identity(path)
        except (FileNotFoundError,ValueError):
            files[path]=None
    def unchanged_files():
        try:
            return all(file_identity(path)==before for path,before in files.items())
        except (OSError,ValueError):
            return False
    # A withdrawal at an Office or OCR boundary ends this replay.
    # Do not spend another scan or let a later restoration mask it.
    revoked=None
    initial=[]
    def stop(reason):
        return dict(reviewRequired=True,blockers=sorted(set(initial+[reason])),rows=[])

    def withdrawal():
        # Recheck after close and cleanup even if the inventory was
        # already withdrawn. A changed original takes precedence.
        if not unchanged_files():
            return stop('issuer changed during review')
        if revoked is not None:
            return revoked
        try:
            if digest(original)==pin:
                return None
        except (TypeError,ValueError,RuntimeError,RecursionError,OverflowError):
            pass
        return stop('clause inventory changed during review')

    try:
        current=revisions.observed(revisions.matrix(folder,issuer))
    except Exception:
        # A failed initial check is not a usable baseline. Prefer a
        # witnessed withdrawal over an undifferentiated parser failure.
        return withdrawal() or stop('verify issuer inventory')
    result={k:current[k] for k in ('event','key','revision')}
    issues=list(current['blockers'])
    if current['stale']:
        issues.append('stale outputs')
    if any(request.get(k)!=v for k,v in result.items()):
        issues.append('stale clause inventory')
    rows=[]
    result.update(reviewRequired=True,blockers=issues,rows=rows)
    if issues:
        return result
    if stopped:=withdrawal():
        return stopped
    route=request.get('path')
    entities=request.get('entities',{})
    if (route not in ('direct','partner') or not text(request.get('line')) or
            not isinstance(entities,dict) or set(entities)!=set(parties) or any(not text(entities[k]) for k in ('bidder','sku','manufacturer')) or
            (route=='partner' and (not text(entities['partner']) or entities['partner']==entities['bidder'])) or
            (route=='direct' and entities['partner'] is not None)):
        issues.append('verify identities')
        return result
    clauses=request.get('clauses',[])
    if (not isinstance(clauses,list) or len(clauses)>500 or
            any(not isinstance(c,dict) or not isinstance(c.get('id'),str) or
                not isinstance(c.get('source'),str) or isinstance(c.get('page'),(list,dict))
                for c in clauses)):
        issues.append('verify clause inventory')
        return result
    def current_review(c):
        return (c.get('revision')==current['revision'] and c.get('line')==request['line'] and
                c.get('path')==route and c.get('entities')==entities and c.get('reviewed') is True)

    counts=Counter(c.get('id') for c in clauses)
    controls={r['id']:r['sha256'] for r in current['rows'] if r['controlling']}
    pages={}
    scans={}
    sizes={}
    # Bound expensive OCR to explicitly cited pages with images.
    wanted_scans={(c.get('source'),c.get('page')) for c in clauses if 'scan' in c}
    wanted_scans.update((c.get('source'),c['nextPage']) for c in clauses
                        if 'scan' in c and type(c.get('nextPage')) is int)
    if len(wanted_scans)>12:
        issues.append('review scan volume')
        return result
    office={}
    try:
        result['responseUTC']=response_cutoff(request,issuer,manifest,now or datetime.now(timezone.utc))
    except (TypeError,ValueError,KeyError,OverflowError,AttributeError):
        issues.append('verify response route and deadline')
    filenames={d['sha256']:d['file'] for d in manifest['documents']}
    reviewed=request.get('reviewedSources')
    if (request.get('inventoryChecked') is not True or not isinstance(reviewed,dict)
            or set(reviewed)!=set(controls)):
        issues.append('verify clause inventory')
    # Complete layout and margin checks across scanned originals before
    # spending any OCR. Queue only page numbers, bounds and render hashes.
    # Snapshot incomplete review flags before opening the first original.
    # A later withdrawal must not hide an independent missing review.
    accepted={}
    for source,h in controls.items():
        review=reviewed.get(source) if isinstance(reviewed,dict) else None
        if (not isinstance(review,dict) or review.get('sha256')!=h or
                review.get('visual') is not True or review.get('fullText') is not True):
            issues.append('verify controlling document')
        else:
            accepted[source]=review
    initial=issues.copy()
    scan_sources={source for source,_ in wanted_scans}
    pending={}
    # Keep only weak references to citation wrappers. A later native
    # lookup can reassign an earlier page, including on a failed read.
    # Check live wrappers until this document starts disposal. Never
    # keep a raster or a native page alive for the sake of the check.
    cited={}
    def checkpoint():
        nonlocal revoked
        revoked=withdrawal()
        if revoked:
            raise ValueError('review changed')
        if cited:
            for key,(reference,doc,n) in list(cited.items()):
                previous=reference()
                if previous is None:
                    del cited[key]
                    continue
                try:
                    scan_evidence.check_original(doc,previous,n)
                except scan_evidence.OriginalPageError:
                    require_original(False)

    def native_read(call,*args,**kwargs):
        # An independent review can disappear during a successful
        # metadata read and be restored by the next native callback.
        # Sample before another reader (or document exit) can run.
        try:
            return call(*args,**kwargs)
        finally:
            checkpoint()

    def page_count(doc):
        if (not native_read(getattr,doc,'is_pdf') or native_read(getattr,doc,'needs_pass')
                or native_read(getattr,doc,'is_repaired')):
            raise ValueError('review PDF')
        return native_read(len,doc)

    def release_scans():
        nonlocal revoked
        # A failed cleanup leaves the next document's resource budget
        # unknown. Don't expose native exceptions or continue to OCR.
        try:
            fitz.TOOLS.store_shrink(100)
        except Exception:
            revoked=withdrawal() or stop('verify PDF evidence')
        else:
            # A successful native exit can still race replacement of
            # another file. Recheck before touching Office or more scans.
            revoked=withdrawal()

    def require_original(ok):
        nonlocal revoked
        if not ok:
            # A previously accepted original changed during this replay.
            # Earlier rows from independent files must not survive it.
            revoked=withdrawal() or stop('issuer changed during review')
            raise ValueError('original changed')

    @contextmanager
    def open_pdf(data,*,deferred=False):
        # Python skips __exit__ when entry raises. Retain the opened
        # handle and verify disposal independently of the context result.
        nonlocal revoked
        doc=fitz.open(stream=data,filetype='pdf')
        entered=False
        try:
            checkpoint()
            with doc as source:
                entered=True
                try:
                    yield source
                finally:
                    try:
                        if cited:
                            checkpoint()
                    finally:
                        cited.clear()
        finally:
            if entered:
                # A successful exit (including suppression of a page
                # failure) need not have released the native document.
                # Check both sides of inspection before a fallback close
                # or store cleanup can restore withdrawn evidence.
                revoked=withdrawal()
                try:
                    closed=doc.is_closed
                    revoked=withdrawal()
                    if closed is False:
                        doc.close()
                    if closed is not True:
                        raise ValueError('unconfirmed PDF disposal')
                except Exception:
                    revoked=withdrawal() or stop('verify PDF evidence')
                    raise
                checkpoint()
            else:
                # Manual close can restore a withdrawal, or itself
                # withdraw evidence before store cleanup restores it.
                revoked=withdrawal()
                try:
                    # Some entry failures already dispose of the source.
                    # A second close would turn a local failure into a
                    # store failure. Only an explicit True proves disposal.
                    try:
                        closed=getattr(doc,'is_closed',False) is True
                    except Exception:
                        closed=False
                    revoked=withdrawal()
                    if not closed:
                        doc.close()
                        # A native close may return without releasing the
                        # handle. Sample the review before checking disposal
                        # so that inspection cannot restore a withdrawal.
                        revoked=withdrawal()
                        if getattr(doc,'is_closed',False) is not True:
                            raise ValueError('unconfirmed PDF disposal')
                except Exception:
                    revoked=withdrawal() or stop('issuer changed during review' if deferred else 'verify PDF evidence')
                    raise
                checkpoint()

    @contextmanager
    def initial_pdf(data):
        # Separate a local page error from a failed native close. A
        # withdrawal witnessed before exit must survive a restoration
        # there. Check again before cleanup or another file can run.
        nonlocal revoked
        entered=False
        page_error=None
        try:
            with open_pdf(data) as doc:
                entered=True
                try:
                    checkpoint()
                    yield doc
                    checkpoint()
                except Exception as error:
                    page_error=error
                    revoked=withdrawal()
                    if isinstance(error,scan_evidence.OriginalPageError):
                        revoked=revoked or stop('issuer changed during review')
                    raise
            # A truthy document exit can suppress a failed temporary
            # model close. Keep that fatal signal distinct from a
            # source-local page error, even after normal outer cleanup.
            if page_error is not None:
                raise page_error
        except Exception as error:
            if entered and error is not page_error:
                revoked=withdrawal() or stop('verify PDF evidence')
            raise
        checkpoint()

    def page_reader(doc,page,n):
        # Recheck the wrapper even if a native read or temporary
        # model close fails. An outer cleanup can restore the parent
        # before the document exits, so latch a loss at first sight.
        def owned():
            try:
                scan_evidence.check_original(doc,page,n)
            except scan_evidence.OriginalPageError:
                require_original(False)

        def read(call,*args,**kwargs):
            owned()
            try:
                return native_read(call,*args,**kwargs)
            finally:
                owned()
        owned()
        cited[id(page)]=(ref(page),doc,n)
        return read

    def verify_page(doc,page,n,bounds,read):
        # An OCR reader can lose the original while unwinding an
        # iterator. Check ownership before touching page geometry.
        try:
            def owned():
                return (native_read(getattr,page,'parent') is doc and
                        native_read(getattr,page,'number')==n-1)
            # Equality and its truth conversion can each invoke a
            # reader. Sample between them before reusing the wrapper.
            if not owned():
                require_original(False)
            measured=read(scan_evidence.scan_size,page,read)
            same=native_read(lambda:measured==bounds)
            valid=native_read(bool,same) and owned()
        except Exception:
            valid=False
        require_original(valid)

    def stored_renders(values,pairs,singles):
        # A later native dimension read can reuse the preflight map
        # before a deferred page is queued. Pin only plain identifiers
        # for the requested pages, before filtering any citations.
        require_original(type(values) is dict and len(values)<=12)
        require_original(all(type(n) is int and type(token) is str and
                             re.fullmatch(r'[0-9a-f]{64}',token) for n,token in values.items()))
        requested=set(singles)|pairs|{n+1 for n in pairs}
        require_original(requested.issubset(values))
        return {n:values[n] for n in requested}

    def stored_geometry(size):
        # Never retain a mutable size or a comparison hook across pages.
        require_original(type(size) is tuple and bool(size) and all(
            (type(v) is int or type(v) is float and math.isfinite(v)) and v>0 for v in size))
        return size

    def scan_snapshot(value,budget,depth=0):
        # OCR can reuse line and panel buffers on the next page. Detach
        # only the plain transcript and geometry, never native objects or
        # arbitrary copy hooks. The deepest word index is five levels in.
        # Depth alone does not bound the expansion of reused lists.
        # The reader caps the whole TSV at 2 MB. Even a minimum-size
        # word occupies more bytes than the nodes in its parsed record.
        budget[0]-=1
        require_original(budget[0]>=0)
        kind=type(value)
        if kind is float:
            require_original(math.isfinite(value))
            return value
        if kind is str or kind is int or kind is bool or value is None:
            return value
        require_original(depth<8 and (kind is dict or kind is list or kind is tuple))
        require_original(len(value)<=budget[0])
        if kind is dict:
            require_original(all(type(k) is str for k in value))
            return {k:scan_snapshot(v,budget,depth+1) for k,v in value.items()}
        return kind(scan_snapshot(v,budget,depth+1) for v in value)

    def read_scans(doc,source,needed,*,deferred=False):
        for n in sorted(needed):
            checkpoint()
            try:
                page=native_read(doc.__getitem__,n-1)
            except Exception:
                if deferred:
                    require_original(False)
                raise
            read=page_reader(doc,page,n)
            if deferred:
                bounds,render=needed[n]
                verify_page(doc,page,n,bounds,read)
            checkpoint()
            # Catch a withdrawal even when OCR raises and a later exit
            # restores the original flag. Keep clean OCR errors local.
            try:
                reading=read(scan_evidence.reviewed_page,page,read)
                if type(reading) is tuple:
                    reading=scan_snapshot(reading,[2000000])
            except scan_evidence.ModelCloseError:
                # No more native work on this store, even geometry.
                raise
            except Exception:
                checkpoint()
                if deferred:
                    verify_page(doc,page,n,bounds,read)
                raise
            checkpoint()
            try:
                if deferred:
                    verify_page(doc,page,n,bounds,read)
                    size=bounds
                    # A deferred result can invalidate an earlier
                    # citation during lookup. Check before comparison
                    # or a warning read can restore the wrapper.
                    require_original(read(bool,reading))
                    observed=read(lambda:reading[0])
                    require_original(type(observed) is str and type(render) is str and observed==render)
                else:
                    size=stored_geometry(read(scan_evidence.scan_size,page,read))
            except Exception:
                if deferred:
                    require_original(False)
                raise
            # reviewed_page returns a plain tuple. Do not retain an
            # alternate accessor that can swap the result at citation
            # time, after the original is closed and no longer guarded.
            require_original(type(reading) is tuple and len(reading) in (2,3))
            sizes[source,n]=size
            scans[source,n]=reading

    for source,review in accepted.items():
        h=controls[source]
        path=folder/filenames[h]
        # The matrix has already accepted these exact bytes. A failed
        # reread invalidates every row, even if the path still exists.
        try:
            if path.is_symlink() or not path.is_file() or path.stat().st_size>12000000:
                return stop('issuer changed during review')
            data=revisions.observed(revisions.read_regular(path))
        except Exception:
            return stop('issuer changed during review')
        if sha256(data).hexdigest()!=h:
            return stop('issuer changed during review')
        if stopped:=withdrawal():
            return stopped
        try:
            if path.suffix!='.pdf':
                from office_evidence import citations, OfficeCloseError
                wanted=[c for c in clauses if c.get('source')==source]
                try:
                    office[source]=citations(data,path.suffix,review,wanted,checkpoint)
                except OfficeCloseError:
                    return withdrawal() or stop('verify Office evidence')
                if stopped:=withdrawal():
                    return stopped
                continue
            native_read(fitz.TOOLS.mupdf_warnings)
            with initial_pdf(data) as doc:
                count=page_count(doc)
                if not 0<count<=1000 or review.get('pages')!=count or type(review.get('pages')) is not int:
                    raise ValueError()
                native={c.get('page') for c in clauses if c.get('source')==source and 'scan' not in c}
                pairs=set()
                for c in clauses:
                    if c.get('source')==source and 'scan' in c and 'nextPage' in c:
                        n=c.get('page')
                        if type(n) is not int or type(c['nextPage']) is not int or c['nextPage']!=n+1:
                            raise ValueError('review page sequence')
                        pairs.add(n)
                singles=[c.get('page') for c in clauses if c.get('source')==source and 'scan' in c and 'nextPage' not in c]
                renders=scan_evidence.preflight_continuations(doc,sorted(pairs),singles,checkpoint)
                if pairs or singles:
                    checkpoint()
                    renders=stored_renders(renders,pairs,singles)
                # Skip OCR for superseded citations. Check the entire pair
                # first, retaining pages needed by another current proof.
                # This is only a rejection filter: replay all text, geometry
                # and independent confirmations below for matching renders.
                needed=set()
                for c in clauses:
                    if c.get('source')!=source or c.get('sha256')!=h or not isinstance(c.get('scan'),dict):
                        continue
                    n=c.get('page')
                    pair='nextPage' in c
                    if current_review(c) and current_scan(c['scan'],n,pair,c.get('excerpt'),renders,doc,native_read):
                        needed.add(n)
                        if pair:
                            needed.add(n+1)
                for n in native:
                    if type(n) is int and 1<=n<=count:
                        checkpoint()
                        page=native_read(doc.__getitem__,n-1)
                        read=page_reader(doc,page,n)
                        pages[source,n]=normalized(read(page.get_text,sort=True))
                        checkpoint()
                if needed and len(scan_sources)==1:
                    read_scans(doc,source,needed)
                if native_read(fitz.TOOLS.mupdf_warnings).strip():
                    raise ValueError()
                if needed and len(scan_sources)>1:
                    pending[source]={}
                    for n in sorted(needed):
                        size=stored_geometry(scan_evidence.original_size(doc,n,native_read))
                        pending[source][n]=(size,renders[n])
                    checkpoint()
        except scan_evidence.ModelCloseError:
            # The temporary model shares the native store with every
            # other document. Stop before spending another OCR pass.
            revoked=withdrawal() or stop('verify PDF evidence')
        except Exception:
            revoked=withdrawal()
            pending.pop(source,None)
            issues.append('verify PDF evidence' if path.suffix=='.pdf' else 'verify Office evidence')
            scans={k:v for k,v in scans.items() if k[0]!=source}
            sizes={k:v for k,v in sizes.items() if k[0]!=source}
            pages={k:v for k,v in pages.items() if k[0]!=source}
        finally:
            # MuPDF retains decoded images beyond document close. Release
            # unused resources after each scanned source, including exits
            # on revoked evidence. Keep every original and proof intact.
            if path.suffix=='.pdf' and any(src==source for src,_ in wanted_scans):
                release_scans()
        if revoked:
            return revoked
    for source,proofs in pending.items():
        # A previously reviewed file must reopen intact. An exception
        # before that point invalidates the entire snapshot, including
        # completed workbook evidence. Keep OCR failures source-local.
        reopened=closed=read_ok=False
        try:
            checkpoint()
            h=controls[source]
            data=revisions.observed(revisions.read_regular(folder/filenames[h]))
            require_original(sha256(data).hexdigest()==h)
            checkpoint()
            native_read(fitz.TOOLS.mupdf_warnings)
            with open_pdf(data,deferred=True) as doc:
                checkpoint()
                count=page_count(doc)
                require_original(count==reviewed[source]['pages'] and all(1<=n<=count for n in proofs))
                require_original(not native_read(fitz.TOOLS.mupdf_warnings).strip())
                reopened=True
                # Isolate an OCR error only after the accepted original
                # exits cleanly. A second failure in __exit__ is fatal.
                try:
                    read_scans(doc,source,proofs,deferred=True)
                    read_ok=True
                except scan_evidence.ModelCloseError:
                    # Skip even the next native warning read. The outer
                    # close and store cleanup still check for withdrawal.
                    revoked=withdrawal() or stop('verify PDF evidence')
                    raise
                except Exception:
                    if revoked:
                        raise
                require_original(not native_read(fitz.TOOLS.mupdf_warnings).strip())
            checkpoint()
            closed=True
        except Exception:
            # Defer the close error until cleanup has checked every
            # original. A return inside except would mask a withdrawal
            # in finally. Earlier revocations remain sticky.
            revoked=withdrawal()
            if not revoked and not reopened:
                revoked=stop('issuer changed during review')
        finally:
            release_scans()
        if revoked:
            return revoked
        if not closed:
            return stop('verify PDF evidence')
        if not read_ok:
            issues.append('verify PDF evidence')
            scans={k:v for k,v in scans.items() if k[0]!=source}
            sizes={k:v for k,v in sizes.items() if k[0]!=source}
            pages={k:v for k,v in pages.items() if k[0]!=source}
    seen=set()
    for c in clauses:
        ident,scope,source,n,excerpt=(c.get(k) for k in ('id','scope','source','page','excerpt'))
        state='review'
        reading=''
        if source in controls:
            ext=Path(filenames[controls[source]]).suffix
            grid={'gridConfirmed','columnSpan','gridColumns'}
            word={'table','row','column'}
            locator=({'page','sheet','cell'}|word|grid|{'rowSpan'}).intersection(c)
            if 'nextPage' in c:
                if (ext=='.pdf' and locator=={'page'} and type(n) is int and
                        type(c['nextPage']) is int and c['nextPage']==n+1 and 'scan' in c and
                        (source,n) in scans and (source,n+1) in scans):
                    pair=[(scans[source,i],sizes[source,i]) for i in (n,n+1)]
                    if scan_evidence.confirmed_continuation(pair,n,excerpt,c['scan'],reviewed[source]['pages']):
                        reading=normalized(excerpt)
            elif ext=='.pdf' and locator=={'page'} and type(n) is int:
                if 'scan' in c:
                    result_page=scans.get((source,n))
                    if result_page and text(excerpt) and '\f' not in excerpt and scan_evidence.confirmed(result_page,excerpt,c['scan']):
                        reading=normalized(excerpt)
                else:
                    reading=pages.get((source,n),'')
            elif 'scan' not in c and ((ext=='.xlsx' and locator=={'sheet','cell'}) or
                  (ext=='.docx' and locator in (word,word|grid,word|grid|{'rowSpan'}))):
                reading=normalized(office.get(source,{}).get(ident,''))

        if not text(ident) or counts[ident]!=1 or scope not in scopes:
            reason='ambiguous clause'
        elif (source not in controls or c.get('sha256')!=controls[source] or
              not text(excerpt) or not 16<=len(normalized(excerpt))<=1000):
            reason='verify source citation'
        elif not current_review(c):
            reason='renew clause review'
        elif normalized(excerpt) not in reading:
            reason='verify source citation'
        elif (scope in parties and (c.get('subject')!=entities[scope] or
              (entities[scope] is None and c.get('status')!='not applicable'))):
            reason='verify required party'
        elif scope in ('deadline','route','bidder','sku') and c.get('status')!='supported':
            reason='resolve mandatory scope'
        elif scope in ('route','deadline') and (not result.get('responseUTC') or digest(c.get('response'))!=digest(request['response'])):
            reason='reconcile response terms'
        elif scope=='approvals' and c.get('status')!='not applicable':
            reason='human approval required'
        elif c.get('status') not in ('supported','not applicable') or not text(c.get('basis')):
            reason='resolve clause'
        else:
            state=c['status']
            seen.add(scope)
            reason=None
        if reason:
            issues.append(reason)
        rows.append(dict(id=ident,scope=scope,source=source,page=n,status=state,blocker=reason))
        if 'nextPage' in c and not reason:
            rows[-1]['nextPage']=n+1
    # Do not keep a completed status if a new retrieval landed during review.
    try:
        stable=(digest(revisions.observed(revisions.read_metadata(folder/'issuer.json')))==digest(issuer) and
                revisions.observed(revisions.matrix(folder,issuer))==current and
                unchanged_files())
    except Exception:
        # An unsuccessful terminal matrix cannot confirm any earlier rows.
        stable=False
    if not stable:
        return stop('issuer changed during review')
    result['missing']=[s for s in scopes if s not in seen]
    if result['missing']:
        issues.append('incomplete scopes')
    result['blockers']=sorted(set(issues))
    if stopped:=withdrawal():
        return stopped
    result['digest']=pin
    return result


if __name__=='__main__':
    try:
        output=check(Path(sys.argv[1]),json.load(sys.stdin))
    except Exception:
        output=dict(reviewRequired=True,blockers=['invalid private inputs'],rows=[])
    print(json.dumps(output))
    sys.exit(bool(output['blockers']))
