import json
import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from batch import Batch, route
from civic import inventory
from revisions import matrix

origin='https://www.luzernecounty.org'
page=origin+'/bids.aspx?bidID=17'
job=dict(feed='board31',id='27-101',key='c'*24,label='Boxes',buyer='Luzerne County, PA',
         due='2027-01-11',type='screen',href=page)
work=dict(jobs=[job,job],issues=[])
html=f'''<meta property="og:url" content="{page}">
<table summary="Bid details"><tr><th>Bid Number:</th><td>Ref. #27-101</td></tr>
<tr><th>Bid Title:</th><td>Boxes</td></tr><tr><th>Status:</th><td>Open</td></tr></table>
<table class="bidDetailSections"><tr><td>Closing Date/Time:</td></tr>
<tr><td>1/11/2027 11:00 AM</td></tr>
<tr><td>Related Documents:</td></tr><tr><td><div class="relatedDocuments">
<a target=_blank href=/DocumentCenter/View/10>Boxes (PDF)</a><br>
<a target=_blank href=/DocumentCenter/View/11>Addendum 1 (PDF)</a><br>
</div></td></tr></table><a href="/DocumentCenter/View/23">Footer</a>'''


class CivicTests(unittest.TestCase):
    def test_exact_event_only(self):
        self.assertEqual(route(job),'civic')
        for change in [dict(type='missing'),dict(feed='city11'),dict(href=page+'&extra=X'),
                       dict(buyer='Other'),dict(key='x'),dict(href=page.replace('.org','.org.example'))]:
            self.assertIsNone(route(dict(job,**change)))
        for old,new in [('17','18'),('27-101','27-102'),('Boxes','Tools'),('Open','Closed'),
                        ('1/11/','1/12/'),('11:00','24:00'),('View/11','View/10'),
                        ('href=/','data-href=/'),('href=/','href=//other/'),('View/10','View/10?x'),
                        ('target=_blank','href=/extra'),('<br>','<br>see portal'),
                        ('<td>1/11','<td><a href="/extra">more</a>1/11')]:
            with self.subTest(old=old,new=new),self.assertRaises(ValueError):
                inventory(job,html.replace(old,new))

    @patch('batch.time.sleep')
    def test_final_listing_race_preserves_newer_local_review(self,_):
        from batch import write
        for name in ('attempt.json','manifest.json'):
            with self.subTest(name=name),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                def get(url):
                    calls.append(url)
                    return html.encode() if url==page else b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                before,=Batch(root,get).run(work)
                folder=root/before['event']
                newer=dict(before,next=before['next']+600)
                calls.clear()
                def race(url):
                    data=get(url)
                    if calls.count(page)==2:write(folder/name,newer)
                    return data
                result,=Batch(root,race).run(dict(work,jobs=[dict(job,key='a'*24)]))
                self.assertEqual(result['error'],'verify local metadata')
                self.assertEqual(len(calls),4)
                self.assertEqual(len(list(folder.glob('*.receipt.json'))),1)
                for file in ('attempt.json','manifest.json'):
                    self.assertEqual(json.loads((folder/file).read_bytes()),newer if file==name else before)

    @patch('batch.time.sleep')
    def test_recheck_and_supplement_review(self,_):
        calls=[]
        def fetch(url):
            calls.append(url)
            if url==page:return (html+str(len(calls))).encode()
            return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            self.assertFalse(Batch(root,fetch).run(dict(work,issues=['board31 failed'])))
            m,=Batch(root,fetch).run(work,only='civic')
            self.assertEqual(calls,[page,origin+'/DocumentCenter/View/11',origin+'/DocumentCenter/View/10',page])
            folder=root/m['event']
            self.assertEqual(m['status'],'new')
            issuer=m['suggestedInventory']
            self.assertEqual(issuer['references'][0]['kind'],'amendment')
            for r in issuer['references']:r['controlling']=True
            issuer.update(status='open',inventoryChecked=True)
            self.assertEqual(matrix(folder,issuer)['blockers'],['verify issuer deadline','verify issuer supplements'])
            issuer.update(deadlineChecked=True,deadlineEvidence='Notice p.1 ET',supplementsChecked=True)
            before=matrix(folder,issuer)
            self.assertFalse(before['blockers'])
            self.assertNotEqual(before['revision'],matrix(folder,dict(issuer,deadlineEvidence='Corrected'))['revision'])
            self.assertIn('verify issuer deadline',matrix(folder,dict(issuer,civicClose='noon'))['blockers'])
            issuer['references'][0]['locator']+='1'
            self.assertIn('verify issuer file links',matrix(folder,issuer)['blockers'])
            self.assertFalse(Batch(root,fetch).run(work))
            self.assertEqual(len(calls),4)
            # A damaged success must not authorize a replacement fetch
            # while the event is still inside its cooldown.
            for patch in (dict(recheckedHash='0'*64),dict(listingHash={},recheckedHash={})):
                damaged=json.dumps(dict(m,**patch))
                for name in ('attempt.json','manifest.json'):
                    (folder/name).write_text(damaged)
                bad,=Batch(root,fetch).run(work)
                self.assertEqual(bad['error'],'verify local metadata')
                self.assertEqual(len(calls),4)
                self.assertEqual((folder/'attempt.json').read_text(),damaged)

    @patch('batch.time.sleep')
    def test_incomplete_runs_never_publish(self,_):
        for case in ('hold','budget','denied','date','label','format','missing','revision'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                calls=[]
                def fetch(url):
                    calls.append(url)
                    if url!=page:return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                    if case=='format':return html.replace('PDF','XLSX').encode()
                    if len(calls)==1:return html.encode()
                    if case=='denied':raise HTTPError(url,429,'slow',{},None)
                    if case=='date':return html.replace('11:00','11:30').encode()
                    if case=='label':return html.replace('Addendum 1','Addendum 2').encode()
                    if case=='revision':return html.replace('View/11','View/13').encode()
                    return html.replace('relatedDocuments','other').encode()
                b=Batch(Path(d),fetch)
                if case=='hold':b.retry['www.luzernecounty.org']=10**12
                if case=='budget':b.requests=33
                m,=b.run(work)
                self.assertEqual(m['status'],'incomplete')
                self.assertNotIn('suggestedInventory',m)
                self.assertFalse((Path(d)/m['event']/'manifest.json').exists())
                if case=='denied':self.assertTrue(b.retry)
                if case=='hold':self.assertFalse(calls)
                self.assertLessEqual(b.requests,36)
