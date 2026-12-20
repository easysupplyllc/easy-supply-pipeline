import json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from batch import Batch, route
from revisions import matrix
import ogs

page=ogs.origin+'/procurement/biddocument/12345BID'
job=dict(type='verify date',feed='nyogs',id='12345',href=page,key='a'*24)
row='<tr><td><a href="/bid-12345-{}">File</a></td><td>PDF</td></tr>'
html='IFB 12345 total of two (2) files<table>'+row.format('solicitation')+row.format('solicitation-update')+'</table>'
alias=ogs.origin+'/bid-12345-solicitation-update'
target=ogs.origin+'/system/files/documents/2026/12/0570012345p1_update.pdf'


class Inventory(unittest.TestCase):
    def test_fail_closed(self):
        self.assertEqual(route(job),'nyogs')
        for change in [dict(id='12346'),dict(type='missing'),dict(href=page+'?x=1'),dict(feed='gc')]:
            self.assertIsNone(route(dict(job,**change)))
        for bad in [html.replace('12345','12346',1),html.replace('(2)','(3)'),html.replace('-update',''),
                    html.replace('-update','?token=x'),html.replace('-update','-other'),html.replace('href="/','href="//other/'),
                    html.replace('bid-12345','bid-12349')]:
            with self.assertRaises(ValueError):
                ogs.inventory(page,'12345',bad)

    def test_single_hop_only(self):
        for bad in [target+'?signature=x',target.replace('12345','98765'),target.replace('ogs.ny.gov','other.example.org'),
                    target.replace('2026','..'),target.replace('.pdf','.exe')]:
            def get(url):
                self.assertEqual(url,alias)
                raise HTTPError(url,301,'Redirect',{'Location':bad},None)
            with self.assertRaises(ValueError):
                ogs.read_file(alias,'12345',get)

    @patch('batch.time.sleep')
    def test_inventory_to_revision_matrix(self,sleep):
        calls=[]
        def get(url):
            calls.append(url)
            if url==page:return html.encode()
            if url==alias:raise HTTPError(url,301,'Redirect',{'Location':target},None)
            return b'%PDF-1.4\n'+(b'Update' if url==target else b'Notice')+b'\n%%EOF'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            m,=Batch(root,get).run(dict(jobs=[job],issues=[]))
            self.assertEqual(m['status'],'new')
            self.assertEqual(calls[:3],[page,alias,target])
            self.assertNotIn(target,json.dumps(m))
            self.assertEqual(m['documents'][0]['label'],'Revision reference 1')
            refs=m['suggestedInventory']
            self.assertEqual(refs,ogs.references(m,html))
            folder=root/m['event']
            self.assertIn('verify issuer inventory',matrix(folder,refs)['blockers'])
            refs.update(status='open',inventoryChecked=True)
            for r in refs['references']:r['controlling']=True
            self.assertFalse(matrix(folder,refs)['blockers'])
            a,b=refs['references']
            a['sha256'],b['sha256']=b['sha256'],a['sha256']
            self.assertIn('reference does not match source',matrix(folder,refs)['blockers'])
            refs['listingHash']='0'*64
            self.assertIn('listing changed',matrix(folder,refs)['blockers'])
            with self.assertRaises(ValueError):
                ogs.references(m,html+' new')

    @patch('batch.time.sleep')
    def test_budget_stops_large_inventory_before_publishing(self,sleep):
        large=html.replace('(2)','(20)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,19))+'</table>')
        def get(url):
            if url==page:return large.encode()
            if url.startswith(ogs.origin+'/bid-'):
                raise HTTPError(url,301,'Redirect',{'Location':target},None)
            return b'%PDF-1.4\nDocument\n%%EOF'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            batch=Batch(root,get)
            m,=batch.run(dict(jobs=[job],issues=[]))
            self.assertEqual(batch.requests,36)
            self.assertEqual(m['status'],'incomplete')
            self.assertNotIn('suggestedInventory',m)
            self.assertFalse((root/m['event']/'manifest.json').exists())
