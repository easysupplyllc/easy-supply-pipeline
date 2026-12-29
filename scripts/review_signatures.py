"""Offline comparison of proposed, unsigned file sets.

The host supplies two independent current reviews. current_requirements()
attests to the issuer instructions, including explicit no-signature decisions.
Each ordered file has a mode and one supported bidder or special clause ID
per line, plus the digest of those complete citation rows in line order.
current_authority() attests to that exact scope for the bidder and proposed
signer via an independently authenticated private channel. signer is its
opaque identity digest. Neither record may be generated from the proposal.

compare_signatures accepts one step per required file. Independent
location and signer records use compare_signature_locations below.
This does not interpret excerpts, authenticate
the host, inspect signatures, issue permission, sign, send or release.
"""
from datetime import datetime,timezone
from hashlib import sha256

from capabilities import instant
from private_handoff import digest,require,ReviewSnapshots
from review_files import inventory_rows
from review_route import compare_route
from revisions import valid_hash


def compare_signatures(folder,store,request,receipt,manifest,transcript,files,proposed,plan,signer,*,
                       event,recipient,current_pin,current_facts,current_prices,current_inventory,
                       current_route,current_requirements,current_authority,now=None):
    result=dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                blockers=['renew signature requirements and bidder authority review',
                          'verify signature, authorization and delivery'])
    try:
        inventory=inventory_rows(files)
        require(type(plan) is tuple and len(plan)==len(inventory) and valid_hash(signer))
        for step,file in zip(plan,inventory,strict=True):
            require(type(step) is tuple and len(step)==2 and all(type(v) is str for v in step) and
                    step[0]==file['sha256'] and step[1] in ('none','wet','electronic'))
        require(any(mode!='none' for _,mode in plan))
        initial=digest(request)
        items=request if type(request) is list else [request]
        require(1<=len(items)<=12)
        lines=[item['capabilities']['clauses'] for item in items]
        bidder=lines[0]['entities']['bidder']
        require(all(line['entities']['bidder']==bidder for line in lines))
        shared=dict(event=event,revision=transcript['revision'],recipient=recipient,
                    bidderHash=digest(bidder),reviewed=True,complete=True)
        snapshots=[]
        live=ReviewSnapshots()
        def read():
            route=live.capture(current_route())
            review=live.capture(current_requirements())
            authority=live.capture(current_authority())
            expected=dict(shared,purpose='private signature requirements v1',routeHash=digest(route))
            require(type(review) is dict and set(review)==set(expected)|{'files','from','until'} and
                    digest({k:review[k] for k in expected})==digest(expected))
            rows=review['files']
            require(type(rows) is list and len(rows)==len(plan))
            for row,(file,mode) in zip(rows,plan,strict=True):
                ids=row['clauses']
                require(type(ids) is list and len(ids)==len(lines))
                cited=[]
                for line,identifier in zip(lines,ids,strict=True):
                    matches=[c for c in line['clauses'] if c['id']==identifier and
                             c['scope'] in ('special','bidder') and c['status']=='supported']
                    require(len(matches)==1)
                    cited.append(matches[0])
                require(row==dict(sha256=file,mode=mode,clauses=ids,sourcesHash=digest(cited)))
            grant=dict(shared,purpose='private bidder signature scope v1',signerHash=signer,
                       requirementsHash=digest(review))
            require(type(authority) is dict and set(authority)==set(grant)|{'from','until'} and
                    digest({k:authority[k] for k in grant})==digest(grant))
            end=instant(authority['until'])
            require(instant(route['from'])<=instant(review['from'])<=instant(authority['from'])
                    <=(now or datetime.now(timezone.utc))<end<=instant(review['until'])<=instant(route['until']))
            snapshots.append((digest(authority),end))
            return route
        checked=compare_route(folder,store,request,receipt,manifest,transcript,files,proposed,
            event=event,recipient=recipient,current_pin=live.pin(current_pin),
            current_facts=live.provider(current_facts),
            current_prices=live.provider(current_prices),current_inventory=live.provider(current_inventory),
            current_route=read,now=now)
        require(checked['matched'] and len(snapshots)==2 and snapshots[0]==snapshots[1] and
                digest(request)==initial and (now or datetime.now(timezone.utc))<snapshots[0][1])
        live.verify()
        result.update(matched=True,blockers=result['blockers'][1:])
    except Exception:
        pass
    return result


def compare_signature_locations(folder,store,request,receipt,manifest,transcript,files,proposed,plan,*,
                                event,recipient,current_pin,current_facts,current_prices,current_inventory,
                                current_route,current_requirements,current_authorities,now=None):
    """Compare ordered (file hash, steps) tuples, without signing or disclosure.

    A step is (location hash, wet/electronic, bidder/partner, signer hash).
    Empty steps require a cited, explicit no-signature determination.
    The trusted host supplies one independent scope reader per distinct
    signer, in first-use order. Each covers exactly that signer's steps
    and binds the complete requirements, including the other signers.
    Neither location nor identity may be inferred from the file name.
    """
    result=dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                blockers=['renew location and signer reviews','verify signature, authorization and delivery'])
    try:
        fileset=inventory_rows(files)
        require(type(plan) is tuple and len(plan)==len(fileset))
        initial=digest(request)
        items=request if type(request) is list else [request]
        require(1<=len(items)<=12)
        lines=[item['capabilities']['clauses'] for item in items]
        parties={role:lines[0]['entities'][role] for role in ('bidder','partner')}
        require(all(line['entities'][role]==value for role,value in parties.items() for line in lines))
        shared=dict(event=event,revision=transcript['revision'],recipient=recipient,
                    bidderHash=digest(parties['bidder']),reviewed=True,complete=True)
        roles,assigned={},{}
        expected=[]
        for file,entry in zip(fileset,plan,strict=True):
            require(type(entry) is tuple and len(entry)==2)
            h,steps=entry
            require(type(h) is str and h==file['sha256'] and type(steps) is tuple and len(steps)<=12)
            locations=set()
            if not steps:
                expected.append(dict(sha256=h,mode='none'))
            for step in steps:
                require(type(step) is tuple and len(step)==4 and all(type(s) is str for s in step))
                location,mode,role,signer=step
                require(valid_hash(location) and location not in locations and mode in ('wet','electronic')
                        and role in parties and parties[role] and valid_hash(signer)
                        and signer not in (recipient,event,digest(parties['bidder']),digest(parties['partner']))
                        and roles.setdefault(signer,role)==role)
                locations.add(location)
                item=dict(sha256=h,locationHash=location,mode=mode)
                assigned.setdefault(signer,[]).append(item)
                expected.append(dict(item,role=role,signerHash=signer))
        require(type(current_authorities) is tuple and 1<=len(assigned)==len(current_authorities)<=12)
        snapshots=[]
        live=ReviewSnapshots()

        def read():
            route=live.capture(current_route())
            review=live.capture(current_requirements())
            header=dict(shared,purpose='private signature locations v2',routeHash=digest(route))
            require(set(review)==set(header)|{'steps','from','until'} and
                    digest({k:review[k] for k in header})==digest(header))
            start,end=instant(review['from']),instant(review['until'])
            require(instant(route['from'])<=start<=(now or datetime.now(timezone.utc))<end<=instant(route['until']))
            require(type(review['steps']) is list and len(review['steps'])==len(expected))
            for row,step in zip(review['steps'],expected,strict=True):
                ids=row['clauses']
                require(type(ids) is list and len(ids)==len(lines))
                cited=[]
                for line,identifier in zip(lines,ids,strict=True):
                    matches=[c for c in line['clauses'] if c['id']==identifier and c['status']=='supported'
                             and c['scope'] in ('special',step.get('role','bidder'))]
                    require(len(matches)==1)
                    cited.append(matches[0])
                require(row==dict(step,clauses=ids,sourcesHash=digest(cited)))
            stamps=[]
            for (signer,steps),provider in zip(assigned.items(),current_authorities,strict=True):
                authority=live.capture(provider())
                role=roles[signer]
                grant=dict(shared,purpose='private signer locations v2',role=role,entityHash=digest(parties[role]),
                           signerHash=signer,requirementsHash=digest(review),steps=steps)
                require(set(authority)==set(grant)|{'from','until'} and
                        digest({k:authority[k] for k in grant})==digest(grant))
                expiry=instant(authority['until'])
                require(start<=instant(authority['from'])<=(now or datetime.now(timezone.utc))<expiry<=end)
                stamps.append((digest(authority),expiry))
            snapshots.append(stamps)
            return route

        checked=compare_route(folder,store,request,receipt,manifest,transcript,files,proposed,
            event=event,recipient=recipient,current_pin=live.pin(current_pin),
            current_facts=live.provider(current_facts),current_prices=live.provider(current_prices),
            current_inventory=live.provider(current_inventory),current_route=read,now=now)
        require(checked['matched'] and len(snapshots)==2 and snapshots[0]==snapshots[1] and
                digest(request)==initial and (now or datetime.now(timezone.utc))<min(end for _,end in snapshots[0]))
        live.verify()
        result.update(matched=True,blockers=result['blockers'][1:])
    except Exception:
        pass
    return result


def preparation_checklist(folder,store,request,receipt,manifest,transcript,files,proposed,plan,*,
                          event,recipient,current_pin,current_facts,current_prices,current_inventory,
                          current_route,current_requirements,current_authorities,current_preparation,now=None):
    """Private, read-only decision list for a reviewed unsigned file set.

    The trusted host must supply a separate, authenticated preparation
    review. A public vote, a proposal or a digest alone cannot supply it.
    Decisions are closed only for this exact review. Human actions remain
    mandatory checks even when every preparation decision was resolved.
    V1 covers the whole selection. V2 binds separate quote and certificate
    choices to each selected line, returning only its one-based position.
    """
    hold=dict(matched=False,reviewRequired=True,release=False,pricing='withheld',
              unresolved=[],checklist=[],blockers=['renew private preparation and evidence reviews'])
    try:
        require(type(manifest) is bytes and 0<len(manifest)<=4096)
        require(type(current_authorities) is tuple and 1<=len(current_authorities)<=12)
        require(type(proposed) is tuple and len(proposed)==2 and type(proposed[0]) is str)
        channel={'portal':'portal actions','email':'email delivery','physical':'physical delivery'}[proposed[0]]
        decisions=('quotes','certifications','payment','signatures',channel)
        live=ReviewSnapshots()
        review=live.capture(current_preparation())
        detailed=review.get('purpose')=='private preparation review v2'
        purpose='private preparation review v2' if detailed else 'private preparation review v1'
        expected=dict(purpose=purpose,source='authenticated reviewer',
                      event=event,recipient=recipient,revision=transcript['revision'],
                      manifestHash=sha256(manifest).hexdigest(),approved=True,complete=True)
        require(set(review)==set(expected)|{'reviewerHash','requirementsHash','authorityHashes','decisions','from','until'}
                and digest({k:review[k] for k in expected})==digest(expected))
        require(valid_hash(review['reviewerHash']) and valid_hash(review['requirementsHash']) and
                type(review['authorityHashes']) is list and len(review['authorityHashes'])==len(current_authorities)
                and all(valid_hash(h) for h in review['authorityHashes']))
        answers=review['decisions']
        unresolved=[]
        if detailed:
            # A shared SKU, dock or signer cannot close a sibling's choices.
            # The independent manifest pins the exact ordered request.
            require(type(request) is list and 2<=len(request)<=12 and type(answers) is dict
                    and set(answers)=={'lines',*decisions[2:]} and type(answers['lines']) is list
                    and len(answers['lines'])==len(request))
            seen=set()
            for pos,(item,row) in enumerate(zip(request,answers['lines'],strict=True),1):
                line=item['mapping']['line']
                require(type(line) is str and line and line not in seen and type(row) is dict and
                        set(row)=={'line','quotes','certifications'} and row['line']==line)
                seen.add(line)
                for key in decisions[:2]:
                    require(row[key] in ('open','resolved'))
                    if row[key]=='open':
                        unresolved.append(f'line {pos} {key}')
            decisions=decisions[2:]
        else:
            require(type(answers) is dict and set(answers)==set(decisions))
        for key in decisions:
            require(answers[key] in ('open','resolved'))
            if answers[key]=='open':
                unresolved.append(key)
        start,end=instant(review['from']),instant(review['until'])
        def active():
            require(start<=(now or datetime.now(timezone.utc))<end)
        active()
        def requirements():
            evidence=live.capture(current_requirements())
            require(digest(evidence)==review['requirementsHash'] and
                    instant(evidence['from'])<=start<end<=instant(evidence['until']))
            return evidence
        calls=[0]*len(current_authorities)
        def signer(i):
            evidence=live.capture(current_authorities[i]())
            require(digest(evidence)==review['authorityHashes'][i] and
                    instant(evidence['from'])<=start<end<=instant(evidence['until']))
            calls[i]+=1
            if i==len(calls)-1 and calls[i]==2:
                require(digest(live.capture(current_preparation()))==digest(review))
                active()
            return evidence
        checked=compare_signature_locations(folder,store,request,receipt,manifest,transcript,files,proposed,plan,
            event=event,recipient=recipient,current_pin=live.pin(current_pin),current_facts=live.provider(current_facts),
            current_prices=live.provider(current_prices),current_inventory=live.provider(current_inventory),
            current_route=live.provider(current_route),current_requirements=requirements,
            current_authorities=tuple(lambda i=i:signer(i) for i in range(len(calls))),now=now)
        require(checked['matched'] and all(n==2 for n in calls))
        live.verify()
        active()
        return dict(hold,matched=True,unresolved=unresolved,
                    checklist=['check latest issuer documents and deadline','confirm supplier quotes',
                               'verify certifications and payment requirements','check signatures and final files',
                               channel,'obtain final submission approval','retain submission receipt'],
                    blockers=['human verification and submission required'])
    except Exception:
        return hold
