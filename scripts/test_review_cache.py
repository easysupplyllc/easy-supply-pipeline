"""Private, synthetic packet replays. No issuer traffic or persistent files."""
import hashlib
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

    def test_invalid_late_checkpoint_never_installs_an_earlier_approval(self):
        folder,m,j=self.receive(self.book(100))
        p.batch.write(folder/'issuer.json',dict(version=1))
        p.inspect(self.db,folder,j)
        p.checkpoint(self.db,self.root)
        rows=self.db.execute('SELECT path,data,hash FROM cache').fetchall()
        original=folder.name+'/'+m['documents'][0]['file']
        receipt=next(k for k,_,_ in rows if k.endswith('.receipt.json'))
        for path,body in [(original,b'replaced'),(receipt,b'{}'),(original,None)]:
            with self.subTest(path=path,corrupt=body is None),tempfile.TemporaryDirectory() as tmp:
                root=Path(tmp)
                self.db.execute('DELETE FROM cache')
                ordered=sorted(rows,key=lambda r:r[0]==path)
                self.db.executemany('INSERT INTO cache VALUES (?,?,?)',ordered)
                self.db.execute('UPDATE cache SET data=?,hash=? WHERE path=?',
                                (body or b'broken',hashlib.sha256(body or b'other').hexdigest(),path))
                with self.assertRaises(ValueError):
                    p.checkpoint(self.db,root,True)
                self.assertEqual(list(root.iterdir()),[])
        self.db.execute('DELETE FROM cache')
        self.db.executemany('INSERT INTO cache VALUES (?,?,?)',rows)
        restored=self.root/'restore'
        restored.mkdir()
        p.checkpoint(self.db,restored,True)
        event=restored/folder.name
        self.assertFalse((event/'review.json').exists())
        self.assertTrue(p.inspect(self.db,event,j)['cached'])
        p.batch.write(event/'attempt.json',dict(m,status='incomplete',error='denied'))
        p.checkpoint(self.db,restored,True)
        with self.assertRaisesRegex(ValueError,'incomplete attempt'):
            p.inspect(self.db,event,j)

    def test_checkpoint_savepoint_isolates_withdrawn_evidence_and_preserves_outer_transaction(self):
        folder,_,_=self.receive(self.book(100))
        issuer=folder/'issuer.json'
        p.batch.write(issuer,dict(version=1))
        p.checkpoint(self.db,self.root)
        self.db.commit()
        p.batch.write(issuer,dict(version=2))
        previous=self.db.execute('SELECT path,hash FROM cache ORDER BY path').fetchall()
        self.db.execute("INSERT INTO history VALUES ('prior','proof')")
        quotes=folder/'quotes'
        quotes.mkdir()
        value=b'reviewed'
        path=quotes/hashlib.sha256(value).hexdigest()
        path.write_bytes(b'withdrawn')
        with self.assertRaisesRegex(ValueError,'evidence hash mismatch'):
            p.checkpoint(self.db,self.root)
        self.assertEqual(self.db.execute('SELECT path,hash FROM cache ORDER BY path').fetchall(),previous)
        self.assertEqual(self.db.execute('SELECT body FROM history').fetchone(),('proof',))
        path.write_bytes(value)
        p.checkpoint(self.db,self.root)
        self.assertNotEqual(self.db.execute('SELECT path,hash FROM cache ORDER BY path').fetchall(),previous)
        self.db.rollback()
        self.assertEqual(self.db.execute('SELECT path,hash FROM cache ORDER BY path').fetchall(),previous)

    def test_bad_original_does_not_update_the_previous_checkpoint(self):
        folder,_,j=self.receive(self.book(100))
        p.checkpoint(self.db,self.root)
        before=self.db.execute('SELECT path,hash FROM cache ORDER BY path').fetchall()
        _,updated,k=self.receive(self.book(120),'b')
        file=folder/updated['documents'][0]['file']
        body=file.read_bytes()
        p.batch.save(file,b'substitute')
        with self.assertRaises(ValueError):
            p.checkpoint(self.db,self.root)
        self.assertEqual(self.db.execute('SELECT path,hash FROM cache ORDER BY path').fetchall(),before)
        p.batch.save(file,body)
        p.checkpoint(self.db,self.root)
        restored=self.root/'restore'
        restored.mkdir()
        p.checkpoint(self.db,restored,True)
        event=restored/folder.name
        with self.assertRaises(ValueError):
            p.inspect(self.db,event,j)
        self.assertFalse(p.inspect(self.db,event,k)['cached'])
        self.assertTrue(p.inspect(self.db,event,k)['cached'])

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
