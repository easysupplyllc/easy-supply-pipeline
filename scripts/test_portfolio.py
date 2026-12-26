import hashlib,sqlite3,unittest
from unittest.mock import Mock
import portfolio as f,linked_files

class Portfolio(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        f.init(self.db)
        self.addCleanup(self.db.close)
        self.p=dict(id='P',revision='r',name='Items',stage='Active review',code='1',due='2027-01-01',
                    files=[dict(sourceCopy=True,revision='r',sha256='a'*64)])
        self.policy=dict(market='X')
        self.day='2026-12-26'
        self.review=dict(project='P',revision='r',market='X',sha256='a'*64,inventory=['a'*64],page=3,
            clause='reviewed text',checked=self.day,amendmentsChecked=True,allowed=True,
            allItems=True,allSteps=True,reviewed=True,conditionsMet=True)
    def assess(self,t,**kw):
        return f.assessment(self.p,t,self.policy,{**self.review,**kw},self.day)
    def test_priority(self):
        self.assertEqual(self.assess(dict(days=60))['group'],0)
        self.assertEqual(self.assess(dict(days=59))['group'],2)
        self.assertEqual(self.assess(dict(origin='U.S. production only'))['group'],3)
        self.assertEqual(self.assess(dict(stop=True))['group'],4)
        self.assertEqual(self.assess(dict(origin='Overseas partners permitted'),allowed=None)['origin'],'verify country')
        for change in [dict(revision='s'),dict(checked='2026-12-18'),dict(inventory=[]),dict(allSteps=False),dict(market='Y')]:
            self.assertEqual(self.assess({},**change)['origin'],'unknown')
        self.assertEqual(f.assessment(self.p,{},self.policy,self.review,self.day,True)['origin'],'recheck')
    def test_distribution(self):
        score=lambda x:sum(f.fit('Items',x,{}).values())
        self.assertGreater(score('single delivery'),score('72 delivery locations'))
        self.assertLess(score('monthly releases with physical samples'),score('one lot'))
    def test_decisions(self):
        work=dict(day=self.day,decisionSequence=1,jobs=[])
        c=dict(enabled=True,choices=[dict(id='P',revision='r',choice='pass',sequence=1)])
        run=lambda:f.rank(self.db,work,dict(records=[self.p]),c,self.policy,{'P':{}})
        self.assertEqual(run(),[])
        c['choices']*=2
        self.assertRaises(ValueError,run)
        c['choices']=[]
        self.assertRaises(ValueError,run)
    def test_dependencies(self):
        self.db.execute('CREATE TABLE catalog(id,payload)')
        r=dict(authenticated=True,revoked=False,expires='2027-01-03T00:00:00Z')
        review=dict(dependsOn=[dict(id='r',recordDigest=f.fingerprint(r))])
        self.db.execute('INSERT INTO catalog VALUES (?,?)',('r',f.packed(r)))
        self.assertTrue(f.dependencies(self.db,review,self.day))
        self.assertFalse(f.dependencies(self.db,review,'2027-01-05'))
        self.db.execute('DELETE FROM catalog')
        self.assertFalse(f.dependencies(self.db,review,self.day))
    def test_cache(self):
        target=dict(id='P',url='https://buyer.example/doc.pdf',revision='r')
        w=Mock(retry={})
        w.exhausted.return_value=False
        w.get.return_value=b'test'
        row=dict(**target,hash=hashlib.sha256(b'test').hexdigest(),checked='1970-01-01T00:00:00Z',failed=False)
        run=lambda:linked_files.collect(self.db,w,[target],dict(records=[row]),[self.p],1,10)[0]['status']
        self.assertEqual(run(),'downloaded')
        self.assertEqual(run(),'cached')
        row['changed']=True
        self.assertEqual(run(),'check issuer')
        w.get.assert_called_once()

if __name__=='__main__':unittest.main()
