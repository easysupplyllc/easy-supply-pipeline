import hashlib, json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
import batch, revisions

code='123456-001'
opening='2026-12-29 2:30 pm'
base='/purchasing/sites/www3.erie.gov.purchasing/files/bids/2026-12/'+code+'-'
paths=[base+'paper.pdf',base+'addendum.pdf']
pack=lambda x:json.dumps(x,separators=(',',':'))
rev=pack([code,opening,paths,True,'Formal','Copy paper'])
key=hashlib.sha256(pack(rev).encode()).hexdigest()[:24]
job=dict(feed='county36029',type='verify date',key='a'*24,href=batch.ERIE,id=code,inventoryKey=key,opening=opening)
body=f"""<table><thead>Type Bid Number Category Title Description Opening Date/Time Sort descending Bid File Addendum</thead>
<tbody><tr><td>Formal</td><td>{code}</td><td>Paper</td><td>Copy paper</td>
<td>PLEASE DOWNLOAD BID SPECIFICATIONS.</td><td>Opening: Tuesday, December 29, 2026 - 2:30 pm</td>
<td><a href="{paths[0]}">Bid</a></td><td><a href="{paths[1]}">Addendum</a></td></tr></tbody></table>""".encode()


@patch('batch.time.sleep')
class Erie(unittest.TestCase):
    def test_bound_listing_and_review(self,_):
        calls=[]
        def transport(url):
            calls.append(url)
            return body if url==batch.ERIE else b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            result,=batch.Batch(root,transport).run(dict(issues=[],jobs=[job,job]))
            self.assertEqual(calls,[batch.ERIE,*['https://www3.erie.gov'+p for p in paths],batch.ERIE])
            self.assertEqual(result['status'],'new')
            issuer=result['suggestedInventory']
            self.assertEqual([r['kind'] for r in issuer['references']],['notice','amendment'])
            folder=root/result['event']
            issuer.update(status='open',inventoryChecked=True)
            for ref in issuer['references']:
                ref['controlling']=True
            self.assertEqual(revisions.matrix(folder,issuer)['blockers'],['verify issuer deadline'])
            issuer.update(deadlineChecked=True,deadlineEvidence='Synthetic page 1')
            self.assertFalse(revisions.matrix(folder,issuer)['blockers'])
            issuer['references'][1]['locator']=batch.ERIE
            self.assertIn('verify issuer file links',revisions.matrix(folder,issuer)['blockers'])

    def test_refuse_stale_or_cross_event_rows_and_holds(self,_):
        for attr in [dict(href=batch.ERIE+'?x'),dict(inventoryKey=None),dict(type='screen'),dict(feed='other')]:
            self.assertIsNone(batch.route({**job,**attr}))
        for mode,count in [('drift',4),('denied',2),('mismatch',1),('offsite',1),('partial',2)]:
            calls=[]
            def get(url):
                calls.append(url)
                if url==batch.ERIE:
                    if mode=='drift' and len(calls)>1:
                        return body.replace(b'2:30',b'2:31')
                    if mode=='mismatch':
                        return body.replace(b'001-paper',b'002-paper')
                    if mode=='offsite':
                        return body.replace(b'/purchasing/',b'https://example.org/')
                    return body
                if mode=='denied':
                    raise HTTPError(url,429,'stop',{'Retry-After':'70000'},None)
                if mode=='partial':
                    return b'%PDF-1.4'
                return b'%PDF-1.4\n%%EOF'
            with tempfile.TemporaryDirectory() as tmp:
                root=Path(tmp)
                r,=batch.Batch(root,get).run(dict(issues=[],jobs=[job]))
                self.assertEqual(r['status'],'incomplete')
                self.assertFalse((root/r['event']/'manifest.json').exists())
                self.assertEqual(len(calls),count)
                if mode=='denied':
                    self.assertIn('www3.erie.gov',batch.load(root/'holds.json'))
