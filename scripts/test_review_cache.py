"""Private, synthetic packet replays. No issuer traffic or persistent files."""
import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import fitz
from openpyxl import Workbook
import production as p
from test_batch import job,html


class ReviewCache(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.db=p.database(':memory:')
        self.addCleanup(self.db.close)

    def receive(self,body,key='a'):
        j=dict(job,key=key*24)
        def fetch(url):
            if url==j['href']:
                return html
            self.assertEqual(url,'https://ccsdpurchasing.ionwave.net/Extract.aspx?e=private')
            return body
        with patch('batch.time.sleep'):
            result,=p.batch.Batch(self.root,fetch).run(dict(jobs=[j],issues=[]))
        self.assertNotIn('private',json.dumps(result))
        return self.root/result['event'],result,j

    def book(self,count):
        book=Workbook()
        book.active.append(['Item','Quantity','Unit price'])
        book.active.append(['Printed bags',count,None])
        book.active.append(['Physical samples required',None,None])
        data=BytesIO()
        book.save(data)
        book.close()
        return data.getvalue()

    def test_interrupted_read_cannot_publish_or_reuse_a_review(self):
        folder,m,_=self.receive(self.book(100))
        original=folder/m['documents'][0]['file']
        scan=p.triage.screen
        for target in [folder/'attempt.json',folder/'manifest.json',original]:
            saved=target.read_bytes()
            def change(path):
                result=scan(path)
                p.batch.save(target,saved)
                return result
            with self.subTest(file=target.suffix),patch.object(p.triage,'screen',side_effect=change):
                with self.assertRaises(ValueError):
                    p.inspect(self.db,folder)
                self.assertFalse((folder/'review.json').exists())
                self.assertEqual(self.db.execute('SELECT count(*) FROM reviews').fetchone(),(0,))

    def test_cached_workbook_cannot_hide_a_changed_attempt(self):
        folder,m,_=self.receive(self.book(100))
        first=p.inspect(self.db,folder)
        self.assertIn('sample',first['signals'])
        self.assertFalse(first['flags'])
        self.assertTrue(p.inspect(self.db,folder)['cached'])
        (folder/'review.json').unlink()
        db=self.db
        class Changed:
            def execute(self,*args):
                result=db.execute(*args)
                p.batch.write(folder/'attempt.json',dict(m,status='incomplete',error='denied'))
                return result
        with self.assertRaises(ValueError):
            p.inspect(Changed(),folder)
        self.assertFalse((folder/'review.json').exists())

    def test_scan_amendment_and_denial_require_their_own_evidence(self):
        with fitz.open() as pdf:
            pdf.new_page()
            folder,first,j=self.receive(pdf.tobytes())
        with patch.object(p.packet,'scan',return_value='Physical samples required'):
            read=p.inspect(self.db,folder,j)
        self.assertIn('sample',read['signals'])
        self.assertEqual(read['flags'],[1])
        self.assertTrue(p.inspect(self.db,folder,j)['cached'])
        _,second,current=self.receive(self.book(120),'b')
        self.assertEqual(second['status'],'changed')
        self.assertEqual(second['previousHashes'],[first['documents'][0]['sha256']])
        for stale in [j,dict(current,id='other'),dict(current,href=current['href']+'0')]:
            with self.assertRaises(ValueError):
                p.inspect(self.db,folder,stale)
        reviewed=p.inspect(self.db,folder,current)
        self.assertFalse(reviewed['cached'])
        self.assertNotEqual(reviewed['fingerprint'],read['fingerprint'])
        self.assertEqual(p.advance(folder,self.root/'store'),['verify issuer inventory'])
        _,failure,_=self.receive(b'login','c')
        self.assertEqual(failure['status'],'incomplete')
        with self.assertRaises(ValueError):
            p.inspect(self.db,folder,current)
        self.assertEqual(p.batch.load(folder/'manifest.json'),second)
        self.assertFalse(list(folder.glob('*.draft.*')))

    def test_queue_replay_rejects_missing_attempt_and_substituted_review(self):
        folder,receipt,j=self.receive(self.book(100))
        p.inspect(self.db,folder,j)
        report=folder/'review.json'
        reviewed=p.batch.load(report)
        report.unlink()
        attempt=folder/'attempt.json'
        attempt.unlink()
        with self.assertRaises(ValueError):
            p.inspect(self.db,folder,j)
        p.batch.write(attempt,receipt)
        for docs in [[],[dict(reviewed['documents'][0],sha256='f'*64)]]:
            self.db.execute('UPDATE reviews SET report=?',(p.packed(dict(reviewed,documents=docs)),))
            with self.assertRaisesRegex(ValueError,'review inventory mismatch'):
                p.inspect(self.db,folder,j)
            self.assertFalse(report.exists())

    def test_failed_extraction_remains_flagged_and_retries(self):
        folder,_,j=self.receive(self.book(100))
        with patch.object(p.triage,'extract',side_effect=ValueError('private detail')):
            failed=p.inspect(self.db,folder,j)
        self.assertEqual(failed['flags'],[1])
        self.assertNotIn('private detail',(folder/'review.json').read_text())
        repaired=p.inspect(self.db,folder,j)
        self.assertFalse(repaired['cached'])
        self.assertFalse(repaired['flags'])
        self.assertTrue(p.inspect(self.db,folder,j)['cached'])


if __name__=='__main__':
    unittest.main()
