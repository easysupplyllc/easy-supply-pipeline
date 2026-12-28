"""Offline verification of a private workbook handoff. No release authority.

The trusted application supplies its own event, recipient and current_pin()
from an independent authenticated channel. Never derive those arguments from
the bundle, its sender, or the evidence store. current_pin takes no arguments
and returns the single currently authorized manifest digest or None on
withdrawal. No implicit trust store, issuance, signing, account access or CLI.
Without that channel the handoff stays blocked. A match authenticates the
pinned content for review only. It does not establish the truth of a proof.
"""
from datetime import datetime, timezone
from hashlib import sha256
import json
import stat

import capabilities
from clauses import file_identity
from draft_cells import compare_staged, require
from revisions import matrix, reviewing, valid_hash


def digest(value):
    return sha256(json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()


def unique(pairs):
    result=dict(pairs)
    require(len(result)==len(pairs))
    return result


class _CheckedPin:
    """Carry live review checks down to file reads without calling providers again."""
    def __init__(self,read,parent,check):
        self.read=read
        self.checks=(parent.checks if type(parent) is _CheckedPin else ())+(check,)

    def __call__(self):
        return self.read()


class ReviewSnapshots:
    """Keep each provider response scoped to one offline comparison.

    Only detached JSON enters downstream checks. Keep the original for
    a final comparison after issuer replay, including earlier responses
    that may have been withdrawn independently of a later matching one.
    """
    def __init__(self):
        self._reads=[]

    def capture(self,value):
        require(type(value) is dict)
        saved=json.dumps(value,sort_keys=True,allow_nan=False)
        snapshot=json.loads(saved,object_pairs_hook=unique)
        # A later provider can withdraw a previous answer, then a
        # subsequent callback could restore it. Stop at the first
        # boundary with an observed change, before another read.
        if self._reads:
            self.verify()
        self._reads.append((value,saved))
        return snapshot

    def pin(self,provider):
        # The manifest pin is a string, not a JSON review. Check all
        # earlier approvals on either side of this independent call.
        def read():
            if self._reads:
                self.verify()
            value=provider()
            if self._reads:
                self.verify()
            return value
        return _CheckedPin(read,provider,self.verify)

    def provider(self,read):
        # Include upstream approvals in this layer's own comparison.
        # A downstream wrapper may otherwise see only a detached copy
        # after the next callback has already restored the original.
        return lambda:self.capture(read())

    def verify(self):
        require(self._reads and all(json.dumps(value,sort_keys=True,allow_nan=False)==saved
                                    for value,saved in self._reads))


def verify(folder,store,request,receipt,staged,manifest,*,event,recipient,current_pin,now=None):
    result=dict(reviewRequired=True,release=False,matched=False,blockers=[])
    try:
        require(type(manifest) is bytes and 0<len(manifest)<=4096)
        pin=sha256(manifest).hexdigest()
        require(valid_hash(event) and valid_hash(recipient) and event!=recipient and callable(current_pin))
        def authorize():
            trusted=current_pin()
            require(type(trusted) is str and trusted==pin)
            t=now if now is not None else datetime.now(timezone.utc)
            require(start<=t<end)
        m=json.loads(manifest.decode('utf8'),object_pairs_hook=unique)
        start,end=map(capabilities.instant,(m['from'],m['until']))
        authorize()
        # Each layer captured its own original responses during authorization.
        # Recheck them before a later read can restore an earlier withdrawal.
        checks=current_pin.checks if type(current_pin) is _CheckedPin else ()
        def observe(result):
            for check in checks:
                check()
            return result
        def read(path):
            with reviewing(checks):
                return observe(capabilities.read(path))
        def directory(path):
            return stat.S_ISDIR(observe(path.lstat()).st_mode)
        def identity(path):
            return observe(file_identity(path))
        observe(None)
        require(type(staged) is bytes and 0<len(staged)<=12000000)
        batch=type(request) is list
        inputs=request if batch else [request]
        require(not batch or 2<=len(inputs)<=12)
        require(all(set(item)=={'capabilities','mapping'} for item in inputs))
        rows=[item['capabilities']['clauses'] for item in inputs]
        q=rows[0]
        # One independently pinned scope for the entire ordered selection.
        # A single-line grant or a set of previously pinned drafts cannot
        # authorize a different selection, even for the same recipient.
        if batch:
            scope=dict(purpose='private workbook review v2',lines=[row['line'] for row in rows])
        else:
            scope=dict(purpose='private workbook review v1',line=q['line'])
        require(q['event']==event and end<=capabilities.instant(q['response']['utc']))
        # Include every reviewed binding, grant lineage via evidenceDigest,
        # field coordinate, and the bytes themselves. No external identifiers
        # or sensitive file contents are passed to the pin provider.
        require(m==dict(scope,event=event,recipient=recipient,
                        revision=q['revision'],path=q['path'],
                        requestHash=digest(request),receiptHash=digest(receipt),
                        workbookHash=sha256(staged).hexdigest(),until=m['until'],**{'from':m['from']}))
        # The independent pin check can take time. A dispute against
        # an earlier support record may arrive after the final rebuild
        # without changing the workbook, manifest or selected bindings.
        # Require the same private register throughout this check.
        def register_digest():
            return sha256(read(store/'records.json')).digest()
        # A fresh attempt, withdrawal or document substitution also
        # invalidates the review, even if private support never changed.
        def issuer_metadata():
            require(directory(folder))
            files=tuple(read(folder/name)
                        for name in ('issuer.json','manifest.json','attempt.json'))
            issuer,inventory,attempt=(json.loads(raw,object_pairs_hook=unique) for raw in files)
            require(digest(attempt)==digest(inventory))
            if 'resumedFrom' in inventory:
                # Bind the exact archived bytes across authorization. The
                # canonical receipt digest alone ignores formatting changes.
                ref=inventory['resumedFrom']
                require(valid_hash(ref) and issuer['verifiedContinuation']['receipt']==ref)
                archive=folder/(ref+'.receipt.json')
                pinned.setdefault(archive,identity(archive))
                files+=(read(archive),)
            return files
        # Pin the authenticated selection before any supplier or issuer
        # read. Replacing an earlier file with identical bytes during
        # the first replay must not establish a new baseline.
        require(all(directory(p) for p in (folder,store)))
        files={store/'records.json',folder/'issuer.json',folder/'manifest.json',folder/'attempt.json'}
        pinned={path:identity(path) for path in files}
        selected=set()
        for item in inputs:
            for binding in item['capabilities']['bindings']:
                selected.add(binding['sha256'])
                if 'adjudication' in binding:
                    selected.add(binding['adjudication']['hash'])
        require(selected and all(valid_hash(h) for h in selected))
        require(directory(store/'evidence'))
        for h in sorted(selected):
            path=store/'evidence'/h
            pinned[path]=identity(path)
        metadata=issuer_metadata()
        inventory=json.loads(metadata[1],object_pairs_hook=unique)
        for doc in inventory['documents']:
            h=doc['sha256']
            require(valid_hash(h) and doc['file'] in {h+ext for ext in ('.pdf','.docx','.xlsx','.txt')})
            path=folder/doc['file']
            pinned[path]=identity(path)
        register=register_digest()
        with reviewing(checks):
            checked=observe(compare_staged(folder,store,request,receipt,staged,now))
        require(checked['matched'] is True and checked['release'] is False and not checked['blockers'])
        require(m['requestHash']==digest(request) and m['receiptHash']==digest(receipt))
        require(all(identity(path)==stamp for path,stamp in pinned.items()))
        observe(authorize())
        # A withdrawn and restored grant can still have the same bytes.
        # Stop before replaying the source packet when it already changed.
        require(all(identity(path)==stamp for path,stamp in pinned.items()))
        require(m['requestHash']==digest(request) and m['receiptHash']==digest(receipt))
        require(all(directory(p) for p in (store,store/'evidence')))
        require(register_digest()==register)
        for h in sorted(selected):
            require(sha256(read(store/'evidence'/h)).hexdigest()==h)
        require(issuer_metadata()==metadata)
        with reviewing(checks):
            current=observe(matrix(folder,json.loads(metadata[0],object_pairs_hook=unique)))
        require(not current['blockers'] and not current['stale'] and
                current['event']==event and current['revision']==m['revision'])
        require(issuer_metadata()==metadata and register_digest()==register)
        # The final issuer pass reads files sequentially. A file read
        # earlier can be withdrawn while another is being checked.
        require(all(directory(p) for p in (folder,store,store/'evidence')))
        require(all(identity(path)==stamp for path,stamp in pinned.items()))
        require(m['requestHash']==digest(request) and m['receiptHash']==digest(receipt))
        require(start<=(now if now is not None else datetime.now(timezone.utc))<end)
        result.update(matched=True,filled=checked['filled'])
    except Exception:
        result['blockers'].append('renew independent private handoff')
    return result


def compare_approved(folder,store,request,receipt,staged,manifest,*,event,recipient,current_pin,current_facts,now=None):
    """Compare an independently approved selection with a private review draft.

    The trusted application supplies current_facts() separately from the
    bundle and current_pin(). Return None on withdrawal. The approved JSON
    record covers event, revision, recipient, path, bidder, partner, full
    response terms, sourceHash, workbookHash and ordered lines. Each line
    includes line, sku, manufacturer and the applicable descriptionHash,
    quantity, unit, eachPerCase and destinationHash. Never create approval
    from a candidate. Pricing and release are outside this comparison.
    """
    result=dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                blockers=['renew independent private handoff'])
    try:
        # Compare exact types, including integers vs booleans. Redact all
        # values and unknown field names. Report only fixed field names
        # and one-based selection positions to the calling reviewer.
        require(callable(current_facts) and callable(current_pin))
        approved=[]
        live=[]
        def snapshot(facts):
            return json.dumps(facts,sort_keys=True,allow_nan=False) if type(facts) is dict else None
        def verify_facts():
            require(all(snapshot(item)==saved for item,saved in zip(live,approved,strict=True)))
        def read_authority():
            verify_facts()
            pin=current_pin()
            require(type(pin) is str and pin==sha256(manifest).hexdigest())
            verify_facts()
            facts=current_facts()
            verify_facts()
            approved.append(snapshot(facts))
            live.append(facts)
            return pin
        checked=verify(folder,store,request,receipt,staged,manifest,event=event,recipient=recipient,
                       current_pin=_CheckedPin(read_authority,current_pin,verify_facts),now=now)
        if not checked['matched']:
            return result
        result['blockers']=['renew approved facts']
        require(len(approved)==2 and approved[0] and approved[0]==approved[1])
        items=request if type(request) is list else [request]
        first=items[0]
        q=first['capabilities']['clauses']
        expected=dict(event=event,revision=q['revision'],recipient=recipient,path=q['path'],
                      bidder=q['entities']['bidder'],partner=q['entities']['partner'],response=q['response'],
                      sourceHash=first['mapping']['sha256'],workbookHash=sha256(staged).hexdigest(),lines=[])
        for item in items:
            m=item['mapping']
            identities=item['capabilities']['clauses']['entities']
            require({f['role'] for f in m['fields']}=={'sku','manufacturer'})
            line=dict(line=m['line'],sku=identities['sku'],manufacturer=identities['manufacturer'])
            for field in ('quantity','unit','eachPerCase'):
                if field in m:
                    line[field]=m[field]['value']
            for field in ('description','destination'):
                if field in m:
                    line[field+'Hash']=m[field]['sha256']
            expected['lines'].append(line)
        facts=json.loads(approved[0],object_pairs_hook=unique)
        differences=[]
        def compare(wanted,actual,prefix):
            if type(actual) is not dict or actual.keys()-wanted.keys():
                differences.append(prefix+'fields')
                # Don't let an unexpected pricing field conceal a stale
                # delivery or recipient. Expose only known field labels.
                if type(actual) is not dict:
                    return
            for key,value in wanted.items():
                if key not in actual or digest(value)!=digest(actual[key]):
                    differences.append(prefix+key)
        lines=facts.pop('lines',None)
        selected=expected.pop('lines')
        compare(expected,facts,'')
        if type(lines) is not list or len(lines)!=len(selected):
            differences.append('selection')
        # An insertion or removal cannot mask differences at the
        # remaining positions. Never remap by SKU or delivery address.
        if type(lines) is list:
            for i,(wanted,actual) in enumerate(zip(selected,lines),1):
                compare(wanted,actual,'line '+str(i)+' ')
        # Providers may return live JSON objects. An in-place change
        # during issuer replay invalidates even matching earlier snapshots.
        verify_facts()
        if differences:
            result['differences']=differences
            return result
        result.update(matched=True,filled=checked['filled'],blockers=[])
    except Exception:
        pass
    return result
