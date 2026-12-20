import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
import batch, mcps, revisions

page=mcps.site+'Bid_Record/9999'
code='1234.5'
job=dict(type='screen',feed='mdmcps',key='a'*24,id=code,href=page,due='2027-01-07')
work=dict(jobs=[job, job],issues=[])
base=mcps.files+code+'/'

def link(name):
    return f"""<li><a href='{base}{name}' target='_blank'>{name}</a> &nbsp;12/17/2026</li>"""

html=f"""<table><tr><th><h3>Bid/RFP Number: {code}</h3></th></tr>
<tr><td><input id="hidDueDateTime" value="01/07/2027"/>
<h4>Due Date & Time</h4></td><td><p>01/07/2027 &nbsp; 02:00 PM <br /></p></td></tr>
<tr><td><ul>{link('Specification.pdf')}{link('UPDATED Item.pdf')}{link('Erratum-Addendum 1.pdf')}</ul>
<a href="{mcps.market}99">BPM000099</a></td></tr></table>"""

def parse(body):
    return mcps.inventory(page,code,job['due'],body)

def transport(url):
    if url==page:
        return html.encode()
    return b'%PDF-1.6\n'+batch.digest(url.encode()).encode()+b'\n%%EOF'

@patch('batch.time.sleep')
class Tests(unittest.TestCase):
    def test_routes(self,_):
        self.assertEqual(batch.route(job),'mcps')
        for diff in [dict(href=page+'?id=3'),dict(feed='nyogs'),dict(id='1234x5'),dict(due=None),
                     dict(type='verify date'),dict(href=page.replace('https','http'))]:
            self.assertIsNone(batch.route(dict(job,**diff)))
        for bad in [html.replace(base,base+'../'),html.replace('ww2.', 'other.'),
                    html.replace('Specification.pdf','Spec.pdf',1),html.replace('UPDATED','UPDATED%2F'),
                    html.replace('01/07','01/08'),html.replace('000099','000098'),
                    html.replace('1234.5','1234.6',1),html.replace('</ul>',link('Specification.pdf')+'</ul>'),
                    html.replace('</ul>','<li>see portal</li></ul>'),html.replace('UPDATED','Canceled'),
                    html.replace('</td>', '<a href="/file">another</a></td>',1)]:
            with self.assertRaises(ValueError):
                parse(bad)

    def test_revision_priority_and_review(self,_):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            calls=[]
            result,=batch.Batch(root,lambda u:calls.append(u) or transport(u)).run(work,only='mcps')
            self.assertEqual(result['status'],'new')
            self.assertEqual(calls,[page,base+'Erratum-Addendum%201.pdf',base+'UPDATED%20Item.pdf',base+'Specification.pdf',page])
            self.assertEqual(result['issuerLocal'],'2027-01-07T14:00')
            self.assertFalse(batch.Batch(root,transport).run(work))
            folder=root/result['event']
            issuer=result['suggestedInventory']
            self.assertIn('verify marketplace addenda',revisions.matrix(folder,issuer)['blockers'])
            issuer.update(inventoryChecked=True,status='open',marketplaceChecked=True)
            for r in issuer['references']:
                r['controlling']=r['revised']
            self.assertFalse(revisions.matrix(folder,issuer)['blockers'])
            issuer['issuerLocal']='2027-01-07T17:00'
            issuer['references'][0]['locator']=page
            self.assertIn('verify issuer file links',revisions.matrix(folder,issuer)['blockers'])
            self.assertIn('verify issuer deadline',revisions.matrix(folder,issuer)['blockers'])
            with patch('batch.time.time',return_value=result['next']+1):
                second,=batch.Batch(root,lambda u:transport(u).replace(b'02:00',b'03:00')).run(work)
                self.assertEqual(second['status'],'changed')
                self.assertEqual(second['previousHashes'],sorted(d['sha256'] for d in second['documents']))

    def test_listing_drift_type_mismatch_and_hold(self,_):
        for mode in ('drift','bad','denied'):
            calls=[]
            def get(url):
                calls.append(url)
                if url==page:
                    if mode=='drift' and len(calls)>1:
                        return html.replace('02:00','04:00').encode()
                    return html.replace('.pdf','.xlsx').encode() if mode=='bad' else transport(url)
                if mode=='denied':
                    raise HTTPError(url,429,'stop',{'Retry-After':'70000'},None)
                return transport(url)
            with tempfile.TemporaryDirectory() as tmp:
                root=Path(tmp)
                r,=batch.Batch(root,get).run(work)
                self.assertEqual(r['status'],'incomplete')
                self.assertFalse((root/r['event']/'manifest.json').exists())
                if mode=='denied':
                    self.assertEqual(len(calls),2)
                    self.assertIn('ww2.montgomeryschoolsmd.org',batch.load(root/'holds.json'))
