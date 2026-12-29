"""Synthetic private schedules. No trust provider or real procurement data."""
from copy import copy,deepcopy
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

    def share_product(self):
        case=self
        a,b=(r['capabilities'] for r in case.requests)
        # One manufacturer product on independently reviewed delivery
        # lines. Keep different descriptions, quantities and grants.
        b['skuRevision']=a['skuRevision']
        q=b['clauses']
        q['entities']['sku']=a['clauses']['entities']['sku']
        for clause in q['clauses']:
            clause.update(entities=q['entities'])
            if clause['scope']=='sku':
                clause['subject']=q['entities']['sku']
        records={r['id']:r for r in case.records}
        selected=[]
        for original,binding in zip(a['bindings'],b['bindings']):
            target=records[original['record']]
            selected.append(target)
            grant=records[binding['record']]['permissions'][0]
            grant['skuRevision']=b['skuRevision']
            target['permissions'].append(grant)
            clause=next(x for x in q['clauses'] if x['id']==binding['clause'])
            binding.update(record=target['id'],sha256=target['sha256'],skuRevision=b['skuRevision'],
                clauseDigest=sha256(json.dumps(clause,sort_keys=True).encode()).hexdigest())
        case.records=selected
        case.path.write_text(json.dumps(selected))
        for item in case.requests:
            c=case.c
            review=capabilities.check(c.folder,c.store,item['capabilities'],c.now)
            self.assertFalse(review['blockers'])
            item['mapping']['evidenceDigest']=review['digest']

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

    def test_shared_proof_needs_separate_dispositions_across_clauses_and_lines(self):
        c=self.c
        decisions=[]
        by_id={r['id']:r for r in self.records}
        for request in self.requests:
            proof=request['capabilities']
            q=proof['clauses']
            bindings=[b for b in proof['bindings'] if b['role']=='manufacturer']
            self.assertEqual(len(bindings),2)
            for b in bindings:
                record=by_id[b['record']]
                b['sha256']=record['sha256']=bindings[0]['sha256']
                record['conflicts']=[sha256(b'disputed term').hexdigest()]
                raw=('private decision '+record['id']).encode()
                h=sha256(raw).hexdigest()
                (c.store/'evidence'/h).write_bytes(raw)
                b['adjudication']=dict(event=q['event'],revision=q['revision'],line=q['line'],path=q['path'],
                    bidder=q['entities']['bidder'],clause=b['clause'],clauseDigest=b['clauseDigest'],role=b['role'],
                    recordDigest=sha256(json.dumps(record,sort_keys=True).encode()).hexdigest(),
                    through=b['requiredThrough'],decision='retain for private review',
                    verified=True,at='2026-12-19T11:00:00Z',reviewer='private reviewer',hash=h)
                decisions.append(b['adjudication'])
        def renew():
            self.path.write_text(json.dumps(self.records))
            for request in self.requests:
                checked=capabilities.check(c.folder,c.store,request['capabilities'],c.now)
                self.assertFalse(checked['blockers'])
                request['mapping']['evidenceDigest']=checked['digest']
        renew()
        report,staged=self.build()
        self.assertEqual(report['filled'],4)
        def matches():
            out=draft_cells.compare_staged(c.folder,c.store,self.requests,report,staged,c.now)
            self.assertTrue(out['reviewRequired'])
            self.assertFalse(out['release'])
            self.assertNotIn('private reviewer',json.dumps(out))
            return out['matched']
        self.assertTrue(matches())
        # An unselected declaration introduced after staging must not
        # borrow a selected disposition or require its own file to be read.
        external=sha256(b'outside evidence').hexdigest()
        alien=dict(self.records[0],id='outside',permissions=[],requirement='another line',
                   sha256=external,conflicts=[sha256(b'unrelated').hexdigest()])
        with patch('capabilities.read',wraps=capabilities.read) as read:
            for order in [self.records+[alien],[alien]+self.records[::-1]]:
                for digest in [None,self.records[0]['sha256'],decisions[-1]['hash'],None]:
                    alien['conflicts']=[digest or sha256(b'unrelated').hexdigest()]
                    self.path.write_text(json.dumps(order))
                    self.assertEqual(matches(),digest is None)
                    self.assertEqual(json.loads(self.path.read_bytes()),order)
            self.assertNotIn(c.store/'evidence'/external,[call.args[0] for call in read.call_args_list])
        renew()
        original=decisions[-1]['hash']
        q=self.requests[0]['capabilities']['clauses']
        manifest=json.dumps({'purpose':'private workbook review v2','event':q['event'],'recipient':'e'*64,
            'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
            'requestHash':handoff.digest(self.requests),'receiptHash':handoff.digest(report),
            'workbookHash':sha256(staged).hexdigest(),
            'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}).encode()
        target=c.store/'evidence'/original
        content=target.read_bytes()
        calls=[]
        def authorize():
            calls.append(True)
            if len(calls)==2:
                target.write_bytes(b'replaced decision')
            return sha256(manifest).hexdigest()
        result=handoff.verify(c.folder,c.store,self.requests,report,staged,manifest,event=q['event'],
                              recipient='e'*64,current_pin=authorize,now=c.now)
        self.assertEqual(len(calls),2)
        self.assertFalse(result['matched'])
        self.assertFalse(result['release'])
        self.assertNotIn('filled',result)
        target.write_bytes(content)
        decisions[-1]['hash']=decisions[0]['hash']
        renew()  # Each line alone still passes. The combined batch must fail.
        for rows in (self.requests,self.requests[::-1]):
            held,data=self.build(rows)
            self.assertIsNone(data)
            self.assertEqual(held,dict(reviewRequired=True,release=False,filled=0,blockers=['refresh private evidence']))
        decisions[-1]['hash']=original
        renew()
        self.assertTrue(matches())
        target=next(r for r in self.records if r['role']=='manufacturer')
        replacement=dict(target,id='new',supersedes=target['id'],sha256='c'*64,
                         authenticatedAt='2026-12-19T12:00:00Z',supersessionEvidence='new')
        for rows in [self.records+[replacement],self.records+[dict(target,id='alias',requirement='other',revoked=True)]]:
            self.path.write_text(json.dumps(rows))
            self.assertFalse(matches())
        renew()
        self.assertTrue(matches())
        (c.store/'evidence'/original).write_bytes(b'changed decision')
        self.assertFalse(matches())

    def test_final_pin_cannot_mask_incoming_dispute_against_renewed_predecessor(self):
        c=self.c
        old=self.records[0]
        raw=b'current support'
        h=sha256(raw).hexdigest()
        (c.store/'evidence'/h).write_bytes(raw)
        new=dict(old,id='renewed',sha256=h,supersedes=old['id'],supersessionEvidence='documented',
                 authenticatedAt='2026-12-19T12:00:00Z')
        self.records.append(new)
        proof=self.requests[0]['capabilities']
        proof['bindings'][0].update(record=new['id'],sha256=h)
        self.path.write_text(json.dumps(self.records))
        review=capabilities.check(c.folder,c.store,proof,c.now)
        self.assertFalse(review['blockers'])
        self.requests[0]['mapping']['evidenceDigest']=review['digest']
        receipt,staged=self.build()
        q=proof['clauses']
        manifest=json.dumps({'purpose':'private workbook review v2','event':q['event'],'recipient':'e'*64,
            'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
            'requestHash':handoff.digest(self.requests),'receiptHash':handoff.digest(receipt),
            'workbookHash':sha256(staged).hexdigest(),
            'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}).encode()
        pin=sha256(manifest).hexdigest()
        external=sha256(b'unselected').hexdigest()
        other=dict(old,id='outside',requirement='other claim',permissions=[],sha256=external,
                   conflicts=[old['sha256']])
        def verify(records,late=False):
            self.path.write_text(json.dumps(records))
            calls=[]
            def authority():
                calls.append(True)
                if late and len(calls)==2:
                    self.path.write_text(json.dumps([other]+records))
                return pin
            result=handoff.verify(c.folder,c.store,self.requests,receipt,staged,manifest,event=q['event'],
                                  recipient='e'*64,current_pin=authority,now=c.now)
            self.assertFalse(result['release'])
            if late:
                self.assertEqual(len(calls),2)
            if not result['matched']:
                self.assertNotIn('filled',result)
            return result['matched']
        with patch('capabilities.read',wraps=capabilities.read) as read:
            self.assertTrue(verify(self.records))
            self.assertFalse(verify(self.records+[other]))
            self.assertFalse(verify(self.records,True))
            self.assertTrue(verify([dict(other,conflicts=['b'*64])]+self.records))
            self.assertNotIn(c.store/'evidence'/external,[call.args[0] for call in read.call_args_list])

    def test_one_pin_for_entire_review_and_no_partial_disclosure(self):
        receipt,staged=self.build()
        c=self.c
        q=self.requests[0]['capabilities']['clauses']
        fields={'purpose':'private workbook review v2','event':q['event'],'recipient':'e'*64,
                'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
                'requestHash':handoff.digest(self.requests),'receiptHash':handoff.digest(receipt),
                'workbookHash':sha256(staged).hexdigest(),
                'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}
        def check(change=None,withdraw=False,expire=False,late=False):
            raw=json.dumps(dict(fields,**(change or {}))).encode()
            pin=sha256(raw).hexdigest()
            reader=Mock(side_effect=[pin,None if withdraw else pin])
            with patch('private_handoff.datetime') as clock:
                end=capabilities.instant(fields['until'])
                clock.now.side_effect=[c.now,end if expire else c.now,end if late else c.now]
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
        self.assertFalse(check(late=True))
        for edit in [dict(lines=['line2','line1']),dict(lines=['line1']),dict(recipient='b'*64),
                     dict(purpose='private workbook review v1')]:
            self.assertFalse(check(edit))
        # An unchecked alias does not alter the selected record digest.
        # Revalidate the whole chain even with an otherwise valid pin.
        last=self.records[-1]
        alias=dict(last,id='shadow',requirement='another',skuRevision='stale')
        for rows in [self.records+[alias],[alias]+self.records]:
            self.path.write_text(json.dumps(rows))
            self.assertFalse(check())
            held,data=self.build()
            self.assertIsNone(data)
            self.assertEqual(held,dict(reviewRequired=True,release=False,filled=0,blockers=['refresh private evidence']))
        self.path.write_text(json.dumps(self.records))
        self.assertTrue(check())
        self.records[-1]['revoked']=True
        self.path.write_text(json.dumps(self.records))
        self.assertFalse(check())


def described(change=None):
    from openpyxl import Workbook
    from openpyxl.styles import Protection
    book=Workbook()
    sheet=book.active
    sheet.append(['Line','Item Description','Manufacturer','SKU'])
    for row,line in enumerate(('line2','line1','line3'),2):
        sheet.append([line,'Private item & size – '+line])
        for col in 'CD':
            sheet[col+str(row)].protection=Protection(locked=False)
    if change:
        change(sheet)
    data=BytesIO()
    book.save(data)
    return data.getvalue()


class DescriptionTests(unittest.TestCase):
    def setUp(self):
        case=self.case=LineTests()
        self.addCleanup(case.doCleanups)
        with patch('test_draft_cells.schedule',described):
            case.setUp()
        for item in case.requests:
            m=item['mapping']
            row=m['fields'][0]['cell'][1:]
            m['fields'][0].update(cell='D'+row,header='D1')
            m['fields'][1].update(cell='C'+row,header='C1')
            m['description']=dict(header='B1',label='Item Description',cell='B'+row,
                sha256=sha256(('Private item & size – '+m['line']).encode()).hexdigest())

    def test_bound_descriptions_survive_in_order_and_are_never_written(self):
        case=self.case
        c=case.c
        receipt,data=case.build()
        self.assertEqual(receipt['filled'],4)
        self.assertFalse(receipt['release'])
        self.assertNotIn('Private',json.dumps(receipt))
        self.assertEqual(data,case.build(case.requests[::-1])[1])
        sheet=load_workbook(BytesIO(data)).active
        self.assertEqual(list(sheet.values),[
            ('Line','Item Description','Manufacturer','SKU'),
            ('line2','Private item & size – line2','Private maker','Product line2'),
            ('line1','Private item & size – line1','Private maker','Product line1'),
            ('line3','Private item & size – line3',None,None)])
        def check():
            return draft_cells.compare_staged(c.folder,c.store,case.requests,receipt,data,c.now)['matched']
        self.assertTrue(check())
        self.assertEqual(case.build(case.requests[0])[0]['filled'],2)
        case.requests[1]['mapping']['description']['sha256']=case.requests[0]['mapping']['description']['sha256']
        self.assertFalse(check())
        self.assertIsNone(case.build()[1])

    def test_shifted_hidden_and_borrowed_description_fail_closed(self):
        case=self.case
        item=case.requests[0]
        m=item['mapping']
        entities=item['capabilities']['clauses']['entities']
        for edit in [dict(header='B2'),dict(cell='B2'),dict(label='Description'),dict(value='free text')]:
            changed=deepcopy(case.requests)
            changed[0]['mapping']['description'].update(edit)
            self.assertIsNone(case.build(changed)[1])
        bad=deepcopy(case.requests)
        del bad[1]['mapping']['description']
        self.assertIsNone(case.build(bad)[1])
        for change in [lambda s:setattr(s.column_dimensions['B'],'hidden',True),
                       lambda s:setattr(s.row_dimensions[3],'height',0),
                       lambda s:setattr(s.sheet_format,'defaultColWidth',0),
                       lambda s:s.column_dimensions.group('A','B',hidden=True),
                       lambda s:setattr(s['B4'],'protection',copy(s["C4"].protection)),
                       lambda s:setattr(s['B4'],'value',None),
                       lambda s:setattr(s['B2'],'value','=B3'),
                       lambda s:setattr(s['B3'],'number_format',';;;'),
                       lambda s:setattr(s['B3'],'value','Different'),
                       lambda s:setattr(s['A3'],'value','line2'),
                       lambda s:setattr(s['B1'],'value','Signature')]:
            with self.subTest(line=change.__code__.co_firstlineno),self.assertRaises(ValueError):
                draft_cells.patch(described(change),m,entities)

    def test_description_cannot_be_used_as_a_side_label(self):
        m=dict(sheet='Sheet',fields=[dict(role='sku',label='SKU',cell='C3')])
        data=described(lambda s:setattr(s['B3'],'value','SKU'))
        with self.assertRaises(ValueError):
            draft_cells.patch(data,m,{'sku':'Secret'})


def quantified(change=None):
    def add(sheet):
        sheet.insert_cols(3,2)
        sheet['C1']='Quantity'
        sheet['D1']='Unit of Measure'
        for n in range(2,5):
            sheet['C'+str(n)]=n*100
            sheet['D'+str(n)]='EA'
        if change:
            change(sheet)
    return described(add)


class QuantityTests(unittest.TestCase):
    def setUp(self):
        case=self.case=LineTests()
        self.addCleanup(case.doCleanups)
        with patch('test_draft_cells.schedule',quantified):
            case.setUp()
        for item in case.requests:
            m=item['mapping']
            row=m['fields'][0]['cell'][1:]
            m['fields'][0].update(cell='F'+row,header='F1')
            m['fields'][1].update(cell='E'+row,header='E1')
            m['description']=dict(header='B1',label='Item Description',cell='B'+row,
                sha256=sha256(('Private item & size – '+m['line']).encode()).hexdigest())
            m['quantity']=dict(header='C1',cell='C'+row,label='Quantity',value=int(row)*100)
            m['unit']=dict(header='D1',cell='D'+row,label='Unit of Measure',value='EA')

    def routed_case(self,addresses,equal=False):
        def routed(change=None):
            def add(sheet):
                sheet.insert_cols(5)
                sheet['E1']='Ship To'
                if equal:
                    sheet['C3']=200
                for i,address in enumerate(addresses,2):
                    sheet['E'+str(i)]=address
                if change:
                    change(sheet)
            return quantified(add)
        case=LineTests()
        self.addCleanup(case.doCleanups)
        with patch('test_draft_cells.schedule',routed):
            case.setUp()
        for item,source in zip(case.requests,self.case.requests):
            m=item['mapping']
            m.update({k:deepcopy(source['mapping'][k]) for k in ('description','quantity','unit')})
            row=m['quantity']['cell'][1:]
            if equal:
                m['quantity']['value']=200
            value=addresses[int(row)-2]
            m['destination']=dict(header='E1',label='Ship To',cell='E'+row,value=value,
                                  sha256=sha256(value.encode()).hexdigest())
            m['fields'][0].update(header='G1',cell='G'+row)
            m['fields'][1].update(header='F1',cell='F'+row)
        return case,routed

    def test_identical_each_routes_keep_line_grants_and_original_continuation(self):
        case,_=self.routed_case(['East Dock','East Dock','North Dock'],equal=True)
        case.share_product()
        c=case.c
        path=c.folder/'issuer.json'
        issuer=json.loads(path.read_bytes())
        current=json.loads((c.folder/'manifest.json').read_bytes())
        current.update(checked=1797725100,listingHash=issuer['listingHash'])
        for doc,reference in zip(current['documents'],issuer['references']):
            doc['sourceId']=reference['id']
        prior=deepcopy(current)
        prior.update(status='incomplete',budgetStop=True,checked=current['checked']-900)
        content=json.dumps(prior,sort_keys=True).encode()
        ref=sha256(content).hexdigest()
        archive=c.folder/(ref+'.receipt.json')
        archive.write_bytes(content)
        current.update(resumedFrom=ref,started=prior['checked'])
        form=current['documents'][1]
        form['carriedFrom']=prior['checked']
        for filename in ['manifest.json','attempt.json']:
            (c.folder/filename).write_text(json.dumps(current))
        issuer['verifiedContinuation']=dict(receipt=ref,files={'form':form['sha256']})
        path.write_text(json.dumps(issuer))
        receipt,staged=case.build()
        self.assertEqual(receipt['filled'],4)
        sheet=load_workbook(BytesIO(staged)).active
        self.assertEqual([(r[0],*r[2:]) for r in list(sheet.values)[1:]],[
            ('line2',200,'EA','East Dock','Private maker','Product line1'),
            ('line1',200,'EA','East Dock','Private maker','Product line1'),
            ('line3',400,'EA','North Dock',None,None)])
        q=case.requests[0]['capabilities']['clauses']
        manifest=json.dumps({'purpose':'private workbook review v2','event':q['event'],'recipient':'e'*64,
            'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
            'requestHash':handoff.digest(case.requests),'receiptHash':handoff.digest(receipt),
            'workbookHash':sha256(staged).hexdigest(),
            'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}).encode()
        def verify(edit=None):
            calls=[]
            def authority():
                calls.append(True)
                if len(calls)==2 and edit:
                    edit()
                return sha256(manifest).hexdigest()
            result=handoff.verify(c.folder,c.store,case.requests,receipt,staged,manifest,
                                  event=q['event'],recipient='e'*64,current_pin=authority,now=c.now)
            if edit:
                self.assertEqual(len(calls),2)
            self.assertFalse(result['release'])
            self.assertTrue(result['reviewRequired'])
            self.assertNotIn('Dock',json.dumps(result))
            if not result['matched']:
                self.assertNotIn('filled',result)
            return result['matched']
        self.assertTrue(verify())
        # Same text and counts never allow borrowed cells or a pooled sum.
        for key in ('quantity','destination','unit','fields'):
            changed=deepcopy(case.requests)
            a,b=[r['mapping'] for r in changed]
            a[key],b[key]=b[key],a[key]
            self.assertIsNone(case.build(changed)[1])
        pooled=deepcopy(case.requests)
        pooled[0]['mapping']['quantity']['value']=400
        self.assertIsNone(case.build(pooled)[1])
        for line in (0,1):
            changed=deepcopy(case.records)
            changed[0]['permissions'].pop(line)
            case.path.write_text(json.dumps(changed))
            self.assertFalse(verify())
            self.assertIsNone(case.build()[1])
            case.path.write_text(json.dumps(case.records))
        for target,replacement in [
                (path,json.dumps(dict(issuer,inventoryChecked=False)).encode()),
                (path,json.dumps(dict(issuer,status='withdrawn')).encode()),
                (archive,b'{"status":"withdrawn",'+content[1:]),
                (archive,json.dumps(dict(prior,checked=0)).encode()),
                (archive,content+b' ')]:
            with self.subTest(file=target.suffix,size=len(replacement)):
                before=target.read_bytes()
                try:
                    self.assertFalse(verify(lambda:target.write_bytes(replacement)))
                finally:
                    target.write_bytes(before)
        self.assertTrue(verify())

        # During the nested workbook replay a separate manifest stamp
        # can coincide with replacement of the open receipt. Even a
        # restored caller grant at descriptor close must not allow a
        # second provider lookup or an independently staged draft.
        import os
        opening,closing,lookup=os.open,os.close,type(archive).lstat
        for mode in ('receipt','grant','both'):
            for broken in (False,True):
                grant={'reviewed':True}
                facts=Mock(return_value=grant)
                authority=Mock(return_value=sha256(manifest).hexdigest())
                pending=set()
                events=[]
                nested=[]
                rebuild=handoff.compare_staged
                def compare(*args):
                    nested.append(True)
                    try:
                        return rebuild(*args)
                    finally:
                        nested.pop()
                def start(p,*args):
                    fd=opening(p,*args)
                    if nested and p==archive:
                        pending.add(fd)
                    return fd
                def stamp(p):
                    before=lookup(p)
                    if pending and not events and p==c.folder/'manifest.json':
                        events.append('stamp')
                        if mode!='grant':
                            tmp=archive.with_suffix('.new')
                            tmp.write_bytes(content)
                            tmp.replace(archive)
                        if mode!='receipt':
                            grant['reviewed']=1
                    return before
                def end(fd):
                    closing(fd)
                    if fd in pending:
                        pending.remove(fd)
                        events.append('close')
                        grant['reviewed']=True
                        if broken:
                            raise OSError('private receipt close')
                with self.subTest(mode=mode,broken=broken),patch.object(os,'open',start), \
                        patch.object(os,'close',end),patch.object(type(archive),'lstat',stamp), \
                        patch.object(handoff,'compare_staged',side_effect=compare):
                    result=handoff.compare_approved(c.folder,c.store,case.requests,receipt,staged,manifest,
                        event=q['event'],recipient='e'*64,current_pin=authority,current_facts=facts,now=c.now)
                    self.assertEqual(events,['stamp','close'])
                    self.assertFalse(pending)
                    self.assertEqual((authority.call_count,facts.call_count),(1,1))
                    self.assertEqual(result,dict(reviewRequired=True,release=False,matched=False,pricing='withheld',
                        blockers=['renew independent private handoff']))
        self.assertTrue(verify())

    def test_each_only_delivery_cannot_be_reinterpreted_as_pack_or_shifted(self):
        addresses=['East Dock – 1','West Dock – 2','North Dock – 3']
        case,routed=self.routed_case(addresses)
        receipt,data=case.build()
        self.assertEqual(receipt['filled'],4)
        self.assertTrue(receipt['reviewRequired'])
        self.assertFalse(receipt['release'])
        self.assertNotIn('Dock',json.dumps(receipt))
        self.assertEqual(case.build(case.requests[::-1])[1],data)
        self.assertEqual([r[2:] for r in list(load_workbook(BytesIO(data)).active.values)[1:]],[
            (200,'EA',addresses[0],'Private maker','Product line2'),
            (300,'EA',addresses[1],'Private maker','Product line1'),
            (400,'EA',addresses[2],None,None)])
        def matches():
            c=case.c
            return draft_cells.compare_staged(c.folder,c.store,case.requests,receipt,data,c.now)['matched']
        self.assertTrue(matches())
        m=case.requests[0]['mapping']
        actual=m.pop('destination')
        self.assertIsNone(case.build()[1])
        for bad in [case.requests[1]['mapping']['destination'],dict(actual,header='F1'),
                    dict(actual,value=addresses[0]),dict(actual,sha256='0'*64)]:
            m['destination']=bad
            self.assertFalse(matches())
        m['destination']=actual
        entities=case.requests[0]['capabilities']['clauses']['entities']
        for edit in [lambda s:setattr(s['D4'],'value','Case'),lambda s:setattr(s['E1'],'value','Each per Case'),
                     lambda s:setattr(s['E4'],'value','=E2'),lambda s:setattr(s['E3'],'value',addresses[0]),
                     lambda s:setattr(s.column_dimensions['E'],'hidden',True)]:
            with self.assertRaises(ValueError):
                draft_cells.patch(routed(edit),m,entities)
        self.assertTrue(matches())
        # One product, two independent grants and literal delivery sites.
        # Same SKU does not make addresses or private files interchangeable.
        case.share_product()
        receipt,data=case.build()
        self.assertTrue(matches())
        sheet=load_workbook(BytesIO(data)).active
        self.assertEqual([(sheet[f'E{i}'].value,sheet[f'G{i}'].value) for i in (2,3)],
                         [(address,'Product line1') for address in addresses[:2]])
        one,two=[r['mapping'] for r in case.requests]
        one['destination'],two['destination']=two['destination'],one['destination']
        self.assertIsNone(case.build()[1])
        one['destination'],two['destination']=two['destination'],one['destination']
        c=case.c
        paths=[c.store/'evidence'/r['sha256'] for r in case.records[:2]]
        a,b=[path.read_bytes() for path in paths]
        self.assertNotEqual(a,b)
        paths[0].write_bytes(b)
        paths[1].write_bytes(a)
        self.assertFalse(matches())
        paths[0].write_bytes(a)
        paths[1].write_bytes(b)
        self.assertTrue(matches())
        case.records[0]['permissions'].pop()
        case.path.write_text(json.dumps(case.records))
        self.assertFalse(matches())
        case.records[0]['permissions'].clear()
        case.path.write_text(json.dumps(case.records))
        self.assertFalse(matches())

    def test_exact_quantity_and_unit_survive_and_bind_review_per_line(self):
        case=self.case
        c=case.c
        report,data=case.build()
        self.assertEqual(report['filled'],4)
        self.assertTrue(report['reviewRequired'])
        self.assertFalse(report['release'])
        self.assertNotIn('Private',json.dumps(report))
        self.assertEqual(data,case.build(case.requests[::-1])[1])
        sheet=load_workbook(BytesIO(data)).active
        self.assertEqual([r[2:] for r in list(sheet.values)[1:]],[
            (200,'EA','Private maker','Product line2'),(300,'EA','Private maker','Product line1'),
            (400,'EA',None,None)])
        def matches():
            return draft_cells.compare_staged(c.folder,c.store,case.requests,report,data,c.now)['matched']
        self.assertTrue(matches())
        for key,value in [('quantity',300.0),('quantity','300'),('quantity',200),('unit','Each'),('unit','case')]:
            items=deepcopy(case.requests)
            items[0]['mapping'][key]['value']=value
            self.assertIsNone(case.build(items)[1])
        del case.requests[0]['mapping']['unit']
        self.assertFalse(matches())
        self.assertIsNone(case.build()[1])

    def test_reject_formulas_packs_shifted_rows_and_hidden_or_unlocked_counts(self):
        item=self.case.requests[0]
        m=item['mapping']
        entities=item['capabilities']['clauses']['entities']
        for change in [lambda s:s.insert_rows(2),lambda s:setattr(s['C3'],'value','=C2+100'),
                       lambda s:setattr(s['C3'],'value','300'),lambda s:setattr(s['C4'],'value',0),
                       lambda s:setattr(s['C4'],'value',True),lambda s:setattr(s['C4'],'value',3.5),
                       lambda s:setattr(s['D4'],'value','CASE 12'),lambda s:setattr(s['D3'],'value','Each'),
                       lambda s:setattr(s['C3'],'number_format','0%'),lambda s:setattr(s['C1'],'value','Unit Price'),
                       lambda s:setattr(s['D2'],'protection',copy(s['F2'].protection)),
                       lambda s:setattr(s['C2'],'protection',copy(s['E2'].protection)),
                       lambda s:setattr(s.row_dimensions[3],'hidden',True),
                       lambda s:setattr(s.column_dimensions['D'],'hidden',True)]:
            with self.subTest(line=change.__code__.co_firstlineno),self.assertRaises(ValueError):
                draft_cells.patch(quantified(change),m,entities)


def case_schedule(change=None):
    def add(sheet):
        sheet.insert_cols(5)
        sheet['E1']='Each per Case'
        for n in range(2,5):
            sheet['D'+str(n)]='CS'
            sheet['E'+str(n)]=n*12
        if change:
            change(sheet)
    return quantified(add)


class CaseScheduleTests(unittest.TestCase):
    schedule=staticmethod(case_schedule)

    def setUp(self):
        case=self.case=LineTests()
        self.addCleanup(case.doCleanups)
        with patch('test_draft_cells.schedule',self.schedule):
            case.setUp()
        for item in case.requests:
            m=item['mapping']
            row=m['fields'][0]['cell'][1:]
            m['fields'][0].update(cell='G'+row,header='G1')
            m['fields'][1].update(cell='F'+row,header='F1')
            m['description']=dict(header='B1',label='Item Description',cell='B'+row,
                sha256=sha256(('Private item & size – '+m['line']).encode()).hexdigest())
            m['quantity']=dict(header='C1',cell='C'+row,label='Quantity',value=int(row)*100)
            m['unit']=dict(header='D1',cell='D'+row,label='Unit of Measure',value='CS')
            m['eachPerCase']=dict(header='E1',cell='E'+row,label='Each per Case',value=int(row)*12)

    def test_preserve_each_count_case_quantity_and_unselected_rows_without_conversion(self):
        case=self.case
        c=case.c
        receipt,data=case.build()
        self.assertTrue(receipt['reviewRequired'])
        self.assertFalse(receipt['release'])
        self.assertEqual(receipt['filled'],4)
        self.assertNotIn('Private',json.dumps(receipt))
        self.assertEqual(data,case.build(case.requests[::-1])[1])
        sheet=load_workbook(BytesIO(data)).active
        self.assertEqual([r[2:] for r in list(sheet.values)[1:]],[
            (200,'CS',24,'Private maker','Product line2'),(300,'CS',36,'Private maker','Product line1'),
            (400,'CS',48,None,None)])
        def matches(items):
            return draft_cells.compare_staged(c.folder,c.store,items,receipt,data,c.now)['matched']
        self.assertTrue(matches(case.requests))
        for edit in [dict(cell='E2'),dict(header='D1'),dict(label='Pack'),dict(value='36'),
                     dict(value=36.0),dict(value=24),dict(value=True),dict(total=10800)]:
            items=deepcopy(case.requests)
            items[0]['mapping']['eachPerCase'].update(edit)
            self.assertIsNone(case.build(items)[1])
            self.assertFalse(matches(items))
        cases=deepcopy(case.requests)
        del cases[1]['mapping']['eachPerCase']
        self.assertIsNone(case.build(cases)[1])
        case.records[-1]['permissions'][0]['line']='line1'
        case.path.write_text(json.dumps(case.records))
        self.assertFalse(matches(case.requests))
        self.assertIsNone(case.build()[1])

    def test_no_implicit_pack_from_text_or_risky_count_fields(self):
        item=self.case.requests[0]
        m=item['mapping']
        entities=item['capabilities']['clauses']['entities']
        for change in [lambda s:setattr(s['E1'],'value','Price per Case'),
                       lambda s:setattr(s['E3'],'value','=12*3'),lambda s:setattr(s['E4'],'value','48'),
                       lambda s:setattr(s['D2'],'value','EA'),lambda s:setattr(s['D3'],'value','Case'),
                       lambda s:setattr(s['E3'],'value',0),lambda s:setattr(s['E2'],'value',True),
                       lambda s:setattr(s['E4'],'value',3.5),lambda s:setattr(s['E4'],'value',1000000000),
                       lambda s:setattr(s['E3'],'number_format','0%'),
                       lambda s:setattr(s['E2'],'protection',copy(s['F2'].protection)),
                       lambda s:setattr(s.column_dimensions['E'],'hidden',True),
                       lambda s:setattr(s['E4'],'value',None),lambda s:setattr(s['E2'],'value','24/case')]:
            with self.subTest(line=change.__code__.co_firstlineno),self.assertRaises(ValueError):
                draft_cells.patch(case_schedule(change),m,entities)


def mixed_schedule(change=None):
    def mix(sheet):
        sheet['D3']='EA'
        sheet['E3']=1
        sheet['D4']='Each'
        sheet['E4']=1
        if change:
            change(sheet)
    return case_schedule(mix)


class MixedScheduleTests(unittest.TestCase):
    def test_three_equal_products_same_dock_keep_separate_grants_and_reviewed_positions(self):
        self.same_dock(False)

    def test_mixed_packs_same_dock_require_independent_unit_price_and_current_grants(self):
        self.same_dock(True)

    def test_split_docks_keep_independent_quantities_across_last_evidence_read(self):
        self.same_dock(True,split=True)

    def test_email_and_physical_checklists_keep_their_own_route_and_line_evidence(self):
        for method in ('email','physical'):
            with self.subTest(method=method):
                self.same_dock(True,split=True,method=method)

    def test_shared_dock_physical_review_keeps_equal_lines_separate(self):
        self.same_dock(True,method='physical')

    def same_dock(self,mixed,split=False,method='portal'):
        fixture=CaseScheduleTests()
        self.addCleanup(fixture.doCleanups)
        def address(row):
            return 'Private receiving dock'+(' '+row if split else '')
        def quantity(row):
            return {'2':175,'3':60,'4':140}[row] if split else 200
        def setup(ws):
            ws.insert_cols(6)
            ws['F1']='Ship To'
            for n in range(2,5):
                ws['C'+str(n)]=quantity(str(n))
                ws['E'+str(n)]=24
                ws['F'+str(n)]=address(str(n))
            if mixed:
                ws['D2']='Each'
                ws['E2']=1
                ws['D4']='CASE'
        fixture.schedule=lambda:case_schedule(setup)
        fixture.setUp()
        case=fixture.case
        c=case.c
        if not mixed:
            case.share_product()
        third=deepcopy(case.requests[0])
        case.requests.append(third)
        proof=third['capabilities']
        q=proof['clauses']
        q['line']=third['mapping']['line']='line3'
        for clause in q['clauses']:
            clause['line']='line3'
        for binding in proof['bindings']:
            record=next(r for r in case.records if r['id']==binding['record'])
            grant=deepcopy(record['permissions'][0])
            grant['line']='line3'
            record['permissions'].append(grant)
            clause=next(x for x in q['clauses'] if x['id']==binding['clause'])
            binding['clauseDigest']=sha256(json.dumps(clause,sort_keys=True).encode()).hexdigest()
        case.path.write_text(json.dumps(case.records))
        original=case.path.read_bytes()
        recipient='e'*64
        for item,row in zip(case.requests,'324',strict=True):
            if method!='portal':
                proof=item['capabilities']
                docs=proof['clauses']
                docs['response']['method']=method
                for clause in docs['clauses']:
                    if 'response' in clause:
                        clause['response']['method']=method
                for binding in proof['bindings']:
                    clause=next(x for x in docs['clauses'] if x['id']==binding['clause'])
                    binding['clauseDigest']=sha256(json.dumps(clause,sort_keys=True).encode()).hexdigest()
            m=item['mapping']
            m['quantity']['value']=quantity(row)
            m['eachPerCase']['value']=1 if mixed and row=='2' else 24
            if mixed:
                m['unit']['value']={'2':'Each','3':'CS','4':'CASE'}[row]
            for field in ('quantity','unit','eachPerCase','description'):
                m[field]['cell']=m[field]['cell'][0]+row
            m['description']['sha256']=sha256(('Private item & size – '+m['line']).encode()).hexdigest()
            m['destination']=dict(cell='F'+row,header='F1',label='Ship To',value=address(row),
                                  sha256=sha256(address(row).encode()).hexdigest())
            m['fields'][0].update(cell='H'+row,header='H1')
            m['fields'][1].update(cell='G'+row,header='G1')
            check=capabilities.check(c.folder,c.store,item['capabilities'],c.now)
            self.assertFalse(check['blockers'])
            m['evidenceDigest']=check['digest']
        def make(items):
            receipt,staged=case.build(items)
            self.assertEqual(receipt['filled'],2*len(items))
            self.assertFalse(receipt['release'])
            manifest=json.dumps({'purpose':'private workbook review v2','event':q['event'],'recipient':recipient,
                'revision':q['revision'],'lines':[r['mapping']['line'] for r in items],'path':q['path'],
                'requestHash':handoff.digest(items),'receiptHash':handoff.digest(receipt),
                'workbookHash':sha256(staged).hexdigest(),
                'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}).encode()
            facts=dict(event=q['event'],revision=q['revision'],recipient=recipient,path='partner',
                bidder='Private bidder',partner='Private partner',sourceHash=items[0]['mapping']['sha256'],
                response=deepcopy(q['response']),workbookHash=sha256(staged).hexdigest(),
                lines=[dict(line=m['line'],sku='Product line2' if mixed and m['line']=='line2' else 'Product line1',manufacturer='Private maker',quantity=m['quantity']['value'],
                    unit=m['unit']['value'],eachPerCase=m['eachPerCase']['value'],descriptionHash=m['description']['sha256'],
                    destinationHash=m['destination']['sha256']) for m in [r['mapping'] for r in items]])
            return (items,receipt,staged,manifest),sha256(manifest).hexdigest(),facts
        data,pin,facts=make(case.requests)
        def verify(bundle=data,key=pin,expected=facts,late=None):
            def read():
                if read.calls and late:late()
                read.calls+=1
                return expected
            read.calls=0
            result=handoff.compare_approved(c.folder,c.store,*bundle,event=q['event'],recipient=recipient,
                current_pin=key if callable(key) else lambda:key,current_facts=read,now=c.now)
            self.assertFalse(result['release'])
            self.assertEqual(result['pricing'],'withheld')
            self.assertNotIn('Private',json.dumps(result))
            if result['matched']:self.assertEqual(read.calls,2)
            return result
        self.assertTrue(verify()['matched'])
        swapped,newpin,reordered=make(case.requests[::-1])
        self.assertEqual(swapped[2],data[2])
        self.assertFalse(verify(swapped,pin,reordered)['matched'])
        self.assertTrue(verify(swapped,newpin,reordered)['matched'])
        self.assertIn('line 3 descriptionHash',verify(swapped,newpin,facts)['differences'])
        smaller,shortpin,short=make(case.requests[::2])
        self.assertFalse(verify(smaller,pin,short)['matched'])
        self.assertTrue(verify(smaller,shortpin,short)['matched'])
        stale=deepcopy(facts)
        stale['lines'].pop(1)
        stale['lines'][1]['Private price']=234
        stale['lines'][1].pop('destinationHash')
        self.assertCountEqual(verify(expected=stale)['differences'],['selection','line 2 fields',
            'line 2 line','line 2 descriptionHash','line 2 destinationHash']+
            (['line 2 sku','line 2 unit','line 2 eachPerCase'] if mixed else [])+
            (['line 2 quantity'] if split else []))
        for pins in [(pin,newpin),(newpin,pin)]:
            self.assertFalse(verify(key=iter(pins).__next__)['matched'])
        def revoke():
            changed=deepcopy(case.records)
            next(r for r in changed if r['id']==proof['bindings'][-1]['record'])['permissions'].pop()
            case.path.write_text(json.dumps(changed))
        for late in [True,False]:
            if not late:revoke()
            try:self.assertFalse(verify(late=revoke if late else None)['matched'])
            finally:case.path.write_bytes(original)
        changed=deepcopy(facts)
        self.assertFalse(verify(expected=changed,late=lambda:changed.update(recipient='c'*64))['matched'])
        self.assertTrue(verify()['matched'])

        if split:
            self.assertEqual([r['quantity'] for r in facts['lines']],[60,175,140])
            self.assertEqual([r['sku'] for r in facts['lines']][::2],['Product line1']*2)
            for field in ('quantity','destinationHash'):
                altered=deepcopy(facts)
                x,_,y=altered['lines']
                x[field],y[field]=y[field],x[field]
                self.assertEqual(verify(expected=altered)['differences'],['line 1 '+field,'line 3 '+field])
            # The last issuer replay can outlive a supplier withdrawal
            # or the original schedule. Even identical restoration needs
            # a fresh check and must not inherit the in-flight match.
            evidence=c.store/'evidence'/proof['bindings'][0]['sha256']
            workbook=c.folder/(facts['sourceHash']+'.xlsx')
            # A replacement during the first metadata or grant read
            # must not become the reference for the rest of the check.
            read=handoff.capabilities.read
            for target in (c.folder/'issuer.json',c.folder/'attempt.json',evidence,case.path,workbook):
                saved=target.read_bytes()
                hits=[]
                def replace(path,*args):
                    result=read(path,*args)
                    if path==target and not hits:
                        hits.append(True)
                        target.unlink()
                        target.write_bytes(saved)
                    return result
                with patch.object(handoff.capabilities,'read',side_effect=replace):
                    held=verify(swapped,newpin,reordered)
                    self.assertTrue(hits,target.name)
                    self.assertFalse(held['matched'],target.name)
                    self.assertNotIn('filled',held)
            self.assertTrue(verify(swapped,newpin,reordered)['matched'])
            original_matrix=handoff.matrix
            # The outer lines share a product grant while the middle
            # line has independent evidence. Hold the full selection.
            bindings=[item['capabilities']['bindings'][0] for item in case.requests]
            shared,other,again=[c.store/'evidence'/b['sha256'] for b in bindings]
            self.assertEqual(shared,again)
            self.assertNotEqual(shared,other)
            def withdraw_both():
                for target in (shared,other):
                    saved=target.read_bytes()
                    target.unlink()
                    target.write_bytes(saved)
            for phase in ('facts','issuer','authorization'):
                updated=deepcopy(reordered)
                def during_matrix(*args):
                    result=original_matrix(*args)
                    if phase=='issuer':
                        withdraw_both()
                    elif phase=='facts':
                        updated['lines'][0]['destinationHash']='d'*64
                        updated['lines'][1]['quantity']+=1
                    return result
                with patch.object(handoff,'matrix',side_effect=during_matrix) as replay:
                    held=verify(swapped,newpin,updated,withdraw_both if phase=='authorization' else None)
                    self.assertEqual(replay.call_count,int(phase!='authorization'))
                    self.assertFalse(held['matched'],phase)
                    self.assertNotIn('filled',held)
                    self.assertNotIn('differences',held)
                self.assertTrue(verify(swapped,newpin,reordered)['matched'])
            for target in (evidence,workbook,case.path):
                saved=target.read_bytes()
                for restore in (False,True):
                    def interrupt(*args):
                        result=original_matrix(*args)
                        target.unlink()
                        if restore:
                            target.write_bytes(saved)
                        return result
                    try:
                        with patch.object(handoff,'matrix',side_effect=interrupt) as replay:
                            held=verify(swapped,newpin,reordered)
                            self.assertEqual(replay.call_count,1)
                            self.assertFalse(held['matched'])
                            self.assertNotIn('filled',held)
                    finally:
                        target.write_bytes(saved)
            self.assertTrue(verify(swapped,newpin,reordered)['matched'])
        # Price evidence travels separately. A completed review of the
        # unpriced draft cannot attest to a line extension or currency.
        from price_review import compare_price_form
        form=b'Private price form, synthetic version 1'
        schedule=dict(event=q['event'],revision=q['revision'],recipient=recipient,currency='USD',
            lines=[dict(line=r['line'],quantity=r['quantity'],unit=r['unit'],eachPerCase=r['eachPerCase'],
                        unitCents=price,extendedCents=price*r['quantity'])
                   for r,price in zip(facts['lines'],[131,141,151])])
        schedule['totalCents']=sum(r['extendedCents'] for r in schedule['lines'])
        def approve(transcript):
            return dict(reviewed=True,formHash=sha256(form).hexdigest(),
                transcriptHash=handoff.digest(transcript),factsHash=handoff.digest(facts),
                manifestHash=pin,schedule=deepcopy(transcript),until='2026-12-22T00:00:00Z',
                **{'from':'2026-12-20T00:00:00Z'})
        def check_price(transcript=schedule,authority=None,body=form,key=pin,read_facts=lambda:facts):
            if authority is None:authority=approve(transcript)
            out=compare_price_form(c.folder,c.store,*data,body,transcript,
                event=q['event'],recipient=recipient,current_pin=lambda:key,
                current_facts=read_facts,current_prices=authority if callable(authority) else lambda:authority,now=c.now)
            self.assertFalse(out['release'])
            self.assertEqual(out['pricing'],'withheld')
            self.assertTrue(out['reviewRequired'])
            self.assertIn('verify signature, authorization and delivery',out['blockers'])
            self.assertNotRegex(json.dumps(out),'Private|84600|line3|unitCents|'+recipient)
            return out['matched']

        # Independent providers may return a different live object on each
        # read. Withdrawal of either copy during the final issuer replay
        # must hold the whole schedule, including shared product grants.
        if mixed:
            original_matrix=handoff.matrix
            for kind,pos in [('delivery',0),('price',1),('both',0)]:
                with self.subTest(split=split,authority=kind,position=pos):
                    selections=[deepcopy(facts) for _ in range(2)]
                    prices=[approve(schedule) for _ in range(2)]
                    def during_replay(*args):
                        result=original_matrix(*args)
                        if kind!='price':
                            selections[pos]['lines'][2]['destinationHash']='f'*64
                        if kind!='delivery':
                            prices[1 if kind=='both' else pos]['schedule']['lines'][1]['unitCents']+=1
                        return result
                    with patch.object(handoff,'matrix',side_effect=during_replay) as replay:
                        accepted=check_price(authority=iter(prices).__next__,read_facts=iter(selections).__next__)
                        self.assertEqual(replay.call_count,1)
                        self.assertFalse(accepted)
            self.assertTrue(check_price())
        if mixed:
            self.assertEqual([(r['unit'],r['eachPerCase']) for r in schedule['lines']],
                             [('CS',24),('Each',1),('CASE',24)])
            def approved_late():
                approved_late.calls+=1
                if approved_late.calls==2:
                    revoke()
                return approve(schedule)
            approved_late.calls=0
            try:
                self.assertFalse(check_price(authority=approved_late))
                self.assertEqual(approved_late.calls,2)
            finally:
                case.path.write_bytes(original)
            # Even an independently re-pinned transcript cannot normalize
            # the issuer's unit wording or silently bill the inner count.
            for pos,unit,pack in [(0,'CASE',24),(1,'EA',1),(1,'Each',24),(2,'CS',24)]:
                wrong_unit=deepcopy(schedule)
                wrong_unit['lines'][pos].update(unit=unit,eachPerCase=pack)
                self.assertFalse(check_price(wrong_unit))
            reduced=deepcopy(schedule)
            reduced['lines'].pop(1)
            reduced['totalCents']-=28200
            self.assertFalse(check_price(reduced))
            self.assertTrue(check_price())
            if split:
                data,pin,facts,newpin=swapped,newpin,reordered,pin
                schedule['lines'].reverse()
            from review_files import compare_files
            files=(('draft','Private draft.xlsx',data[2]),('price','Private price.pdf',form),
                   ('support','Private terms.pdf',b'Private terms'),('support','Evidence.docx',b'Private proof'))
            def inventory(items):
                return dict(purpose='private file review v1',event=q['event'],revision=q['revision'],
                    recipient=recipient,manifestHash=pin,pricingHash=handoff.digest(approve(schedule)),
                    reviewed=True,complete=True,until='2026-12-22T00:00:00Z',**{'from':'2026-12-20T00:00:00Z'},
                    files=[dict(role=r,name=n,size=len(b),sha256=sha256(b).hexdigest()) for r,n,b in items])
            trusted=inventory(files)
            def review(items=files,read=lambda:trusted):
                out=compare_files(c.folder,c.store,data[0],data[1],data[3],schedule,items,
                    event=q['event'],recipient=recipient,current_pin=lambda:pin,current_facts=lambda:facts,
                    current_prices=lambda:approve(schedule),current_inventory=read,now=c.now)
                self.assertFalse(out['release'])
                self.assertTrue(out['reviewRequired'])
                self.assertEqual(out['pricing'],'withheld')
                self.assertIn('verify signature, authorization and delivery',out['blockers'])
                self.assertNotRegex(json.dumps(out),'Private|84600|line3|unitCents|Evidence|'+recipient+'|'+pin)
                return out['matched']
            self.assertTrue(review())
            for altered in [files[:-1],files+(('support','Added.docx',b'Extra'),),files[:2]+files[2:][::-1],
                            files[:-1]+(('support','Evidence.docx',b'Private prooF'),),
                            files[:-1]+(('support','Renamed.docx',files[-1][2]),)]:
                self.assertFalse(review(altered))
            for altered in [files[:-1]+(('support','private TERMS.pdf',b'Other'),),
                            files[:-1]+(('support','../Evidence.docx',b'Other'),),
                            files[:-1]+(('support','Other.pdf',form),),
                            files[:1]+(('price','Private price.pdf',form+b' '),)+files[2:],
                            (('draft','Private draft.xlsx',data[2]+b' '),)+files[1:]]:
                self.assertFalse(review(altered,lambda:inventory(altered)))
            for edit in [dict(reviewed=1),dict(complete=False),dict(pricingHash='e'*64),
                         dict(until='2026-12-20T00:00:00Z'),dict(revision='b'*64),
                         dict(until='2026-12-21T23:59:59Z'),dict(recipient='d'*64),dict(manifestHash=newpin)]:
                self.assertFalse(review(read=iter([trusted,dict(trusted,**edit)]).__next__))
            def late_files():
                late_files.calls+=1
                if late_files.calls==2:revoke()
                return trusted
            late_files.calls=0
            try:
                self.assertFalse(review(read=late_files))
                self.assertEqual(late_files.calls,2)
            finally:
                case.path.write_bytes(original)
            self.assertTrue(review())
            from review_route import compare_route
            target={'portal':'https://example.invalid/Private/event/07','email':'Private@example.invalid',
                    'physical':'Private Receiving Desk 7'}[method]
            proposed=(method,target)
            sources=[[row for row in item['capabilities']['clauses']['clauses']
                      if row['scope'] in ('route','deadline')] for item in data[0]]
            route=dict(purpose='private response route v1',method=method,event=q['event'],
                       recipient=recipient,revision=q['revision'],destinationHash=sha256(target.encode()).hexdigest(),
                       sourcesHash=handoff.digest(sources),responseHash=handoff.digest(facts['response']),
                       reviewed=True,complete=True,inventoryHash=handoff.digest(trusted),
                       until=trusted['until'],**{'from':trusted['from']})
            def compare(candidate=proposed,authority=lambda:route,selection=files,register=lambda:trusted):
                out=compare_route(c.folder,c.store,data[0],data[1],data[3],schedule,selection,candidate,
                    event=q['event'],recipient=recipient,current_pin=lambda:pin,current_facts=lambda:facts,
                    current_prices=lambda:approve(schedule),current_inventory=register,current_route=authority,now=c.now)
                self.assertEqual(out,dict(matched=out['matched'],reviewRequired=True,release=False,pricing='withheld',
                    blockers=([] if out['matched'] else ['renew independent route and file review'])+
                    ['verify signature, authorization and delivery']))
                return out['matched']
            self.assertTrue(compare())
            for value in [target.lower(),target+' ',target+'\n',target+'#other',address('3'),recipient,None]:
                self.assertFalse(compare((method,value)))
            for alternate in {'portal','physical','email'}-{method}:
                self.assertFalse(compare((alternate,target),lambda:dict(route,method=alternate)))
            for change in [dict(reviewed=1),dict(complete=False),dict(approved=True),dict(recipient='c'*64),
                           dict(revision='d'*64),dict(event='f'*64),dict(responseHash=handoff.digest({})),
                           dict(sourcesHash=handoff.digest(sources[::-1])),dict(inventoryHash=pin),
                           dict(until=trusted['from']),dict(until='2026-12-23T00:00:00Z')]:
                self.assertFalse(compare(authority=lambda:dict(route,**change)))
            changed=files[:2]+files[2:][::-1]
            self.assertFalse(compare(selection=changed,register=lambda:inventory(changed)))
            self.assertFalse(compare(authority=iter([route,None]).__next__))
            self.assertFalse(compare(authority=iter([route,dict(route,until='2026-12-21T00:00:00Z')]).__next__))
            late_files.calls=0
            try:
                self.assertFalse(compare(register=late_files))
                self.assertEqual(late_files.calls,2)
            finally:
                case.path.write_bytes(original)
            self.assertTrue(compare())
            from review_signatures import compare_signatures
            signer=handoff.digest('Private proposed signer')
            plan=tuple((f['sha256'],mode) for f,mode in zip(trusted['files'],
                       ('none','wet','electronic','none'),strict=True))
            shared=dict(event=q['event'],recipient=recipient,revision=q['revision'],
                        bidderHash=handoff.digest(facts['bidder']),reviewed=True,complete=True,
                        until=route['until'],**{'from':route['from']})
            def cite(file,mode,scope):
                rows=[next(r for r in item['capabilities']['clauses']['clauses'] if r['scope']==scope)
                      for item in data[0]]
                return dict(sha256=file,mode=mode,clauses=[r['id'] for r in rows],sourcesHash=handoff.digest(rows))
            terms=dict(shared,purpose='private signature requirements v1',routeHash=handoff.digest(route),
                       files=[cite(f,m,'bidder' if m=='wet' else 'special') for f,m in plan])
            def grant(requirements):
                return dict(shared,purpose='private bidder signature scope v1',signerHash=signer,
                            requirementsHash=handoff.digest(requirements))
            scope=grant(terms)
            def signatures(steps=plan,identity=signer,review=lambda:terms,authorization=lambda:scope,
                           selection=files,routing=lambda:route,register=lambda:trusted,
                           manifest_pin=lambda:pin,delivery=lambda:facts,pricing=lambda:approve(schedule)):
                out=compare_signatures(c.folder,c.store,data[0],data[1],data[3],schedule,selection,proposed,
                    steps,identity,event=q['event'],recipient=recipient,current_pin=manifest_pin,current_facts=delivery,
                    current_prices=pricing,current_inventory=register,current_route=routing,
                    current_requirements=review,current_authority=authorization,now=c.now)
                self.assertEqual(out,dict(matched=out['matched'],reviewRequired=True,release=False,pricing='withheld',
                    blockers=([] if out['matched'] else ['renew signature requirements and bidder authority review'])+
                    ['verify signature, authorization and delivery']))
                return out['matched']
            if split or method!='portal':
                # Exercise both orders, including equal quantities at one dock.
                # Require fresh route, file and signature evidence for that order.
                self.assertTrue(signatures())
                from review_signatures import compare_signature_locations
                second=handoff.digest('Independent partner signer')
                hashes=[f['sha256'] for f in trusted['files']]
                left=(handoff.digest('page one'),'wet','bidder',signer)
                right=(handoff.digest('page two'),'electronic','partner',second)
                extra=(handoff.digest('appendix'),'wet','bidder',signer)
                proposed_steps=((hashes[0],()),(hashes[1],(left,right)),(hashes[2],(extra,)),(hashes[3],()))
                entries=[cite(hashes[0],'none','special'),dict(cite(hashes[1],'wet','bidder'),
                    locationHash=left[0],role='bidder',signerHash=signer),
                    dict(cite(hashes[1],'electronic','partner'),locationHash=right[0],role='partner',signerHash=second),
                    dict(cite(hashes[2],'wet','bidder'),locationHash=extra[0],role='bidder',signerHash=signer),
                    cite(hashes[3],'none','special')]
                locations=dict(shared,purpose='private signature locations v2',routeHash=handoff.digest(route),steps=entries)
                def authority(role,who,steps,review=locations):
                    return dict(shared,purpose='private signer locations v2',role=role,entityHash=handoff.digest(facts[role]),
                                signerHash=who,requirementsHash=handoff.digest(review),
                                steps=[{k:entries[i][k] for k in ('sha256','locationHash','mode')} for i in steps])
                lead=authority('bidder',signer,[1,3])
                other=authority('partner',second,[2])
                def multi(steps=proposed_steps,review=lambda:locations,providers=(lambda:lead,lambda:other)):
                    out=compare_signature_locations(c.folder,c.store,data[0],data[1],data[3],schedule,files,proposed,
                        steps,event=q['event'],recipient=recipient,current_pin=lambda:pin,current_facts=lambda:facts,
                        current_prices=lambda:approve(schedule),current_inventory=lambda:trusted,current_route=lambda:route,
                        current_requirements=review,current_authorities=providers,now=c.now)
                    self.assertEqual(out,dict(matched=out['matched'],reviewRequired=True,release=False,pricing='withheld',
                        blockers=([] if out['matched'] else ['renew location and signer reviews'])+
                        ['verify signature, authorization and delivery']))
                    return out['matched']
                self.assertTrue(multi())
                for pair in [(right,left),(left,),(left,left),(left,(left[0],*right[1:])),
                             (left,(*right[:3],signer)),(left,(right[0],'wet',*right[2:]))]:
                    self.assertFalse(multi(proposed_steps[:1]+((hashes[1],pair),)+proposed_steps[2:]))
                self.assertFalse(multi(providers=(lambda:lead,)))
                self.assertFalse(multi(providers=(lambda:other,lambda:lead)))
                for change in [dict(steps=lead['steps'][:1]),dict(steps=lead['steps'][::-1]),
                               dict(until=shared['from']),dict(entityHash=other['entityHash']),
                               dict(complete=1),dict(requirementsHash=pin),dict(release=True)]:
                    self.assertFalse(multi(providers=(lambda:dict(lead,**change),lambda:other)))
                altered=deepcopy(locations)
                altered['steps'][2].update(cite(hashes[1],'electronic','bidder'))
                self.assertFalse(multi(review=lambda:altered,providers=(
                    lambda:authority('bidder',signer,[1,3],altered),lambda:authority('partner',second,[2],altered))))
                changed_scope=dict(other,until='2026-12-21T00:00:00Z')
                self.assertFalse(multi(providers=(lambda:lead,iter([other,changed_scope]).__next__)))
                self.assertFalse(multi(providers=(lambda:lead,iter([other,None]).__next__)))
                saved=deepcopy(lead)
                def withdraw_signer():
                    saved['reviewed']=1
                    return other
                self.assertFalse(multi(providers=(lambda:saved,withdraw_signer)))
                self.assertTrue(multi())
                # Two different people countersign for the same bidder.
                # Both have work on two files. The other files have an
                # explicit, cited determination that no signature applies.
                third=handoff.digest('Independent bidder countersigner')
                first=(handoff.digest('counter on page one'),'electronic','bidder',third)
                last=(handoff.digest('counter on appendix'),'wet','bidder',third)
                def countersign(reverse=False):
                    pairs=((left,first,right),(extra,last))
                    if reverse:
                        pairs=((first,left,right),(last,extra))
                    steps=((hashes[0],()),(hashes[1],pairs[0]),(hashes[2],pairs[1]),(hashes[3],()))
                    rows=[]
                    by_person={}
                    for file,marks in steps:
                        if not marks:
                            rows.append(cite(file,'none','special'))
                        for location,mode,role,who in marks:
                            rows.append(dict(cite(file,mode,role),locationHash=location,role=role,signerHash=who))
                            by_person.setdefault(who,[]).append(dict(sha256=file,locationHash=location,mode=mode))
                    evidence=dict(locations,steps=rows)
                    grants=[dict(other if who==second else lead,signerHash=who,steps=marks,
                                 requirementsHash=handoff.digest(evidence)) for who,marks in by_person.items()]
                    return steps,evidence,grants
                def supply(grants):
                    return tuple(lambda g=g:g for g in grants)
                steps,review,grants=countersign()
                self.assertTrue(multi(steps,lambda:review,supply(grants)))
                swapped,fresh,rebound=countersign(True)
                self.assertTrue(multi(swapped,lambda:fresh,supply(rebound)))
                self.assertFalse(multi(swapped,lambda:review,supply(grants)))
                self.assertFalse(multi(swapped,lambda:fresh,supply([grants[1],grants[0],grants[2]])))
                self.assertFalse(multi(steps,lambda:review,supply([grants[1],grants[0],grants[2]])))
                for change in [grants[0]['steps'],grants[1]['steps'][:1],grants[1]['steps'][::-1]]:
                    self.assertFalse(multi(steps,lambda:review,supply([grants[0],dict(grants[1],steps=change),grants[2]])))
                # Even a newly hashed authority cannot omit either unsigned file.
                for index in (0,-1):
                    partial=deepcopy(review)
                    partial['steps'].pop(index)
                    changed=[dict(g,requirementsHash=handoff.digest(partial)) for g in grants]
                    self.assertFalse(multi(steps,lambda:partial,supply(changed)))
                for visit in (1,2):
                    live=deepcopy(grants)
                    calls=[]
                    def read_grant(i):
                        calls.append(i)
                        if i==1 and calls.count(i)==visit:
                            live[0]['steps'][-1]['locationHash']=last[0]
                        if i==2:
                            live[0]['steps'][-1]['locationHash']=extra[0]
                        return live[i]
                    self.assertFalse(multi(steps,lambda:review,tuple(lambda i=i:read_grant(i) for i in range(3))))
                    self.assertEqual(calls,[0,1,2]*(visit-1)+[0,1])
                self.assertTrue(multi(steps,lambda:review,supply(grants)))
                # A bidder countersigner may have a shorter term. Changes
                # to the route or file roster during that review cannot
                # be cured by restoring the earlier value one call later.
                early='2026-12-20T12:00:00Z'
                later='2026-12-21T00:00:00Z'
                staggered=[dict(g,until=end) for g,end in zip(grants,[later,early,shared['until']],strict=True)]
                self.assertTrue(multi(steps,lambda:review,supply(staggered)))
                for subject,key in ((route,'destinationHash'),(trusted['files'][1],'sha256')):
                    saved=subject[key]
                    calls=[]
                    def changed_grant(i):
                        calls.append(i)
                        if i==1 and calls.count(i)==2:
                            subject[key]=pin
                        if i==2:
                            subject[key]=saved
                        return staggered[i]
                    try:
                        readers=tuple(lambda i=i:changed_grant(i) for i in range(3))
                        self.assertFalse(multi(steps,lambda:review,readers))
                        self.assertEqual(calls,[0,1,2,0,1])
                    finally:
                        subject[key]=saved
                self.assertTrue(multi(steps,lambda:review,supply(staggered)))
                from review_signatures import preparation_checklist
                action='portal actions' if method=='portal' else method+' delivery'
                decisions={'payment':'open',action:'resolved','signatures':'open',
                           'certifications':'resolved','quotes':'resolved'}
                preparation=dict(purpose='private preparation review v1',source='authenticated reviewer',
                    event=q['event'],recipient=recipient,revision=q['revision'],manifestHash=pin,
                    requirementsHash=handoff.digest(review),authorityHashes=list(map(handoff.digest,grants)),
                    reviewerHash=handoff.digest('Private reviewer'),approved=True,complete=True,
                    decisions=decisions,until=shared['until'],**{'from':shared['from']})
                def checklist(provider=lambda:preparation,readers=None):
                    return preparation_checklist(c.folder,c.store,data[0],data[1],data[3],schedule,files,proposed,steps,
                        event=q['event'],recipient=recipient,current_pin=lambda:pin,current_facts=lambda:facts,
                        current_prices=lambda:approve(schedule),current_inventory=lambda:trusted,current_route=lambda:route,
                        current_requirements=lambda:review,current_authorities=readers or supply(grants),
                        current_preparation=provider,now=c.now)
                closed=dict(matched=False,reviewRequired=True,release=False,pricing='withheld',
                    unresolved=[],checklist=[],blockers=['renew private preparation and evidence reviews'])
                ready=dict(closed,matched=True,unresolved=['payment','signatures'],
                    checklist=['check latest issuer documents and deadline','confirm supplier quotes',
                               'verify certifications and payment requirements','check signatures and final files',
                               action,'obtain final submission approval','retain submission receipt'],
                    blockers=['human verification and submission required'])
                self.assertEqual(checklist(),ready)
                resolved=dict(preparation,decisions=dict.fromkeys(decisions,'resolved'))
                self.assertEqual(checklist(lambda:resolved),dict(ready,unresolved=[]))
                for change in [dict(source='anonymous vote'),dict(approved=1),dict(approved=False),
                               dict(manifestHash=newpin),dict(reviewerHash=None),dict(complete=False),
                               dict(decisions={}),dict(decisions=dict(decisions,quotes='Private quote')),
                               dict(decisions=dict(decisions,release='resolved')),dict(until=shared['from']),
                               dict(requirementsHash=pin),dict(authorityHashes=preparation['authorityHashes'][::-1])]:
                    self.assertEqual(checklist(lambda:dict(preparation,**change)),closed)
                for changed in (resolved,None):
                    self.assertEqual(checklist(iter([preparation,changed]).__next__),closed)
                original=deepcopy(preparation)
                def revoked():
                    original['approved']=False
                    return grants[0]
                restore=Mock(return_value=grants[1])
                self.assertEqual(checklist(lambda:original,(revoked,restore,lambda:grants[2])),closed)
                restore.assert_not_called()
                self.assertEqual(checklist(),ready)
                # Use the exact selected order even with equal products at one dock.
                # Only positions and outstanding decisions may leave the check.
                lines=[dict(line=item['mapping']['line'],quotes='open' if pos==0 else 'resolved',
                            certifications='open' if pos==2 else 'resolved') for pos,item in enumerate(data[0])]
                choices=dict(lines=lines,payment='resolved',signatures='open',**{action:'open'})
                detail=dict(preparation,purpose='private preparation review v2',decisions=choices)
                expected=dict(ready,unresolved=['line 1 quotes','line 3 certifications','signatures',action])
                self.assertEqual(checklist(lambda:detail),expected)
                for altered in (lines[:2],lines[::-1],[lines[0]]*3,[dict(lines[0],quotes=1),*lines[1:]],
                                [*lines[:2],dict(lines[2],price=1)]):
                    self.assertEqual(checklist(lambda:dict(detail,decisions=dict(choices,lines=altered))),closed)
                for change in (dict(source='anonymous vote'),dict(decisions=decisions),dict(manifestHash=newpin),
                               dict(decisions=dict(choices,quotes='resolved'))):
                    self.assertEqual(checklist(lambda:dict(detail,**change)),closed)
                changed=deepcopy(detail)
                changed['decisions']['lines'][0]['quotes']='resolved'
                self.assertEqual(checklist(iter([detail,changed]).__next__),closed)
                for subject,key in ((facts,'revision'),(grants[0],'reviewed')):
                    saved=subject[key]
                    visits=[]
                    def replace():
                        visits.append(1)
                        if len(visits)==2:
                            subject[key]=None
                        return detail
                    try:
                        self.assertEqual(checklist(replace),closed)
                        self.assertEqual(len(visits),2)
                    finally:
                        subject[key]=saved
                self.assertEqual(checklist(lambda:detail),expected)
                if not split:
                    left,_,right=facts['lines']
                    for field in ('sku','quantity','destinationHash'):
                        self.assertEqual(left[field],right[field])
                # One shorter independent grant limits all decisions. Its
                # new hash alone cannot extend the preparation period.
                bounded=dict(detail,authorityHashes=list(map(handoff.digest,staggered)),until=early)
                self.assertEqual(checklist(lambda:bounded,supply(staggered)),expected)
                over=dict(bounded,until='2026-12-20T12:00:01Z')
                self.assertEqual(checklist(lambda:over,supply(staggered)),closed)
                renewed=[staggered[0],grants[1],staggered[2]]
                self.assertEqual(checklist(lambda:bounded,supply(renewed)),closed)
                fresh=dict(over,authorityHashes=list(map(handoff.digest,renewed)))
                self.assertEqual(checklist(lambda:fresh,supply(renewed)),expected)
                self.assertEqual(checklist(iter([bounded,fresh]).__next__,supply(staggered)),closed)
                changed=deepcopy(fresh)
                changed['decisions']['lines'][::2]=changed['decisions']['lines'][::-2]
                self.assertEqual(checklist(lambda:changed,supply(renewed)),closed)
                self.assertEqual(checklist(lambda:dict(fresh,manifestHash=newpin),supply(renewed)),closed)
                self.assertEqual(checklist(lambda:detail),expected)
                if method!='portal':
                    return
                # Every provider can withdraw an earlier live response.
                # The next callback would silently restore it if reached.
                for at,target in [(2,1),(3,2),(6,1),(7,6),(8,5),(9,3),(10,2),(11,8),(12,9),(13,4),(None,None)]:
                    values=[pin,facts,approve(schedule),trusted,route,terms,scope]
                    original=[deepcopy(v) for v in values*2]
                    calls=[]
                    def callback(index):
                        def read():
                            step=len(calls)
                            calls.append(index)
                            if at is not None and step in (at,at+1):
                                if target%7==1:
                                    original[target]['lines'][2]['destinationHash']=(
                                        'f'*64 if step==at else facts['lines'][2]['destinationHash'])
                                else:
                                    original[target]['reviewed']=1 if step==at else True
                            return original[step]
                        return read
                    with self.subTest(boundary=at,withdrawn=target),patch.object(
                            handoff,'matrix',wraps=original_matrix) as replay:
                        accepted=signatures(manifest_pin=callback(0),delivery=callback(1),pricing=callback(2),
                            register=callback(3),routing=callback(4),review=callback(5),authorization=callback(6))
                        self.assertEqual(accepted,at is None)
                        self.assertEqual(calls,(list(range(7))*2)[:14 if at is None else at+1])
                        self.assertEqual(replay.call_count,int(at is None))
                # A changed response must stop the comparison before the
                # next local lookup can restore it, even between callbacks.
                for stage in ('first','rebuild','final','replacement','clean'):
                    records=[deepcopy(terms),deepcopy(terms)]
                    calls=[]
                    events=[]
                    replayed=[]
                    rebuild=handoff.compare_staged
                    identity_of=handoff.file_identity
                    read_file=handoff.capabilities.read
                    def withdraw():
                        records[0]['reviewed']=1
                        events.append('withdraw')
                    def restore():
                        if events==['withdraw']:
                            records[0]['reviewed']=True
                            events.append('restore')
                    def requirements():
                        calls.append('requirements')
                        return records[len(calls)-1]
                    def metadata(path,*args):
                        restore()
                        content=read_file(path,*args)
                        if path==c.folder/'issuer.json' and not events and (
                                stage=='first' or stage=='final' and replayed):
                            withdraw()
                        return content
                    def staged(*args):
                        result=rebuild(*args)
                        if stage in ('rebuild','replacement'):
                            withdraw()
                            if stage=='replacement':
                                tmp=evidence.with_suffix('.new')
                                tmp.write_bytes(evidence.read_bytes())
                                tmp.replace(evidence)
                        return result
                    def stamp(path):
                        restore()
                        return identity_of(path)
                    def replay(*args):
                        result=original_matrix(*args)
                        replayed.append(True)
                        return result
                    with self.subTest(stage=stage),patch.object(handoff,'matrix',side_effect=replay),\
                            patch.object(handoff,'compare_staged',side_effect=staged),\
                            patch.object(handoff.capabilities,'read',side_effect=metadata),\
                            patch.object(handoff,'file_identity',side_effect=stamp):
                        grant=Mock(return_value=scope)
                        accepted=signatures(review=requirements,authorization=grant)
                        count=2 if stage in ('final','clean') else 1
                        self.assertEqual((accepted,events,len(calls),grant.call_count,len(replayed)),
                            (stage=='clean',[] if stage=='clean' else ['withdraw'],count,count,count-1))
                # An in-flight approval can disappear between two reads
                # *inside* a successful rebuild or final matrix. The next
                # lookup would restore it, hiding the loss from the caller.
                import revisions
                # A successful initial issuer read can lose approval and
                # immediately restore it on close, before the outer replay.
                original_open=revisions.os.fdopen
                record=deepcopy(terms)
                trace=[]
                def opened(*args,**kwargs):
                    stream=original_open(*args,**kwargs)
                    def read(size):
                        data=stream.read(size)
                        trace.append('read')
                        record['reviewed']=1
                        return data
                    def close():
                        stream.close()
                        trace.append('close')
                        record['reviewed']=True
                    return Mock(read=read,close=close)
                with patch.object(revisions.os,'fdopen',side_effect=opened), \
                        patch.object(handoff,'compare_staged',wraps=rebuild) as comparison:
                    grant=Mock(return_value=scope)
                    self.assertFalse(signatures(review=lambda:record,authorization=grant))
                    self.assertEqual(trace,['read','close'])
                    self.assertEqual(grant.call_count,1)
                    comparison.assert_not_called()
                self.assertTrue(signatures())
                # Lose the original review during the first document
                # read inside the staged issuer replay. Neither normal
                # nor failed stream cleanup can authorize another call.
                digest_doc=revisions.document_digest
                for broken in (False,True):
                    record=deepcopy(terms)
                    trace=[]
                    def document(path):
                        def attach(*args,**kwargs):
                            stream=original_open(*args,**kwargs)
                            def read(size):
                                value=stream.read(size)
                                trace.append('read')
                                record['reviewed']=1
                                return value
                            def close():
                                stream.close()
                                trace.append('close')
                                record['reviewed']=True
                                if broken:
                                    raise OSError('private cleanup')
                            return Mock(read=read,close=close)
                        with patch.object(revisions.os,'fdopen',side_effect=attach):
                            return digest_doc(path)
                    with self.subTest(document_close=broken),patch.object(revisions,'document_digest',document):
                        grant=Mock(return_value=scope)
                        self.assertFalse(signatures(review=lambda:record,authorization=grant))
                        self.assertEqual(trace,['read','close'])
                        self.assertEqual(grant.call_count,1)
                    self.assertTrue(signatures())
                for boundary in ('register','grant','nested manifest','final manifest','folder stamp','failed folder stamp','swap','clean'):
                    records=[deepcopy(terms),deepcopy(terms)]
                    calls=[]
                    events=[]
                    replayed=[]
                    inside=[]
                    metadata_of=revisions.read_metadata
                    def requirements():
                        calls.append(True)
                        return records[len(calls)-1]
                    def watch(stage):
                        if events==['withdraw']:
                            records[0]['reviewed']=True
                            events.append('restore')
                        elif not events and (boundary==stage or boundary=='swap' and stage=='grant'):
                            records[0]['reviewed']=1
                            events.append('withdraw')
                            if boundary=='swap':
                                tmp=evidence.with_suffix('.new')
                                tmp.write_bytes(evidence.read_bytes())
                                tmp.replace(evidence)
                    def nested_read(path,*args):
                        data=read_file(path,*args)
                        if inside:
                            watch('register' if path==case.path else
                                  'grant' if path.parent==c.store/'evidence' else 'other')
                        return data
                    def nested_metadata(path):
                        if inside and path.stem=='manifest' and boundary.endswith('folder stamp'):
                            lookup=type(path).lstat
                            def inspect(p):
                                value=lookup(p)
                                if p==path.parent:
                                    watch(boundary)
                                    if boundary.startswith('failed'):
                                        raise OSError('private directory lookup')
                                return value
                            try:
                                with patch.object(type(path),'lstat',inspect):
                                    return metadata_of(path)
                            finally:
                                # Simulate cleanup restoring the original answer.
                                records[0]['reviewed']=True
                        data=metadata_of(path)
                        if inside or replayed:
                            watch(('nested' if inside else 'final')+' '+path.stem)
                        return data
                    def staged(*args):
                        inside.append(True)
                        try:return rebuild(*args)
                        finally:inside.pop()
                    def replay(*args):
                        replayed.append(True)
                        return original_matrix(*args)
                    with self.subTest(nested=boundary),patch.object(handoff,'matrix',side_effect=replay),                            patch.object(handoff,'compare_staged',side_effect=staged),                            patch.object(handoff.capabilities,'read',side_effect=nested_read),                            patch.object(revisions,'read_metadata',side_effect=nested_metadata):
                        grant=Mock(return_value=scope)
                        accepted=signatures(review=requirements,authorization=grant)
                        count=2 if boundary in ('final manifest','clean') else 1
                        self.assertEqual((accepted,events,len(calls),grant.call_count,len(replayed)),
                            (boundary=='clean',[] if boundary=='clean' else ['withdraw'],count,count,count-1))
                for mode in ('replay','replacement','restoration','file restoration','clean'):
                    responses=[[deepcopy(value),deepcopy(value)] for value in (trusted,route,terms,scope)]
                    pending=[iter(pair) for pair in responses]
                    seen=[]
                    def change():
                        for pos,pair in enumerate(responses):
                            pair[pos%2]['reviewed']=1
                    def provider(n):
                        def read():
                            seen.append(n)
                            if mode.endswith('restoration'):
                                earlier=0 if mode=='file restoration' else 1
                                if seen==[0,1,2]:
                                    responses[earlier][0]['reviewed']=1
                                if n==3:
                                    responses[earlier][0]['reviewed']=True
                            return next(pending[n])
                        return read
                    def final_matrix(*args):
                        result=original_matrix(*args)
                        if mode in ('replay','replacement'):
                            change()
                        if mode=='replacement':
                            new=evidence.with_suffix('.new')
                            new.write_bytes(evidence.read_bytes())
                            new.replace(evidence)
                        return result
                    with self.subTest(mode=mode),patch.object(handoff,'matrix',side_effect=final_matrix) as replay:
                        matched=signatures(register=provider(0),routing=provider(1),review=provider(2),
                                           authorization=provider(3))
                        self.assertEqual(matched,mode=='clean')
                        self.assertEqual(seen,[0,1,2] if mode.endswith('restoration') else [0,1,2,3]*2)
                        self.assertEqual(replay.call_count,int(not mode.endswith('restoration')))
                self.assertTrue(signatures())
                return
            # Each wrapper must check the original provider value, even
            # when it returns only a detached copy to the next verifier.
            for record,check in [(trusted,review),(route,compare),(terms,signatures),(scope,signatures)]:
                with self.subTest(withdrawal=record['purpose']):
                    def withdraw_on_replay(*args):
                        result=original_matrix(*args)
                        record['reviewed']=1
                        return result
                    try:
                        with patch.object(handoff,'matrix',side_effect=withdraw_on_replay) as replay:
                            accepted=check()
                            self.assertEqual(replay.call_count,1)
                            self.assertFalse(accepted)
                    finally:
                        record['reviewed']=True
            self.assertTrue(signatures())
            for steps in [plan[:-1],plan[::-1],plan+(plan[0],),tuple((f,'none') for f,_ in plan),
                          plan[:1]+((plan[1][0],'electronic'),)+plan[2:]]:
                self.assertFalse(signatures(steps))
            self.assertFalse(signatures(identity=handoff.digest(facts['partner'])))
            self.assertFalse(signatures(selection=changed))
            self.assertFalse(signatures(routing=iter([route,None]).__next__))
            for edit in [dict(signerHash=recipient),dict(reviewed=1),dict(complete=False),
                         dict(bidderHash=handoff.digest(facts['partner'])),dict(until=route['from']),
                         dict(until='2026-12-23T00:00:00Z'),dict(requirementsHash=pin),dict(release=True)]:
                self.assertFalse(signatures(authorization=lambda:dict(scope,**edit)))
            for edit in [lambda t:t.update(routeHash=pin),lambda t:t.update(complete=1),
                         lambda t:t.update(until=route['from']),lambda t:t['files'].pop(),
                         lambda t:t['files'].reverse(),lambda t:t['files'][2]['clauses'].pop(),
                         lambda t:t['files'][1].update(sourcesHash=pin),
                         lambda t:t['files'][1].update(cite(*plan[1],'route')),
                         lambda t:t['files'][1].update(cite(*plan[1],'approvals'))]:
                altered=deepcopy(terms)
                edit(altered)
                self.assertFalse(signatures(review=lambda:altered,authorization=lambda:grant(altered)))
            self.assertFalse(signatures(review=iter([terms,None]).__next__))
            # A coherent second review does not authorize reuse of the first.
            replacement=deepcopy(terms)
            replacement['files'][1].update(cite(*plan[1],'special'))
            self.assertFalse(signatures(review=iter([terms,replacement]).__next__,
                                        authorization=iter([scope,grant(replacement)]).__next__))
            self.assertTrue(signatures(review=lambda:replacement,authorization=lambda:grant(replacement)))
            for after in [None,dict(scope,until='2026-12-21T00:00:00Z')]:
                self.assertFalse(signatures(authorization=iter([scope,after]).__next__))
            late_files.calls=0
            def late_scope():
                late_files()
                return scope
            try:
                self.assertFalse(signatures(authorization=late_scope))
                self.assertEqual(late_files.calls,2)
            finally:
                case.path.write_bytes(original)
            self.assertTrue(signatures())
            return
        self.assertTrue(check_price())
        for edit in [lambda s:s.update(totalCents=84601),lambda s:s.update(totalCents=84600.0),
                     lambda s:s.update(currency='EUR'),lambda s:s.update(revision='c'*64),
                     lambda s:s['lines'].reverse(),lambda s:s['lines'][0].update(eachPerCase=1),
                     lambda s:s['lines'][0].update(unit='EA'),lambda s:s['lines'][0].update(unitCents=True),
                     lambda s:s['lines'][1].update(extendedCents=28200*24),
                     lambda s:s['lines'][2].update(quantity=200.0),lambda s:s['lines'][2].update(other=1),
                     lambda s:s['lines'].pop(),lambda s:s.pop('totalCents')]:
            bad=deepcopy(schedule)
            edit(bad)
            self.assertFalse(check_price(bad))
        altered=deepcopy(schedule)
        altered['lines'][0].update(unitCents=132,extendedCents=26400)
        altered['totalCents']+=200
        wrong=approve(altered)
        wrong['schedule']=schedule
        self.assertFalse(check_price(altered,wrong))
        confirmed=approve(schedule)
        for change in [dict(reviewed=1),dict(factsHash='f'*64),dict(manifestHash=newpin),
                       dict(until='2026-12-20T00:00:00Z'),dict(transcriptHash='d'*64)]:
            self.assertFalse(check_price(authority=dict(confirmed,**change)))
        self.assertFalse(check_price(authority=iter([confirmed,None]).__next__))
        self.assertFalse(check_price(authority=iter([confirmed,dict(confirmed,until='2026-12-21T00:00:00Z')]).__next__))
        self.assertFalse(check_price(body=form+b' '))
        self.assertFalse(check_price(key=newpin))
        self.assertTrue(check_price())

    def test_equal_product_handoff_rechecks_issuer_pack_on_all_lines_after_pin(self):
        fixture=CaseScheduleTests()
        self.addCleanup(fixture.doCleanups)
        def equal_rows(sheet):
            for n in range(2,5):
                sheet['C'+str(n)]=200
                sheet['E'+str(n)]=24
        fixture.schedule=lambda:case_schedule(equal_rows)
        fixture.setUp()
        case=fixture.case
        c=case.c
        for item in case.requests:
            item['mapping']['quantity']['value']=200
            item['mapping']['eachPerCase']['value']=24
        case.share_product()
        receipt,staged=case.build()
        self.assertEqual(receipt['filled'],4)
        self.assertFalse(receipt['release'])
        sheet=load_workbook(BytesIO(staged)).active
        self.assertEqual([r[2:] for r in list(sheet.values)[1:]],[
            (200,'CS',24,'Private maker','Product line1'),
            (200,'CS',24,'Private maker','Product line1'),(200,'CS',24,None,None)])
        original=c.source.read_bytes()
        q=case.requests[0]['capabilities']['clauses']
        manifest=json.dumps({'purpose':'private workbook review v2','event':q['event'],'recipient':'e'*64,
            'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
            'requestHash':handoff.digest(case.requests),'receiptHash':handoff.digest(receipt),
            'workbookHash':sha256(staged).hexdigest(),
            'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}).encode()
        pin=sha256(manifest).hexdigest()
        def verify(change=None):
            calls=[]
            def authorize():
                calls.append(True)
                if len(calls)==2 and change:
                    change()
                return pin
            status=handoff.verify(c.folder,c.store,case.requests,receipt,staged,manifest,event=q['event'],
                recipient='e'*64,current_pin=authorize,now=c.now)
            self.assertEqual(len(calls),2)
            self.assertEqual(status,dict(reviewRequired=True,release=False,matched=False,
                blockers=['renew independent private handoff']) if change else
                dict(reviewRequired=True,release=False,matched=True,filled=4,blockers=[]))
        verify()
        # Equal product values hide a transposition if only the filled
        # cells are compared. Even one unchanged selected row cannot be
        # exported under the prior revision after an intervening insert.
        for edit in ('transpose','insert'):
            book=load_workbook(BytesIO(original))
            ws=book.active
            if edit=='transpose':
                for col in 'AB':
                    x,y=ws[col+'2'],ws[col+'3']
                    x.value,y.value=y.value,x.value
            else:
                ws.insert_rows(3)
                for cell in ws[5]:
                    added=ws.cell(3,cell.column)
                    added.value=cell.value
                    added.protection=copy(cell.protection)
                ws['A3']='line4'
                ws['B3']='Private item & size – line4'
            alternate=BytesIO()
            book.save(alternate)
            amended=alternate.getvalue()
            with self.subTest(edit=edit):
                try:
                    verify(lambda:c.source.write_bytes(amended))
                    for selection in (case.requests,case.requests[::-1]):
                        report,data=case.build(selection)
                        self.assertIsNone(data)
                        self.assertFalse(report['release'])
                        self.assertTrue(report['blockers'])
                    self.assertFalse(draft_cells.compare_staged(c.folder,c.store,
                        case.requests,receipt,staged,c.now)['matched'])
                    for item in case.requests:
                        if edit=='insert' and item['mapping']['line']=='line2':
                            continue
                        with self.assertRaises(ValueError):
                            draft_cells.patch(amended,item['mapping'],item['capabilities']['clauses']['entities'])
                finally:
                    c.source.write_bytes(original)
                verify()
        for cell in ('E2','E3','E4'):
            book=load_workbook(BytesIO(original))
            book.active[cell]=36
            alternate=BytesIO()
            book.save(alternate)
            with self.subTest(cell=cell):
                try:
                    verify(lambda:c.source.write_bytes(alternate.getvalue()))
                    self.assertIsNone(case.build()[1])
                finally:
                    c.source.write_bytes(original)
        for index in (0,1):
            records=deepcopy(case.records)
            records[0]['permissions'].pop(index)
            try:
                verify(lambda:case.path.write_text(json.dumps(records)))
            finally:
                case.path.write_text(json.dumps(case.records))
        verify()

    def test_reissue_after_insertion_needs_fresh_line_grants_and_independent_recipient_pin(self):
        self.reissue(False)

    def test_swapped_docks_after_insertion_need_independently_approved_destinations(self):
        self.reissue(True)

    def reissue(self,delivery):
        docks=['Private Dock A','Private Dock B','Private Dock C']
        import revisions
        fixture=CaseScheduleTests()
        self.addCleanup(fixture.doCleanups)
        def equal_rows(ws):
            for n in range(2,5):
                ws['C'+str(n)]=200
                ws['E'+str(n)]=24
            if delivery:
                ws.insert_cols(6)
                ws['F1']='Ship To'
                for i,dock in enumerate(docks,2):
                    ws['F'+str(i)]=dock
                ws['D4']='EA'
                ws['E4']=1
        fixture.schedule=lambda:case_schedule(equal_rows)
        fixture.setUp()
        case=fixture.case
        c=case.c
        for item in case.requests:
            item['mapping']['quantity']['value']=200
            item['mapping']['eachPerCase']['value']=24
            if delivery:
                m=item['mapping']
                row=m['quantity']['cell'][1:]
                address=docks[int(row)-2]
                m['destination']=dict(cell='F'+row,header='F1',label='Ship To',value=address,
                                      sha256=sha256(address.encode()).hexdigest())
                m['fields'][0].update(cell='H'+row,header='H1')
                m['fields'][1].update(cell='G'+row,header='G1')
        case.share_product()
        recipient='e'*64
        def bundle():
            receipt,data=case.build()
            self.assertEqual(receipt['filled'],4)
            self.assertFalse(receipt['release'])
            q=case.requests[0]['capabilities']['clauses']
            manifest=json.dumps({'purpose':'private workbook review v2','event':q['event'],'recipient':recipient,
                'revision':q['revision'],'lines':['line1','line2'],'path':q['path'],
                'requestHash':handoff.digest(case.requests),'receiptHash':handoff.digest(receipt),
                'workbookHash':sha256(data).hexdigest(),
                'from':'2026-12-20T00:00:00Z','until':'2026-12-22T00:00:00Z'}).encode()
            return deepcopy(case.requests),receipt,data,manifest
        def verify(data,pin,who=recipient):
            result=handoff.verify(c.folder,c.store,*data,event=data[0][0]['mapping']['event'],
                recipient=who,current_pin=lambda:pin,now=c.now)
            self.assertFalse(result['release'])
            self.assertNotIn('Private',json.dumps(result))
            return result['matched']
        old=bundle()
        first=sha256(old[-1]).hexdigest()
        self.assertTrue(verify(old,first))
        before=deepcopy(case.records)
        # Same solicitation, new workbook. The untouched row and the
        # moved row have the same product and quantity in both schedules.
        book=load_workbook(c.source)
        ws=book.active
        ws.insert_rows(3)
        for cell in ws[4]:
            added=ws.cell(3,cell.column)
            added.value=cell.value
            added.protection=copy(cell.protection)
        ws['A3']='line4'
        ws['B3']='Private item & size – line4'
        if delivery:
            ws['F2'],ws['F3'],ws['F4']=docks[1],'Private Dock D',docks[0]
        out=BytesIO()
        book.save(out)
        data=out.getvalue()
        h=sha256(data).hexdigest()
        (c.folder/(h+'.xlsx')).write_bytes(data)
        m=json.loads((c.folder/'manifest.json').read_bytes())
        m.update(status='changed',previousHashes=[c.source.stem],removed=[c.source.stem])
        m['documents'][-1]=dict(sha256=h,size=len(data),file=h+'.xlsx')
        for name in ('manifest.json','attempt.json'):
            (c.folder/name).write_text(json.dumps(m))
        issuer=json.loads((c.folder/'issuer.json').read_bytes())
        issuer['references'][-1]['sha256']=h
        self.assertIn('verify removed files',revisions.matrix(c.folder,issuer)['blockers'])
        issuer['reviewedRemoved']=[c.source.stem]
        (c.folder/'issuer.json').write_text(json.dumps(issuer))
        rev=revisions.matrix(c.folder,issuer)['revision']
        self.assertNotEqual(rev,old[0][0]['mapping']['revision'])
        self.assertFalse(verify(old,first))
        for item in case.requests:
            proof=item['capabilities']
            q=proof['clauses']
            q['revision']=q['response']['revision']=rev
            q['reviewedSources']['form']['sha256']=h
            for clause in q['clauses']:
                clause['revision']=rev
                if 'response' in clause:
                    clause['response']['revision']=rev
                for b in proof['bindings']:
                    if b['clause']==clause['id']:
                        b.update(revision=rev,clauseDigest=sha256(json.dumps(clause,sort_keys=True).encode()).hexdigest())
            mapping=item['mapping']
            mapping.update(revision=rev,sha256=h)
            if mapping['line']=='line1':
                for field in [*mapping['fields'],mapping['quantity'],mapping['description'],mapping['unit'],mapping['eachPerCase']]:
                    field['cell']=field['cell'][0]+'4'
        self.assertIsNone(case.build()[1])
        for record in case.records:
            for grant in record['permissions']:
                grant['revision']=rev
        case.path.write_text(json.dumps(case.records))
        for item in case.requests:
            review=capabilities.check(c.folder,c.store,item['capabilities'],c.now)
            self.assertFalse(review['blockers'])
            item['mapping']['evidenceDigest']=review['digest']
        if delivery:
            # Fresh revision grants alone do not repair stale addresses.
            self.assertIsNone(case.build()[1])
            for item in case.requests:
                m=item['mapping']
                ref='F4' if m['line']=='line1' else 'F2'
                m['destination'].update(cell=ref,value=ws[ref].value,sha256=sha256(ws[ref].value.encode()).hexdigest())
        new=bundle()
        current=sha256(new[-1]).hexdigest()
        self.assertFalse(verify(new,first))
        self.assertFalse(verify(new,current,'f'*64))
        self.assertTrue(verify(new,current))
        # Compare against the separately reviewed facts for this revision.
        # Equal values do not authorize line swaps, edited delivery facts,
        # a prior recipient, or the addition of a price to this handoff.
        q=new[0][0]['capabilities']['clauses']
        facts=dict(event=q['event'],revision=rev,recipient=recipient,path='partner',
                   bidder='Private bidder',partner='Private partner',sourceHash=h,
                   response=deepcopy(q['response']),workbookHash=sha256(new[2]).hexdigest(),
                   lines=[dict(line=line,sku='Product line1',manufacturer='Private maker',quantity=200,
                               unit='CS',eachPerCase=24,
                               descriptionHash=sha256(('Private item & size – '+line).encode()).hexdigest())
                          for line in ('line1','line2')])
        if delivery:
            for line,address in zip(facts['lines'],docks):
                line['destinationHash']=sha256(address.encode()).hexdigest()
        def compare(values=facts,who=recipient,pin=current):
            result=handoff.compare_approved(c.folder,c.store,*new,event=q['event'],recipient=who,
                current_pin=lambda:pin,current_facts=values if callable(values) else lambda:values,now=c.now)
            self.assertFalse(result['release'])
            self.assertTrue(result['reviewRequired'])
            self.assertEqual(result['pricing'],'withheld')
            self.assertNotIn('Private',json.dumps(result))
            self.assertNotIn(h,json.dumps(result))
            return result
        self.assertTrue(compare()['matched'])
        if delivery:
            stale=deepcopy(facts)
            left,right=stale['lines']
            left['destinationHash'],right['destinationHash']=right['destinationHash'],left['destinationHash']
            self.assertEqual(compare(stale)['differences'],['line 1 destinationHash','line 2 destinationHash'])
            left.pop('descriptionHash')
            left['Private price']=100
            stale['recipient']='f'*64
            status=compare(stale)
            self.assertFalse(status['matched'])
            self.assertCountEqual(status['differences'],['recipient','line 1 fields','line 1 descriptionHash',
                                                        'line 1 destinationHash','line 2 destinationHash'])
            del right['destinationHash']
            self.assertIn('line 2 destinationHash',compare(stale)['differences'])
        for change,problem in [
                (lambda f:f.update(revision=old[0][0]['mapping']['revision']),'revision'),
                (lambda f:f.update(sourceHash=c.source.stem),'sourceHash'),
                (lambda f:f.update(workbookHash=sha256(old[2]).hexdigest()),'workbookHash'),
                (lambda f:f['response'].update(utc='2027-02-28T15:00:00Z'),'response'),
                (lambda f:f['response'].update(method='physical'),'response'),
                (lambda f:f['lines'][1].update(quantity=200.0),'line 2 quantity'),
                (lambda f:f['lines'][0].update(eachPerCase=12),'line 1 eachPerCase'),
                (lambda f:f['lines'][1].pop('sku'),'line 2 sku'),
                (lambda f:f['lines'][0].update(**{'Private price':1}),'line 1 fields'),
                (lambda f:f['lines'].reverse(),'line 1 line'),
                (lambda f:f['lines'].pop(),'selection'),
                (lambda f:f.update(recipient='f'*64),'recipient')]:
            changed=deepcopy(facts)
            change(changed)
            result=compare(changed)
            self.assertFalse(result['matched'])
            self.assertIn(problem,result['differences'])
            self.assertEqual(result['blockers'],['renew approved facts'])
        for invalid in [compare(who='f'*64),compare(pin=first)]:
            self.assertEqual(invalid['blockers'],['renew independent private handoff'])
            self.assertNotIn('differences',invalid)
        for revoked in (None,dict(facts,revision='b'*64)):
            reads=iter([facts,revoked])
            result=compare(lambda:next(reads))
            self.assertEqual(result['blockers'],['renew approved facts'])
            self.assertFalse(result['matched'])
        self.assertTrue(compare()['matched'])
        sheet=load_workbook(BytesIO(new[2])).active
        self.assertEqual([sheet[('H' if delivery else 'G')+n].value for n in '2345'],['Product line1',None,'Product line1',None])
        for n in (0,1):
            mixed=deepcopy(case.requests)
            mixed[n]['capabilities']['bindings'][0]=old[0][n]['capabilities']['bindings'][0]
            self.assertIsNone(case.build(mixed)[1])
            mixed=deepcopy(case.records)
            mixed[0]['permissions'][n]=before[0]['permissions'][n]
            case.path.write_text(json.dumps(mixed))
            self.assertIsNone(case.build()[1])
            self.assertFalse(verify(new,current))
            case.path.write_text(json.dumps(case.records))
        self.assertTrue(verify(new,current))

    def test_same_case_counts_at_one_dock_bind_pack_sizes_and_grants(self):
        def routed(pack):
            def schedule():
                def edit(sheet):
                    sheet['C3']=200
                    sheet['E3']=pack
                    sheet.insert_cols(6)
                    sheet['F1']='Ship To'
                    sheet['F2']=sheet['F3']='East Dock'
                    sheet['F4']='West Dock'
                return case_schedule(edit)
            fixture=CaseScheduleTests()
            self.addCleanup(fixture.doCleanups)
            fixture.schedule=schedule
            fixture.setUp()
            case=fixture.case
            for item in case.requests:
                m=item['mapping']
                row=m['quantity']['cell'][1:]
                m['quantity']['value']=200
                m['eachPerCase']['value']=pack if row=='3' else 24
                m['destination']=dict(header='F1',cell='F'+row,label='Ship To',value='East Dock',
                                      sha256=sha256(b'East Dock').hexdigest())
                m['fields'][0].update(cell='H'+row,header='H1')
                m['fields'][1].update(cell='G'+row,header='G1')
            return case
        for pack in (24,36):
            case=routed(pack)
            receipt,data=case.build()
            self.assertEqual(receipt['filled'],4)
            self.assertFalse(receipt['release'])
            self.assertNotIn('Dock',json.dumps(receipt))
            self.assertEqual([r[2:] for r in list(load_workbook(BytesIO(data)).active.values)[1:]],[
                (200,'CS',24,'East Dock','Private maker','Product line2'),
                (200,'CS',pack,'East Dock','Private maker','Product line1'),
                (400,'CS',48,'West Dock',None,None)])
            case.share_product()
            if pack!=24:
                for requests in (case.requests,case.requests[::-1]):
                    self.assertIsNone(case.build(requests)[1])
                continue
            receipt,data=case.build()
            self.assertEqual(receipt['filled'],4)
            self.assertEqual(case.build(case.requests[::-1])[1],data)
            for field in ('quantity','unit','eachPerCase','destination','fields'):
                one,two=deepcopy(case.requests)
                one['mapping'][field]=two['mapping'][field]
                self.assertIsNone(case.build([one,two])[1])
            for field,value in [('quantity',400),('quantity',4800),('eachPerCase',48),('unit','EA')]:
                inputs=deepcopy(case.requests)
                inputs[0]['mapping'][field]['value']=value
                self.assertIsNone(case.build(inputs)[1])
            for i in range(2):
                records=deepcopy(case.records)
                records[0]['permissions'].pop(i)
                case.path.write_text(json.dumps(records))
                self.assertIsNone(case.build()[1])
                self.assertFalse(draft_cells.compare_staged(case.c.folder,case.c.store,
                    case.requests,receipt,data,case.c.now)['matched'])
                case.path.write_text(json.dumps(case.records))


    def test_each_and_case_stay_separate_and_require_literal_one_on_every_each_row(self):
        fixture=CaseScheduleTests()
        self.addCleanup(fixture.doCleanups)
        fixture.schedule=mixed_schedule
        fixture.setUp()
        case=fixture.case
        self.assertIsNone(case.build()[1])
        m=case.requests[0]['mapping']
        m['unit']['value']='EA'
        m['eachPerCase']['value']=1
        receipt,data=case.build()
        self.assertTrue(receipt['reviewRequired'])
        self.assertFalse(receipt['release'])
        self.assertEqual(case.build(case.requests[::-1])[1],data)
        self.assertEqual([r[2:] for r in list(load_workbook(BytesIO(data)).active.values)[1:]],[
            (200,'CS',24,'Private maker','Product line2'),(300,'EA',1,'Private maker','Product line1'),
            (400,'Each',1,None,None)])
        def matches():
            c=case.c
            return draft_cells.compare_staged(c.folder,c.store,case.requests,receipt,data,c.now)['matched']
        self.assertTrue(matches())
        entities=case.requests[0]['capabilities']['clauses']['entities']
        for ref,value in [('E4',2),('E4','1'),('E3',True),('E3',None),('E4','=1'),('D4','Unit'),('D3','CS')]:
            with self.subTest(ref=ref,value=value),self.assertRaises(ValueError):
                draft_cells.patch(mixed_schedule(lambda s:setattr(s[ref],'value',value)),m,entities)
        m['eachPerCase']['value']=True
        self.assertFalse(matches())
        self.assertIsNone(case.build()[1])

    def test_repeated_sku_requires_consistent_unit_pack_and_distinct_line_permissions(self):
        def shared(schedule):
            fixture=CaseScheduleTests()
            self.addCleanup(fixture.doCleanups)
            fixture.schedule=schedule
            fixture.setUp()
            case=fixture.case
            case.share_product()
            return case
        different=shared(case_schedule)
        for rows in [different.requests,different.requests[::-1]]:
            self.assertIsNone(different.build(rows)[1])
        mixed=shared(mixed_schedule)
        m=mixed.requests[0]['mapping']
        m['unit']['value']='EA'
        m['eachPerCase']['value']=1
        self.assertIsNone(mixed.build()[1])
        def same():
            def update(sheet):
                sheet['D3']='Case'
                sheet['E3']=24
            return case_schedule(update)
        case=shared(same)
        m=case.requests[0]['mapping']
        m['unit']['value']='Case'
        m['eachPerCase']['value']=24
        receipt,data=case.build()
        self.assertEqual(receipt['filled'],4)
        self.assertFalse(receipt['release'])
        self.assertEqual(case.build(case.requests[::-1])[1],data)
        self.assertEqual([r[2:] for r in list(load_workbook(BytesIO(data)).active.values)[1:]],[
            (200,'CS',24,'Private maker','Product line1'),(300,'Case',24,'Private maker','Product line1'),
            (400,'CS',48,None,None)])
        case.records[0]['permissions'].pop()
        case.path.write_text(json.dumps(case.records))
        self.assertIsNone(case.build()[1])
        c=case.c
        self.assertFalse(draft_cells.compare_staged(c.folder,c.store,case.requests,receipt,data,c.now)['matched'])

        # Repeat the same product on two separately authorized deliveries.
        addresses=['10 Test Lane, Dock A','10 Test Lane, Dock B','30 Sample Street']
        def routed(change=None):
            def add(sheet):
                sheet['D3']='Case'
                sheet['E3']=24
                sheet.insert_cols(6)
                sheet['F1']='Delivery Address'
                for i,address in enumerate(addresses,2):
                    sheet['F'+str(i)]=address
                if change:
                    change(sheet)
            return case_schedule(add)
        delivery=shared(routed)
        for request in delivery.requests:
            m=request['mapping']
            row=m['quantity']['cell'][1:]
            address=addresses[int(row)-2]
            m['destination']=dict(cell='F'+row,header='F1',label='Delivery Address',value=address,
                                  sha256=sha256(address.encode()).hexdigest())
            m['fields'][0].update(cell='H'+row,header='H1')
            m['fields'][1].update(cell='G'+row,header='G1')
            if row=='3':
                m['unit']['value']='Case'
                m['eachPerCase']['value']=24
        receipt,data=delivery.build()
        self.assertEqual(receipt['filled'],4)
        self.assertFalse(receipt['release'])
        self.assertNotIn('Test Lane',json.dumps(receipt))
        self.assertEqual(data,delivery.build(delivery.requests[::-1])[1])
        self.assertEqual([r[2:] for r in list(load_workbook(BytesIO(data)).active.values)[1:]],[
            (200,'CS',24,addresses[0],'Private maker','Product line1'),
            (300,'Case',24,addresses[1],'Private maker','Product line1'),
            (400,'CS',48,addresses[2],None,None)])
        c=delivery.c
        def matches():
            return draft_cells.compare_staged(c.folder,c.store,delivery.requests,receipt,data,c.now)['matched']
        self.assertTrue(matches())
        m=delivery.requests[0]['mapping']
        other=delivery.requests[1]['mapping']['destination']
        original=m.pop('destination')
        self.assertIsNone(delivery.build()[1])
        for value in [other,dict(original,value=other['value']),dict(original,sha256=other['sha256']),
                      dict(original,header='E1'),dict(original,cell='F2'),dict(original,label='Price')]:
            m['destination']=value
            self.assertIsNone(delivery.build()[1])
            self.assertFalse(matches())
        m['destination']=original
        entities=delivery.requests[0]['capabilities']['clauses']['entities']
        def unlock(sheet):
            protection=copy(sheet['F4'].protection)
            protection.locked=False
            sheet['F4'].protection=protection
        for edit in [unlock,lambda s:setattr(s['F1'],'value','Price'),lambda s:setattr(s['F3'],'value',addresses[0]),
                     lambda s:setattr(s['F4'],'value','=F2'),lambda s:setattr(s['F4'],'value',None),
                     lambda s:setattr(s.column_dimensions['F'],'hidden',True)]:
            with self.assertRaises(ValueError):
                draft_cells.patch(routed(edit),m,entities)
        self.assertTrue(matches())
        delivery.records[0]['permissions'].pop()
        delivery.path.write_text(json.dumps(delivery.records))
        self.assertFalse(matches())
