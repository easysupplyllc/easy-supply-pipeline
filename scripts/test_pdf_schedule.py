from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import fitz
from pdf_schedule import inspect, compare, parse


def sample(code='11111',pack=6):
    return [(68,50,'Item/'),(68,60,'Whse/'),(110,60,'Description'),
            (355,50,'Quantity'),(360,60,'to'),(376,60,'Bid'),
            (420,50,'Bid'),(420,60,'Unit'),(460,60,'Price'),
            (70,90,code),(110,90,'Towels'),(110,105,str(pack)),(125,105,'rolls/case'),
            (380,90,'200'),(418,90,'Case')]


class Schedules(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'example.pdf'

    def build(self,pack=6,total=2):
        with fitz.open() as doc:
            for code in ('11111','22222'):
                page=doc.new_page()
                for x,y,text in sample(code,pack):
                    page.insert_text((x,y),text,fontsize=8)
            page.insert_text((60,160),str(total)+' Items',fontsize=8)
            doc.save(self.path)
        return inspect(self.path)

    def test_continued_table_and_changed_pack(self):
        old=self.build()
        self.assertEqual(old['itemCount'],2)
        self.assertEqual(old['flags'],[])
        first=old['pages'][0]['rows'][0]
        self.assertEqual(first['value'],200)
        self.assertEqual(first['quantity']['bbox'][0],380)
        self.assertEqual(first['packMentions'],['6 rolls/case'])
        current=self.build(4,3)
        self.assertIn('verify item count',current['flags'])
        delta=compare(old,current)
        self.assertNotEqual(delta['currentHash'],delta['priorHash'])
        self.assertEqual(len(delta['changes']),2)
        self.assertIn('packMentions',delta['changes'][1]['fields'])
        self.assertTrue(current['precedenceRequired'])
        self.assertTrue(current['visualReviewRequired'])

    def test_ambiguous_identifiers_and_missing_rows(self):
        old=self.build()
        current=deepcopy(old)
        current['pages'][1]['rows'][0]['item']['text']='11111'
        changes=compare(old,current)['changes']
        self.assertEqual(changes[0]['fields'],['ambiguous identity'])
        self.assertEqual(changes[1]['fields'],['missing or unmatched'])

    def test_ruled_extensions_and_estimates(self):
        with fitz.open() as doc:
            page=doc.new_page()
            for x in range(40,581,90):
                page.draw_line((x,40),(x,160))
            for y in range(40,161,30):
                page.draw_line((40,y),(580,y))
            for i,row in enumerate([
                ('Item','Description','UOM','Annual Qty','Unit Price','Extended Price'),
                ('ABC','Gloves','CS','10','$1.15','11.50'),
                ('DEF','Bags','EA','20','1.00','22.00'),
                ('XYZ','Towels','EA','unknown','0.50','0')]):
                for j,word in enumerate(row):
                    page.insert_text((45+90*j,60+30*i),word,fontsize=9)
            doc.save(self.path)
        doc=inspect(self.path)
        a,b,c=doc['pages'][0]['rows']
        self.assertEqual(a['basis'],'annualEstimate')
        self.assertEqual(a['flags'],[])
        self.assertIn('extension mismatch',b['flags'])
        self.assertIn('verify extension',c['flags'])
        self.assertIsNone(c['value'])

    def test_ocr_is_never_numeric_evidence(self):
        with fitz.open() as doc:
            doc.new_page()
            doc.save(self.path)
        words=[(x,y,x+len(t)*4,y+8,t,62.5) for x,y,t in sample()]
        with patch('pdf_schedule.recognize',return_value=words[9:]):
            failed=inspect(self.path)['pages'][0]
            self.assertEqual(failed['reviewWords'][0]['text'],'11111')
            self.assertEqual(failed['rows'],[])
        words[0]=(*words[0][:4],'ltem/',62.5)
        with patch('pdf_schedule.recognize',return_value=words):
            doc=inspect(self.path)
        row=doc['pages'][0]['rows'][0]
        self.assertIn('verify OCR',row['flags'])
        self.assertEqual(row['quantity']['minConfidence'],62.5)
        self.assertIsNone(row['value'])
        self.assertIn('verify layout',parse(words[9:],2)['flags'])
        words[0]=(*words[0][:4],'Item/',62.5)
        self.assertIsNone(parse(words+[words[-2]],2)['rows'][0]['value'])


if __name__=='__main__':
    unittest.main()
