import json
import tempfile
import unittest
from copy import deepcopy
from hashlib import sha256
from pathlib import Path

import fitz
import clauses
import revisions


class Clauses(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder=self.folder=Path(tmp.name)
        with fitz.open() as doc:
            for scope in clauses.scopes:
                doc.new_page().insert_text((50,50),'Synthetic clause for '+scope)
            data=doc.tobytes()
        h=self.h=sha256(data).hexdigest()
        self.pdf=folder/(h+'.pdf')
        self.pdf.write_bytes(data)
        base=dict(event='a'*64,key='b'*24,code='TEST',page='https://example.org/test')
        m=dict(base,status='new',documents=[dict(sha256=h,size=len(data),file=self.pdf.name)])
        for name in ('manifest','attempt'):
            (folder/(name+'.json')).write_text(json.dumps(m))
        issuer=dict(base,status='open',inventoryChecked=True,listingHash='c'*64,
                    references=[dict(id='notice',kind='notice',locator='file',sha256=h,controlling=True)])
        (folder/'issuer.json').write_text(json.dumps(issuer))
        matrix=revisions.matrix(folder,issuer)
        entities=dict(bidder='Private bidder',manufacturer='Private maker',partner='Private partner',sku='Private product')
        binding=dict(line='line1',path='partner',entities=entities,revision=matrix['revision'])
        rows=[dict(binding,id=str(i),scope=s,subject=entities.get(s),source='notice',sha256=h,page=i,
                   excerpt='Synthetic clause for '+s,reviewed=True,basis='Private evidence',
                   status='not applicable' if s=='approvals' else 'supported') for i,s in enumerate(clauses.scopes,1)]
        self.request=dict(binding,event=base['event'],key=base['key'],inventoryChecked=True,clauses=rows,
                          reviewedSources=dict(notice=dict(sha256=h,pages=len(rows),visual=True,fullText=True)))

    def run_check(self,request=None):
        return clauses.check(self.folder,request or self.request)

    def test_all_scopes_private_and_digest_bound(self):
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertTrue(result['reviewRequired'])
        self.assertNotIn('Private',json.dumps(result))
        self.request['clauses'][0]['basis']='New evidence'
        self.assertNotEqual(result['digest'],self.run_check()['digest'])

    def test_no_substitution_or_unsupported_dispositions(self):
        for override in [dict(page=2),dict(page=True),dict(subject='Private partner'),dict(path='direct'),
                         dict(revision='0'*64),dict(line='line2'),dict(reviewed=False),dict(id='2'),
                         dict(sha256='0'*64),dict(source='attachment'),dict(excerpt='Not found on this page'),
                         dict(status='not applicable'),dict(basis=''),dict(status='pending')]:
            q=deepcopy(self.request)
            q['clauses'][0].update(override)
            self.assertIn('bidder',self.run_check(q)['missing'],override)
        self.request['clauses'][6]['status']='supported'
        self.assertIn('human approval required',self.run_check()['blockers'])
        self.request['clauses'].pop()
        self.assertIn('route',self.run_check()['missing'])

    def test_corrupt_stale_unreviewed_and_incomplete(self):
        for override in [dict(pages=1),dict(visual=False),dict(fullText=False),dict(sha256='f'*64)]:
            q=deepcopy(self.request)
            q['reviewedSources']['notice'].update(override)
            self.assertIn('verify PDF evidence' if 'pages' in override else 'verify controlling document',self.run_check(q)['blockers'])
        self.assertFalse(self.run_check(dict(self.request,revision='0'*64))['rows'])
        self.pdf.write_bytes(b'changed')
        self.assertIn('damaged cache',self.run_check()['blockers'])
        (self.folder/'attempt.json').write_text('{}')
        self.assertIn('incomplete retrieval',self.run_check()['blockers'])
