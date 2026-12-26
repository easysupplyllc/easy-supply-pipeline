"""Private evidence reuse only. python scripts/capabilities.py EVENT_FOLDER PRIVATE_STORE < request.json

Use clauses.py inputs in request.clauses. Each supported bidder, partner, SKU
and manufacturer clause needs one explicit binding. The private store holds
records.json and evidence/<sha256>. Records can support more than one event
only with explicit permission for each. For revisioned SKUs set skuRevision on
the request, every binding, current record and exact scoped grant. A revision
transition requires distinct authenticated proof and skuChangeEvidence on the successor.
A record with declared conflicts needs an event-specific adjudication on each
binding, backed by a distinct reviewed file in evidence/. This file must be
independent of every conflict declaration in the store. If a predecessor
declares a dispute, include lineageDigest (sorted-key JSON, current first)
and resolvedConflicts (sorted distinct hashes across that chain). A review flag and
digest bind content only. They do not authenticate the reviewer.
Never signs, releases or sends files.
"""
import json
import os
import stat
import sys
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path

import clauses
from revisions import valid_hash


def read(path):
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError()
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as stream:
        data=stream.read(12000001)
    if not data or len(data)>12000000:
        raise ValueError()
    return data


def instant(value):
    t=datetime.strptime(value,'%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    if t.strftime('%Y-%m-%dT%H:%M:%SZ')!=value:
        raise ValueError()
    return t


def unique_fields(pairs):
    # Duplicate keys can otherwise hide a contradictory identity or expiry.
    obj=dict(pairs)
    if len(obj)!=len(pairs):
        raise ValueError()
    return obj


def proof_identities(records):
    """Index aliases privately. Only identities on a selected chain gate it.
    One document may back multiple requirements. It cannot independently
    authenticate different parties or SKU designs under another record ID.
    """
    aliases={}
    for r in records:
        identity=tuple(r[k] for k in ('role','entity','sku','manufacturer'))
        identity+=('skuRevision' in r,r.get('skuRevision'))
        aliases.setdefault(r['sha256'],set()).add(identity)
    return aliases


def lineage(selected,records,aliases=None):
    """One reviewed successor chain for a requirement. Do not pick by date.
    Expiry or revocation of a replacement never revives the earlier proof.
    """
    if aliases is None:
        aliases=proof_identities(records)
    fields=('role','entity','sku','manufacturer','requirement')
    def group(r):
        return tuple(r[k] for k in fields)
    family={r['id']:r for r in records if group(r)==group(selected)}
    if any(r['sha256']==selected['sha256'] and r.get('revoked') is not False for r in records):
        raise ValueError()
    if any(r.get('supersedes') in family and r['id'] not in family for r in records):
        raise ValueError()
    current=selected
    chain=[]
    while True:
        del family[current['id']]
        if len(aliases[current['sha256']])!=1:
            raise ValueError()
        chain.append(current)
        if 'skuRevision' in current and not clauses.text(current['skuRevision']):
            raise ValueError()
        if 'supersedes' not in current:
            break
        prior=family[current['supersedes']]
        if prior.get('skuRevision')!=current.get('skuRevision'):
            # Neither an unversioned replacement nor a return to an older
            # design can silently inherit permission or authentication.
            if (not clauses.text(current.get('skuRevision')) or
                    not clauses.text(current.get('skuChangeEvidence')) or
                    current.get('priorProof')!=prior['sha256'] or not valid_hash(prior['sha256']) or
                    current.get('priorSkuRevision')!=prior.get('skuRevision') or
                    any(r.get('skuRevision')==prior.get('skuRevision') for r in chain)):
                raise ValueError()
        elif any(k in current for k in ('skuChangeEvidence','priorProof','priorSkuRevision')):
            raise ValueError()
        if (not clauses.text(current.get('supersessionEvidence')) or
                instant(current['effective'])<instant(prior['effective']) or
                instant(current['authenticatedAt'])<=instant(prior['authenticatedAt']) or
                current['sha256']==prior['sha256']):
            raise ValueError()
        current=prior
    if family or len({r['sha256'] for r in chain})!=len(chain):
        raise ValueError()
    return chain


def permitted(record,binding,row,q,required):
    base=dict(event=q['event'],bidder=q['entities']['bidder'],path=q['path'],use='private review')
    # A scoped permission cannot be widened by a second event-wide entry.
    grants=record['permissions']
    if not isinstance(grants,list):
        return False
    matches=[p for p in grants if all(p.get(k)==v for k,v in base.items())]
    if 'authenticationNotBefore' in binding:
        if (not clauses.text(binding.get('recencyEvidence')) or
                instant(record['authenticatedAt'])<instant(binding['authenticationNotBefore'])):
            return False
    if matches==[base] and 'skuRevision' not in record:
        return True
    scope=dict(base,line=q['line'],revision=q['revision'],clause=row['id'],role=binding['role'])
    if 'skuRevision' in record:
        scope['skuRevision']=record['skuRevision']
    # No alternate role or design grant for this same reviewed clause.
    # Keep distinct lines and packet revisions independently permissioned.
    if any(p.get('role')!=record['role'] or
           ('skuRevision' in p)!=('skuRevision' in record) or
           p.get('skuRevision')!=record.get('skuRevision') for p in matches):
        return False
    scoped=[p for p in matches if all(p.get(k)==v for k,v in scope.items())]
    if len(scoped)!=1 or any(set(p)!=set(scope)|{'through'} for p in matches):
        return False
    return 'authenticationNotBefore' in binding and instant(scoped[0]['through'])>=required


def match(record,binding,row,q,now,due):
    role=binding['role']
    scope=row['scope']
    entities=q['entities']
    allowed={'bidder':('bidder',),'partner':('partner',),'manufacturer':('manufacturer',),
             'sku':('bidder','partner','manufacturer')}
    if (role not in allowed[scope] or not clauses.text(entities[role]) or
            binding['entity']!=entities[role] or record['entity']!=entities[role] or
            record['role']!=role or record['sku']!=entities['sku'] or
            record['manufacturer']!=entities['manufacturer'] or
            binding['verified'] is not True or binding['revision']!=q['revision'] or
            not clauses.text(binding['requirement']) or binding['requirement']!=record['requirement'] or
            binding['clauseDigest']!=sha256(json.dumps(row,sort_keys=True).encode()).hexdigest()):
        return False
    if binding['bidderOnly'] is True:
        if role!='bidder':
            return False
    elif binding['bidderOnly'] is not False or not clauses.text(binding.get('permissionEvidence')):
        return False
    required=instant(binding['requiredThrough'])
    if not (due<=required<=instant(record['expires']) and
            instant(record['effective'])<=now and instant(record['authenticatedAt'])<=now and
            record['authenticated'] is True and record['revoked'] is False and
            clauses.text(record['origin']) and clauses.text(record['authenticationEvidence'])):
        return False
    return (permitted(record,binding,row,q,required) and clauses.text(record['permissionEvidence']) and
            valid_hash(record['sha256']) and record['sha256']==binding['sha256'])



def adjudication(chain, records, binding, q, now):
    """Known disputes follow a proof across aliases and renewals. An adjudication is
    limited to this exact event, clause, role and current authorization.
    It never overrides supersession, a missing grant or a revoked record.
    """
    record=chain[0]
    aliases={r['sha256']:[] for r in chain}
    for r in records:
        if r['sha256'] in aliases:
            aliases[r['sha256']].append(r)
    conflicts=set()
    inherited=False
    for entry in chain:
        group=aliases[entry['sha256']]
        if not any('conflicts' in r for r in group):
            continue
        declared=entry['conflicts']
        if (not isinstance(declared,list) or not 1<=len(declared)<=32 or
                not all(valid_hash(h) for h in declared) or len(set(declared))!=len(declared) or
                entry['sha256'] in declared or any(r.get('conflicts')!=declared for r in group)):
            raise ValueError()
        conflicts.update(declared)
        inherited |= entry is not record
    if not conflicts:
        if 'adjudication' in binding:
            raise ValueError()
        return None
    # Bind to the reviewed declaration, not the contents of any third
    # party document for which the event has no access grant.
    a=binding['adjudication']
    expected=dict(event=q['event'],revision=q['revision'],line=q['line'],path=q['path'],
                  bidder=q['entities']['bidder'],clause=binding['clause'],clauseDigest=binding['clauseDigest'],
                  role=binding['role'],recordDigest=sha256(json.dumps(record,sort_keys=True,allow_nan=False).encode()).hexdigest(),
                  through=binding['requiredThrough'],decision='retain for private review')
    if inherited:
        expected.update(lineageDigest=sha256(json.dumps(chain,sort_keys=True,allow_nan=False).encode()).hexdigest(),
                        resolvedConflicts=sorted(conflicts))
    if (set(a)!=set(expected)|{'verified','at','hash','reviewer'} or
            any(a[k]!=v for k,v in expected.items()) or a['verified'] is not True or
            not clauses.text(a['reviewer']) or not valid_hash(a['hash']) or a['hash'] in conflicts or
            any(a['hash']==r['sha256'] for r in records) or
            not instant(record['authenticatedAt'])<=instant(a['at'])<=now):
        raise ValueError()
    return a['hash']


def evaluate(folder,store,request,now):
    q=request['clauses']
    report=clauses.check(folder,q,now)
    result=dict(reviewRequired=True,blockers=report['blockers'][:],matched=0)
    if result['blockers']:
        return result
    if not all(stat.S_ISDIR(p.lstat().st_mode) for p in (store,store/'evidence')):
        raise ValueError()
    raw=read(store/'records.json')
    records=json.loads(raw,object_pairs_hook=unique_fields)
    if not isinstance(records,list) or len(records)>5000:
        raise ValueError()
    aliases=proof_identities(records)
    by_id={r['id']:r for r in records}
    bindings=request['bindings']
    rows={c['id']:c for c in q['clauses'] if c['scope'] in clauses.parties and c['status']=='supported'}
    if (len(by_id)!=len(records) or len(bindings)!=len(rows) or
            {b['clause'] for b in bindings}!=set(rows) or not rows):
        raise ValueError()
    versioned='skuRevision' in request
    if versioned and not clauses.text(request['skuRevision']):
        raise ValueError()
    due=instant(report['responseUTC'])
    hashes=set()
    used={}
    resolutions=set()
    for b in bindings:
        record=by_id[b['record']]
        if any(('skuRevision' in obj)!=versioned or obj.get('skuRevision')!=request.get('skuRevision')
               for obj in (b,record)):
            result['blockers'].append('verify SKU revision')
            continue
        if not clauses.text(record['id']) or not match(record,b,rows[b['clause']],q,now,due):
            result['blockers'].append('verify capability terms')
            continue
        if record['id'] not in used:
            used[record['id']]=lineage(record,records,aliases)
        decision=adjudication(used[record['id']],records,b,q,now)
        if decision:
            if decision in resolutions:
                raise ValueError()
            resolutions.add(decision)
        for h in (record['sha256'],decision):
            if h and h not in hashes:
                if len(hashes)>=64 or sha256(read(store/'evidence'/h)).hexdigest()!=h:
                    raise ValueError()
                hashes.add(h)
        result['matched']+=1
    # Check every declared conflict, including aliases and predecessors
    # outside this request. Never open other lines' evidence. No resolution
    # may double as a disputed source, regardless of binding order.
    if resolutions:
        # A selected chain cannot serve as both support and a disputed
        # source, even through a predecessor in another selected clause.
        support={r['sha256'] for chain in used.values() for r in chain}
        if any(support.intersection(r.get('conflicts',[])) for chain in used.values() for r in chain):
            raise ValueError()
        for record in records:
            conflicts=record.get('conflicts',[])
            if (not isinstance(conflicts,list) or len(conflicts)>32 or
                    any(not valid_hash(h) or h in resolutions for h in conflicts)):
                raise ValueError()
    if result['blockers']:
        result['blockers']=sorted(set(result['blockers']))
        return result
    if (read(store/'records.json')!=raw or any(sha256(read(store/'evidence'/h)).hexdigest()!=h for h in hashes)
            or clauses.check(folder,q,now)!=report):
        raise ValueError()
    # Preserve the digest for an unchanged single-version evidence set.
    evidence=[r for b in bindings for r in used[b['record']]] if all(len(v)==1 for v in used.values()) else used
    result['digest']=sha256(json.dumps([report['digest'],bindings,evidence],sort_keys=True,allow_nan=False).encode()).hexdigest()
    return result


def check(folder,store,request,now=None):
    try:
        return evaluate(folder,store,request,now or datetime.now(timezone.utc))
    except Exception:
        return dict(reviewRequired=True,blockers=['verify private records'],matched=0)


if __name__=='__main__':
    result=check(Path(sys.argv[1]),Path(sys.argv[2]),json.load(sys.stdin))
    print(json.dumps(result))
    sys.exit(bool(result['blockers']))
