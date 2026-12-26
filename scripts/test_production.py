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


    def event(self,n,day):
        return dict(type='screen',feed='iwcampbell',key=f'{n:024x}',id=str(n),due=day,
          href=f'https://ccsdpurchasing.ionwave.net/PublicDetail.aspx?bidID={n}&SourceType=1')

    def dispatch(self,jobs,hours=0,limit=3,handler=None,issues=()):
        from datetime import datetime,timezone
        from zoneinfo import ZoneInfo
        now=datetime(2026,12,26,15,tzinfo=timezone.utc).timestamp()+3600*hours
        def fetch(url):
            if 'PublicDetail' in url:
                code=url.split('bidID=')[1].split('&')[0]
                return f'<span id="ctl00_mainContent_lblNumber">{code}</span><a href="Extract.aspx?e=abc">Doc</a>'.encode()
            return b'%PDF-1.7\nexample\n%%EOF'
        with patch('batch.time.time',return_value=now),patch('batch.time.sleep'):
            worker=p.batch.Batch(self.root,handler or fetch)
            results=worker.dispatch(dict(jobs=jobs,issues=issues,day=datetime.fromtimestamp(now,ZoneInfo('America/New_York')).date().isoformat()),limit)
            self.plan=worker.schedule
            return [row['code'] for row in results]

    def test_rotates_after_checkpoint_restore(self):
        jobs=[self.event(n,f'2027-01-{n:02}') for n in range(11,0,-1)]
        self.assertEqual(self.dispatch(jobs),['1','2','3'])
        p.checkpoint(self.db,self.root)
        self.root=self.root/'restore'
        self.root.mkdir()
        p.checkpoint(self.db,self.root,True)
        self.assertEqual(self.dispatch(jobs,12),['4','5','6'])
        self.assertEqual(self.dispatch(jobs,24),['7','8','9'])
        self.assertEqual(self.dispatch(jobs,36)[:2],['10','11'])

    def test_no_repeat_and_revision(self):
        j=self.event(1,'2027-01-01')
        self.assertEqual(self.dispatch([j,j]),['1'])
        self.assertEqual(self.dispatch([j],12),[])
        self.assertEqual(self.dispatch([dict(j,key='f'*24)],12),['1'])
        self.assertEqual(self.dispatch([j,dict(j,key='e'*24)],24),[])
        self.assertEqual(self.plan[0]['reason'],'conflicting listings')

    def test_elapsed_and_final_day(self):
        jobs=[self.event(n,'2026-12-27') for n in range(1,4)]
        self.dispatch(jobs)
        later=self.event(4,'2027-01-01')
        self.assertEqual(self.dispatch(jobs+[later],24),['1','4'])
        self.assertEqual(self.dispatch(jobs,48),[])
        self.assertEqual(self.dispatch([dict(later,clock={'utc':'2026-12-28T15:00:00Z'})],48),[])

    def test_hold_failed_feed_and_backoff(self):
        j=self.event(1,'2027-01-01')
        self.assertEqual(self.dispatch([j],issues=['iwcampbell error']),[])
        self.assertEqual(self.dispatch([j],handler=lambda u:b'no listing'),['1'])
        self.assertEqual(self.dispatch([j],12),[])
        p.batch.write(self.root/'holds.json',{'ccsdpurchasing.ionwave.net':2000000000})
        self.assertEqual(self.dispatch([j],24),[])
        self.assertEqual(self.plan[0]['reason'],'host cooldown')

    def test_review_outside_batch(self):
        work=dict(day='2026-12-26',jobs=[
            self.event(3,'2026-12-27'),
            dict(type='screen',feed='gc',key='k',due='2026-12-28'),
            dict(type='prepare',project='ES-065',due='2026-12-28T00:00'),
            dict(type='verify date',due=None),
            dict(type='missing',due='2026-12-23')])
        result=p.review_order(work,{'k'})
        self.assertEqual([x['index'] for x in result['byDeadline']],[2,1])
        self.assertTrue(result['byDeadline'][1]['verifyIssuer'])
        self.assertEqual([x['index'] for x in result['verifyDates']],[3,4])

    def test_clock_order_and_opening(self):
        jobs=[dict(self.event(n,'2026-12-27'),clock=dict(utc=f'2026-12-27T{hour}:00:00Z')) for n,hour in [(1,19),(2,15)]]
        jobs.append(dict(type='verify date',feed='county36029',key='a'*24,id='260219-005',
             href=p.batch.ERIE,inventoryKey='b'*24,opening='2026-12-26 2:30 pm'))
        self.dispatch(jobs,limit=0)
        self.assertEqual([r['code'] for r in self.plan],['260219-005','2','1'])
        self.assertTrue(self.plan[0]['verifyDate'])

if __name__=='__main__':unittest.main()
