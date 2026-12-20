import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile
from openpyxl import Workbook
from packet import digest, extract
from schedules import schedule, preflight
from triage import screen


class Schedules(unittest.TestCase):
    def setUp(self):
        self.book = Workbook()
        self.sheet = self.book.active

    def scan(self):
        return schedule(self.sheet,'a'*64)

    def test_independent_measures_and_options(self):
        self.sheet.append(['Item #','Description','UOM','Case Pack','Annual Est. Qty',
            'Estimated Term Quantity','Release','Qty Per Release','Min Order Qty',
            'Option Year 1 Qty','Option Year 2 Qty'])
        self.sheet.append(['001','Paper','CS','4/100','1,234.5',4000,'Spring',50,0,100,150])
        self.sheet.append([None,'Subtotal',None,None,'=SUM(E2:E2)'])
        self.sheet.append(['002','Bags','EA','TBD','1,20',None,'Fall','10-20',False])
        a,b = self.scan()['rows']
        fields = a['fields']
        self.assertEqual([fields[k]['value'] for k in ('item','pack','annualEstimate','termEstimate',
            'release','releaseQuantity','minimum','optionQuantity@J1','optionQuantity@K1')],
            ['001','4/100',1234.5,4000,'Spring',50,0,100,150])
        self.assertEqual(fields['annualEstimate']['cell'],'E2')
        for k in ('annualEstimate','termEstimate','releaseQuantity','minimum'):
            self.assertIsNone(b['fields'][k]['value'])

    def test_hidden_and_ambiguous(self):
        self.sheet.append(['Item','Description','UOM','Qty','Pack','Pack'])
        self.sheet.append(['X','A','CS','=1+2','4','8'])
        self.sheet.append(['Y','B','EA',0.5])
        self.sheet['D3'].number_format='0%'
        self.sheet.merge_cells('B2:B3')
        self.sheet.column_dimensions.group('C','F',hidden=True)
        self.sheet.row_dimensions[2].hidden=True
        self.sheet.sheet_state='hidden'
        a,b = self.scan()['rows']
        for flag in ['hidden sheet','hidden column','hidden row','merged','formula','ambiguous pack']:
            self.assertIn(flag,a['flags'])
        self.assertNotIn('pack',a['fields'])
        self.assertEqual(a['formulas'],['D2'])
        self.assertIsNone(a['fields']['quantity']['value'])
        self.assertIsNone(b['fields']['quantity']['value'])

    def test_repeated_sections_and_formats(self):
        for index in (1,2):
            self.sheet.append([1.1,'Product '+str(index)])
            self.sheet.append([None,'Part '+str(index),None,'Unit Price (EA)','QTY'])
            self.sheet.append([None,'Sets of 4',None,None,'REQUESTING'])
            self.sheet.append([None,'North',None,0,8])
            self.sheet.append([None,'TOTAL',None,None,8])
        self.sheet['A6'].number_format='0.00'
        a,b=self.scan()['rows']
        self.assertIn('repeated item identifier',a['flags'])
        self.assertEqual(b['fields']['item']['format'],'0.00')
        self.assertEqual(b['fields']['pack']['cell'],'B8')
        self.assertEqual(b['fields']['uom']['value'],'EA')
        self.assertEqual(a['fields']['quantity']['value'],8)
        self.assertEqual(b['fields']['stock']['value'],'Part 2')

    def test_manifest_cache_and_changed_original(self):
        self.sheet.append(['Description','Units','Qty'])
        self.sheet.append(['Paper','CS',10])
        self.book.create_sheet('Notes').append(['Question','Answer'])
        with TemporaryDirectory() as folder:
            root=Path(folder)
            path=root/'test.xlsx'
            self.book.save(path)
            h=digest(path)
            (root/'cache').mkdir()
            (root/'cache'/(h+'.v4.json')).write_text(json.dumps(dict(sha256=h)))
            (root/'manifest.json').write_text(json.dumps(dict(code='test',documents=[
                dict(label='test',file=path.name,sha256=h)])))
            a,b=screen(root)['documents'][0]['schedules']
            self.assertTrue(a['visualReviewRequired'])
            self.assertEqual(a['sha256'],h)
            self.assertIn('unknown quantity period',a['rows'][0]['flags'])
            self.assertEqual(b['rows'],[])
            self.assertEqual(digest(path),h)
            self.sheet['C2']=15
            self.book.save(path)
            self.assertIn('error',screen(root)['documents'][0])
            self.assertNotEqual(json.loads(extract(path,root/'cache').read_text())['sha256'],h)

    def test_reject_expansion_before_loading(self):
        with TemporaryDirectory() as folder:
            with ZipFile(Path(folder)/'test.xlsx','w') as archive:
                archive.writestr('xl/worksheets/sheet1.xml','<mergeCell ref="A1:Z1000000"/>')
                with self.assertRaises(ValueError):
                    preflight(archive)


if __name__=='__main__':
    unittest.main()
