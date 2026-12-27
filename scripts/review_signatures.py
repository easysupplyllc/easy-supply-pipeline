"""Offline comparison of a proposed, unsigned single-signer file set.

The host supplies two independent current reviews. current_requirements()
attests to the issuer instructions, including explicit no-signature decisions.
Each ordered file has a mode and one supported bidder or special clause ID
per line, plus the digest of those complete citation rows in line order.
current_authority() attests to that exact scope for the bidder and proposed
signer via an independently authenticated private channel. signer is its
opaque identity digest. Neither record may be generated from the proposal.

Only one signing step per required file is supported. More complex cases
stay with human review. This does not interpret excerpts, authenticate
the host, inspect signatures, issue permission, sign, send or release.
"""
from datetime import datetime,timezone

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
