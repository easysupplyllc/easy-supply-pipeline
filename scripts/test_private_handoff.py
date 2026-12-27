import json
import unittest
from hashlib import sha256
from unittest.mock import Mock,patch

import private_handoff as handoff
import test_draft_cells


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.case=c=test_draft_cells.DraftTests()
        self.addCleanup(c.doCleanups)
        c.setUp()
        self.receipt,self.staged=c.run_draft()
        q=c.request['capabilities']['clauses']
        self.event=q['event']
        self.recipient='e'*64
        self.fields={'purpose':'private workbook review v1','event':self.event,'recipient':self.recipient,
                     'revision':q['revision'],'line':q['line'],'path':q['path'],
                     'requestHash':handoff.digest(c.request),'receiptHash':handoff.digest(self.receipt),
                     'workbookHash':sha256(self.staged).hexdigest(),
                     'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}
        self.manifest=json.dumps(self.fields).encode()
        self.pin=sha256(self.manifest).hexdigest()

    def verify(self,**changes):
        c=self.case
        inputs=dict(folder=c.folder,store=c.store,request=c.request,receipt=self.receipt,
                    staged=self.staged,manifest=self.manifest,event=self.event,recipient=self.recipient,
                    current_pin=lambda:self.pin,now=c.now)
        result=handoff.verify(**dict(inputs,**changes))
        self.assertEqual(result,dict(matched=True,filled=2,release=False,reviewRequired=True,blockers=[])
                         if result['matched'] else dict(matched=False,release=False,reviewRequired=True,
                         blockers=['renew independent private handoff']))
        return result['matched']

    def test_single_approved_scope_cannot_gain_unreviewed_fields_or_use_changed_authority(self):
        c=self.case
        q=c.request['capabilities']['clauses']
        facts=dict(event=self.event,revision=q['revision'],recipient=self.recipient,path=q['path'],
                   bidder='Private bidder',partner='Private partner',sourceHash=c.request['mapping']['sha256'],
                   response=q['response'],workbookHash=self.fields['workbookHash'],
                   lines=[dict(line=q['line'],sku='Private product',manufacturer='Private maker')])
        def check(reader,authority=lambda:self.pin):
            result=handoff.compare_approved(c.folder,c.store,c.request,self.receipt,self.staged,self.manifest,
                event=self.event,recipient=self.recipient,current_pin=authority,current_facts=reader,now=c.now)
            self.assertFalse(result['release'])
            self.assertTrue(result['reviewRequired'])
            self.assertEqual(result['pricing'],'withheld')
            self.assertNotIn('Private',json.dumps(result))
            return result
        self.assertTrue(check(lambda:facts)['matched'])
        calls=[]
        def reauthorize():
            calls.append('pin')
            if len(calls)==3:
                facts['lines'][0]['sku']='Private withdrawal'
            return self.pin
        def restoring_reader():
            calls.append('facts')
            facts['lines'][0]['sku']='Private product'
            return facts
        with patch.object(handoff,'matrix',wraps=handoff.matrix) as replay:
            blocked=check(restoring_reader,reauthorize)
            self.assertFalse(blocked['matched'])
            self.assertNotIn('differences',blocked)
            self.assertEqual(calls,['pin','facts','pin'])
            replay.assert_not_called()
        self.assertTrue(check(restoring_reader)['matched'])
        for reader in (None,lambda:None,lambda:dict(facts,signature='Private'),
                       Mock(side_effect=[facts,RuntimeError('Private error')]),
                       lambda:dict(facts,lines=[dict(facts['lines'][0],quantity=1)])):
            self.assertFalse(check(reader)['matched'])
        calls=[]
        def changed():
            calls.append(True)
            if len(calls)==2:
                facts['lines'][0]['sku']='Private replacement'
            return facts
        result=check(changed)
        self.assertEqual(len(calls),2)
        self.assertFalse(result['matched'])
        self.assertNotIn('differences',result)

    def test_independent_authority_checked_on_both_sides_of_rebuild(self):
        reader=Mock(return_value=self.pin)
        self.assertTrue(self.verify(current_pin=reader))
        self.assertEqual(reader.call_args_list,[unittest.mock.call(),unittest.mock.call()])
        for value in [None,True,'a'*64,RuntimeError('private detail')]:
            self.assertFalse(self.verify(current_pin=Mock(side_effect=[self.pin,value])))
        with patch('private_handoff.compare_staged') as build:
            for change in [dict(current_pin=None),dict(current_pin=lambda:True),dict(event='f'*64),
                           dict(recipient='f'*64),dict(staged=self.staged+b'!'),dict(manifest=self.manifest+b' '),
                           dict(receipt=dict(self.receipt,verified=True)),dict(request=dict(self.case.request,pin=self.pin))]:
                self.assertFalse(self.verify(**change))
            build.assert_not_called()

    def test_even_pinned_invalid_scope_expiry_and_ambiguous_json_fail(self):
        for change in [{'from':'2026-12-20T00:00:01Z'},{'until':'2026-12-20T00:00:00Z'},
                       {'until':'2027-04-01T00:00:00Z'},dict(purpose='submit'),dict(line='line2'),
                       dict(path='direct'),dict(revision='c'*64),dict(verified=True),
                       dict(event='f'*64),dict(recipient='f'*64),dict(requestHash='e'*64)]:
            data=json.dumps(dict(self.fields,**change)).encode()
            self.assertFalse(self.verify(manifest=data,current_pin=lambda:sha256(data).hexdigest()))
        data=b'{"line":"other",'+self.manifest[1:]
        self.assertFalse(self.verify(manifest=data,current_pin=lambda:sha256(data).hexdigest()))

    def test_selected_file_replacement_during_final_authorization_blocks_review(self):
        c=self.case
        for binding in c.request['capabilities']['bindings']:
            target=c.store/'evidence'/binding['sha256']
            data=target.read_bytes()
            calls=[]
            def replace():
                calls.append(True)
                if len(calls)==2:
                    target.write_bytes(bytes([data[0]^1])+data[1:])
                return self.pin
            try:
                self.assertFalse(self.verify(current_pin=replace))
                self.assertEqual(len(calls),2)
            finally:
                target.write_bytes(data)
            self.assertTrue(self.verify())

    def test_issuer_changes_while_pin_is_pending(self):
        c=self.case
        # All documents were validated before pin confirmation. Neither
        # a new attempt nor substitution of one issuer file may pass it.
        documents=json.loads((c.folder/'manifest.json').read_bytes())['documents']
        for name in ['issuer.json','attempt.json','manifest.json']+[d['file'] for d in documents]:
            target=c.folder/name
            original=target.read_bytes()
            calls=[]
            def change():
                calls.append(True)
                if len(calls)==2:
                    if name=='issuer.json':
                        target.write_text(json.dumps(dict(json.loads(original),status='withdrawn')))
                    else:
                        target.write_bytes(original[:-1]+bytes([original[-1]^1]))
                return self.pin
            try:
                with self.subTest(name=name):
                    self.assertFalse(self.verify(current_pin=change))
                    self.assertEqual(len(calls),2)
            finally:
                target.write_bytes(original)
        self.assertTrue(self.verify())

    def test_pinned_bundle_cannot_overrule_changed_permission(self):
        path=self.case.store/'records.json'
        records=json.loads(path.read_bytes())
        records[0]['permissions'][0]['event']='f'*64
        path.write_text(json.dumps(records))
        self.assertFalse(self.verify())


if __name__=='__main__':
    unittest.main()
