import json
import unittest
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import test_clauses
import capabilities


class CapabilityTests(unittest.TestCase):
    def setUp(self):
        case=test_clauses.Clauses()
        case.setUp()
        self.addCleanup(case.doCleanups)
        self.folder=case.folder
        self.store=self.folder/'private'
        self.proofs=self.store/'evidence'
        self.proofs.mkdir(parents=True)
        q=case.request
        self.records=[]
        self.request=dict(clauses=q,bindings=[])
        for c in q['clauses'][:4]:
            scope=c['scope']
            role='manufacturer' if scope=='sku' else scope
            data=('private '+scope).encode()
            h=sha256(data).hexdigest()
            (self.proofs/h).write_bytes(data)
            shared=dict(role=role,entity=q['entities'][role],sha256=h,requirement='private '+scope)
            self.records.append(dict(shared,id=scope,sku=q['entities']['sku'],manufacturer=q['entities']['manufacturer'],
                effective='2026-11-12T12:00:00Z',expires='2027-07-01T12:00:00Z',authenticated=True,
                authenticatedAt='2026-11-30T12:00:00Z',origin='private provenance',authenticationEvidence='verified source',
                revoked=False,permissions=[dict(event=q['event'],bidder=q['entities']['bidder'],path='partner',
                use='private review')],permissionEvidence='private permission'))
            self.request['bindings'].append(dict(shared,clause=c['id'],record=scope,revision=q['revision'],
                verified=True,bidderOnly=role=='bidder',permissionEvidence='private terms',
                clauseDigest=sha256(json.dumps(c,sort_keys=True).encode()).hexdigest(),requiredThrough='2027-04-01T12:00:00Z'))

    def run_check(self,records=None,request=None):
        (self.store/'records.json').write_text(json.dumps(self.records if records is None else records))
        return capabilities.check(self.folder,self.store,request or self.request,datetime(2026,12,20,tzinfo=timezone.utc))

    def test_review_only_no_leaks_or_implicit_permission(self):
        out=self.run_check()
        self.assertFalse(out['blockers'])
        self.assertTrue(out['reviewRequired'])
        self.assertEqual(out['matched'],4)
        self.assertNotIn('private',json.dumps(out).lower())
        self.records[0]['authenticationEvidence']='new source'
        self.assertNotEqual(out['digest'],self.run_check()['digest'])
        for edit in [dict(permissions=[]),dict(authenticated=False),dict(revoked=True),dict(origin=''),
                     dict(entity='other'),dict(sku='wrong'),dict(manufacturer='other'),dict(role='manufacturer'),
                     dict(expires='2027-03-31T12:00:00Z'),dict(authenticatedAt='2027-01-01T12:00:00Z')]:
            records=deepcopy(self.records)
            records[1].update(edit)
            self.assertTrue(self.run_check(records)['blockers'])
        self.assertTrue(self.run_check(self.records+self.records)['blockers'])

    def test_no_borrowed_qualifications_mismatched_revisions_or_replaced_files(self):
        for edit in [dict(bidderOnly=True),dict(verified=False),dict(permissionEvidence=''),
                     dict(requiredThrough='2026-12-31T12:00:00Z'),dict(revision='old'),dict(clauseDigest='0'*64)]:
            q=deepcopy(self.request)
            q['bindings'][1].update(edit)
            self.assertTrue(self.run_check(request=q)['blockers'])
        self.request['bindings'].pop()
        self.assertTrue(self.run_check()['blockers'])

    def test_direct_manufacturer_proof_does_not_authorize_partner_or_bidder_substitution(self):
        q=self.request['clauses']
        q['path']='direct'
        q['entities']['partner']=None
        for row in q['clauses']:
            row.update(path='direct',entities=q['entities'])
            if row['scope']=='partner':row.update(subject=None,status='not applicable')
        self.request['bindings'].pop(1)
        for b in self.request['bindings']:
            row=next(c for c in q['clauses'] if c['id']==b['clause'])
            b['clauseDigest']=sha256(json.dumps(row,sort_keys=True).encode()).hexdigest()
        self.assertTrue(self.run_check()['blockers'])
        for r in self.records:r['permissions'][0]['path']='direct'
        self.assertFalse(self.run_check()['blockers'])
        self.request['bindings'][1]['bidderOnly']=True
        self.assertTrue(self.run_check()['blockers'])

    def test_no_alias_or_modified_evidence(self):
        proof=self.proofs/self.records[0]['sha256']
        other=self.store/'alias'
        proof.rename(other)
        proof.symlink_to(other)
        self.assertTrue(self.run_check()['blockers'])
        proof.unlink()
        proof.write_bytes(b'changed')
        self.assertTrue(self.run_check()['blockers'])

    def test_supersession_is_explicit_and_cannot_revive_or_fork(self):
        first=self.records[0]
        data=b'private replacement'
        h=sha256(data).hexdigest()
        (self.proofs/h).write_bytes(data)
        second=dict(first,id='replacement',sha256=h,authenticatedAt='2026-12-10T12:00:00Z')
        self.records.append(second)
        self.assertTrue(self.run_check()['blockers'])
        second.update(supersedes=first['id'],supersessionEvidence='private source confirmation')
        self.assertTrue(self.run_check()['blockers'])
        self.request['bindings'][0].update(record=second['id'],sha256=h)
        current=self.run_check()
        self.assertFalse(current['blockers'])
        first['origin']='changed'
        self.assertNotEqual(current['digest'],self.run_check()['digest'])
        for change in [dict(supersedes='missing'),dict(supersedes='replacement'),dict(supersedes='partner'),
                       dict(supersessionEvidence=''),dict(authenticatedAt=first['authenticatedAt']),
                       dict(revoked=True),dict(sha256=first['sha256'])]:
            records=deepcopy(self.records)
            records[-1].update(change)
            self.assertTrue(self.run_check(records)['blockers'])
        self.assertTrue(self.run_check(self.records+[dict(second,id='fork')])['blockers'])
        self.assertTrue(self.run_check(self.records+[dict(second,id='alias',requirement='other',revoked=True)])['blockers'])
        second['revoked']=True
        self.request['bindings'][0].update(record=first['id'],sha256=first['sha256'])
        self.assertTrue(self.run_check()['blockers'])

    def test_scoped_permission_and_reviewed_recency(self):
        q=self.request['clauses']
        b=self.request['bindings'][0]
        original=self.records[0]['permissions'][0]
        grant=dict(original,line=q['line'],revision=q['revision'],clause=b['clause'],
                   role='bidder',through=b['requiredThrough'])
        self.records[0]['permissions']=[grant]
        self.assertTrue(self.run_check()['blockers'])
        b.update(authenticationNotBefore='2026-11-29T12:00:00Z',recencyEvidence='private issuer policy')
        self.assertFalse(self.run_check()['blockers'])
        for change in [dict(line='different'),dict(clause='2'),dict(revision='old'),dict(role='partner'),
                       dict(through='2027-04-01T11:59:59Z'),dict(use='send'),dict(other=True)]:
            records=deepcopy(self.records)
            records[0]['permissions']=[dict(grant,**change)]
            self.assertTrue(self.run_check(records)['blockers'])
        self.records[0]['permissions'].append(original)
        self.assertTrue(self.run_check()['blockers'])
        self.records[0]['permissions']=[grant]
        b['authenticationNotBefore']='2026-12-10T00:00:00Z'
        self.assertTrue(self.run_check()['blockers'])

    def test_revision_renewal_needs_new_proof_and_exact_grants_for_each_role(self):
        q=self.request['clauses']
        self.request['skuRevision']='design B'
        for r,b in zip(self.records,self.request['bindings']):
            b.update(skuRevision='design B',authenticationNotBefore='2026-11-29T12:00:00Z',
                     recencyEvidence='verified')
            r['skuRevision']='design B'
            grant=r['permissions'][0]
            grant.update(line=q['line'],revision=q['revision'],clause=b['clause'],
                         role=b['role'],through=b['requiredThrough'],skuRevision='design B')
        current=next(r for r in self.records if r['id']=='sku')
        old=deepcopy(current)
        prior=sha256(b'previous version').hexdigest()
        old.update(id='old',skuRevision='design A',sha256=prior,authenticatedAt='2026-11-15T12:00:00Z')
        old['permissions']=[]
        self.records.append(old)
        current.update(supersedes='old',supersessionEvidence='private terms')
        self.assertTrue(self.run_check()['blockers'])
        current.update(skuChangeEvidence='new spec reviewed',priorProof=prior,priorSkuRevision='design A')
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertNotIn('design',json.dumps(result))
        self.assertNotIn('private',json.dumps(result))
        for change in [dict(priorProof='f'*64),dict(priorSkuRevision='wrong'),dict(skuChangeEvidence=''),
                       dict(authenticated=False),dict(sha256=prior),dict(skuRevision='design A')]:
            records=deepcopy(self.records)
            next(r for r in records if r['id']=='sku').update(change)
            self.assertTrue(self.run_check(records)['blockers'])
        for r in self.records[:-1]:
            grant=r['permissions'][0]
            r['permissions']=[{k:grant[k] for k in ('event','bidder','path','use')}]
            self.assertTrue(self.run_check()['blockers'])
            r['permissions']=[dict(grant,skuRevision='design A')]
            self.assertTrue(self.run_check()['blockers'])
            r['permissions']=[grant]
        self.assertFalse(self.run_check()['blockers'])
        for owner in (old,current):
            for edit in [dict(entity='Alias'),dict(sku='Other'),dict(manufacturer='Other'),
                         dict(role='partner'),dict(skuRevision='design C')]:
                alias=dict(owner,id='untrusted',requirement='other',**edit)
                for records in [self.records+[alias],[alias]+self.records]:
                    blocked=self.run_check(records)
                    self.assertEqual(blocked,dict(reviewRequired=True,blockers=['verify private records'],matched=0))
        grant=current['permissions'][0]
        for edit in [dict(skuRevision='design C'),dict(role='partner'),dict(through='2027-01-01T00:00:00Z')]:
            current['permissions']=[grant,dict(grant,**edit)]
            self.assertTrue(self.run_check()['blockers'])
        current['permissions']=[grant,dict(grant,line='other'),dict(grant,revision='other')]
        self.assertFalse(self.run_check()['blockers'])
        current['permissions']=[grant]
        current['skuChangeEvidence']='new source'
        self.assertNotEqual(result['digest'],self.run_check()['digest'])
        for part in (self.request,self.request['bindings'][0],self.records[0]):
            del part['skuRevision']
            self.assertTrue(self.run_check()['blockers'])
            part['skuRevision']='design B'

    def test_proof_alias_cannot_fork_permissions_or_revive_superseded_grants(self):
        q=self.request['clauses']
        b=self.request['bindings'][0]
        b.update(authenticationNotBefore='2026-11-29T12:00:00Z',recencyEvidence='private policy')
        first=self.records[0]
        base=first['permissions'][0]
        grant=dict(base,line=q['line'],revision=q['revision'],clause=b['clause'],
                   role=b['role'],through=b['requiredThrough'])
        other=dict(grant,line='separate line')
        short=dict(grant,through='2027-03-01T12:00:00Z')
        first['permissions']=[grant,other]
        initial=self.run_check()
        self.assertFalse(initial['blockers'])
        for permissions in ([short],[base],[],[grant,short]):
            alias=dict(first,id='alias',permissions=permissions)
            for rows in (self.records+[alias],[alias]+self.records):
                out=self.run_check(rows)
                self.assertTrue(out['blockers'])
                self.assertNotIn('digest',out)
                self.assertNotIn('alias',json.dumps(out))
            distinct=dict(alias,requirement='independent requirement')
            self.assertEqual(initial,self.run_check(self.records+[distinct]))
        proof=b'new private evidence'
        h=sha256(proof).hexdigest()
        (self.proofs/h).write_bytes(proof)
        replacement=dict(first,id='current',sha256=h,supersedes=first['id'],
                         supersessionEvidence='private replacement',authenticatedAt='2026-12-10T12:00:00Z')
        self.records.append(replacement)
        for permissions in ([short],[other],[]):
            replacement['permissions']=permissions
            self.assertTrue(self.run_check()['blockers'])
            request=deepcopy(self.request)
            request['bindings'][0].update(record='current',sha256=h)
            self.assertTrue(self.run_check(request=request)['blockers'])
        replacement['permissions']=[other,grant]
        renewed=self.run_check(request=request)
        self.assertFalse(renewed['blockers'])
        self.assertTrue(renewed['reviewRequired'])
        self.assertNotEqual(initial['digest'],renewed['digest'])

    def test_repeated_store_keys_are_never_last_write_wins(self):
        original=json.dumps(self.records)
        for name in ['entity','permissions','event','revoked']:
            token=json.dumps(name)+':'
            raw=original.replace(token,token+'"hidden",'+token,1)
            self.assertEqual(json.loads(raw),self.records)
            (self.store/'records.json').write_text(raw)
            self.assertEqual(capabilities.check(self.folder,self.store,self.request,datetime(2026,12,20,tzinfo=timezone.utc)),
                             dict(reviewRequired=True,blockers=['verify private records'],matched=0))

    def test_dispute_requires_distinct_current_private_review_and_no_alias_escape(self):
        r=self.records[0]
        b=self.request['bindings'][0]
        q=self.request['clauses']
        dispute=sha256(b'private conflict').hexdigest()
        r['conflicts']=[dispute]
        self.assertTrue(self.run_check()['blockers'])
        raw=b'private reviewed disposition'
        h=sha256(raw).hexdigest()
        b['adjudication']=dict(event=q['event'],revision=q['revision'],line=q['line'],path=q['path'],
            bidder=q['entities']['bidder'],clause=b['clause'],clauseDigest=b['clauseDigest'],role=b['role'],
            recordDigest=sha256(json.dumps(r,sort_keys=True).encode()).hexdigest(),through=b['requiredThrough'],
            decision='retain for private review',verified=True,at='2026-12-19T11:00:00Z',reviewer='private reviewer',hash=h)
        self.assertTrue(self.run_check()['blockers'])
        (self.proofs/h).write_bytes(raw)
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertTrue(result['reviewRequired'])
        self.assertNotIn('private',json.dumps(result))
        self.assertNotIn(dispute,json.dumps(result))
        for change in [dict(hash=r['sha256']),dict(hash=dispute),dict(role='other'),dict(verified=False),
                       dict(event='other'),dict(line='other'),dict(reviewer=''),dict(through='later'),
                       dict(at='2026-11-29T12:00:00Z'),dict(at='2026-12-21T00:00:00Z'),dict(decision='release')]:
            req=deepcopy(self.request)
            req['bindings'][0]['adjudication'].update(change)
            self.assertTrue(self.run_check(request=req)['blockers'])
        for patch in [dict(revoked=True),dict(permissions=[]),dict(conflicts=[h]),dict(authenticationEvidence='new')]:
            self.assertTrue(self.run_check([dict(r,**patch)]+self.records[1:])['blockers'])
        alias=dict(r,id='different',requirement='other')
        del alias['conflicts']
        self.assertTrue(self.run_check(self.records+[alias])['blockers'])
        (self.proofs/h).write_bytes(b'changed')
        self.assertTrue(self.run_check()['blockers'])

    def test_clean_successor_cannot_silently_drop_predecessor_disputes(self):
        q=self.request['clauses']
        b=self.request['bindings'][0]
        old=self.records[0]
        def proof(raw):
            h=sha256(raw).hexdigest()
            (self.proofs/h).write_bytes(raw)
            return h
        def digest(x):
            return sha256(json.dumps(x,sort_keys=True).encode()).hexdigest()
        dispute=sha256(b'private historical conflict').hexdigest()
        old['conflicts']=[dispute]
        middle=dict(old,id='renewal',sha256=proof(b'first renewal'),supersedes=old['id'],
                    supersessionEvidence='renewal terms',authenticatedAt='2026-12-01T12:00:00Z')
        del middle['conflicts']
        new=dict(middle,id='latest',sha256=proof(b'next renewal'),supersedes=middle['id'],
                 authenticatedAt='2026-12-10T12:00:00Z')
        self.records.extend([middle,new])
        b.update(record=new['id'],sha256=new['sha256'])
        self.assertTrue(self.run_check()['blockers'])
        decision=b['adjudication']=dict(event=q['event'],revision=q['revision'],line=q['line'],path=q['path'],
            bidder=q['entities']['bidder'],clause=b['clause'],clauseDigest=b['clauseDigest'],role=b['role'],
            recordDigest=digest(new),through=b['requiredThrough'],decision='retain for private review',
            verified=True,at='2026-12-19T11:00:00Z',reviewer='private reviewer',hash=proof(b'new disposition'))
        self.assertTrue(self.run_check()['blockers'])
        decision.update(lineageDigest=digest([new,middle,old]),resolvedConflicts=[dispute])
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertTrue(result['reviewRequired'])
        self.assertEqual(result,self.run_check(self.records[::-1]))
        self.assertNotIn(dispute,json.dumps(result))
        for change in [dict(resolvedConflicts=[]),dict(resolvedConflicts=[dispute,dispute]),
                       dict(hash=dispute),dict(hash=old['sha256']),dict(at='2026-12-02T12:00:00Z'),
                       dict(lineageDigest=digest([new,old])),dict(recordDigest=digest(old))]:
            request=deepcopy(self.request)
            request['bindings'][0]['adjudication'].update(change)
            self.assertTrue(self.run_check(request=request)['blockers'])
        alias=dict(old,id='alias',requirement='other')
        self.assertFalse(self.run_check(self.records+[alias])['blockers'])
        del alias['conflicts']
        self.assertTrue(self.run_check(self.records+[alias])['blockers'])
        for patch in [dict(revoked=True),dict(permissions=[])]:
            updated=dict(new,**patch)
            request=deepcopy(self.request)
            request['bindings'][0]['adjudication'].update(recordDigest=digest(updated),
                lineageDigest=digest([updated,middle,old]))
            self.assertTrue(self.run_check(self.records[:-1]+[updated],request)['blockers'])
        middle['conflicts']=[sha256(b'second dispute').hexdigest()]
        self.assertTrue(self.run_check()['blockers'])
        decision['lineageDigest']=digest([new,middle,old])
        self.assertTrue(self.run_check()['blockers'])
        decision['resolvedConflicts']=sorted([dispute,*middle['conflicts']])
        self.assertFalse(self.run_check()['blockers'])
        (self.proofs/decision['hash']).write_bytes(b'changed')
        self.assertTrue(self.run_check()['blockers'])

    def test_dispositions_cannot_be_disputed_evidence_for_a_different_binding_or_prior_alias(self):
        q=self.request['clauses']
        def proof(data):
            h=sha256(data).hexdigest()
            (self.proofs/h).write_bytes(data)
            return h
        def digest(x):
            return sha256(json.dumps(x,sort_keys=True).encode()).hexdigest()
        def decide(i,chain,dispute):
            b=self.request['bindings'][i]
            chain[-1]['conflicts']=[dispute]
            a=b['adjudication']=dict(event=q['event'],revision=q['revision'],line=q['line'],path=q['path'],
                bidder=q['entities']['bidder'],clause=b['clause'],clauseDigest=b['clauseDigest'],role=b['role'],
                recordDigest=digest(chain[0]),through=b['requiredThrough'],decision='retain for private review',
                verified=True,at='2026-12-19T11:00:00Z',reviewer='private reviewer',hash=proof(f'decision {i}'.encode()))
            if len(chain)>1:
                a.update(lineageDigest=digest(chain),resolvedConflicts=[dispute])
            return a['hash']
        first,old=self.records[:2]
        decision=decide(0,[first],sha256(b'conflict').hexdigest())
        independent=sha256(b'other claim').hexdigest()
        decide(1,[old],independent)
        self.assertFalse(self.run_check()['blockers'])
        decide(1,[old],decision)
        hold=dict(reviewRequired=True,matched=0,blockers=['verify private records'])
        self.assertEqual(self.run_check(),hold)
        new=dict(old,id='renewed',sha256=proof(b'new proof'),supersedes=old['id'],
                 supersessionEvidence='reviewed renewal',authenticatedAt='2026-12-10T12:00:00Z')
        del new['conflicts']
        self.records.append(new)
        self.request['bindings'][1].update(record=new['id'],sha256=new['sha256'])
        decide(1,[new,old],decision)
        alias=dict(old,id='second use',requirement='unrelated')
        self.assertEqual(self.run_check(self.records+[alias]),hold)
        self.request['bindings'].reverse()
        self.assertEqual(self.run_check([alias]+self.records[::-1]),hold)
        self.request['bindings'].reverse()
        decide(1,[new,old],independent)
        self.assertFalse(self.run_check()['blockers'])
        # Rebuild all adjudication digests so stale signatures cannot
        # explain rejection of a circular or cross-clause dispute.
        for left,right in [(independent,new['sha256']),(new['sha256'],first['sha256']),
                           (old['sha256'],independent),(independent,first['sha256'])]:
            decide(0,[first],left)
            decide(1,[new,old],right)
            self.assertEqual(self.run_check(),hold)
            self.request['bindings'].reverse()
            self.assertEqual(self.run_check(self.records[::-1]),hold)
            self.request['bindings'].reverse()
        decide(1,[new,old],independent)
        decide(0,[first],sha256(b'conflict').hexdigest())
        self.assertFalse(self.run_check()['blockers'])
        # A different, unselected line can also reference these exact bytes.
        unrelated=dict(old,id='unselected',sha256=sha256(b'unseen').hexdigest(),requirement='different')
        self.assertFalse(self.run_check(self.records+[unrelated])['blockers'])
        unrelated['conflicts']=[decision]
        self.assertEqual(self.run_check(self.records+[unrelated]),hold)

    def test_incoming_dispute_holds_clean_selected_chain_without_reading_unselected_proofs(self):
        from unittest.mock import patch
        old=self.records[0]
        replacement=sha256(b'replacement').hexdigest()
        (self.proofs/replacement).write_bytes(b'replacement')
        new=dict(old,id='renewed',sha256=replacement,supersedes=old['id'],
                 supersessionEvidence='verified replacement',authenticatedAt='2026-12-10T12:00:00Z')
        self.records.append(new)
        self.request['bindings'][0].update(record=new['id'],sha256=replacement)
        external=sha256(b'unselected private source').hexdigest()
        other=dict(old,id='other',requirement='other requirement',sha256=external,permissions=[])
        alias=dict(other,id='alias',requirement='separate requirement',conflicts=[sha256(b'other claim').hexdigest()])
        before=self.run_check()
        self.assertFalse(before['blockers'])
        with patch('capabilities.read',wraps=capabilities.read) as read:
            self.assertEqual(self.run_check(self.records+[other,alias]),before)
            for disputed in (new,old,self.records[-2]):
                alias['conflicts']=[disputed['sha256']]
                for records in (self.records+[other,alias],[alias,other]+self.records[::-1]):
                    self.assertEqual(self.run_check(records),dict(reviewRequired=True,matched=0,
                                                                  blockers=['verify private records']))
            self.assertNotIn(self.proofs/external,[call.args[0] for call in read.call_args_list])
