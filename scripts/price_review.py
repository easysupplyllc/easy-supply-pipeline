"""Local review of separately approved USD schedules, never a price writer.

The reviewer supplies a complete transcription of a separate price form.
The trusted application supplies current_prices() independently of that
transcription and of the draft. Its review must bind both the form bytes
and the visually checked transcript, plus a separately approved ordered
price schedule. There is no automatic extraction or approval here.
"""
from datetime import datetime,timezone
from hashlib import sha256
import json
from capabilities import instant
from draft_cells import EACH_UNITS,CASE_UNITS
from private_handoff import compare_approved,digest,require,unique


def compare_price_form(folder,store,request,receipt,staged,manifest,form,transcript,*,
                       event,recipient,current_pin,current_facts,current_prices,now=None):
    """Only whole buyer units, positive integer cents and exact extensions.
    A case is priced by case. Do not multiply by the inner pack, round,
    infer unlisted charges, accept alternates, or treat a match as release.
    """
    result=dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                blockers=['verify separate price review','verify signature, authorization and delivery'])
    try:
        require(type(form) is bytes and 0<len(form)<=12000000 and form!=staged)
        require(type(transcript) is dict and callable(current_prices) and callable(current_facts))
        form_hash=sha256(form).hexdigest()
        transcript_hash=digest(transcript)
        reviews=[]
        def read():
            # Compare independent snapshots on both sides of the rebuild.
            # Never retain a provider-owned reference across the next read.
            facts=json.loads(json.dumps(current_facts(),allow_nan=False),object_pairs_hook=unique)
            prices=json.loads(json.dumps(current_prices(),allow_nan=False),object_pairs_hook=unique)
            require(type(prices) is dict and prices['reviewed'] is True)
            require(prices['formHash']==form_hash and prices['transcriptHash']==transcript_hash and
                    prices['factsHash']==digest(facts) and prices['manifestHash']==sha256(manifest).hexdigest())
            require(set(prices)=={'reviewed','formHash','transcriptHash','factsHash','manifestHash',
                                  'from','until','schedule'})
            start,end=instant(prices['from']),instant(prices['until'])
            require(start<=(now or datetime.now(timezone.utc))<end<=instant(facts['response']['utc']))
            reviews.append((facts,prices))
            return facts
        match=compare_approved(folder,store,request,receipt,staged,manifest,event=event,
            recipient=recipient,current_pin=current_pin,current_facts=read,now=now)
        require(match['matched'] and len(reviews)==2 and digest(reviews[0])==digest(reviews[1]))
        facts,approval=reviews[0]
        require(form_hash not in (facts['sourceHash'],facts['workbookHash']) and
                digest(transcript)==transcript_hash==digest(approval['schedule']))
        require(set(transcript)=={'event','revision','recipient','currency','lines','totalCents'} and
                transcript['event']==event and transcript['recipient']==recipient and
                transcript['revision']==facts['revision'] and transcript['currency']=='USD')
        rows=transcript['lines']
        require(type(rows) is list and 1<=len(rows)==len(facts['lines'])<=12)
        total=0
        def positive(value):
            return type(value) is int and 0<value<=9007199254740991
        for row,line in zip(rows,facts['lines'],strict=True):
            require(type(row) is dict and set(row)=={'line','quantity','unit','eachPerCase','unitCents','extendedCents'})
            for key in ('line','quantity','unit','eachPerCase'):
                require(digest(row[key])==digest(line[key]))
            require(positive(row['quantity']) and positive(row['eachPerCase']) and
                    (row['unit'] in CASE_UNITS or (row['unit'] in EACH_UNITS and row['eachPerCase']==1)))
            require(positive(row['unitCents']) and positive(row['extendedCents']) and
                    row['quantity']*row['unitCents']==row['extendedCents'])
            total+=row['extendedCents']
        require(positive(transcript['totalCents']) and total==transcript['totalCents'])
        require((now or datetime.now(timezone.utc))<instant(approval['until']))
        result.update(matched=True,blockers=result['blockers'][1:])
    except Exception:
        pass
    return result
