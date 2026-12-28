import hashlib,json,sqlite3,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import batch,source_scan,texas_esbd,triage

class Intakes(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.job=dict(type='screen',id='ABC9',buyer='Texas agency 123',label='Goods',
            key='a'*24,feed='tx',due='2027-01-08',href=texas_esbd.host+'/esbd/ABC9')
        fields={'Solicitation ID':'ABC9','Agency/Texas SmartBuy Member Number':'123',
          'Status':'Addendum Posted','Response Due Date':'1/8/2027','Response Due Time':'10:00 AM','Last Modified':'1/2/2027'}
        self.html='<div class="esbd-result-title"><h4>Goods</h4></div>'+''.join(
          f'<strong>{k}: &nbsp;</strong><p>{v}</p>' for k,v in fields.items())+(
          '<div class="esbd-attachment-row "><a target="_blank" data-action="downloadURL" data-href="/core/media/media.nl?id=1234&amp;c=852252&amp;h=exampletoken12345&amp;_xt=.txt">Amend_1.txt</a></div>')
    @patch('batch.time.sleep')
    def test_listing_bound_and_rechecked(self,_):
        for change in [('1/8/','1/9/'),('ABC9','ABC10'),('1234&amp;', '0#&amp;'),('Goods','Services'),('Amend_1','Base')]:
            with self.assertRaises(ValueError):texas_esbd.inventory(self.job,self.html.replace(*change))
        def fetch(url):
            return self.html.encode() if url==self.job['href'] else b'Delivery within 7 days after order. Country of origin required.'
        result,=batch.Batch(self.root,fetch).run(dict(jobs=[self.job],issues=[]))
        self.assertEqual(result['status'],'new')
        self.assertNotIn('exampletoken',json.dumps(result))
        evidence=triage.screen(self.root/result['event'])['documents'][0]['evidence']
        self.assertTrue({'leadTime','origin'}<={e[1] for e in evidence})
        for bad in [b'<html>Login',b'Access denied',b'\0unknown']:
            with self.assertRaises(ValueError):texas_esbd.notice(bad)
    @patch('batch.time.sleep')
    def test_listing_changes_before_commit(self,_):
        bodies=iter([self.html.encode(),b'notice',self.html.replace('1/2/','1/3/').encode()])
        r,=batch.Batch(self.root,lambda u:next(bodies)).run(dict(jobs=[self.job],issues=[]))
        self.assertEqual(r['status'],'incomplete')
        self.assertFalse((self.root/r['event']/'manifest.json').exists())
    def test_source_cache(self):
        db=sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        h='a'*64
        f=dict(sourceCopy=True,revision='R',size=10,path='/files/ES-001/source.pdf',sha256=h)
        p=dict(stage='Active review',revision='R',id='ES-001',due='2027-01-02',files=[f,dict(f,path='/files/ES-001/b.pdf')])
        snap=dict(records=[p])
        def check():return source_scan.index(db,snap,'2026-12-26',self.root)
        with patch('source_scan.fetch_one',return_value=dict(sha256=h,pages=1,sheets=0,ocrPages=0,evidence=[['p1','origin','offshore contracting']])) as fetch:
            self.assertEqual(check()['unique'],1)
            self.assertEqual(check()['cached'],1)
            self.assertEqual(fetch.call_count,1)
            self.assertFalse(check()['release'])
            p['revision']='other'
            self.assertEqual(check()['unique'],0)
            self.assertEqual(len(check()['errors']),2)

    def test_different_clock_same_day_stops_before_download(self):
        job=dict(self.job,esbdTime='10:00')
        texas_esbd.inventory(job,self.html)
        for stamp in ('10:01','22:00',None,1000,''):
            with self.assertRaises(ValueError):
                texas_esbd.inventory(dict(job,esbdTime=stamp),self.html)
        requests=[]
        def fetch(url):
            requests.append(url)
            return self.html.replace('10:00 AM','10:00 PM').encode()
        with patch('batch.time.sleep'):
            r,=batch.Batch(self.root,fetch).run(dict(jobs=[job],issues=[]))
        self.assertEqual(r['status'],'incomplete')
        self.assertEqual(requests,[job['href']])
        self.assertFalse((self.root/r['event']/'manifest.json').exists())
