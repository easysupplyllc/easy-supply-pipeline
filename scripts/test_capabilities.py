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
