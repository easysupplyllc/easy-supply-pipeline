"""Read-only comparison of a private draft, price form and supporting files.

Pass the complete ordered local selection as a tuple of (role, basename,
bytes) tuples. current_inventory() must come from a separate trusted review,
never the candidate or a pin supplied with it. Its pricingHash commits to
the complete current_prices() record including the approved facts and terms.
A match compares bytes only. No signature, authorization or delivery check
is implied, and no file is opened by name, persisted, priced or transmitted.
"""
from datetime import datetime,timezone
from hashlib import sha256
import json
import re

from capabilities import instant
from price_review import compare_price_form
from private_handoff import digest,require,unique


def inventory_rows(files):
    require(type(files) is tuple and 2<=len(files)<=24)
    rows=[]
    names=set()
    hashes=set()
    total=0
    for i,item in enumerate(files):
        require(type(item) is tuple and len(item)==3)
        role,name,data=item
        expected=('draft','price')[i] if i<2 else 'support'
        require(type(role) is str and role==expected and type(name) is str and
                re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 _-]{0,99}\.(?:xlsx|pdf|docx)',name) and
                (i!=0 or name.endswith('.xlsx')) and name.lower() not in names)
        names.add(name.lower())
        require(type(data) is bytes and 0<len(data)<=12000000)
        total+=len(data)
        require(total<=60000000)
        value=sha256(data).hexdigest()
        require(value not in hashes)
        hashes.add(value)
        rows.append(dict(role=role,name=name,size=len(data),sha256=value))
    return rows


def compare_files(folder,store,request,receipt,manifest,transcript,files,*,event,recipient,
                  current_pin,current_facts,current_prices,current_inventory,now=None):
    result=dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                blockers=['renew independent file review','verify signature, authorization and delivery'])
    try:
        rows=inventory_rows(files)
        snapshots=[]
        def read():
            # Snapshot both approvals inside each pin check. The existing
            # verifier then replays the issuer manifest and selected grants.
            def copy(value):
                return json.loads(json.dumps(value,allow_nan=False),object_pairs_hook=unique)
            prices=copy(current_prices())
            inventory=copy(current_inventory())
            require(type(inventory) is dict and inventory.get('complete') is True and
                    inventory.get('reviewed') is True)
            require(set(inventory)=={'purpose','event','recipient','revision','manifestHash',
                                     'pricingHash','complete','reviewed','from','until','files'})
            require(inventory['purpose']=='private file review v1' and inventory['event']==event and
                    inventory['recipient']==recipient and inventory['revision']==transcript['revision'] and
                    inventory['manifestHash']==sha256(manifest).hexdigest() and
                    inventory['pricingHash']==digest(prices) and digest(inventory['files'])==digest(rows))
            start,end=instant(inventory['from']),instant(inventory['until'])
            require(instant(prices['from'])<=start<=(now or datetime.now(timezone.utc))<end<=instant(prices['until']))
            snapshots.append((digest(inventory),end))
            return prices
        prices=compare_price_form(folder,store,request,receipt,files[0][2],manifest,files[1][2],transcript,
            event=event,recipient=recipient,current_pin=current_pin,current_facts=current_facts,
            current_prices=read,now=now)
        require(prices['matched'] and len(snapshots)==2 and snapshots[0]==snapshots[1] and
                (now or datetime.now(timezone.utc))<snapshots[0][1])
        result.update(matched=True,blockers=result['blockers'][1:])
    except Exception:
        pass
    return result
