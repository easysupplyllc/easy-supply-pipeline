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
    def test_format_fragments_in_adjacent_captions_do_not_override_dated_rows(self):
        files=[row.format(name).replace('</a>',f'</a> (Revised: 12-{n}-2026)')
               for n,name in enumerate(('solicitation','solicitation-update'),20)]
        def listing(a,b,middle=''):
            table='<caption>'+a+'</caption>'+files[0]+middle+'<caption>'+b+'</caption>'+files[1]
            return ogs.inventory(page,job['id'],'IFB 12345 total of two (2) files<table>'+table+'</table>')
        expected=listing('Notes','Resources')
        self.assertEqual(sorted(x['issuerUpdate']['date'] for x in expected),['2026-12-20','2026-12-21'])
        for word in ('PDF','Word','Excel'):
            for pos in range(1,len(word)):
                left,right=word[:pos],word[pos:]
                for a,b in [(left,right),(left+'<br>Page 1 of 4', 'Continued<br>'+right),
                            (left+'<br>Page 1 — Conti','nued · 12/17/2026<br>'+right)]:
                    with self.subTest(a=a,b=b):
                        with self.assertRaisesRegex(ValueError,'file caption'):
                            listing(a,b)
                        self.assertEqual(listing(a,b,'<caption>Separate heading</caption>'),expected)
                middle='<caption>Continued · 12/17/2026 · Page 2 —</caption>'
                for repeat in (1,2):
                    with self.assertRaisesRegex(ValueError,'file caption'):
                        listing(left+'<br>Page 1 —','Continued<br>'+right,middle*repeat)
                with self.assertRaisesRegex(ValueError,'file caption'):
                    listing(left+'<br>Page 1 —','nued<br>'+right,middle*2+'<caption>Conti</caption>')
                self.assertEqual(listing(left+'<br>Page 1','Continued discussion<br>'+right),expected)
        self.assertEqual(listing('Wor','ding and resources'),expected)

    def test_running_date_between_two_caption_headers_cannot_hide_a_file_format(self):
        first,second=[row.format(name).replace('</a>',f'</a> (Revised: 12-{n}-2026)')
                      for n,name in enumerate(('solicitation','solicitation-update'),20)]
        def listing(caption):
            return ('IFB 12345 total of two (2) files<table><caption>'+caption+
                    '</caption>'+first+second+'</table>')
        expected=ogs.inventory(page,job['id'],listing('Documents'))
        for left,right in [('Page 1 of 8 — Continued','Page 2 of 14 — Continued'),
                           ('(Continued) Page 1 of 9','Continued Page 2 of 1<b>5</b>')]:
            for prefix,suffix in [('P','DF'),('Wo','rd'),('Ex','cel'),('Revi','sed: 12-23-2026')]:
                for separator in (' · ','<br>'):
                    heading=separator.join([left,'12/1<em>7</em>/2026',right])
                    caption=prefix+'<br>'+heading+'<br>'+suffix
                    with self.subTest(caption=caption):
                        with self.assertRaisesRegex(ValueError,'file caption|unassigned document date'):
                            ogs.inventory(page,job['id'],listing(caption))
                        for control in ['Continued discussion','12/18/2026','Page 1234<b>5</b> — Continued']:
                            changed=caption.replace(right,control)
                            self.assertEqual(ogs.inventory(page,job['id'],listing(changed)),expected)
        outside='<p>Revi<br>'+left+' · 12/17/2026 · '+right+'<br>sed: 12-23-2026</p>'
        self.assertEqual(ogs.inventory(page,job['id'],listing('Documents')+outside),expected)

    def test_duplicate_running_headers_between_captions_do_not_hide_a_revision(self):
        first,second=[row.format(name).replace('</a>',f'</a> (Revised: 12-{n}-2026)')
                      for n,name in enumerate(('solicitation','solicitation-update'),20)]
        def listing(left,right):
            return ('IFB 12345 total of two (2) files<table><caption>'+left+'</caption>'+
                    first+'<caption>'+right+'</caption>'+second+'</table>')
        expected=ogs.inventory(page,job['id'],listing('Notes','Attachments'))
        self.assertEqual(sorted(x['issuerUpdate']['date'] for x in expected),['2026-12-20','2026-12-21'])
        for marker in ('Page 12 — Continued','(Continued) - Page 1<b>2</b> of 14',
                       'Page 1 · Continued · Page 2','Page 1234 — Continued'):
            for gap in (' ','<br>'):
                for prefix,suffix in (('Revi','sed'),('N','ew')):
                    left=prefix+'<br>12/16/2026'+gap+marker
                    right=marker+gap+marker+gap+'12/1<em>6</em>/2026<br>'+suffix+': 12-22-2026'
                    with self.subTest(marker=marker,gap=gap,prefix=prefix):
                        with self.assertRaisesRegex(ValueError,'unassigned document date'):
                            ogs.inventory(page,job['id'],listing(left,right))
                        for control in ('Continued discussion','12/17/2026','Page 1234<b>5</b> — Continued'):
                            changed=right.replace(marker,control)
                            self.assertEqual(ogs.inventory(page,job['id'],listing(left,changed)),expected)

    def test_running_dates_split_inside_paired_headings_need_both_captions(self):
        first,second=[row.format(name).replace('</a>',f'</a> (Revised: 12-{n}-2026)')
                      for n,name in enumerate(('solicitation','solicitation-update'),20)]
        def listing(left,right):
            return ('IFB 12345 total of two (2) files<table><caption>'+left+'</caption>'+
                    first+'<caption>'+right+'</caption>'+second+'</table>')
        expected=ogs.inventory(page,job['id'],listing('Notes','Files'))
        stamp='12/17/2026'
        for prefix,suffix in [('Revi','sed'),('N','ew')]:
            for split in (1,2,3,4,6,7,8,9):
                parts=[stamp,'Page','1','—','Continued',stamp,'Page','2','—','Continued',stamp]
                def captions(words):
                    left='Meet on 12/20/2026<br>'+prefix+'<br>'+' '.join(words[:split])
                    right=' '.join(words[split:])+'<br>'+suffix+': 12-22-2026<br>See minutes 12/23/2026'
                    return listing(left,right)
                with self.subTest(prefix=prefix,split=split):
                    with self.assertRaisesRegex(ValueError,'unassigned document date'):
                        ogs.inventory(page,job['id'],captions(parts))
                    for k,control in [(2,'1234<b>5</b>'),(7,'23456'),(4,'Continued discussion'),
                                      (9,'Continued discussion'),(5,'meeting on '+stamp)]:
                        changed=parts.copy()
                        changed[k]=control
                        self.assertEqual(ogs.inventory(page,job['id'],captions(changed)),expected)

    def test_three_captions_cannot_conceal_a_revision_between_separately_dated_files(self):
        files=[row.format(name).replace('</a>',f'</a> <em>(Revised: 12-{n}-2026)</em>')
               for n,name in enumerate(('solicitation','solicitation-update'),20)]
        def listing(a,b,c):
            caption=lambda text:'<caption>'+text+'</caption>'
            return ('IFB 12345 total of two (2) files<table>'+caption(a)+files[0]+caption(b)+
                    files[1]+caption(c)+'</table>')
        expected=ogs.inventory(page,job['id'],listing('Notes','Files','Attachments'))
        self.assertEqual(sorted(x['issuerUpdate']['date'] for x in expected),['2026-12-20','2026-12-21'])
        for prefix,suffix in [('Revi','sed'),('N','ew')]:
            for last in ('',' · 12/17/2026 · Page 3 — Conti&shy;nued'):
                a=prefix+'<br>Pa<b>g</b>e 1 —'
                b='Continued · 12/1<em>7</em>/2026 · Page 2 —'
                c='Continued'+last+'<br>'+suffix+': 12-23-2026'
                with self.subTest(prefix=prefix,last=last):
                    with self.assertRaisesRegex(ValueError,'unassigned document date'):
                        ogs.inventory(page,job['id'],listing(a,b,c))
                    for control in [b.replace('Continued','Continued discussion'),
                                    b.replace('Page 2','Page 12345'),'Meeting notes']:
                        self.assertEqual(ogs.inventory(page,job['id'],listing(a,control,c)),expected)
                    # A row boundary just after the running date or
                    # second page number cannot truncate the header.
                    for pivot in ('2026','Page 2'):
                        cut=b.index(pivot)+len(pivot)
                        with self.assertRaisesRegex(ValueError,'unassigned document date'):
                            ogs.inventory(page,job['id'],listing(a,b[:cut],b[cut:].strip()+' '+c))
                    separated=listing(a,b,c).replace('</caption><tr>','</caption>Notes<tr>',1)
                    with self.assertRaisesRegex(ValueError,'displaced issuer table text'):
                        ogs.inventory(page,job['id'],separated)

    def test_split_counter_across_four_file_boundaries_preserves_independent_revisions(self):
        files=[row.format(name).replace('</a>',f'</a> <em>(Revised: 12-{n}-2026)</em>')
               for n,name in enumerate(('solicitation','solicitation-update','attachment-1','attachment-2'),20)]
        def inventory(parts):
            table=''.join('<caption>'+s+'</caption>'+file for s,file in zip(parts,files+['']))
            return ogs.inventory(page,job['id'],'IFB 12345 total of four (4) files<table>'+table+'</table>')
        expected=inventory(['Notes']*5)
        self.assertEqual(sorted(x['issuerUpdate']['date'] for x in expected),
                         ['2026-12-20','2026-12-21','2026-12-22','2026-12-23'])
        for left,right in [('Revi','sed'),('N','ew')]:
            start=left+'<br>Page 1 —'
            second='Continued · 12/1<em>7</em>/2026 · Page 2 —'
            third='Conti&shy;nued · 12/17/2026 · Page 3 —'
            end='Continued<br>'+right+': 12-24-2026'
            for parts in ([start,second,third,end,'Notes'],
                          [start,second,third,'Conti','nued<br>'+right+': 12-24-2026']):
                with self.subTest(parts=parts):
                    with self.assertRaisesRegex(ValueError,'unassigned document date'):
                        inventory(parts)
                    for change in ('Continued discussion','Page 1234<b>5</b>','Independent heading'):
                        control=parts.copy()
                        control[1]=change
                        self.assertEqual(inventory(control),expected)

    def test_caption_header_across_maximum_inventory(self):
        names=['solicitation']+['attachment-'+str(i) for i in range(1,24)]
        groups=''.join('<tbody>'+row.format(name)+'</tbody>' for name in names)
        base='IFB 12345 total of twenty-four (24) files<table><caption>Notes<br>Revi<br>Page 1</caption>'
        for qualifier in ('Continued discussion','Continued','(continued)',
                          'Conti&shy;nued','(con<em>tin</em>ued)','Conti&#173;nued discussion'):
            body=base+groups+'</table><p>'+qualifier+'<br>Page 2<br>sed: 12-22-2026</p>'
            if qualifier.endswith(' discussion'):
                self.assertEqual(len(ogs.inventory(page,job['id'],body)),24)
            else:
                with self.assertRaisesRegex(ValueError,'unassigned document date'):
                    ogs.inventory(page,job['id'],body)

    @patch('batch.time.sleep')
    def test_replacement_or_stamp_change_does_not_overwrite_last_success(self,_):
        from batch import digest,load
        import retrieve
        initial=html.replace('update">File</a>','update">File</a> (Revised: 12-01-2026)')
        for case in ('swap','day','action','unavailable'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                changed={'swap':initial.replace('solicitation-update','addendum-1'),
                         'day':initial.replace('12-01','12-02'),
                         'action':initial.replace('Revised:','New:'),
                         'unavailable':initial}[case]
                body=html
                calls=[]
                pdf=lambda url:b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                def get(url):
                    calls.append(url)
                    if url!=page:
                        return pdf(url)
                    if calls.count(page)==1 or not failing:
                        return body.encode()
                    if case=='unavailable':
                        raise HTTPError(url,503,'unavailable',{'Retry-After':'7200'},None)
                    return changed.encode()
                def run(now,key='b',spent=0):
                    calls.clear()
                    with patch('batch.time.time',return_value=now):
                        batch=Batch(root,get)
                        batch.used=spent
                        results=batch.run(dict(jobs=[dict(job,key=key*24)],issues=[]))
                        self.assertEqual(batch.requests,len(calls))
                        self.assertLessEqual(batch.used,60_000_000)
                        return results
                failing=False
                first,=run(100,'a')
                folder=root/first['event']
                manifest=folder/'manifest.json'
                attempt=folder/'attempt.json'
                saved=manifest.read_bytes()
                self.assertEqual(first['status'],'new')
                body=initial
                order=[page,alias,alias.removesuffix('-update')]
                spent=len(body.encode())+sum(len(pdf(u)) for u in order[1:])
                stop,=run(101,spent=60_000_001-retrieve.READ_LIMIT-spent)
                self.assertTrue(stop['budgetStop'])
                self.assertEqual(calls,order)
                stopped=attempt.read_bytes()
                failing=True
                failed,=run(stop['next']+1)
                self.assertEqual(calls,[page,alias,alias.removesuffix('-update'),page])
                self.assertEqual(failed['status'],'incomplete')
                self.assertEqual(manifest.read_bytes(),saved)
                self.assertEqual((folder/(failed['resumedFrom']+'.receipt.json')).read_bytes(),stopped)
                self.assertNotIn('suggestedInventory',failed)
                self.assertNotIn('recheckedHash',failed)
                if case=='unavailable':
                    self.assertNotIn('listingDrift',failed)
                    self.assertEqual(failed['error'],'HTTP 503')
                    until=load(root/'holds.json')['ogs.ny.gov']
                else:
                    drift=failed['listingDrift']
                    self.assertEqual(drift['observedHash'],digest(changed.encode()))
                    self.assertEqual(drift['observedInventoryDigest'],
                                     ogs.inventory_digest(ogs.inventory(page,job['id'],changed)))
                    self.assertNotEqual(drift['observedInventoryDigest'],failed['inventoryDigest'])
                    self.assertEqual([drift[k] for k in ('added','missing','addedSupplements','missingSupplements')],
                                     [int(case=='swap')]*4)
                    self.assertEqual([drift['changed'],drift['changedUpdates']],[int(case!='swap')]*2)
                    until=failed['next']
                interrupted=attempt.read_bytes()
                run(until-1)
                self.assertEqual(calls,[])
                self.assertEqual(attempt.read_bytes(),interrupted)
                body=changed
                failing=False
                restored,=run(until+1)
                self.assertEqual(len(calls),4)
                self.assertEqual(restored['status'],'changed')
                self.assertEqual(load(manifest),restored)
                self.assertNotIn('listingDrift',restored)
                self.assertFalse(restored['suggestedInventory']['supplementsChecked'])
                self.assertEqual(restored['inventoryDigest'],ogs.inventory_digest(ogs.inventory(page,job['id'],changed)))
                for archive in (saved,interrupted):
                    key=digest(json.dumps(json.loads(archive),sort_keys=True).encode())
                    self.assertEqual((folder/(key+'.receipt.json')).read_bytes(),archive)

    @patch('batch.time.sleep')
    def test_final_listing_changes_after_byte_stop_require_fresh_inventory(self,_):
        from batch import digest
        import retrieve
        reduced='IFB 12345 total of one (1) files<table>'+row.format('solicitation')+'</table>'
        for label,final in [('missing',reduced),('replaced',html.replace('solicitation-update','appendix-a')),
                            ('format',html.replace('PDF','WORD',1)),('content',html+' new notice'),
                            ('invalid',reduced.replace('(1)','(2)')),('encoding',b'\xff')]:
            with self.subTest(label=label),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                pdf=lambda url:b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                order=[page,alias,alias.removesuffix('-update'),page]
                calls=[]
                def read(url):
                    calls.append(url)
                    if url!=page:return pdf(url)
                    if calls.count(page)==1:return html.encode()
                    return final if isinstance(final,bytes) else final.encode()
                def run(now,spent=0):
                    calls.clear()
                    with patch('batch.time.time',return_value=now):
                        batch=Batch(root,read)
                        batch.used=spent
                        result=batch.run(dict(jobs=[job],issues=[]))
                        self.assertEqual(len(calls),batch.requests)
                        self.assertLessEqual(batch.used,60_000_000)
                        return result
                before=len(html.encode())+sum(len(pdf(u)) for u in order[1:3])
                first,=run(100,60_000_001-retrieve.READ_LIMIT-before)
                self.assertEqual(calls,order[:-1])
                self.assertTrue(first['budgetStop'])
                folder=root/first['event']
                saved=(folder/'attempt.json').read_bytes()
                original=folder/(digest(json.dumps(first,sort_keys=True).encode())+'.receipt.json')
                second,=run(first['next']+1)
                self.assertEqual(calls,order)
                self.assertEqual(second['status'],'incomplete')
                self.assertEqual(second['resumedFrom']+'.receipt.json',original.name)
                self.assertEqual(original.read_bytes(),saved)
                self.assertFalse((folder/'manifest.json').exists())
                for name in ('suggestedInventory','recheckedHash','budgetStop'):
                    self.assertNotIn(name,second)
                evidence=second['listingDrift']
                self.assertNotEqual(evidence['observedHash'],first['listingHash'])
                if label in ('invalid','encoding'):
                    self.assertEqual(set(evidence),{'observedHash'})
                else:
                    self.assertEqual(evidence['missingSupplements'],int(label in ('missing','replaced')))
                    self.assertEqual(evidence['added'],int(label=='replaced'))
                    self.assertEqual(evidence['changed'],int(label=='format'))
                    self.assertEqual(evidence['changedFormats'],int(label=='format'))
                    self.assertFalse(evidence['listingOrderChanged'])
                    self.assertFalse(evidence['retrievalOrderChanged'])
                    self.assertEqual(evidence['missing'],evidence['missingSupplements'])
                prior=(folder/'attempt.json').read_bytes()
                run(second['next']-1)
                self.assertEqual(calls,[])
                self.assertEqual((folder/'attempt.json').read_bytes(),prior)
                final=html
                restored,=run(second['next']+1)
                self.assertEqual(calls,order)
                self.assertEqual(restored['status'],'new')
                self.assertEqual(restored['recheckedHash'],restored['listingHash'])
                self.assertNotIn('resumedFrom',restored)
                self.assertNotIn('listingDrift',restored)
                self.assertEqual(original.read_bytes(),saved)

    @patch('batch.time.sleep')
    def test_byte_reservation_includes_sentinel_on_alias_and_final_confirmation(self,sleep):
        from batch import BudgetReached,write,digest
        import retrieve
        edge=60_000_000-retrieve.READ_LIMIT
        with tempfile.TemporaryDirectory() as d:
            def oversized(url):
                raise ValueError('oversize')
            budget=Batch(Path(d),oversized)
            budget.used=edge+1
            with self.assertRaises(BudgetReached):
                budget.get(page)
            self.assertEqual(budget.requests,0)
            budget.used=edge
            with self.assertRaisesRegex(ValueError,'oversize'):
                budget.get(page)
            self.assertEqual((budget.used,budget.requests),(60_000_000,1))
        ordinary=alias.removesuffix('-update')
        original=target.replace('p1_update','original')
        pdf=lambda url:b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
        full=[page,alias,target,ordinary,original,page]
        before_last=len(html.encode())+len(pdf(target))+len(pdf(original))
        for stage in ('landing','alias','final','exact','paced hold'):
            with self.subTest(stage=stage),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                def get(url):
                    calls.append(url)
                    if url in (alias,ordinary):
                        dest=target if url==alias else original
                        raise HTTPError(url,301,'redirect',{'Location':dest},None)
                    return html.encode() if url==page else pdf(url)
                def pace(_):
                    if stage=='paced hold' and calls==full[:-1]:
                        write(root/'holds.json',{'ogs.ny.gov':20000})
                def run(now,used):
                    calls.clear()
                    with patch('batch.time.time',return_value=now):
                        batch=Batch(root,get)
                        batch.used=used
                        result,=batch.run(dict(jobs=[job],issues=[]))
                        self.assertEqual(batch.requests,len(calls))
                        self.assertEqual(batch.used,used+sum(len(html.encode()) if u==page else
                            0 if u in (alias,ordinary) else len(pdf(u)) for u in calls))
                        self.assertLessEqual(batch.used,60_000_000)
                        return result
                sleep.side_effect=pace
                offset={'landing':0,'alias':len(html.encode()),'final':before_last}.get(stage)
                first=run(100,edge+1-offset if offset is not None else edge-before_last)
                folder=root/first['event']
                manifest=folder/'manifest.json'
                if stage=='exact':
                    self.assertEqual(calls,full)
                    self.assertEqual(first['listingHash'],first['recheckedHash'])
                    self.assertTrue(manifest.is_file())
                    continue
                self.assertEqual(calls,full[:{'landing':0,'alias':1}.get(stage,5)])
                self.assertEqual(first['status'],'incomplete')
                self.assertNotIn('suggestedInventory',first)
                self.assertFalse(manifest.exists())
                saved=(folder/'attempt.json').read_bytes()
                archive=folder/(digest(json.dumps(first,sort_keys=True).encode())+'.receipt.json')
                self.assertEqual(json.loads(archive.read_bytes()),first)
                if stage=='paced hold':
                    self.assertNotIn('budgetStop',first)
                else:
                    self.assertTrue(first['budgetStop'])
                    write(root/'holds.json',{'ogs.ny.gov':20000})
                sleep.side_effect=None
                self.assertEqual(run(19999,0)['error'],'hold')
                self.assertEqual(calls,[])
                self.assertEqual((folder/'attempt.json').read_bytes(),saved)
                fresh=run(20001,0)
                self.assertEqual(calls,full)
                self.assertEqual(fresh['listingHash'],fresh['recheckedHash'])
                self.assertNotIn('resumedFrom',fresh)
                self.assertTrue(manifest.is_file())
                self.assertEqual(json.loads(archive.read_bytes()),first)

    @patch('batch.time.sleep')
    def test_budget_redirect_rechecks_archives_before_each_paced_request(self,sleep):
        from batch import digest,write
        def archive(r):
            return folder/(digest(json.dumps(r,sort_keys=True).encode())+'.receipt.json')
        for case in ('first page','initial alias','last alias','last page','hold','recover'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                ordinary=alias.removesuffix('-update')
                old=target.replace('p1_update','original')
                replacement=target.replace('p1_update','replacement')
                def read(url):
                    calls.append(url)
                    if url==page:
                        return html.encode()
                    if url in (alias,ordinary):
                        destination=target if url==alias else old if stage==2 else replacement
                        raise HTTPError(url,301,'redirect',{'Location':destination},None)
                    return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                def run(used,now,key):
                    calls.clear()
                    with patch('batch.time.time',return_value=now):
                        batch=Batch(root,read)
                        batch.requests=used
                        result=batch.run(dict(jobs=[dict(job,key=key*24)],issues=[]))
                        self.assertEqual(batch.requests,used+len(calls))
                        self.assertLessEqual(batch.requests,36)
                        return result
                stage=1
                sleep.side_effect=None
                success,=run(0,100,'a')
                folder=root/success['event']
                manifest=folder/'manifest.json'
                saved=manifest.read_bytes()
                stage=2
                stop,=run(32,22000,'b')
                self.assertEqual(calls,[page,alias,target,ordinary])
                self.assertTrue(stop['budgetStop'])
                self.assertEqual([r['sourceId'] for r in stop['documents']],['solicitation-update'])
                self.assertFalse(run(0,stop['next']-1,'c'))
                stage=3
                again,=run(32,stop['next']+1,'b')
                self.assertEqual(calls,[page,alias,target,ordinary])
                self.assertTrue(again['budgetStop'])
                self.assertEqual(again['resumedFrom']+'.receipt.json',archive(stop).name)
                self.assertEqual(manifest.read_bytes(),saved)
                prior=(folder/'attempt.json').read_bytes()
                first=archive(stop).read_bytes()
                edges={'first page':0,'initial alias':1,'last alias':3,'last page':5,'hold':3}
                def pace(_):
                    if len(calls)!=edges.get(case):return
                    if case=='hold':
                        write(root/'holds.json',{'ogs.ny.gov':40000,'other.example.org':60000})
                    else:
                        archive(stop).write_bytes(b'{}')
                sleep.side_effect=pace
                stage=4
                out,=run(1,again['next']+1,'c')
                if case in edges:
                    self.assertEqual(calls,[page,alias,target,ordinary,replacement][:edges[case]])
                    self.assertEqual(manifest.read_bytes(),saved)
                    self.assertNotIn('suggestedInventory',out)
                    if case!='hold':
                        self.assertEqual(out['error'],'verify local metadata')
                        self.assertEqual((folder/'attempt.json').read_bytes(),prior)
                        self.assertEqual(archive(stop).read_bytes(),b'{}')
                        continue
                    self.assertEqual(out['status'],'incomplete')
                    sleep.side_effect=None
                    self.assertEqual(run(0,39000,'d')[0]['error'],'hold')
                    self.assertFalse(calls)
                    out,=run(0,40001,'d')
                self.assertEqual(calls,[page,alias,target,ordinary,replacement,page])
                self.assertEqual(archive(stop).read_bytes(),first)
                self.assertEqual(out['previousKey'],success['key'])
                self.assertEqual(out['recheckedHash'],out['listingHash'])
                self.assertFalse(out['suggestedInventory']['inventoryChecked'])
                self.assertNotIn('resumedFrom',out)
                self.assertFalse(any('carriedFrom' in r for r in out['documents']))
                self.assertNotIn('/system/files/',json.dumps(out))

    @patch('batch.time.sleep')
    def test_recheck_redirect_revalidates_the_last_success_and_revised_prefix(self,sleep):
        from batch import digest,load,write
        host='ogs.ny.gov'
        def ref(r):
            return digest(json.dumps(r,sort_keys=True).encode())+'.receipt.json'
        for case in ('origin','prefix','manifest','received','paced','hold','recover'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                holds=root/'holds.json'
                amended=html.replace('(2)','(3)').replace('</table>',
                    row.format('attachment-2').replace('</a>','</a> (Revised: 12-04-2026)')+'</table>')
                updated=amended.replace('attachment-2','attachment-3')
                def fail():
                    if case=='origin':
                        (folder/ref(original)).unlink()
                    if case=='prefix':
                        (folder/ref(stop)).unlink()
                    if case in ('manifest','received','paced'):
                        write(folder/'manifest.json',dict(original,next=90000))
                    if case=='hold':
                        write(holds,{host:42000,'other.example.org':52000})
                def get(url):
                    calls.append(url)
                    if url==page:
                        return (html if stage==1 else amended if stage==2 else updated).encode()
                    if stage==3 and url==alias:
                        if case not in ('received','paced'):fail()
                        raise HTTPError(url,302,'moved',{'Location':target},None)
                    if stage==3 and url==target and case=='received':fail()
                    return b'%PDF-1.4\n'+str(stage).encode()+url.encode()+b'\n%%EOF'
                def delay(_):
                    if stage==3 and calls==[page,alias] and case=='paced':fail()
                sleep.side_effect=delay
                def run(t,key,used=0):
                    calls.clear()
                    with patch('batch.time.time',return_value=t):
                        batch=Batch(root,get)
                        batch.requests=used
                        result,=batch.run(dict(jobs=[dict(job,key=key*24)],issues=[]))
                        return result
                stage=1
                original=run(100,'a')
                self.assertEqual(original['status'],'new')
                folder=root/original['event']
                stage=2
                stop=run(22000,'b',33)
                self.assertTrue(stop['budgetStop'])
                self.assertEqual(len(stop['documents']),2)
                self.assertEqual(stop['documents'][1]['sourceId'],'attachment-2')
                saved={p.name:p.read_bytes() for p in folder.iterdir()}
                stage=3
                result=run(25000,'c')
                if case not in ('recover','hold'):
                    self.assertEqual(result['error'],'verify local metadata')
                    self.assertEqual(calls,[page,alias]+([target] if case=='received' else []))
                    self.assertEqual((folder/'attempt.json').read_bytes(),saved['attempt.json'])
                    self.assertFalse({p.name for p in folder.iterdir()}-saved.keys())
                    continue
                if case=='hold':
                    self.assertEqual(calls,[page,alias])
                    self.assertEqual(load(holds),{host:42000,'other.example.org':52000})
                    self.assertEqual((folder/'manifest.json').read_bytes(),saved['manifest.json'])
                    self.assertEqual(run(41000,'d')['error'],'hold')
                    self.assertFalse(calls)
                    stage=4
                    result=run(42001,'d')
                self.assertEqual(result['status'],'changed')
                self.assertEqual(result['previousKey'],original['key'])
                self.assertEqual(calls.count(page),2)
                self.assertEqual(len(calls),5 if case=='hold' else 6)
                self.assertEqual(result['documents'][1]['sourceId'],'attachment-3')
                self.assertFalse(result['suggestedInventory']['inventoryChecked'])
                self.assertFalse(any('carriedFrom' in r for r in result['documents']))
                for r in result['documents']:
                    self.assertTrue((folder/r['file']).read_bytes().startswith(b'%PDF-1.4\n'+str(stage).encode()))
                for name,data in saved.items():
                    if name.endswith('.receipt.json'):self.assertEqual((folder/name).read_bytes(),data)

    @patch('batch.time.sleep')
    def test_final_outage_preserves_carry_lineage_and_longer_host_holds(self,sleep):
        from batch import digest,load,write
        listing=html.replace('(2)','(5)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,4))+'</table>')
        host='ogs.ny.gov'
        for case in ('recover','origin','stamp','carry','extension','between'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                holds=root/'holds.json'
                def get(url):
                    calls.append(url)
                    if url!=page:
                        return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                    if phase==2 and calls.count(page)==2:
                        if case=='extension':
                            write(holds,{host:20000,'other.example.org':30000})
                        raise HTTPError(page,503,'busy',{'Retry-After':'3600'},None)
                    return listing.replace('attachment-3','attachment-4').encode() if phase==3 else listing.encode()
                def run(t,key,used=0):
                    calls.clear()
                    with patch('batch.time.time',return_value=t):
                        batch=Batch(root,get)
                        batch.requests=used
                        result,=batch.run(dict(jobs=[dict(job,key=key*24)],issues=[]))
                        return result
                def delay(_):
                    if case=='between' and phase==2 and len(calls)==4:
                        write(holds,{host:20000})
                sleep.side_effect=delay
                phase=1
                stop=run(100,'a',31)
                self.assertTrue(stop['budgetStop'])
                folder=root/stop['event']
                phase=2
                failed=run(2000,'a')
                self.assertFalse((folder/'manifest.json').exists())
                self.assertEqual(failed['status'],'incomplete')
                self.assertEqual(len(failed['documents']),5)
                self.assertEqual(sum('carriedFrom' in r for r in failed['documents']),2)
                self.assertNotIn('suggestedInventory',failed)
                if case=='between':
                    self.assertEqual(calls.count(page),1)
                else:
                    self.assertEqual(failed['error'],'HTTP 503')
                if case=='extension':
                    self.assertEqual(load(holds),{host:20000,'other.example.org':30000})
                phase=3
                if case in ('extension','between'):
                    self.assertEqual(run(6000,'b')['error'],'hold')
                    self.assertFalse(calls)
                if case=='origin':
                    (folder/(failed['resumedFrom']+'.receipt.json')).unlink()
                if case in ('stamp','carry'):
                    if case=='stamp':
                        failed['started']+=1
                    else:
                        failed['documents'][2]['carriedFrom']+=1
                    write(folder/'attempt.json',failed)
                    write(folder/(digest(json.dumps(failed,sort_keys=True).encode())+'.receipt.json'),failed)
                saved={p.name:p.read_bytes() for p in folder.iterdir()}
                result=run(20001,'b')
                if case in ('origin','stamp','carry'):
                    self.assertEqual(result.get('error'),'verify local metadata')
                    self.assertFalse(calls)
                    self.assertEqual(saved,{p.name:p.read_bytes() for p in folder.iterdir()})
                else:
                    self.assertEqual(result['status'],'new')
                    self.assertEqual(len(calls),7)
                    self.assertEqual(calls[-2],ogs.origin+'/bid-12345-attachment-4')
                    self.assertNotIn('resumedFrom',result)
                    self.assertFalse(result['suggestedInventory']['inventoryChecked'])
                    self.assertFalse(any('carriedFrom' in r for r in result['documents']))
                    for name,data in saved.items():
                        if name.endswith('.receipt.json'):
                            self.assertEqual((folder/name).read_bytes(),data)

    @patch('batch.time.sleep')
    def test_repeated_changed_keys_validate_expired_baseline_and_second_incomplete_inventory(self,_):
        from batch import digest,load,write
        for case in ('retry','missing rows','changed alias','old alias','reordered'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                def get(url):
                    calls.append(url)
                    if url==page:
                        return html.encode()
                    if key in ('b','d') and url==alias.removesuffix('-update'):
                        raise HTTPError(url,503,'unavailable',{'Retry-After':'3600'},None)
                    return b'%PDF-1.4\n'+key.encode()+url.encode()+b'\n%%EOF'
                def run(t):
                    calls.clear()
                    with patch('batch.time.time',return_value=t):
                        result,=Batch(root,get).run(dict(jobs=[dict(job,key=key*24)],issues=[]))
                    return result
                def archive(row):
                    return folder/(digest(json.dumps(row,sort_keys=True).encode())+'.receipt.json')
                key='a'
                baseline=run(100)
                folder=root/baseline['event']
                key='b'
                error=run(101)
                self.assertEqual(error['error'],'HTTP 503')
                first=archive(error).read_bytes()
                key='c'
                success=run(load(root/'holds.json')['ogs.ny.gov'])
                self.assertEqual(success['status'],'changed')
                self.assertEqual(success['previousKey'],baseline['key'])
                self.assertEqual(len(calls),4)
                key='d'
                failed=run(success['checked']+1)
                self.assertEqual(failed['error'],'HTTP 503')
                self.assertEqual(len(failed['documents']),1)
                key='e'
                held=run(failed['next'])
                self.assertEqual(held['error'],'hold')
                self.assertFalse(calls)
                if case=='old alias':
                    success['documents'][0]['sourceId']='appendix'
                    write(folder/'manifest.json',success)
                    write(archive(success),success)
                if case in ('missing rows','changed alias','reordered'):
                    if case=='missing rows':
                        del failed['observedRows']
                    elif case=='changed alias':
                        failed['documents'][0]['sourceId']='appendix'
                    else:
                        failed['observedRows'].reverse()
                        failed['inventoryDigest']=ogs.inventory_digest(failed['observedRows'])
                        failed['documents'][0].update(sourceId='solicitation',label='Document 1')
                    write(folder/'attempt.json',failed)
                    write(archive(failed),failed)
                saved={p.name:p.read_bytes() for p in folder.iterdir()}
                result=run(success['next']+1)
                if case=='retry':
                    self.assertEqual(calls,[page,alias,alias.removesuffix('-update'),page])
                    self.assertEqual(result['previousKey'],success['key'])
                    self.assertEqual(result['status'],'changed')
                    self.assertNotIn('resumedFrom',result)
                    self.assertFalse(result['suggestedInventory']['inventoryChecked'])
                    self.assertFalse(any('carriedFrom' in r for r in result['documents']))
                else:
                    self.assertEqual(result.get('error'),'verify local metadata')
                    self.assertFalse(calls)
                    self.assertEqual(saved,{p.name:p.read_bytes() for p in folder.iterdir()})
                self.assertEqual(first,archive(error).read_bytes())

    @patch('batch.time.sleep')
    def test_ogs_interruption_preserves_baseline_cooldown_and_each_alias(self,_):
        from batch import digest,load
        for mode in ('recovery','saved hold','expired','failure bytes','failure archive','last check','budget','alias'):
            with self.subTest(mode=mode),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                phase='original'
                calls=[]
                def get(url):
                    calls.append(url)
                    if url==page:
                        if mode=='last check' and phase=='recover' and calls.count(page)==2:
                            failure_archive.write_bytes(b'{}')
                        return html.encode()
                    if url==alias.removesuffix("-update") and phase=='outage':
                        raise HTTPError(url,503,'unavailable',{'Retry-After':'7200'},None)
                    return b'%PDF-1.4\n'+phase.encode()+url.encode()+b'\n%%EOF'
                def run(key,t,batch=None):
                    with patch('batch.time.time',return_value=t):
                        return (batch or Batch(root,get)).run(dict(jobs=[dict(job,key=key*24)],issues=[]))
                old,=run('a',100)
                self.assertEqual(old['status'],'new')
                folder=root/old['event']
                manifest=folder/'manifest.json'
                attempt=folder/'attempt.json'
                original=manifest.read_bytes()
                pending=Batch(root,get)
                phase='outage'
                failed,=run('b',101)
                self.assertEqual(failed['error'],'HTTP 503')
                self.assertEqual(len(failed['documents']),1)
                self.assertEqual([r['id'] for r in failed['observedRows']],['solicitation-update','solicitation'])
                self.assertEqual(failed['inventoryDigest'],ogs.inventory_digest(failed['observedRows']))
                self.assertEqual(manifest.read_bytes(),original)
                calls.clear()
                self.assertEqual(run('c',failed['next']-1),[])
                self.assertFalse(calls)
                previous=attempt.read_bytes()
                failure_archive=folder/(digest(json.dumps(failed,sort_keys=True).encode())+'.receipt.json')
                until=load(root/'holds.json')['ogs.ny.gov']
                self.assertGreater(until,failed['next'])
                calls.clear()
                phase='recover'
                if mode in ('saved hold','recovery','budget'):
                    batch=pending if mode=='saved hold' else Batch(root,get)
                    if mode=='budget':
                        batch.requests=36
                    blocked,=run('c',until if mode=='budget' else until-1,batch)
                    self.assertFalse(calls)
                    self.assertEqual(blocked['status'],'incomplete')
                    self.assertEqual(attempt.read_bytes(),previous)
                    self.assertEqual(manifest.read_bytes(),original)
                    self.assertEqual(load(failure_archive),failed)
                elif mode=='failure archive':
                    failure_archive.write_bytes(b'{}')
                elif mode=='failure bytes':
                    (folder/failed['documents'][0]['file']).write_bytes(b'not the cached file')
                elif mode=='expired':
                    failure_archive.unlink()
                elif mode=='alias':
                    from batch import write
                    failed['documents'][0]['sourceId']='solicitation'
                    write(attempt,failed)
                    write(folder/(digest(json.dumps(failed,sort_keys=True).encode())+'.receipt.json'),failed)
                    previous=attempt.read_bytes()
                result,=run('c',until)
                if mode in ('saved hold','recovery','budget'):
                    self.assertEqual(calls,[page,alias,alias.removesuffix('-update'),page])
                    self.assertEqual(result['status'],'changed')
                    self.assertEqual(result['previousKey'],old['key'])
                    self.assertEqual(result['removed'],sorted(r['sha256'] for r in old['documents']))
                    self.assertNotIn('resumedFrom',result)
                    for new,ref in zip(result['documents'],result['suggestedInventory']['references'],strict=True):
                        self.assertNotIn('carriedFrom',new)
                        self.assertEqual(new['sourceId'],ref['id'])
                        self.assertEqual(new['sha256'],ref['sha256'])
                    self.assertEqual(load(attempt),load(manifest))
                    self.assertEqual(run('c',until+1),[])
                else:
                    self.assertEqual(len(calls),4 if mode=='last check' else 0)
                    self.assertEqual(result.get('error'),'verify local metadata')
                    self.assertEqual(result['documents'],[])
                    self.assertEqual(manifest.read_bytes(),original)
                    self.assertEqual(attempt.read_bytes(),previous)

    @patch('batch.time.sleep')
    def test_final_listing_must_not_commit_replaced_ogs_archives_or_cache(self,_):
        from batch import digest
        work=dict(jobs=[job],issues=[])
        body=html.replace('(2)','(5)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,4))+'</table>')
        def path(receipt):
            return folder/(digest(json.dumps(receipt,sort_keys=True).encode())+'.receipt.json')
        for mode in ('suffix bytes','suffix link','old receipt','prefix receipt','old file','expired','fresh key','missing','stale'):
            with self.subTest(mode=mode),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                attack=None
                def data(url):
                    return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                def get(url):
                    calls.append(url)
                    if url!=page:return data(url)
                    if calls.count(page)==2 and attack:
                        if mode=='suffix link':
                            attack.rename(root/'saved')
                            attack.symlink_to(root/'saved')
                        else:
                            attack.write_bytes(b'{}')
                    return body.encode()
                start=Batch(root,get)
                start.requests=31
                stop,=start.run(work)
                folder=root/stop['event']
                self.assertTrue(stop['budgetStop'])
                self.assertEqual(start.requests,36)
                when=stop['next']
                if mode.startswith('suffix'):
                    # Last ordinary alias was never cached at the stop.
                    url=stop['observedRows'][-1]['locator']
                    self.assertNotIn(url,calls)
                    attack=folder/(digest(data(url))+'.pdf')
                else:
                    with patch('batch.time.time',return_value=when):
                        success,=Batch(root,get).run(work)
                    self.assertEqual(success['status'],'new')
                    self.assertTrue(any('carriedFrom' in r for r in success['documents']))
                    when=success['next']
                    attack=path(stop) if mode=='prefix receipt' else path(success)
                    if mode=='old file':attack=folder/success['documents'][1]['file']
                    if mode in ('expired','fresh key'):
                        attack.write_bytes(b'{}')
                    if mode=='missing':(folder/'attempt.json').unlink()
                    if mode=='stale':(folder/'attempt.json').write_bytes(path(stop).read_bytes())
                before={p:p.read_bytes() for p in (folder/'attempt.json',folder/'manifest.json') if p.exists()}
                calls.clear()
                changed=mode=='fresh key'
                jobs=dict(work,jobs=[dict(job,key='e'*24)]) if changed else work
                with patch('batch.time.time',return_value=when-int(changed)):
                    held,=Batch(root,get).run(jobs)
                self.assertEqual(held.get('error'),'verify local metadata')
                self.assertFalse(held['documents'])
                self.assertNotIn('suggestedInventory',held)
                self.assertTrue(held['reviewRequired'])
                self.assertEqual(calls.count(page),0 if mode in ('expired','fresh key','missing','stale') else 2)
                self.assertLessEqual(len(calls),7)
                for p in (folder/'attempt.json',folder/'manifest.json'):
                    self.assertEqual(p.read_bytes() if p.exists() else None,before.get(p))

    @patch('batch.time.sleep')
    def test_changed_revised_alias_never_crosses_cooldown_or_cached_success(self,_):
        from batch import digest,write
        from copy import deepcopy
        body=html.replace('(2)','(4)').replace('</table>',
            row.format('attachment-1').replace('</a>','</a> (Revised: 12-04-2026)')+
            row.format('attachment-2')+'</table>')
        revised=ogs.origin+'/bid-12345-attachment-1'
        for mode in ('resume','expired','key'):
            with self.subTest(mode=mode),tempfile.TemporaryDirectory() as d:
                calls=[]
                root=Path(d)
                changed=False
                def get(url):
                    calls.append(url)
                    if url==page:return body.encode()
                    return b'%PDF-1.4\n'+url.encode()+(b' amended' if changed and url==revised else b'')+b'\n%%EOF'
                work=dict(jobs=[job],issues=[])
                first=Batch(root,get)
                first.requests=31
                stop,=first.run(work)
                self.assertEqual(first.requests,36)
                self.assertTrue(stop['budgetStop'])
                folder=root/stop['event']
                attempt=folder/'attempt.json'
                old=attempt.read_bytes()
                changed=True
                calls.clear()
                if mode=='key':work=dict(work,jobs=[dict(job,key='c'*24)])
                with patch('batch.time.time',return_value=stop['next']-1):
                    self.assertFalse(Batch(root,get).run(work))
                    self.assertFalse(calls)
                    self.assertEqual(attempt.read_bytes(),old)
                at=stop['checked']+10801 if mode=='expired' else stop['next']
                with patch('batch.time.time',return_value=at):
                    result,=Batch(root,get).run(work)
                self.assertIn(revised,calls)
                if mode=='resume':
                    self.assertEqual(result['status'],'incomplete')
                    self.assertNotIn('suggestedInventory',result)
                    self.assertFalse((folder/'manifest.json').exists())
                    continue
                self.assertEqual(result['status'],'new')
                self.assertEqual(calls.count(page),2)
                self.assertEqual(len(calls),6)
                self.assertNotIn('resumedFrom',result)
                self.assertFalse(any('carriedFrom' in doc for doc in result['documents']))
                self.assertNotEqual(stop['documents'][1]['sha256'],result['documents'][1]['sha256'])
                calls.clear()
                with patch('batch.time.time',return_value=result['next']-1):
                    self.assertFalse(Batch(root,get).run(work))
                    for change in ('alias','stamp','hash','archive'):
                        bad=deepcopy(result)
                        ref=bad['suggestedInventory']['references'][1]
                        if change=='alias':ref['locator']=alias
                        if change=='stamp':del ref['issuerUpdate']
                        if change=='hash':ref['sha256']=stop['documents'][1]['sha256']
                        if change=='archive':bad['next']+=300
                        write(attempt,bad)
                        write(folder/'manifest.json',bad)
                        if change!='archive':
                            write(folder/(digest(json.dumps(bad,sort_keys=True).encode())+'.receipt.json'),bad)
                        held,=Batch(root,get).run(work)
                        self.assertEqual(held['error'],'verify local metadata')
                        self.assertFalse(calls)
                        self.assertEqual(json.loads(attempt.read_text()),bad)


    @patch('batch.time.sleep')
    def test_revised_ordinary_alias_keeps_issuer_stamp_at_stop_and_review(self,_):
        from batch import digest,write
        from copy import deepcopy
        body=html.replace('(2)','(4)').replace('</table>',
            row.format('attachment-1').replace('</a>','</a> (Revised: 12-04-2026)')+
            row.format('attachment-2')+'</table>')
        work=dict(jobs=[job],issues=[])
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            calls=[]
            def get(url):
                calls.append(url)
                return body.encode() if url==page else b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
            batch=Batch(root,get)
            batch.requests=31
            stop,=batch.run(work)
            folder=root/stop['event']
            self.assertTrue(stop['budgetStop'])
            self.assertEqual(stop['observedRows'][1]['id'],'attachment-1')
            def save(r):
                write(folder/'attempt.json',r)
                write(folder/(digest(json.dumps(r,sort_keys=True).encode())+'.receipt.json'),r)
                calls.clear()
            with patch('batch.time.time',return_value=stop['next']):
                for case in ('missing','label','order','stamp','suffix','incomplete'):
                    bad=deepcopy(stop)
                    rows=bad['observedRows']
                    if case=='missing':del rows[1]['issuerUpdate']
                    if case=='label':bad['documents'][1]['label']='Document 2'
                    if case=='order':rows.reverse()
                    if case=='stamp':rows[1]['issuerUpdate']['date']='2026-12-05'
                    if case=='suffix':rows[-1]['extension']='xlsx'
                    if case=='incomplete':del bad['observedRows']
                    save(bad)
                    held,=Batch(root,get).run(work)
                    self.assertEqual(held['error'],'verify local metadata',case)
                    self.assertFalse(calls)
                    self.assertEqual(json.loads((folder/'attempt.json').read_text()),bad)
                legacy=deepcopy(stop)
                for field in ('sourceIds','inventoryDigest','observedRows'):del legacy[field]
                legacy['documents'][1]['label']='Document 2'
                save(legacy)
                held,=Batch(root,get).run(work)
                self.assertEqual(held['status'],'incomplete')
                self.assertEqual(calls,[page])
                save(stop)
                finished,=Batch(root,get).run(work)
            self.assertEqual(calls.count(page),2)
            self.assertIn(ogs.origin+'/bid-12345-attachment-1',calls)
            self.assertNotIn(ogs.origin+'/bid-12345-attachment-2',calls)
            self.assertNotIn('observedRows',finished)
            for change in ('missing','date','order'):
                bad=deepcopy(finished)
                issuer=bad['suggestedInventory']
                refs=issuer['references']
                if change=='missing':del refs[1]['issuerUpdate']
                if change=='date':refs[1]['issuerUpdate']['date']='2026-12-05'
                if change=='order':refs.reverse()
                for name in ('manifest.json','attempt.json'):write(folder/name,bad)
                blockers=matrix(folder,issuer)['blockers']
                self.assertIn('verify issuer revision evidence',blockers)
                self.assertIn('continuation mismatch',blockers)

    @patch('batch.time.sleep')
    def test_rehashed_archive_still_requires_eligible_prefix_and_elapsed_cooldown(self,_):
        from batch import digest,write
        from copy import deepcopy
        body=html.replace('(2)','(5)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,4))+'</table>')
        def get(url):
            return body.encode() if url==page else b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            batch=Batch(root,get)
            batch.requests=31
            work=dict(jobs=[job],issues=[])
            stop,=batch.run(work)
            folder=root/stop['event']
            self.assertEqual(len(stop['documents']),4)
            with patch('batch.time.time',return_value=stop['next']):
                finished,=Batch(root,get).run(work)
            def check(prior,current):
                ref=digest(json.dumps(prior,sort_keys=True).encode())
                current=dict(current,resumedFrom=ref)
                write(folder/(ref+'.receipt.json'),prior)
                for name in ('manifest.json','attempt.json'):
                    write(folder/name,current)
                carried={r['sourceId']:r['sha256'] for r in current['documents'] if 'carriedFrom' in r}
                issuer=deepcopy(current['suggestedInventory'])
                issuer.update(status='open',inventoryChecked=True,supplementsChecked=True,deadlineChecked=True,
                              deadlineEvidence='Notice p. 1',verifiedContinuation=dict(receipt=ref,files=carried))
                for r in issuer['references']:
                    r['controlling']=True
                return matrix(folder,issuer)['blockers']
            self.assertEqual(check(stop,finished),[])
            legacy=deepcopy(stop)
            del legacy['sourceIds']
            self.assertEqual(check(legacy,finished),[])
            for change in ('cooldown','short','clock type','label','archive url','current url','prefix','tail','second',
                           'review','stop reason','current label','locator','role','notice','revision','extension','suggested'):
                prior,current=deepcopy(stop),deepcopy(finished)
                old,new=prior['documents'],current['documents']
                suggested=current['suggestedInventory']
                refs=suggested['references']
                if change=='cooldown':prior['next']=finished['checked']+1
                if change=='short':prior['next']=prior['checked']+1799
                if change=='clock type':prior['next']=float(prior['next'])
                if change=='archive url':old[0]['url']=page+'2'
                if change=='current url':new[-1]['url']=page+'2'
                if change=='label':old[2]['label']='Revision reference 3'
                if change=='current label':new[0]['label']='Document 1'
                if change=='prefix':prior['sourceIds'][0]='attachment-9'
                if change=='tail':prior['sourceIds'][-1]='attachment-9'
                if change=='second':prior['started']=prior['checked']
                if change=='review':prior['reviewRequired']=1
                if change=='stop reason':prior['error']='ValueError'
                if change=='locator':refs[2]['locator']=refs[3]['locator']
                if change=='role':refs[2]['kind']='terms'
                if change=='extension':refs[2]['extension']='xlsx'
                if change=='suggested':suggested['code']='12346'
                if change in ('notice','revision'):
                    n=1 if change=='notice' else 0
                    refs[n].update(kind='attachment',revised=False)
                    new[n]['carriedFrom']=stop['checked']
                    old[n]['label']=new[n]['label']='Document '+str(n+1)
                with self.subTest(change=change):
                    self.assertIn('continuation mismatch',check(prior,current))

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
    def test_reusing_batch_object_never_reuses_an_ogs_listing(self,_):
        with tempfile.TemporaryDirectory() as d:
            calls=[]
            def get(url):
                calls.append(url)
                if url==page:return html.encode()
                return b'%PDF-1.4\\n'+url.encode()+b'\\n%%EOF'
            work=dict(jobs=[job],issues=[])
            batch=Batch(Path(d),get)
            first,=batch.run(work)
            self.assertEqual(first['status'],'new')
            calls.clear()
            with patch('batch.time.time',return_value=first['next']+1):
                again,=batch.run(work)
            self.assertEqual(again['status'],'unchanged')
            self.assertEqual(calls,[page,alias,alias.removesuffix('-update'),page])
            self.assertEqual(batch.requests,8)

    @patch('batch.time.sleep')
    def test_second_stop_requires_original_lineage_and_fresh_third_pass(self,_):
        from batch import write,digest
        large=html.replace('(2)','(6)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,5))+'</table>')
        work=dict(jobs=[job],issues=[])
        def ref(r):
            return digest(json.dumps(r,sort_keys=True).encode())
        for case in ('listing','revision','carried','final','missing','modified','time','prefix','marker','relabel','chain','swap','late'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                def get(url):
                    calls.append(url)
                    if url==page:return large.encode()
                    return b'%PDF-1.4\\n'+url.encode()+b'\\n%%EOF'
                first=Batch(root,get)
                first.requests=31
                a,=first.run(work)
                self.assertEqual(len(a['documents']),4)
                folder=root/a['event']
                archive=folder/(ref(a)+'.receipt.json')
                original=archive.read_bytes()
                attempt=folder/'attempt.json'
                calls.clear()
                replacement=dict(a,next=a['next']+7200)
                def changed(url):
                    data=get(url)
                    if (case=='swap' and len(calls)==1) or (case=='late' and calls.count(page)==2):
                        write(attempt,replacement)
                    return data
                second=Batch(root,changed)
                second.requests={'listing':35,'revision':34,'final':31,'swap':0,'late':0}.get(case,33)
                with patch('batch.time.time',return_value=a['next']+1):
                    b,=second.run(work)
                self.assertEqual(b['status'],'incomplete')
                self.assertNotIn('suggestedInventory',b)
                self.assertFalse((folder/'manifest.json').exists())
                self.assertEqual(archive.read_bytes(),original)
                if case in ('swap','late'):
                    self.assertEqual(json.loads(attempt.read_bytes()),replacement)
                    self.assertEqual(b['error'],'verify local metadata')
                    self.assertEqual(len(calls),1 if case=='swap' else 6)
                    continue
                self.assertEqual(second.requests,36)
                self.assertTrue(b['budgetStop'])
                self.assertEqual(b['resumedFrom'],ref(a))
                self.assertEqual(len(b['documents']),{'listing':0,'revision':1,'final':6}.get(case,4))
                if case=='missing':archive.unlink()
                if case=='modified':write(archive,replacement)
                if case=='time':b['started']+=1
                if case=='prefix':b['sourceIds'][-1]='attachment-9'
                if case=='marker':b['documents'][2]['carriedFrom']=False
                if case=='relabel':b['documents'][0]['label']='Document 1'
                if case=='chain':
                    prior=dict(a,resumedFrom='a'*64,started=a['checked'])
                    write(folder/(ref(prior)+'.receipt.json'),prior)
                    b['resumedFrom']=ref(prior)
                write(attempt,b)
                write(folder/(ref(b)+'.receipt.json'),b)
                snapshot={p.name:p.read_bytes() for p in folder.iterdir()}
                calls.clear()
                with patch('batch.time.time',return_value=b['next']+1):
                    c,=Batch(root,get).run(work)
                if case in ('listing','revision','carried','final'):
                    self.assertEqual(c['status'],'new')
                    self.assertEqual(len(calls),8)
                    self.assertEqual(calls[0],page)
                    self.assertEqual(calls[-1],page)
                    self.assertNotIn('resumedFrom',c)
                    self.assertFalse(any('carriedFrom' in x for x in c['documents']))
                    self.assertFalse(c['suggestedInventory']['inventoryChecked'])
                else:
                    self.assertEqual(c['error'],'verify local metadata')
                    self.assertFalse(calls)
                    self.assertEqual(snapshot,{p.name:p.read_bytes() for p in folder.iterdir()})

    @patch('batch.time.sleep')
    def test_budget_stop_preflight_preserves_evidence_and_reserves_requests_for_other_events(self,_):
        from batch import digest, write
        other=dict(job,id='54321',key='b'*24,href=page.replace('12345','54321'))
        large=html.replace('(2)','(6)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,5))+'</table>')
        def get(url):
            if url==page:return large.encode()
            if url==other['href']:return html.replace('12345','54321').encode()
            return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
        for case in ('missing','changed','symlink','duplicate','unknown','absent','order','carried',
                     'flag','hash','bytes','cooldown','hold','requests','capacity','legacy','valid','new key'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                batch=Batch(root,get)
                batch.requests=31
                first,=batch.run(dict(jobs=[job],issues=[]))
                self.assertEqual(len(first['documents']),4)
                self.assertTrue(first['budgetStop'])
                folder=root/first['event']
                archive,=folder.glob('*.receipt.json')
                docs=first['documents']
                if case=='missing':archive.unlink()
                if case=='changed':write(archive,dict(first,next=first['next']+1))
                if case=='symlink':
                    archive.rename(root/'copy')
                    archive.symlink_to(root/'copy')
                if case=='duplicate':docs[3]['sourceId']=docs[2]['sourceId']
                if case=='unknown':docs[3]['sourceId']='other'
                if case=='absent':del docs[3]['sourceId']
                if case=='order':docs[2],docs[3]=docs[3],docs[2]
                if case=='carried':docs[2]['carriedFrom']=1
                if case=='flag':first['budgetStop']=1
                if case=='hash':first['listingHash']=''
                if case=='legacy':first.pop('sourceIds',None)
                if case=='bytes':(folder/docs[2]['file']).write_bytes(b'bad')
                if case in ('duplicate','unknown','absent','order','carried','flag','hash','legacy'):
                    # Even a matching archive does not authorize an invalid prefix.
                    write(folder/'attempt.json',first)
                    write(folder/(digest(json.dumps(first,sort_keys=True).encode())+'.receipt.json'),first)
                before={p.name:p.read_bytes() for p in folder.iterdir()}
                calls=[]
                b=Batch(root,lambda url:calls.append(url) or get(url))
                if case=='hold':b.retry['ogs.ny.gov']=first['next']+600
                if case=='requests':b.requests=36
                if case=='capacity':b.used=48_000_001
                current=dict(job,key='c'*24) if case=='new key' else job
                work=dict(jobs=[current] if case in ('cooldown','hold','requests','capacity','valid','legacy','new key') else [current,other],issues=[])
                with patch('batch.time.time',return_value=first['next']+(-1 if case=='cooldown' else 1)):
                    results=b.run(work)
                if case in ('legacy','valid','new key'):
                    result,=results
                    self.assertEqual(result['status'],'new')
                    self.assertEqual(b.requests,8 if case=='new key' else 6)
                    self.assertEqual('resumedFrom' in result,case!='new key')
                    continue
                if case in ('cooldown','hold','requests','capacity'):
                    self.assertFalse(calls)
                    if case=='cooldown':self.assertFalse(results)
                    else:self.assertEqual(results[0]['status'],'incomplete')
                else:
                    self.assertEqual(len(results),2)
                    self.assertEqual(results[0]['error'],'verify local metadata')
                    self.assertEqual(results[1]['status'],'new')
                    self.assertEqual(b.requests,4)
                    self.assertTrue(all('54321' in url for url in calls))
                self.assertEqual({p.name:p.read_bytes() for p in folder.iterdir()},before)
                if case in ('hold','requests','capacity','cooldown'):
                    with patch('batch.time.time',return_value=first['next']+601):
                        resumed,=Batch(root,get).run(work)
                    self.assertEqual(resumed['status'],'new')
                    self.assertEqual(resumed['resumedFrom'],archive.name.split('.')[0])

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
            refs.update(status='open',inventoryChecked=True,supplementsChecked=True,deadlineChecked=True,deadlineEvidence='Notice p. 1')
            for r in refs['references']:r['controlling']=True
            self.assertFalse(matrix(folder,refs)['blockers'])
            self.assertEqual(calls[-1],page)
            self.assertIn('verify issuer deadline',matrix(folder,dict(refs,deadlineChecked=False))['blockers'])
            self.assertNotEqual(matrix(folder,refs)['revision'],matrix(folder,dict(refs,deadlineEvidence='Update p. 2'))['revision'])
            a,b=refs['references']
            for override in [dict(kind='notice'),dict(locator=page),dict(revised=False),dict(extension='xlsx')]:
                changed=dict(refs,references=[dict(a,**override),b])
                self.assertIn('verify issuer file links',matrix(folder,changed)['blockers'])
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

    @patch('batch.time.sleep')
    def test_two_pass_inventory_binds_to_receipt_and_requires_independent_recheck(self,sleep):
        large=html.replace('(2)','(20)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,19))+'</table>')
        for case in ('ok','listing','final listing','revision','cache','hold','receipt','expired','key','denied'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                def get(url):
                    calls.append(url)
                    if url==page:
                        changed=second and (case=='listing' or case=='final listing' and calls.count(page)==2)
                        return large.encode()+(b' ' if changed else b'')
                    if url.startswith(ogs.origin+'/bid-'):
                        if second and case=='denied':
                            raise HTTPError(url,429,'slow',{'Retry-After':'90000'},None)
                        dest=target.replace('p1_update',url.split('12345-')[1])
                        raise HTTPError(url,301,'Redirect',{'Location':dest},None)
                    body=url+(' changed' if second and case=='revision' else '')
                    return b'%PDF-1.4\n'+body.encode()+b'\n%%EOF'
                second=False
                work=dict(jobs=[job],issues=[])
                a=Batch(root,get)
                first,=a.run(work)
                folder=root/first['event']
                self.assertTrue(first['budgetStop'])
                self.assertEqual(len(first['documents']),17)
                self.assertEqual(a.requests,36)
                self.assertFalse((folder/'manifest.json').exists())
                if case=='receipt':
                    next(folder.glob('*.receipt.json')).unlink()
                if case=='cache':
                    (folder/first['documents'][3]['file']).write_bytes(b'bad')
                if case=='key':
                    work['jobs']=[dict(job,key='c'*24)]
                second=True
                calls.clear()
                b=Batch(root,get)
                if case=='hold':
                    b.retry['ogs.ny.gov']=first['next']+3600
                with patch('batch.time.time',return_value=first['next']+(12000 if case=='expired' else 1)):
                    m,=b.run(work)
                self.assertLessEqual(b.requests,36)
                if case!='ok':
                    self.assertEqual(m['status'],'incomplete')
                    self.assertNotIn('suggestedInventory',m)
                    self.assertFalse((folder/'manifest.json').exists())
                    if case=='hold':self.assertFalse(calls)
                    if case=='denied':self.assertEqual(m['error'],'HTTP 429')
                    if case in ('key','listing','expired'):self.assertNotIn('resumedFrom',m)
                    continue
                self.assertEqual(calls[0],page)
                self.assertEqual(calls[-1],page)
                self.assertEqual(b.requests,12)
                self.assertIn(alias,calls)
                self.assertIn(alias.removesuffix('-update'),calls)
                self.assertEqual(len(m['documents']),20)
                self.assertEqual(m['status'],'new')
                refs=m['suggestedInventory']
                refs.update(status='open',inventoryChecked=True,supplementsChecked=True,deadlineChecked=True,deadlineEvidence='Notice p. 1')
                for r in refs['references']:r['controlling']=True
                verify='verify carried files at issuer'
                self.assertEqual(matrix(folder,refs)['blockers'],[verify])
                carried={r['sourceId']:r['sha256'] for r in m['documents'] if 'carriedFrom' in r}
                self.assertEqual(len(carried),15)
                refs['verifiedContinuation']=dict(receipt=m['resumedFrom'],files=carried)
                self.assertFalse(matrix(folder,refs)['blockers'])
                archive=folder/(m['resumedFrom']+'.receipt.json')
                raw=archive.read_bytes()
                archive.write_bytes(b'{"status":"withdrawn",'+raw[1:])
                self.assertIn('continuation mismatch',matrix(folder,refs)['blockers'])
                archive.write_bytes(raw)
                changed=json.loads(json.dumps(m))
                next(d for d in changed['documents'] if 'carriedFrom' in d)['carriedFrom']+=1
                for value in (changed,m):
                    for name in ('manifest.json','attempt.json'):
                        (folder/name).write_text(json.dumps(value))
                    self.assertEqual(matrix(folder,refs)['blockers'],['continuation mismatch'] if value==changed else [])
                # A re-read notice cannot be turned into a cached file,
                # even with a matching hash and new carried-file signoff.
                for source in refs['references'][:len(first['documents'])]:
                    if not source['revised'] and source['kind']!='notice':
                        continue
                    changed=json.loads(json.dumps(m))
                    doc=next(d for d in changed['documents'] if d['sourceId']==source['id'])
                    doc['carriedFrom']=first['checked']
                    carried[source['id']]=doc['sha256']
                    for name in ('manifest.json','attempt.json'):
                        (folder/name).write_text(json.dumps(changed))
                    self.assertIn('continuation mismatch',matrix(folder,refs)['blockers'])
                    del carried[source['id']]
                for name in ('manifest.json','attempt.json'):
                    (folder/name).write_text(json.dumps(m))
                self.assertFalse(matrix(folder,refs)['blockers'])
                archive.write_text(json.dumps(dict(first,checked=0)))
                self.assertIn('continuation mismatch',matrix(folder,refs)['blockers'])
                archive.unlink()
                self.assertIn('missing continuation receipt',matrix(folder,refs)['blockers'])
                carried.popitem()
                self.assertIn(verify,matrix(folder,refs)['blockers'])

    @patch('batch.time.sleep')
    def test_first_pass_recheck_and_declared_format(self,_):
        for case in ('change','deny','format','second link','fake link'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                calls=[]
                def get(url):
                    calls.append(url)
                    if url!=page:
                        return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                    if case=='format':return html.replace('PDF','EXCEL').encode()
                    if case=='second link':return html.replace('</a>',"</a><a href='/extra'>File</a>").encode()
                    if case=='fake link':return html.replace('href','data-href').encode()
                    if calls.count(page)==1:return html.encode()
                    if case=='deny':raise HTTPError(url,429,'slow',{},None)
                    return (html+' new addendum').encode()
                batch=Batch(root,get)
                result,=batch.run(dict(jobs=[job],issues=[]))
                self.assertEqual(result['status'],'incomplete')
                self.assertNotIn('suggestedInventory',result)
                self.assertFalse((root/result['event']/'manifest.json').exists())
                if case=='deny':self.assertIn('ogs.ny.gov',batch.retry)

    @patch('batch.time.sleep')
    def test_last_request_is_budgeted_and_can_resume(self,_):
        large=html.replace('(2)','(18)').replace('</table>',''.join(
            row.format('attachment-'+str(n)) for n in range(1,17))+'</table>')
        def get(url):
            if url==page:return large.encode()
            if url.startswith(ogs.origin+'/bid-') and not url.endswith('attachment-16'):
                dest=target.replace('p1_update',url.split('12345-')[1])
                raise HTTPError(url,301,'Redirect',{'Location':dest},None)
            return b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            work=dict(jobs=[job],issues=[])
            first=Batch(root,get)
            a,=first.run(work)
            self.assertEqual(first.requests,36)
            self.assertEqual(len(a['documents']),18)
            self.assertTrue(a['budgetStop'])
            self.assertFalse((root/a['event']/'manifest.json').exists())
            second=Batch(root,get)
            with patch('batch.time.time',return_value=a['next']+1):
                b,=second.run(work)
            self.assertEqual(second.requests,6)
            self.assertEqual(b['recheckedHash'],b['listingHash'])
            self.assertEqual(b['status'],'new')
            self.assertIn('verify carried files at issuer',matrix(root/a['event'],b['suggestedInventory'])['blockers'])

    @patch('batch.time.sleep')
    def test_explicit_dates_bound_to_issuer_review_and_new_files_never_carried(self,_):
        dated=html.replace('IFB 12345','<h6>IFB 12345<br>Bid Opening – January 7, 2027</h6>'
            '<p>submit completed responses <strong>no later than January 6, 2027 at 1:30 p.m. to:</strong></p>')
        dated=dated.replace('</table>',row.format('attachment-8').replace('</a>','</a> (New: 12-07-2026)')+
                            '</table>').replace('(2)','(3)')
        dated='<nav>Bid Opening Results</nav><main>'+dated+'</main>'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            def get(url):
                return dated.encode() if url==page else b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
            m,=Batch(root,get).run(dict(jobs=[job],issues=[]))
            refs=m['suggestedInventory']
            folder=root/m['event']
            self.assertEqual(refs['issuerDates'],dict(opening='2027-01-07',submissionLocal='2027-01-06 1:30 PM',zone=None))
            attachment=next(r for r in refs['references'] if r['id']=='attachment-8')
            self.assertTrue(attachment['revised'])
            self.assertEqual(attachment['issuerUpdate'],dict(action='new',date='2026-12-07'))
            refs.update(status='open',inventoryChecked=True,deadlineChecked=True,deadlineEvidence='Notice p.1')
            for r in refs['references']:r['controlling']=True
            self.assertEqual(matrix(folder,refs)['blockers'],['verify issuer supplements'])
            refs['supplementsChecked']=True
            self.assertFalse(matrix(folder,refs)['blockers'])
            self.assertIn('verify issuer dates',matrix(folder,dict(refs,issuerDates=None))['blockers'])
            attachment['issuerUpdate']['date']='2026-12-08'
            self.assertIn('verify issuer file links',matrix(folder,refs)['blockers'])
        for bad in (dated.replace('</main>',' no later than</main>'),dated+'<main></main>',
                    dated.replace('</table>','<a href="/extra">More</a></table>'),dated.replace('January 6','February 30'),
                    dated.replace('1:30','13:30'),dated.replace('12-07','02-30'),
                    dated.replace('New: 12','New: xx'),dated+'<a href="/bid-12345-addendum-1">Extra</a>'):
            with self.assertRaises(ValueError):
                ogs.inventory(page,'12345',bad)
        self.assertIsNone(ogs.submission(html,'12345'))

    @patch('batch.time.sleep')
    def test_combined_drift_then_new_byte_stop_keeps_each_inventory_separate(self,_):
        from batch import digest,load
        import retrieve
        def listing(entries):
            return ('IFB 12345 total of five (5) files<table>'+''.join(
                row.format(slug).replace('</a>','</a>'+stamp) for slug,stamp in entries)+'</table>')
        old=[('solicitation',''),('attachment-1',''),('addendum-1',' (New: 12-01-2026)'),
             ('solicitation-update',''),('amendment-2','')]
        # The middle two swap across priority classes. A second case
        # changes the order within the retained amendments as well.
        for case in ('across','within','combined'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                changed=[old[0],old[2],old[1],old[3],old[4]]
                if case=='within':
                    changed[1],changed[3]=changed[3],changed[1]
                if case=='combined':
                    changed=[old[3],('addendum-3',''),('addendum-1',' (Revised: 12-02-2026)'),
                             old[0],('amendment-4','')]
                body=listing(old)
                final=listing(changed)
                calls=[]
                pdf=lambda url:b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                def read(url):
                    calls.append(url)
                    if url!=page:
                        return pdf(url)
                    return (body if calls.count(page)==1 else final).encode()
                def run(now,spent=0):
                    calls.clear()
                    with patch('batch.time.time',return_value=now):
                        batch=Batch(root,read)
                        batch.used=spent
                        result=batch.run(dict(jobs=[job],issues=[]))
                        self.assertEqual(len(calls),batch.requests)
                        self.assertLessEqual(batch.used,60_000_000)
                        return result
                first=[r['locator'] for r in ogs.inventory(page,job['id'],body)]
                failed,=run(100)
                self.assertEqual(calls,[page,*first,page])
                self.assertEqual(failed['status'],'incomplete')
                drift=failed['listingDrift']
                self.assertTrue(drift['listingOrderChanged'])
                self.assertEqual(drift['retrievalOrderChanged'],case!='across')
                self.assertEqual(drift['observedInventoryDigest']==failed['inventoryDigest'],case=='across')
                self.assertEqual([drift[k] for k in ('added','missing','addedSupplements','missingSupplements',
                    'changed','changedActions','changedDates')],[2,2,2,1,1,1,1] if case=='combined' else [0]*7)
                folder=root/failed['event']
                self.assertFalse((folder/'manifest.json').exists())
                saved=(folder/'attempt.json').read_bytes()
                run(failed['next']-1)
                self.assertEqual(calls,[])
                body=final
                second=[r['locator'] for r in ogs.inventory(page,job['id'],body)]
                stop,=run(failed['next']+1,60_000_001-retrieve.READ_LIMIT-len(body.encode())-len(pdf(second[0])))
                self.assertEqual(calls,[page,second[0]])
                self.assertTrue(stop['budgetStop'])
                self.assertEqual(stop['inventoryDigest'],drift['observedInventoryDigest'])
                self.assertNotIn('resumedFrom',stop)
                self.assertNotIn('listingDrift',stop)
                stopped=(folder/'attempt.json').read_bytes()
                self.assertFalse((folder/'manifest.json').exists())
                restored,=run(stop['next']+1)
                self.assertEqual(calls,[page,*second,page])
                self.assertEqual(restored['status'],'new')
                self.assertEqual(restored['inventoryDigest'],stop['inventoryDigest'])
                self.assertEqual(load(folder/'manifest.json'),restored)
                self.assertFalse(restored['suggestedInventory']['supplementsChecked'])
                self.assertNotIn('listingDrift',restored)
                for raw in (saved,stopped):
                    pin=digest(json.dumps(json.loads(raw),sort_keys=True).encode())
                    self.assertEqual((folder/(pin+'.receipt.json')).read_bytes(),raw)

    def test_changed_inline_file_type_and_opening_are_independent(self):
        notice=' Bid Opening – January 7, 2027. submit completed responses no later than January 6, 2027 at 1:30 p.m. to:'
        initial=html.replace('IFB 12345','IFB 12345'+notice)
        listed=ogs.listed_files(page,'12345',initial)
        for opening in (False,True):
            for file_type in ('PDF','Word','Excel'):
                with self.subTest(opening=opening,file_type=file_type):
                    final=initial.replace('PDF','<strong>'+file_type+'</strong>',1)
                    if opening:
                        final=final.replace('January 7','January 8')
                    diff=ogs.listing_changes(page,'12345',initial,listed,final.encode())
                    self.assertEqual(diff['openingChanged'],opening)
                    self.assertFalse(diff['submissionChanged'])
                    self.assertEqual(diff['changedFormats'],int(file_type!='PDF'))
                    self.assertEqual(diff['changedUpdates'],0)
                    self.assertEqual(diff['changed'],diff['changedFormats'])
                    self.assertEqual(diff['observedInventoryDigest']==ogs.inventory_digest(ogs.inventory(page,'12345',initial)),
                                     file_type=='PDF')

    @patch('batch.time.sleep')
    def test_clock_change_and_inventory_change_are_independent_after_interruption(self,_):
        import retrieve
        from batch import load,digest
        notice=' Bid Opening – January 7, 2027. submit completed responses no later than January 6, 2027 at 1:30 p.m. to:'
        initial=html.replace('IFB 12345','IFB 12345'+notice)
        revised=initial.replace('1:30','2:30')
        for label,first,final,change in (
            ('clock',initial,revised,'changed'),
            ('opening',initial,initial.replace('January 7','January 8'),'changed'),
            ('removed',initial,html,'removed'),
            ('added',html,initial,'added'),
            ('invalid',initial,initial.replace('1:30','13:30'),'unreadable'),
            ('ambiguous',initial,initial+notice,'unreadable'),
            ('combined',initial,revised.replace('solicitation-update','addendum-1'),'changed'),
            ('nav',initial,'<nav hidden>IFB 99999</nav><MAIN>'+initial+'</MAIN>','unchanged'),
            ('both-clocks',initial,revised.replace('January 7','January 8'),'changed'),
            ('new-stamp',initial,revised.replace('January 7','January 8').replace('update">File</a>',
                'update">File</a> (Revised: 12-20-2026)'),'changed'),
            ('collapsed',initial,'<details><summary>Files</summary><main>'+revised+'</main></details>','opaque'),
            ('dialog',initial,'<dialog><main>'+revised+'</main></dialog>','opaque'),
            ('inactive-frame',initial,'<iframe><main>'+revised+'</main></iframe>','opaque'),
            ('empty-select',initial,'<select><main>'+revised+'</main></select>','opaque'),
            ('content-hidden',initial,'<main style="content-visibility: hidden">'+revised+'</main>','opaque'),
            ('nested-collapse',initial,revised.replace('2:30','<details><span>2:30</span></details>'),'opaque'),
            ('quoted-row',initial,revised.replace('<table>', '<table data-row="<tr>">'),'opaque'),
            ('double-anchor',initial,revised.replace('>File</a>', '><a href="ref">File</a></a>',1),'opaque'),
            ('row-link',initial,revised.replace('<td><a','<a',1).replace('</a></td>','</a>',1),'opaque'),
            ('nested-cell',initial,revised.replace('<td>PDF</td>','<td><td>PDF</td></td>',1),'opaque'),
            ('outside-row',initial,revised.replace('<tr>','<td><tr>',1).replace('</tr>','</tr></td>',1),'opaque'),
            ('relocated',initial,revised.replace('<table>','<table><span>prior</span>'),'opaque'),
            ('table-text',initial,revised.replace('<tr>','<tr>new',1),'opaque'),
            ('missing-end',initial,revised.replace('</td><td>','<td>',1),'opaque'),
            ('split-type',initial,revised.replace('PDF','P<br>DF',1),'opaque'),
            ('multiline-types',initial,revised.replace('PDF</td>','PDF<br/>WORD</td><td>PDF</td>',1),'opaque'),
            ('spanning-type',initial,revised.replace('<td>PDF','<td colspan="2">PDF',1),'opaque'),
            ('spanning-link',initial,revised.replace('<td><a','<td ROWSPAN="0"><a',1),'opaque'),
            ('heading-column',initial,revised.replace('<tr>','<tr><th>Word</th>',1),'opaque'),
            ('heading-row',initial,revised.replace('<table>','<table><tr><th>Files</th></tr>'),'opaque'),
            ('cell-stamp',initial,revised.replace('update">File</a>', 'update">File</a> (New:</td><td>12-20-2026)'),'opaque'),
            ('entity-cell',initial,revised.replace('update">File</a>',
                'update">File</a> (Revis&#101;d&#58;</td><td><b>12-20-2026)</b>'),'opaque'),
            ('split-column',initial,revised.replace('update">File</a>',
                'update">File</a> (Revi</td><td><em>sed&#58;</em> 12-20-2026)'),'opaque'),
            ('other-ifb',initial,revised+'<p>I<!--x-->F<em>B</em> &#35;99999</p>','opaque'),
            ('suffix-after-tag',initial,revised+'<p>IFB 12345<span>&#45;</span>9</p>','opaque'),
            ('template-ifb',initial,revised+'<template>IF<b>B</b>&nbsp;88</template>','opaque'),
            ('partial-ifb',initial,revised+'<p>I<style>/*x*/</style>F<!--x-->B: 98<b>7</b></p>','opaque'),
            ('broken-stamp',initial,revised.replace('update">File</a>',
                'update">File</a>Rev<!--x-->i</td><td>s<em>e</em>d&#58; 12-21-2026'),'opaque'),
            ('two-stamps',initial,revised.replace('update">File</a>',
                'update">File</a> (New: 12-20-2026)<b>File</b>N</td><td>e<!--x-->w&#58; 12-21-2026'),'opaque'),
            ('separate-ifb-cells',initial,revised.replace('update">File</a>',
                'update">File</a>I</td><td>F<!--x-->B <b>99999</b>'),'opaque'),
            ('valid-caption',initial,revised.replace('<table>',
                '<table><caption>Newly updated IFB documents</caption>'),'changed'),
            ('joined-clock',initial,revised+'<p>Bid Op<!--note-->en<b>&#105;ng</b> – January 8, 2027</p>','opaque'),
            ('joined-submit',initial,revised+'<p>No la<!--note--><i>t&#101;r</i> than February 5, 2027</p>','opaque'),
            ('joined-phrase',initial,revised+'<div>Submit com<!--note--><em>pl&#101;ted</em> responses here</div>','opaque'),
            ('joined-label',initial,revised.replace('update">File</a>',
                'update">File</a>Re<!--x-->vi<b>s&#101;d</b>&#58; 12-21-2026'),'opaque'),
            ('joined-caption',initial,revised.replace('<table>',
                '<table><caption>Format<br>W<!--x--><em>&#79;R</em>D</caption>'),'opaque'),
            ('hidden-label',initial,revised+'<template>Case<br>Re<!--x-->v<i>is&#101;d</i>: 12-21-2026</template>','opaque'),
            ('hidden-phrase',initial,revised+'<template>See<br>Submit com<!--x--><b>plet&#101;d</b> responses</template>','opaque'),
            ('joined-control',initial,initial+'<p>Bid op<!--x--><em>t&#105;ons</em> only</p>','unchanged'),
            ('caption-break',initial,revised.replace('<table>','<table><caption>Type<br>W<em>or</em>d</caption>'),'opaque'),
            ('caption-paragraph',initial,revised.replace('<table>','<table><caption><p>Also</p><p>P<b>D</b>F</p></caption>'),'opaque'),
            ('adjacent-update',initial,revised.replace('update">File</a>','update">File</a>Revi<b>sed</b>: 12-21-2026'),'opaque'),
            ('adjacent-new',initial,revised.replace('update">File</a>','update">File</a>N<b>ew</b>&#58; 12-21-2026'),'opaque'),
            ('extra-opening',initial,revised+'<p>Bid Ope<b>ning</b> – January 8, 2027</p>','opaque'),
            ('extra-submit',initial,revised+'<p>No la<em>ter</em> than January 9, 2027</p>','opaque'),
            ('extra-response',initial,revised+'<p>Submit com<i>pleted</i> responses by mail</p>','opaque'),
            ('hidden-response',initial,revised+'<!-- Note<br>Sub<b>mit</b> completed responses by mail -->','opaque'),
            ('adjacent-file',initial,initial.replace('File</a>','File</a><br>Current terms only'), 'unchanged'),
            ('caption-format',initial,revised.replace('<table>','<table><caption>File format: <b>W<em>OR</em>D</b></caption>'),'opaque'),
            ('caption-entity',initial,revised.replace('<table>','<table><caption>EXC&#69;L</caption>'),'opaque'),
            ('caption-comment',initial,revised.replace('<table>','<table><caption>W<!--note-->ORD</caption>'),'opaque'),
            ('hidden-hour',initial,revised.replace('2:30','2:30<!-- 3&#58;15 p.m. -->'),'opaque'),
            ('hidden-opening',initial,revised+'<!-- Bid <b>Opening</b> – January 8, 2027 -->','opaque'),
            ('inline-stamp',initial,revised.replace('update">File</a>',
                'update">File</a> <strong><em>(Revis&#101;d&#58; 12-20-2026)</em></strong>'),'changed'),
            ('caption-update',initial,revised.replace('<table>','<table><caption>(New: 12-21-2026)</caption>'),'opaque'),
            ('caption-bare',initial,revised.replace('<table>','<table><caption>Revised: 12-21-2026</caption>'),'opaque'),
            ('split-label',initial,revised.replace('update">File</a>','update">File</a> (Revi<b>sed</b>: 12-21-2026)'),'opaque'),
            ('after-table',initial,revised+'<p>(Revised: 12-21-2026)</p>','opaque'),
            ('across-table',initial,revised.replace('<table>','<p>(Revi</p><table>')+
                '<p>sed: 12-21-2026)</p>','opaque'),
            ('across-adjacent-rows',initial,revised.replace('<table>','<table><caption>N<!--x--></caption>')
                .replace('</tr><tr>','</tr>\n  <tr>')+'<p><b>e</b>w&#58; 12-21-2026</p>','opaque'),
            ('across-grouped-rows',initial,revised.replace('<table>','<p>Re<em>vi</em></p><table><tbody>')
                .replace('</table>','</tbody></table>')+'<p>s&#101;d: 12-21-2026</p>','opaque'),
            ('caption-groups',initial,revised.replace('<table>','<p>Next meeting: 12-10-2026</p><table>\n'
                '<caption>File dates<br>R<b>e</b>vi</caption>\n <tbody>\n')
                .replace('</tr><tr>','</tr></tbody>\n <tbody><tr>').replace('</table>','\n</tbody>\n</table>')+
                '<p>s&#101;d: 12-21-2026</p><p>Reviewed: 12-22-2026</p>','opaque'),
            ('partial-label-after-groups',initial,revised.replace('<table>','<p>Review: 12-15-2026</p>\n'
                '<p>N</p><table><colgroup><col></colgroup>\n <tbody>\n')
                .replace('</table>','\n </tbody></table>')+'<p>e<b>w</b>&#58; 12-21-2026</p>','opaque'),
            ('two-fractured-formats',initial,revised.replace('<table>','<table><caption>Reviewed: 12-11-2026'
                '<br>P<br>D<em>F</em><br>or<br>W<em>o</em><br>rd</caption>'),'opaque'),
            ('fractured-sheet',initial,revised.replace('<table>','<table><caption>Formats<br>E<br>X<b>C</b>'
                '<!--x-->&#69;<br>L<br>files</caption>'),'opaque'),
            ('continued-caption',initial,revised.replace('<table>','<table><caption>Published: 12-21-2026'
                '<br>W<em>o</em><br>Page 2 of 3 – Continued · 12-21-2026<br>rd<br>Next meeting</caption>'),'opaque'),
            ('continued-revision',initial,revised.replace('<table>','<table><caption>Notes<br>Revi'
                '<p>Continued — Page 2</p>s<b>ed</b>: 12-21-2026</caption>'),'opaque'),
            ('continued-cells',initial,revised.replace('<table>','<table><caption>Format<br>E<br>x'
                '<span>Page <b>2</b> of 3 (continued)</span>c<br>el<br>Resources</caption>'),'opaque'),
            ('continued-date-lines',initial,revised.replace('<table>','<table><caption>Published: 12-21-2026'
                '<br>Revi<br>Page 2 of 3<br>Continued<br>12-21-2026<br>s<b>ed</b>: 12-21-2026</caption>'),'opaque'),
            ('continued-dated-format',initial,revised.replace('<table>','<table><caption>Sources<br>W<b>o</b>'
                '<br>Continued<br>Page 2<br>12/21/2026<br>rd<br>Reviewed 12/21/2026</caption>'),'opaque'),
            ('continued-duplicate',initial,revised.replace('<table>','<table><caption>New York<br>N'
                '<br>Page 2<br>(continued)<br>12/21/2026<br>ew: 12/21/2026<br>Ne'
                '<br>Continued<br>Page 3<br>12/21/2026<br>w: 12/21/2026</caption>'),'opaque'),
            ('date-before-marker',initial,revised.replace('<table>','<table><caption>Notes<br>Rev'
                '<br>12-21-2026<br>Continued<br>Page 2<br>i<b>sed</b>: 12-21-2026</caption>'),'opaque'),
            ('date-between-counter-and-marker',initial,revised.replace('<table>','<table><caption>Types<br>P'
                '<br>Page 1 of 3<br>12/21/2026<br>(continued)<br>D<b>F</b></caption>'),'opaque'),
            ('paired-counters',initial,revised.replace('<table>','<table><caption>Published: 12-21-2026<br>Wor'
                '<br>Page 1 of 3<br>12-21-2026<br>Continued<br>Page 2 of 3<br>d<br>Notes</caption><tbody>')
                .replace('</tr><tr>','</tr></tbody><tbody><tr>').replace('</table>','</tbody></table>'),'opaque'),
            ('paired-headers',initial,revised.replace('<table>','<table><caption>Types<br>Ne'
                '<br>Page 1<br>Continued<br>Page 2<br>w: 12-21-2026<br>N'
                '<br>12/21/2026<br>Page 2<br>Continued<br>Page 3<br>ew: 12/21/2026</caption>'),'opaque'),
            ('repeated-counter-suffix',initial,revised.replace('<table>','<table><caption>Notes<br>R<b>e</b>'
                '<br>Page 1 of 3<br>Continued<br>Page 2 of 3<br>v<i>i</i>'
                '<br>Page 2 of 3<br>12-21-2026<br>Continued<br>Page 3 of 3</caption><tbody>')
                .replace('</tr><tr>','</tr></tbody>\n <tbody><tr>').replace('</table>','</tbody></table>')+
                '<p>s&#101;d: 12-21-2026</p>','opaque'),
            ('repeated-counter-prefix',initial,revised.replace('<table>','<p>N</p><table>\n<caption>'
                'Page 1<br>Continued<br>Page 2<br>e<br>Page 2<br>Continued<br>Page 3</caption>\n<tbody>')
                .replace('</table>','</tbody></table>')+'<p>w&#58; 12-21-2026</p>','opaque'),
            ('header-over-suffix',initial,revised.replace('<table>','<table><caption>Notes<br>R<b>e</b>'
                '<br>Page 1 of 3<br>Continued<br>Page 2 of 3<br>vi<br>Page 2 of 3</caption><tbody>')
                .replace('</tr><tr>','</tr></tbody><tbody><tr>').replace('</table>','</tbody></table>')+
                '<p>12-21-2026<br>Continued<br>Page 3 of 3<br>sed: 12-22-2026</p>','opaque'),
            ('header-over-prefix',initial,revised.replace('<table>','<p>N<br>Page 1<br>12/19/2026</p>'
                '<table><caption>Continued<br>Page 2<br>e<br>Page 2<br>Continued<br>Page 3</caption><tbody>')
                .replace('</table>','</tbody></table>')+'<p>w: 12-21-2026</p>','opaque'),
            ('header-both-edges',initial,revised.replace('<table>','<p>Re<br>Page 1</p>'
                '<table><caption>Continued<br>Page 2<br>vis<br>Page 2<br>12-20-2026</caption><tbody>')
                .replace('update">File</a>','update">File</a> (New: 12-19-2026)')
                .replace('</table>','</tbody></table>')+'<p>(continued)<br>Page 3<br>ed: 12-22-2026</p>','opaque'),
            ('soft-counter-revision',initial,revised.replace('<table>','<p>Re<br>P&shy;age 1</p>'
                '<table><caption>Conti<b>nu</b>ed<br>Page 2<br>vis<br>Page 2<br>12-20-2026</caption><tbody>')
                .replace('update">File</a>','update">File</a> (New: 12-19-2026)')
                .replace('</table>','</tbody></table>')+'<p>(cont&#xad;inued)<br>Page 3<br>ed: 12-22-2026</p>','opaque'),
            ('soft-counter-format',initial,revised.replace('<table>','<table><caption>Formats<br>Ex'
                '<br>Pa<i>ge</i> 1 o<b>f</b> 3<br>Cont&shy;inued<br>Page 2 of 3<br>c'
                '<br>Page 2 of 3<br>Con<i>tinu</i>ed<br>Page 3 of 3<br>el</caption>'),'opaque'),
            ('formatted-counter-revision',initial,revised.replace('<table>','<p>Re<br>Page 1<b>1</b></p>'
                '<table><caption>(<b>Continued</b>)<br>Page 12<br>vis<br>Page 12<br>12-20-2026</caption><tbody>')
                .replace('update">File</a>','update">File</a> (New: 12-19-2026)')
                .replace('</table>','</tbody></table>')+'<p>(<i>continued</i>)<br>Page 13<br>ed: 12-22-2026</p>','opaque'),
            ('formatted-counter-format',initial,revised.replace('<table>','<table><caption>Formats<br>Ex'
                '<br>Page 1<i>0</i> of 1<b>2</b><br>Continued<br>Page 11 of 12<br>c'
                '<br>Page 11 of 12<br>(<b>Con&shy;tinued</b>)<br>Page 12 of 12<br>el</caption>'),'opaque'),
            ('split-date-revision',initial,revised.replace('<table>','<p>Re<br>Page 1<b>1</b></p>'
                '<table><caption>12-2<i>1</i>-2026<br>Continued<br>Page 12<br>vis<br>Page 12<br>'
                '1<b>2</b>/21/20<i>26</i></caption><tbody>')
                .replace('update">File</a>','update">File</a> (New: 12-19-2026)')
                .replace('</table>','</tbody></table>')+'<p>Continued<br>Page 13<br>ed: 12-22-2026</p>','opaque'),
            ('split-date-format',initial,revised.replace('<table>','<table><caption>Formats<br>Wor'
                '<br>Page 1 of 2<br>(Continued)<br>Page 2 of 2<br>12<b>-</b>21-2026<br>d</caption>'),'opaque'),
            ('split-date-discussion',initial,initial.replace('<table>','<table><caption>Wor<br>Page 1'
                '<br>12-2<i>1</i>-2026<br>Continued discussion<br>Page 2<br>d</caption>'),'unchanged'),
            ('split-date-outside',initial,initial.replace('<table>','<p>Ne</p><table><caption>1<b>2</b>-21-2026</caption>')+
                '<p>Page 1<br>Continued<br>Page 2<br>w: 12-21-2026</p>','unchanged'),
            ('formatted-counter-text',initial,initial.replace('<table>','<table><caption>Wor<br>Page 1<b>0</b>'
                '<br>(<b>Continued discussion</b>)<br>Page 11<br>d</caption>'),'unchanged'),
            ('formatted-counter-date',initial,initial.replace('<table>','<table><caption>Wor<br>12-2<b>1</b>-2026'
                '<br>(<b>Continued</b>)<br>d</caption>'),'unchanged'),
            ('soft-counter-discussion',initial,initial.replace('<table>','<table><caption>Wor<br>Page 1'
                '<br>Con<b>ti</b>n&shy;ued discussion<br>Page 2<br>d</caption>'),'unchanged'),
            ('soft-counter-external',initial,initial.replace('<table>','<p>Ne</p><table><caption>12-21-2026</caption>')+
                '<p>Pa<b>ge</b> 1<br>Conti&shy;nued<br>Page 2<br>w: 12-21-2026</p>','unchanged'),
            ('header-outside-with-caption',initial,initial.replace('<table>','<table><caption>Files</caption>')+
                '<p>Revi<br>Page 2<br>Continued<br>Page 3<br>sed: 12-21-2026</p>','unchanged'),
            ('caption-date-only',initial,initial.replace('<table>','<p>Ne</p><table><caption>12-21-2026</caption>')+
                '<p>Page 1<br>Continued<br>Page 2<br>w: 12-21-2026</p>','unchanged'),
            ('header-suffix-prose',initial,initial.replace('<table>','<table><caption>Ne<br>Page 1</caption>')+
                '<p>Continued discussion<br>Page 2<br>w: 12-21-2026</p>','unchanged'),
            ('repeated-counter-neutral',initial,initial.replace('<table>','<table><caption>Notes<br>Re'
                '<br>Page 1<br>Continued<br>Page 2<br>view'
                '<br>Page 2<br>Continued<br>Page 3</caption><tbody>')
                .replace('</table>','</tbody></table>')+'<p>ed: 12-21-2026</p>','unchanged'),
            ('counter-outside-caption',initial,initial+'<p>Revi<br>Page 2<br>Continued<br>Page 3'
                '<br>sed: 12-21-2026</p>','unchanged'),
            ('paired-counter-prose',initial,initial.replace('<table>','<table><caption>Published: 12-21-2026'
                '<br>New York<br>Page 1<br>12-21-2026<br>Continued<br>Page 2<br>Next meeting</caption>'),'unchanged'),
            ('date-without-counter',initial,initial.replace('<table>','<table><caption>Wor<br>12-21-2026'
                '<br>Continued<br>d<br>Publication</caption>'),'unchanged'),
            ('date-in-discussion',initial,initial.replace('<table>','<table><caption>Wor<br>Page 1 of 3'
                '<br>12-21-2026<br>Continued discussion<br>Page 2 of 3<br>d</caption>'),'unchanged'),
            ('continued-two-lines-neutral',initial,initial.replace('<table>','<table><caption>Reviewed: 12-21-2026'
                '<br>New York<br>Page 2 of 3<br>Continued<br>12-21-2026<br>Meeting: 12-21-2026</caption>'),'unchanged'),
            ('continued-prose-date',initial,initial.replace('<table>','<table><caption>Wor<br>Page 2<br>'
                'Continued discussion<br>12-21-2026<br>d<br>Notes</caption>'),'unchanged'),
            ('continued-neutral',initial,initial.replace('<table>','<table><caption>Reviewed: 12-21-2026'
                '<br>New York<br>Page 2 of 3 – Continued · 12-21-2026<br>Meeting: 12-21-2026</caption>'),'unchanged'),
            ('continued-prose',initial,initial.replace('<table>','<table><caption>Wor<br>Continued discussion'
                '<br>d<br>Resources</caption>'),'unchanged'),
            ('ordinary-grouped-dates',initial,initial.replace('<table>','<p>Published: 12-16-2026</p><table>\n'
                '<caption>New York wording and excellent resources</caption>\n <tbody>\n')
                .replace('</table>','\n</tbody>\n</table>')+'<p>Next review: 12-21-2026</p>','unchanged'),
            ('other-dates',initial,initial.replace('<table>','<p>Last reviewed: 12-21-2026</p><table>')+
                '<p>Next meeting: 01-02-2027</p>','unchanged'),
            ('unrelated-label',initial,revised.replace('<table>','<p>New York</p><table>')+
                '<p>Published: 12-21-2026</p>','changed'),
            ('comment-update',initial,revised.replace('update">File','update">File<!-- (Revised: 12-21-2026) -->'),'opaque'),
            ('template-date',initial,revised+'<template>(New&#58; 12-21-2026)</template>','opaque'),
            ('inactive-split',initial,revised+'<template>(<b>Revised</b>: 12-21-2026)</template>','opaque'),
            ('caption',initial,initial.replace('<table>','<table><caption>Files</caption>'),'unchanged'),
            ('file-self-break',initial,initial.replace('File</a>','File<br/>details</a>'),'unchanged'),
            ('file-break',initial,initial.replace('File</a>','File<br>details</a>'),'unchanged'),
            ('format-copy',initial,revised.replace('PDF</td>','PDF</td><td><b>WORD</b></td>',1),'opaque'),
            ('inactive-clock',initial,revised.replace('2:30','<datalist>2:30</datalist>'),'opaque'),
            ('inline-row',initial,initial.replace('<table>','<table><tbody>').replace('</table>','</tbody></table>')
                .replace('File</a>','<em>File</em></a>').replace('<td>PDF','<td class="type"><strong>PDF</strong>'),'unchanged'),
            ('nested-open',initial,'<details open><main>'+initial+'</main></details>','unchanged'),
            ('crossed',initial,'<main><div><span>'+revised+'</div></span></main>','opaque'),
            ('unclosed',initial,'<main><section>'+revised+'</main>','opaque'),
            ('orphan-heading',initial,'<main>'+revised+'</h6></main>','opaque'),
            ('wrong-end',initial,revised.replace('</a>','</span></a>',1),'opaque'),
            ('self-closing',initial,'<div inert/><main>'+revised+'</main>','opaque'),
            ('duplicate-link',initial,revised.replace('>File</a>','>File</a><a href="/bid-12345-solicitation">copy</a>',1),'opaque'),
            ('duplicate-attr',initial,revised.replace('<a href','<a href="/bid-12345-solicitation" href',1),'opaque'),
            ('relative-extra',initial,'<main>'+revised+'<a href="bid-12345-solicitation">copy</a></main>','opaque'),
            ('empty-main',initial,'<main />'+revised+'</main>','opaque'),
            ('quoted-main',initial,'<div title="<main>">'+revised+'</main></div>','opaque'),
            ('bad-quote',initial,'<main class="content>'+revised+'</main>','opaque'),
            ('ancestor',initial,'<section hidden><main>'+revised+'</main></section>','opaque'),
            ('inline',initial,'<main style="DISPLAY: none!important">'+revised+'</main>','opaque'),
            ('invisible',initial,revised.replace('<table>','<table aria-hidden="true">'),'opaque'),
            ('hidden-time',initial,revised.replace('2:30','<span style="visibility:hidden">2:30</span>'),'opaque'),
            ('recovered',initial,'<div hidden>Menu</div><main aria-hidden="false">'+initial+'</main>','unchanged'),
            ('suffix',initial,html.replace('IFB 12345','IFB 12345-B'),'opaque'),
            ('wrong',initial,revised.replace('IFB 12345','IFB 99999'),'opaque'),
            ('offscreen',initial,'<main hidden>'+revised+'</main>','opaque'),
            ('hidden-table',initial,revised.replace('<table>','<table hidden>'),'opaque'),
            ('broken',initial,revised+'<main','opaque'),
            ('foreign',initial,'<main>'+revised.replace('January 7','January 8')+' IFB 99999</main>','opaque'),
            ('hidden',initial,'<main><!-- IFB 12345 -->'+html.replace('IFB 12345','IFB 99999')+'</main>','opaque'),
            ('separate',initial,'<main>'+revised.replace('<table>','</main><table>'),'opaque'),
            ('second',initial,'<main>'+revised+'</main><MAIN>IFB 99999</MAIN>','opaque'),
            ('inert',initial,'<main>'+revised.replace('<table>','<template><table>')+'</template></main>','opaque'),
            ('bad-count',initial,revised.replace('(2)','(3)'),'opaque'),
            ('bad-route',initial,revised.replace('bid-12345-solicitation-update','bid-99999-file'),'opaque'),
            ('markup',initial,initial+' ','unchanged')):
            with self.subTest(label=label),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                body=first
                calls=[]
                pdf=lambda url:b'%PDF-1.4\n'+url.encode()+b'\n%%EOF'
                def read(url):
                    calls.append(url)
                    if url!=page:
                        return pdf(url)
                    return (body if calls.count(page)==1 else final).encode()
                def run(now,spent=0):
                    calls.clear()
                    with patch('batch.time.time',return_value=now):
                        batch=Batch(root,read)
                        batch.used=spent
                        out=batch.run(dict(jobs=[job],issues=[]))
                        self.assertEqual(batch.requests,len(calls))
                        self.assertLessEqual(batch.used,60_000_000)
                        return out
                before=len(first.encode())+len(pdf(alias))+len(pdf(alias.removesuffix('-update')))
                stop,=run(100,60_000_001-retrieve.READ_LIMIT-before)
                self.assertTrue(stop['budgetStop'])
                folder=root/stop['event']
                failed,=run(stop['next']+1)
                self.assertEqual(calls,[page,alias,alias.removesuffix('-update'),page])
                self.assertEqual(failed['status'],'incomplete')
                drift=failed['listingDrift']
                if change=='opaque':
                    self.assertEqual(drift,dict(observedHash=digest(final.encode())))
                    with self.assertRaises(ValueError):
                        ogs.inventory(page,job['id'],final)
                    with tempfile.TemporaryDirectory() as other:
                        with patch('batch.time.time',return_value=101):
                            first_read=[]
                            result,=Batch(Path(other),lambda url:first_read.append(url) or final.encode()).run(
                                dict(jobs=[job],issues=[]))
                            self.assertEqual(first_read,[page])
                            self.assertEqual(result['status'],'incomplete')
                else:
                    self.assertEqual(drift['issuerDates'],change)
                self.assertEqual(drift['observedHash'],digest(final.encode()))
                self.assertNotIn('suggestedInventory',failed)
                self.assertFalse((folder/'manifest.json').exists())
                if change=='opaque':
                    final='<main>'+revised.replace('January 7','January 8')+'</main>'
                elif change=='unreadable':
                    self.assertNotIn('observedInventoryDigest',drift)
                    self.assertNotIn('submissionChanged',drift)
                    final=revised
                else:
                    self.assertEqual(drift['submissionChanged'],label in ('clock','combined','removed','added','both-clocks','new-stamp','inline-stamp','valid-caption','unrelated-label'))
                    self.assertEqual(drift['openingChanged'],label in ('opening','removed','added','both-clocks','new-stamp'))
                    self.assertEqual(drift['observedInventoryDigest']==stop['inventoryDigest'],label not in ('combined','new-stamp','inline-stamp'))
                saved=(folder/'attempt.json').read_bytes()
                run(failed['next']-1)
                self.assertFalse(calls)
                body=final
                fresh,=run(failed['next']+1)
                self.assertEqual(fresh['status'],'new')
                self.assertNotIn('resumedFrom',fresh)
                self.assertNotIn('listingDrift',fresh)
                refs=fresh['suggestedInventory']
                self.assertEqual(refs['issuerDates'],ogs.submission(final,job['id']))
                self.assertFalse(any(refs[k] for k in ('supplementsChecked','deadlineChecked','inventoryChecked')))
                self.assertEqual(load(folder/'manifest.json'),fresh)
                pin=digest(json.dumps(failed,sort_keys=True).encode())
                self.assertEqual((folder/(pin+'.receipt.json')).read_bytes(),saved)
