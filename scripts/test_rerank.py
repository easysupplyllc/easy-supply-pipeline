from copy import deepcopy
from datetime import datetime, timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from batch import digest, write
from rerank import event_id, rerank, ET
from revisions import matrix


class Ranking(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.now=datetime(2026,12,20,12,tzinfo=ET)
        self.job=dict(type='screen',key='bdbbad16d4ee62d72b6ae898',feed='jgStateOfMontana',
                      id='SYN-01',href='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=StateOfMontana',
                      due='2027-01-10',fit=40)
        self.work=dict(digest='snapshot',day='2026-12-20',issues=[],jobs=[
            dict(type='prepare'),dict(self.job,key='d'*24,id='SYN-02',fit=55),self.job])
        self.folder=self.root/event_id(self.job)
        self.folder.mkdir()
        data=b'synthetic'
        self.h=digest(data)
        self.doc=self.folder/(self.h+'.pdf')
        self.doc.write_bytes(data)
        listing=dict(key=self.job['key'],code=self.job['id'],page=self.job['href'],event=self.folder.name)
        self.manifest=dict(listing,checked=int(self.now.timestamp())-100,status='new',
            documents=[dict(file=self.doc.name,sha256=self.h,size=len(data))])
        self.issuer=dict(listing,inventoryChecked=True,listingHash='e'*64,status='open',references=[
            dict(id='terms',kind='terms',locator='page 1',controlling=True,sha256=self.h)])
        for name in ('manifest','attempt'):
            write(self.folder/(name+'.json'),self.manifest)
        self.obs=dict(verifiedAt=int(self.now.timestamp()),revision=matrix(self.folder,self.issuer)['revision'],
            sha256=self.h,locator='private detail',units=1500,uom='EA',response='electronic')
        self.issuer['observation']=self.obs

    def run_rank(self):
        write(self.folder/'issuer.json',self.issuer)
        return rerank(self.root,self.work,self.now)

    def test_screen_only_and_no_disclosure(self):
        before=deepcopy(self.work)
        result=self.run_rank()
        self.assertEqual(before,self.work)
        self.assertNotIn('private detail',json.dumps(result))
        self.assertNotIn(self.h,json.dumps(result))
        self.assertTrue(result['reviewRequired'])
        a,b=result['screens']
        self.assertEqual((a['index'],a['score'],a['basis']),(2,84,'local'))
        self.assertEqual(b['index'],1)
        self.obs['uom']='CS'
        self.assertNotIn('volume',self.run_rank()['screens'][0]['factors'])

    def test_holds_suppress_public_and_private_credit(self):
        for change in [dict(verifiedAt=0),dict(verifiedAt=int(self.now.timestamp())+1),
                       dict(sha256='a'*64),dict(revision='old'),dict(locator='')]:
            self.issuer['observation']=dict(self.obs,**change)
            self.assertEqual(self.run_rank()['screens'][1]['score'],40)
        self.issuer['observation']=self.obs
        self.issuer['status']='withdrawn'
        self.assertIn('withdrawn',self.run_rank()['screens'][1]['hold'])
        self.issuer['status']='open'
        self.doc.write_bytes(b'corrupt')
        self.assertIn('damaged cache',self.run_rank()['screens'][1]['hold'])
        self.work['issues']=['jgStateOfMontana failed']
        self.assertEqual(self.run_rank()['screens'][1]['score'],20)

    def test_expiry_and_new_listing_key(self):
        self.now+=timedelta(days=7)
        with self.assertRaises(ValueError):
            self.run_rank()
        self.work['day']=self.now.date().isoformat()
        self.assertEqual(self.run_rank()['screens'][1]['hold'],'refresh evidence')
        self.job['key']='f'*24
        self.assertEqual(self.run_rank()['screens'][1]['hold'],'recheck listing')


if __name__=='__main__':
    unittest.main()
