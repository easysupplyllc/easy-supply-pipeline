import json
import unittest
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
from unittest.mock import patch
from zipfile import ZipFile

from openpyxl import Workbook,load_workbook
from openpyxl.styles import Protection
import capabilities
import draft_cells
import revisions
import test_capabilities


def template(change=None):
    book=Workbook()
    s=book.active
    s['A1']='SKU'
    s['A2']='Manufacturer'
    s['A3']='Signature'
    s['C1']='=LEN(B1)'
    for n in range(1,4):
        s['B'+str(n)].protection=Protection(locked=False)
    if change:
        change(s)
    data=BytesIO()
    book.save(data)
    return data.getvalue()


def schedule():
    book=Workbook()
    s=book.active
    s.append(['Line','Manufacturer','SKU'])
    for i,line in enumerate(['line2','line1','line3'],2):
        s['A'+str(i)]=line
        for col in 'BC':
            s[col+str(i)].protection=Protection(locked=False)
    data=BytesIO()
    book.save(data)
    return data.getvalue()


class DraftTests(unittest.TestCase):
    def setUp(self):
        case=test_capabilities.CapabilityTests()
        case.setUp()
        self.addCleanup(case.doCleanups)
        folder=self.folder=case.folder
        self.store=case.store
        self.now=datetime(2026,12,20,tzinfo=timezone.utc)
        q=case.request['clauses']
        data=getattr(self,'source_data',template)()
        h=sha256(data).hexdigest()
        self.source=folder/(h+'.xlsx')
        self.source.write_bytes(data)
        for filename in ('manifest.json','attempt.json'):
            p=folder/filename
            m=json.loads(p.read_bytes())
            m['documents'].append(dict(sha256=h,size=len(data),file=self.source.name))
            p.write_text(json.dumps(m))
        p=folder/'issuer.json'
        issuer=json.loads(p.read_bytes())
        issuer['references'].append(dict(id='form',kind='form',locator='file',sha256=h,controlling=True))
        p.write_text(json.dumps(issuer))
        rev=revisions.matrix(folder,issuer)['revision']
        q['reviewedSources']['form']=dict(sha256=h,visual=True,fullText=True,sheets=['Sheet'])
        q['revision']=q['response']['revision']=rev
        for row in q['clauses']:
            row['revision']=rev
            if 'response' in row:
                row['response']['revision']=rev
            for b in case.request['bindings']:
                if b['clause']==row['id']:
                    b.update(revision=rev,clauseDigest=sha256(json.dumps(row,sort_keys=True).encode()).hexdigest())
        review=case.run_check()
        self.assertFalse(review['blockers'])
        fields=[dict(role='sku',cell='B1',label='SKU'),dict(role='manufacturer',cell='B2',label='Manufacturer')]
        self.mapping=dict(event=q['event'],line=q['line'],revision=rev,source='form',sha256=h,sheet='Sheet',
                          verified=True,fields=fields,evidenceDigest=review['digest'])
        self.request=dict(mapping=self.mapping,capabilities=case.request)

    def run_draft(self):
        return draft_cells.prepare(self.folder,self.store,self.request,self.now)

    def test_header_pair_bound_to_exact_reviewed_line(self):
        case=DraftTests()
        case.source_data=schedule
        self.addCleanup(case.doCleanups)
        case.setUp()
        fields=case.mapping['fields']
        fields[0].update(header='C1',cell='C3')
        fields[1].update(header='B1',cell='B3')
        receipt,data=case.run_draft()
        self.assertFalse(receipt['blockers'])
        self.assertFalse(receipt['release'])
        self.assertTrue(draft_cells.compare_staged(case.folder,case.store,case.request,receipt,data,case.now)['matched'])
        sheet=load_workbook(BytesIO(data)).active
        self.assertEqual(list(sheet.values),[('Line','Manufacturer','SKU'),('line2',None,None),
                         ('line1','Private maker','Private product'),('line3',None,None)])
        for edit in [dict(header='B1'),dict(cell='C2'),dict(cell='C4'),dict(label='Product SKU')]:
            case.mapping['fields']=[dict(fields[0],**edit),fields[1]]
            self.assertIsNone(case.run_draft()[1])
        case.mapping['fields']=fields[:1]
        self.assertIsNone(case.run_draft()[1])
        case.mapping['fields']=fields
        for ref,value in [('A2','LINE1'),('A3','line4'),('A1','Signature'),('A3','=A2'),('B4','Existing'),
                          ('D3','Approval'),('C1','Name'),('A2','line1')]:
            book=load_workbook(case.source)
            book.active[ref]=value
            buf=BytesIO()
            book.save(buf)
            with self.assertRaises(ValueError):
                draft_cells.patch(buf.getvalue(),case.mapping,case.request['capabilities']['clauses']['entities'])

    def test_literal_draft_no_original_mutation_or_authority(self):
        original=self.source.read_bytes()
        report,data=self.run_draft()
        self.assertFalse(report['blockers'])
        self.assertTrue(report['reviewRequired'])
        self.assertFalse(report['release'])
        self.assertNotIn('Private',json.dumps(report))
        self.assertEqual(report['draftHash'],sha256(data).hexdigest())
        self.assertEqual(self.source.read_bytes(),original)
        self.assertEqual(self.run_draft(),(report,data))
        s=load_workbook(BytesIO(data)).active
        self.assertEqual(s['B1'].value,'Private product')
        self.assertEqual(s['B2'].value,'Private maker')
        self.assertEqual(s['C1'].value,'=LEN(B1)')
        self.assertIsNone(s['B3'].value)
        with ZipFile(BytesIO(data)) as dst,ZipFile(BytesIO(original)) as src:
            self.assertEqual(dst.namelist(),src.namelist())
            for name in dst.namelist():
                if name!=draft_cells.SHEET:
                    self.assertEqual(dst.read(name),src.read(name))

    def test_stale_reviews_unsupported_fields_and_wrong_coordinates(self):
        original=deepcopy(self.mapping)
        for change in [dict(verified=1),dict(line='different'),dict(revision='old'),dict(evidenceDigest='stale'),
                       dict(source='notice'),dict(sha256='a'*64),dict(sheet='Other'),
                       dict(fields=original['fields']*2),dict(fields=[])]:
            self.request['mapping']=dict(original,**change)
            self.assertIsNone(self.run_draft()[1])
        for field in [dict(cell='B3'),dict(role='signature'),dict(value='other'),dict(cell='C1'),dict(label='Other')]:
            m=deepcopy(original)
            m['fields'][0].update(field)
            self.request['mapping']=m
            report,data=self.run_draft()
            self.assertIsNone(data)
            self.assertTrue(report['blockers'])
        self.request['mapping']=original
        (self.folder/'attempt.json').write_text('{}')
        self.assertIsNone(self.run_draft()[1])

    def test_recheck_after_render_and_block_unsafe_templates(self):
        actual=capabilities.check
        results=[actual(self.folder,self.store,self.request['capabilities'],self.now),dict(blockers=['changed'])]
        with patch('capabilities.check',side_effect=results):
            self.assertEqual(self.run_draft()[0]['blockers'],['renew review after change'])
        entities=self.request['capabilities']['clauses']['entities']
        for change in [lambda s:setattr(s['B2'],'value','existing'),lambda s:s.merge_cells('A2:B2'),
                       lambda s:setattr(s.row_dimensions[1],'hidden',True),
                       lambda s:setattr(s.column_dimensions['B'],'hidden',True),
                       lambda s:setattr(s.protection,'sheet',True),lambda s:setattr(s['B1'],'protection',Protection()),
                       lambda s:setattr(s['C1'],'value','=HYPERLINK("https://example.org")')]:
            with self.assertRaises(ValueError):
                draft_cells.patch(template(change),self.mapping,entities)
        for value in ['=1+1','-value','+1','@SUM','_x000a_', 'abc\n123']:
            with self.assertRaises(ValueError):
                draft_cells.patch(template(),self.mapping,dict(entities,sku=value))

    def test_review_handoff_rebuilds_without_opening_staged_bytes(self):
        receipt,staged=self.run_draft()
        def compare(r=receipt,data=staged):
            out=draft_cells.compare_staged(self.folder,self.store,self.request,r,data,self.now)
            self.assertTrue(out['reviewRequired'])
            self.assertFalse(out['release'])
            self.assertNotIn('Private',json.dumps(out))
            self.assertNotIn(receipt['draftHash'],json.dumps(out))
            return out
        self.assertTrue(compare()['matched'])
        self.assertEqual(compare()['filled'],2)
        for change in [dict(filled=True),dict(filled=2.0),dict(release=True),dict(blockers=['manual']),
                       dict(reviewRequired=False),dict(mappingHash='0'*64),dict(approved=True)]:
            self.assertFalse(compare(dict(receipt,**change))['matched'])
        with patch('draft_cells.prepare',side_effect=AssertionError()) as build:
            for data in [None,bytearray(staged),staged[:-1],staged+b'printed']:
                self.assertFalse(compare(data=data)['matched'])
            build.assert_not_called()
        # A substituted value plus a matching replacement receipt still
        # fails the independent reconstruction, including untouched cells.
        book=load_workbook(BytesIO(staged))
        book.active['B3']='replacement'
        buf=BytesIO()
        book.save(buf)
        other=buf.getvalue()
        bad=compare(dict(receipt,draftHash=sha256(other).hexdigest()),other)
        self.assertEqual(bad['blockers'],['compare staged workbook'])
        self.assertFalse(bad['matched'])
        self.mapping['fields'].reverse()
        self.assertEqual(self.run_draft()[1],staged)
        self.assertEqual(compare()['blockers'],['renew field review'])

    def test_changed_proof_or_new_attempt_invalidates_matching_draft(self):
        receipt,staged=self.run_draft()
        for path in [self.source,self.store/'records.json',self.folder/'attempt.json']:
            before=path.read_bytes()
            path.write_bytes(b'{}')
            result=draft_cells.compare_staged(self.folder,self.store,self.request,receipt,staged,self.now)
            self.assertTrue(result['blockers'])
            self.assertFalse(result['matched'] or result['release'])
            path.write_bytes(before)
