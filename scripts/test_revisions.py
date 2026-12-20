import tempfile, unittest
from pathlib import Path
from batch import write,digest
from revisions import matrix


class RevisionTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)
        self.event='a'*64
        identity=dict(event=self.event,code='SALE-1',page='https://example.org/1',key='b'*24)
        self.manifest=dict(identity,status='new',documents=[])
        self.issuer=dict(identity,status='open',inventoryChecked=True,listingHash='c'*64,references=[])
        for role in ['notice','schedule','amendment']:
            data=role.encode()
            h=digest(data)
            doc=dict(sha256=h,size=len(data),file=h+'.pdf')
            (self.folder/doc['file']).write_bytes(data)
            self.manifest['documents'].append(doc)
            self.issuer['references'].append(dict(id=role,kind=role,locator='p.1',sha256=h,controlling=role!='notice'))
        self.save()
        revision=matrix(self.folder,self.issuer)['revision']
        self.issuer['outputs']=[dict(id='current',event=self.event,revision=revision),
             dict(id='old',event=self.event,revision='old'),dict(id='unrelated',event='z'*64,revision='old')]

    def save(self):
        for name in ['manifest','attempt']:
            write(self.folder/(name+'.json'),self.manifest)

    def test_revision_scope_and_order(self):
        self.issuer['references'].reverse()
        check=matrix(self.folder,self.issuer)
        self.assertEqual(check['blockers'],[])
        self.assertTrue(check['reviewRequired'])
        self.assertEqual(check['stale'],['old'])
        self.assertEqual(check['controls'],['amendment','schedule'])
        for override in [dict(key='d'*24),dict(status='withdrawn'),dict(inventoryChecked=False),
                         dict(listingHash='e'*64),dict(page='https://example.org/2')]:
            self.assertEqual(matrix(self.folder,dict(self.issuer,**override))['stale'],['current','old'])
        self.issuer['references'][0]['controlling']=False
        self.assertEqual(matrix(self.folder,self.issuer)['stale'],['current','old'])

    def test_incomplete_amendment_and_unclassified_cache(self):
        self.issuer['references'][2]['sha256']='f'*64
        check=matrix(self.folder,self.issuer)
        self.assertEqual(check['rows'][2]['state'],'missing')
        self.assertIn('unclassified files',check['blockers'])
        self.assertIn('current',check['stale'])
        self.issuer['references'].append(self.issuer['references'][0])
        with self.assertRaises(ValueError):
            matrix(self.folder,self.issuer)

    def test_removed_corrupt_and_failure_remain_held(self):
        self.manifest['removed']=['9'*64]
        self.save()
        self.assertIn('verify removed files',matrix(self.folder,self.issuer)['blockers'])
        self.issuer['reviewedRemoved']=['9'*64]
        self.assertEqual(matrix(self.folder,self.issuer)['blockers'],[])
        (self.folder/self.manifest['documents'][1]['file']).write_bytes(b'bad')
        write(self.folder/'attempt.json',{'status':'incomplete'})
        check=matrix(self.folder,self.issuer)
        self.assertIn('incomplete retrieval',check['blockers'])
        self.assertEqual(check['rows'][1]['state'],'corrupt')
        self.assertIn('current',check['stale'])


if __name__=='__main__':
    unittest.main()
