import json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from batch import Batch, digest, load, route

job=dict(type='screen',feed='iwcampbell',key='a'*24,id='27-009',
         href='https://ccsdpurchasing.ionwave.net/PublicDetail.aspx?bidID=366&SourceType=1')
html=b'<span id="ctl00_mainContent_lblNumber">27-009 Addendum 1</span><a href="Extract.aspx?e=private">Addendum</a>'
doc=b'%PDF-1.7\nfirst\n%%EOF'
work=dict(jobs=[job,job],issues=[])


class BatchTests(unittest.TestCase):
    @patch('batch.time.sleep')
    def test_ionwave_never_overwrites_newer_local_evidence_after_listing_or_file(self,_):
        from batch import write
        for name in ('manifest.json','attempt.json'):
            for stage in ('listing','file','failure'):
                with self.subTest(name=name,stage=stage),tempfile.TemporaryDirectory() as d:
                    root=Path(d)
                    first,=Batch(root,lambda url:html if url==job['href'] else doc).run(work)
                    folder=root/first['event']
                    calls=[]
                    newer=dict(first,next=first['next']+999)
                    if name=='attempt.json':
                        newer.update(status='incomplete',error='hold')
                    def fetch(url):
                        calls.append(url)
                        if (stage=='listing')==(url==job['href']):
                            write(folder/name,newer)
                            if stage=='failure':
                                raise ValueError('unavailable')
                        return html if url==job['href'] else doc+b'\nchanged'
                    result,=Batch(root,fetch).run(dict(work,jobs=[dict(job,key='b'*24)]))
                    self.assertEqual(result.get('error'),'verify local metadata')
                    self.assertEqual(len(calls),1 if stage=='listing' else 2)
                    for filename in ('manifest.json','attempt.json'):
                        self.assertEqual(load(folder/filename),newer if name==filename else first)
                    self.assertEqual(len(list(folder.glob('*.receipt.json'))),1)
                    self.assertEqual(len(list(folder.glob('*.pdf'))),1)

    def test_ambiguous_cache_never_authorizes_a_network_attempt_or_file_replacement(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            uid=digest(json.dumps([job['feed'],job['id'],job['href']]).encode())
            folder=root/uid
            folder.mkdir()
            calls=[]
            for name in ('manifest.json','attempt.json'):
                target=folder/name
                for raw in (b'{"next":9999999999,"next":0}',b'{"a":{"id":"x","id":"y"}}',
                            b'{"n":NaN}',b'{"n":1e999}',b'[]',b''):
                    target.write_bytes(raw)
                    result,=Batch(root,calls.append).run(work)
                    self.assertEqual(result['error'],'verify local metadata')
                    self.assertEqual(result['documents'],[])
                    self.assertEqual(target.read_bytes(),raw)
                    self.assertEqual(list(folder.iterdir()),[target])
                    self.assertFalse(calls)
                target.unlink()
                target.symlink_to(root/'missing')
                result,=Batch(root,calls.append).run(work)
                self.assertEqual(result['status'],'incomplete')
                self.assertTrue(target.is_symlink())
                self.assertFalse(calls)
                target.unlink()

    def test_open_metadata_cannot_be_replaced_or_removed_during_check(self):
        with tempfile.TemporaryDirectory() as d:
            target=Path(d)/'attempt.json'
            self.assertEqual(load(target),{})
            original=Path.lstat
            for deleted in (False,True):
                target.write_bytes(b'{"next":99}')
                def swap(path):
                    path.unlink()
                    if not deleted:
                        path.write_bytes(b'{"next":98}')
                    return original(path)
                with patch.object(Path,'lstat',swap),self.assertRaises(ValueError):
                    load(target)

    @patch('batch.time.sleep')
    def test_bad_event_isolated_before_cooldown_and_next_event_still_runs(self,sleep):
        second=dict(job,id='27-010',key='b'*24,href=job['href'].replace('366','367'))
        for kind in ('manifest','attempt','empty','folder','document','clock','history','event','identity','disagree'):
            with self.subTest(kind=kind),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                row,=Batch(root,lambda u: html if u==job['href'] else doc).run(work)
                folder=root/row['event']
                entry=row['documents'][0]
                if kind=='folder':
                    folder.rename(root/'elsewhere')
                    folder.symlink_to(root/'elsewhere',target_is_directory=True)
                elif kind=='document':
                    path=folder/entry['file']
                    path.rename(root/'elsewhere')
                    path.symlink_to(root/'elsewhere')
                else:
                    value={'manifest':dict(row,documents=[None]),'attempt':dict(row,next=[]),
                           'empty':{},'clock':dict(row,checked=True),'history':dict(row,removed=[{}]),
                           'event':dict(row,event='0'*64),'identity':dict(row,documents=[dict(entry,size=True)]),
                           'disagree':dict(row,loginNotice=1)}[kind]
                    (folder/('manifest.json' if kind in ('manifest','history') else 'attempt.json')).write_text(json.dumps(value))
                def snapshot():
                    return {p.name:p.read_bytes() for p in folder.glob('*.json')}
                before=snapshot()
                calls=[]
                def fetch(url):
                    calls.append(url)
                    return html.replace(b'27-009',b'27-010') if url==second['href'] else doc
                batch=Batch(root,fetch)
                rows=batch.run(dict(work,jobs=[job,job,second]))
                self.assertEqual([r['status'] for r in rows],['incomplete','new'])
                self.assertEqual(rows[0]['error'],'verify local metadata')
                self.assertEqual(before,snapshot())
                self.assertEqual(batch.requests,2)
                self.assertEqual(calls[0],second['href'])
                self.assertNotIn(job['href'],calls)

    def test_bad_shared_hold_blocks_all_requests(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            calls=[]
            for bad in (True,False,'0',-1,{},None,[]):
                path=root/'holds.json'
                raw=json.dumps({'ccsdpurchasing.ionwave.net':bad})
                path.write_text(raw)
                with self.assertRaises(ValueError):
                    Batch(root,calls.append).run(work)
                self.assertEqual(path.read_text(),raw)
                self.assertFalse(calls)

    def test_configured_routes_only(self):
        self.assertEqual(route(job),'ion')
        for change in [dict(feed='gc'),dict(key='x'),dict(type='missing'),dict(id='../a'),
                       dict(href=job['href']+'&next=1'),dict(href=job['href'].replace('ccsdpurchasing','aliefisd'))]:
            self.assertIsNone(route(dict(job,**change)))
        with tempfile.TemporaryDirectory() as d:
            self.assertFalse(Batch(Path(d)).run(dict(work,issues=['iwcampbell failed'])))

    @patch('batch.time.sleep')
    def test_changes_partial_failure_hash_reuse_and_no_token_in_receipts(self,sleep):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            def run(data=doc,key='a'):
                return Batch(root,lambda url:html if url==job['href'] else data).run(
                    dict(work,jobs=[dict(job,key=key*24)]*2))
            first,=run()
            folder=root/first['event']
            self.assertEqual(first['status'],'new')
            self.assertEqual(first['documents'][0]['label'],'Revision reference 1')
            self.assertFalse(run())
            self.assertEqual(run(key='b')[0]['status'],'changed')
            self.assertEqual(len(list(folder.glob('*.pdf'))),1)
            second,=run(doc+b'\n',key='c')
            self.assertEqual(second['previousHashes'],[digest(doc)])
            self.assertEqual(second['status'],'changed')
            with patch('batch.time.time',return_value=second['next']+1):
                repeat,=run(doc+b'\n',key='c')
                self.assertEqual(repeat['status'],'unchanged')
                self.assertEqual(repeat['removed'],[digest(doc)])
            failure,=run(b'login',key='d')
            self.assertEqual(failure['status'],'incomplete')
            self.assertEqual(load(folder/'manifest.json')['key'],'c'*24)
            from triage import screen
            with self.assertRaisesRegex(ValueError,'Incomplete or changed'):
                screen(folder)
            for path in folder.glob('*.json'):
                self.assertNotIn('private',path.read_text())
            (folder/(digest(doc)+'.pdf')).write_bytes(b'truncated')
            self.assertEqual(run(key='e')[0]['status'],'incomplete')

    @patch('batch.time.sleep')
    def test_persist_rate_limits_and_stop_on_budget(self,sleep):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            def denied(url):
                raise HTTPError(url,429,'private',{'Retry-After':'90000'},None)
            with patch('batch.time.time',return_value=100):
                row,=Batch(root,denied).run(work)
                self.assertEqual(row['error'],'HTTP 429')
                self.assertGreaterEqual(load(root/'holds.json')['ccsdpurchasing.ionwave.net'],90100)
                batch=Batch(root,denied)
                batch.run(dict(work,jobs=[dict(job,key='b'*24)]))
                self.assertEqual(batch.requests,0)
            batch=Batch(root,denied)
            batch.used=49_000_000
            with self.assertRaisesRegex(ValueError,'budget'):
                batch.get(job['href'])

    @patch('batch.time.sleep')
    def test_shared_listing_and_exact_event_public_children(self,sleep):
        import fitz
        page='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=StateOfMontana'
        def row(n):
            return f'<tr><span>Open</span><div id="SourcingPublicSite_LABEL_NUMBER_{n}">Number</div><div class="phx data-row-content">A{n}</div><a href="https://solutions-selectsite-documents.s3.amazonaws.com/Sourcingevent/{n}-event.pdf">View as PDF</a></tr>'
        def fetch(url):
            if url==page:
                return (row(1)+row(2)).encode()
            if 'PublicEventDownload' in url:
                return doc
            with fitz.open() as pdf:
                p=pdf.new_page()
                p.insert_text((52,60),'A1' if '/1-event' in url else 'A2')
                p.insert_link({'kind':fitz.LINK_URI,'uri':'https://bids01.jaggaer.com/apps/Router/PublicEventDownload?file=7&auth=private','from':fitz.Rect(40,45,90,60)})
                return pdf.tobytes()
        with tempfile.TemporaryDirectory() as d:
            batch=Batch(Path(d),fetch)
            jobs=[dict(job,feed='jgStateOfMontana',href=page,id='A'+str(i),key=str(i)*24) for i in [1,2]]
            rows=batch.run(dict(work,jobs=jobs))
            self.assertEqual([len(r['documents']) for r in rows],[2,2])
            self.assertEqual(batch.requests,5)
            self.assertNotIn('auth=',json.dumps(rows))
            self.assertEqual(rows[1]['documents'][1]['parentPage'],1)


if __name__=='__main__':
    unittest.main()
