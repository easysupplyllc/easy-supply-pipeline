"""Offline cross-check of a proposed submission route against issuer evidence.

The application supplies current_route() from an independent human review
of the complete instructions and target. destinationHash is SHA-256 of
the exact UTF-8 destination reviewed there. No URL is opened, normalized
or constructed. The private draft recipient and goods delivery locations
are never sources for the submission destination. One method and one
destination only. This cannot validate access, sign, authorize or deliver.
"""
from datetime import datetime,timezone
from hashlib import sha256
import json

from capabilities import instant
from private_handoff import digest,require,unique
from review_files import compare_files


def compare_route(folder,store,request,receipt,manifest,transcript,files,proposed,*,event,recipient,
                  current_pin,current_facts,current_prices,current_inventory,current_route,now=None):
    result=dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                blockers=['renew independent route and file review',
                          'verify signature, authorization and delivery'])
    try:
        require(type(proposed) is tuple and len(proposed)==2)
        method,destination=proposed
        require(type(method) is str and method in ('portal','email','physical') and
                type(destination) is str and 0<len(destination)<=2048 and
                destination==destination.strip() and destination.isprintable())
        target=sha256(destination.encode('utf-8')).hexdigest()
        items=request if type(request) is list else [request]
        require(1<=len(items)<=12)
        initial=digest(request)
        response=items[0]['capabilities']['clauses']['response']
        require(response['method']==method and response['verified'] is True and
                response['event']==event and response['revision']==transcript['revision'])
        # Bind all reviewed route and deadline citations in line order.
        # compare_files replays the underlying clauses and trusted facts.
        sources=[]
        for item in items:
            clauses=item['capabilities']['clauses']
            require(digest(clauses['response'])==digest(response))
            rows=[r for r in clauses['clauses'] if r['scope'] in ('route','deadline')]
            require({r['scope'] for r in rows}=={'route','deadline'})
            sources.append(rows)
        expected=dict(purpose='private response route v1',event=event,recipient=recipient,
                      revision=response['revision'],method=method,destinationHash=target,
                      responseHash=digest(response),sourcesHash=digest(sources),reviewed=True,complete=True)
        snapshots=[]
        def read():
            def snapshot(value):
                return json.loads(json.dumps(value,allow_nan=False),object_pairs_hook=unique)
            inventory=snapshot(current_inventory())
            route=snapshot(current_route())
            require(type(route) is dict and set(route)==set(expected)|{'inventoryHash','from','until'})
            require(digest({k:route[k] for k in expected})==digest(expected) and
                    route['inventoryHash']==digest(inventory))
            start,end=instant(route['from']),instant(route['until'])
            require(instant(inventory['from'])<=start<=(now or datetime.now(timezone.utc))<end<=
                    instant(inventory['until'])<=instant(response['utc']))
            snapshots.append((digest(route),end))
            return inventory
        checked=compare_files(folder,store,request,receipt,manifest,transcript,files,
            event=event,recipient=recipient,current_pin=current_pin,current_facts=current_facts,
            current_prices=current_prices,current_inventory=read,now=now)
        require(checked['matched'] and len(snapshots)==2 and snapshots[0]==snapshots[1] and
                digest(request)==initial and (now or datetime.now(timezone.utc))<snapshots[0][1])
        result.update(matched=True,blockers=result['blockers'][1:])
    except Exception:
        pass
    return result
