"""Synthetic private schedules. No trust provider or real procurement data."""
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
import unittest
from unittest.mock import Mock,patch

from openpyxl import load_workbook
import capabilities
import draft_cells
import private_handoff as handoff
import test_draft_cells


class LineTests(unittest.TestCase):
    def setUp(self):
        self.c=c=test_draft_cells.DraftTests()
        self.addCleanup(c.doCleanups)
        c.source_data=test_draft_cells.schedule
        c.setUp()
        self.path=c.store/'records.json'
        original=json.loads(self.path.read_bytes())
        self.records=[]
        self.requests=[]
        for line,row in [('line1','3'),('line2','2')]:
            request=deepcopy(c.request)
            self.requests.append(request)
            proof=request['capabilities']
            proof['skuRevision']='rev-'+line
            q=proof['clauses']
            q['line']=line
            q['entities']['sku']='Product '+line
            for clause in q['clauses']:
                clause.update(line=line,entities=q['entities'])
                if clause['scope']=='sku':
                    clause['subject']=q['entities']['sku']
            for record,b in zip(deepcopy(original),proof['bindings']):
                clause=next(x for x in q['clauses'] if x['id']==b['clause'])
                data=(record['id']+line).encode()
                h=sha256(data).hexdigest()
                (c.store/'evidence'/h).write_bytes(data)
                record.update(id=record['id']+line,sku=q['entities']['sku'],sha256=h,skuRevision=proof['skuRevision'])
                b.update(record=record['id'],sha256=h,skuRevision=proof['skuRevision'],
                         recencyEvidence='verified',authenticationNotBefore='2026-11-29T12:00:00Z',
                         clauseDigest=sha256(json.dumps(clause,sort_keys=True).encode()).hexdigest())
                record['permissions'][0].update(line=line,revision=q['revision'],clause=b['clause'],
                    role=b['role'],through=b['requiredThrough'],skuRevision=proof['skuRevision'])
                self.records.append(record)
            m=request['mapping']
            m['line']=line
            m['fields'][0].update(header='C1',cell='C'+row)
            m['fields'][1].update(header='B1',cell='B'+row)
        self.path.write_text(json.dumps(self.records))
        for request in self.requests:
            review=capabilities.check(c.folder,c.store,request['capabilities'],c.now)
            self.assertFalse(review['blockers'])
            request['mapping']['evidenceDigest']=review['digest']

    def build(self,items=None):
        c=self.c
        return draft_cells.prepare(c.folder,c.store,self.requests if items is None else items,c.now)

    def test_only_exact_lines_staged_once(self):
        report,data=self.build()
        self.assertEqual(report['filled'],4)
        self.assertFalse(report['release'])
        self.assertEqual(list(load_workbook(BytesIO(data)).active.values),[
            ('Line','Manufacturer','SKU'),('line2','Private maker','Product line2'),
            ('line1','Private maker','Product line1'),('line3',None,None)])
        self.assertEqual(data,self.build(self.requests[::-1])[1])
        c=self.c
        for items in [self.requests[::-1],self.requests[:1],[],self.requests*7,self.requests[:1]*2]:
            check=draft_cells.compare_staged(c.folder,c.store,items,report,data,c.now)
            self.assertFalse(check['matched'])
        for change in [dict(sheet='Other'),dict(line='line3'),dict(sha256='a'*64),
                       dict(fields=self.requests[0]['mapping']['fields']),dict(evidenceDigest='e'*64)]:
            items=deepcopy(self.requests)
            items[1]['mapping'].update(change)
            self.assertIsNone(self.build(items)[1])
        items=deepcopy(self.requests)
        items[1]['mapping']['fields'][1]['role']='signature'
        self.assertIsNone(self.build(items)[1])

    def test_late_mapping_change_or_workbook_replacement_discards_everything(self):
        original=draft_cells._patch
        def changed(*args):
            data=original(*args)
            self.requests[0]['mapping']['fields'].reverse()
            return data
        with patch('draft_cells._patch',side_effect=changed):
            self.assertIsNone(self.build()[1])
        self.c.source.write_bytes(b'changed')
        self.assertIsNone(self.build()[1])

    def test_change_to_one_grant_during_render_blocks_all_rows(self):
        original=draft_cells._patch
        for edit in ['revoked','expired','replaced','borrowed']:
            def change(*args):
                data=original(*args)
                rows=deepcopy(self.records)
                r=rows[0]
                if edit=='revoked':
                    r['revoked']=True
                if edit=='expired':
                    r['permissions'][0]['through']='2027-04-01T11:59:59Z'
                if edit=='borrowed':
                    r['permissions'][0]['line']='line2'
                if edit=='replaced':
                    rows.append(dict(r,id='replacement',supersedes=r['id'],sha256='d'*64,
                                     authenticatedAt='2026-12-12T12:00:00Z',supersessionEvidence='updated'))
                self.path.write_text(json.dumps(rows))
                return data
            self.path.write_text(json.dumps(self.records))
            with patch('draft_cells._patch',side_effect=change) as render:
                report,data=self.build()
                render.assert_called_once()
                self.assertIsNone(data)
                self.assertEqual(report,dict(reviewRequired=True,release=False,filled=0,
                                             blockers=['renew review after change']))

    def test_one_pin_for_entire_review_and_no_partial_disclosure(self):
        receipt,staged=self.build()
        c=self.c
        q=self.requests[0]['capabilities']['clauses']
        fields={'purpose':'private workbook review v2','event':q['event'],'recipient':'e'*64,
                'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
                'requestHash':handoff.digest(self.requests),'receiptHash':handoff.digest(receipt),
                'workbookHash':sha256(staged).hexdigest(),
                'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}
        def check(change=None,withdraw=False,expire=False):
            raw=json.dumps(dict(fields,**(change or {}))).encode()
            pin=sha256(raw).hexdigest()
            reader=Mock(side_effect=[pin,None if withdraw else pin])
            with patch('private_handoff.datetime') as clock:
                clock.now.side_effect=[c.now,capabilities.instant(fields['until']) if expire else c.now]
                result=handoff.verify(c.folder,c.store,self.requests,receipt,staged,raw,event=q['event'],
                                      recipient=fields['recipient'],current_pin=reader)
            self.assertFalse(result['release'])
            self.assertTrue(result['reviewRequired'])
            self.assertNotIn('Private',json.dumps(result))
            if result['matched']:
                self.assertEqual(result['filled'],4)
            else:
                self.assertNotIn('filled',result)
            return result['matched']
        self.assertTrue(check())
        self.assertFalse(check(withdraw=True))
        self.assertFalse(check(expire=True))
        for edit in [dict(lines=['line2','line1']),dict(lines=['line1']),dict(recipient='b'*64),
                     dict(purpose='private workbook review v1')]:
            self.assertFalse(check(edit))
        self.records[-1]['revoked']=True
        self.path.write_text(json.dumps(self.records))
        self.assertFalse(check())
