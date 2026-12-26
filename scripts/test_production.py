import unittest, tempfile, hashlib
from pathlib import Path
from unittest.mock import patch
import production as p
import retrieve

class Production(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.db=p.database(':memory:')
        self.addCleanup(self.db.close)

    def test_sync(self):
        w=dict(total=1,version=3,jobs=[dict(key='k',revision=5)])
        projects=dict(version=3,records=[])
        self.assertEqual(p.sync(self.db,w,projects),['k'])
        self.assertEqual(p.sync(self.db,w,projects),[])
        w['jobs'][0]['revision']=6
        self.assertEqual(p.sync(self.db,w,projects),['k'])
        with self.assertRaises(ValueError):p.sync(self.db,dict(w,total=2),projects)

    def test_review(self):
        f=self.root/'test.pdf'
        f.write_bytes(b'original')
        m=dict(code='1',documents=[dict(file=f.name,sha256=p.packet.digest(f))])
        p.batch.write(self.root/'manifest.json',m)
        with patch.object(p.triage,'screen',return_value=dict(documents=[{}])) as scan:
            self.assertFalse(p.inspect(self.db,self.root)['cached'])
            self.assertTrue(p.inspect(self.db,self.root)['cached'])
            p.batch.write(self.root/'manifest.json',dict(m,revision=2))
            self.assertFalse(p.inspect(self.db,self.root)['cached'])
            f.write_bytes(b'changed')
            with self.assertRaises(ValueError):p.inspect(self.db,self.root)
            self.assertEqual(scan.call_count,2)

    def test_store(self):
        store=self.root/'store'
        (store/'evidence').mkdir(parents=True)
        h=hashlib.sha256(b'proof').hexdigest()
        (store/'evidence'/h).write_bytes(b'proof')
        p.batch.write(store/'records.json',[dict(id='1',role='supplier',entity='sample',sku='A',
            manufacturer='M',requirement='test',expires='2020-01-01',sha256=h)])
        p.checkpoint(self.db,self.root)
        other=self.root/'other'
        other.mkdir()
        p.checkpoint(self.db,other,True)
        self.assertEqual(p.catalog(self.db,other/'store'),1)
        (store/'evidence'/h).write_bytes(b'bad')
        with self.assertRaises(ValueError):p.catalog(self.db,store)

    def test_ion(self):
        for host in ('goodbuy','nboces','wflboces'):
            page='https://'+host+'.ionwave.net/PublicDetail.aspx?SourceType=1&bidID=1'
            html='<span id="ctl00_mainContent_lblNumber">XX</span><a href="extract.aspx?e=123">file</a>'
            self.assertEqual(len(retrieve.discover(page,'XX',html)),1)
            with self.assertRaises(ValueError):retrieve.discover(page,'X',html)

if __name__=='__main__':unittest.main()
