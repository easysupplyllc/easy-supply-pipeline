import tempfile, unittest
from pathlib import Path
from batch import write,digest
from revisions import matrix


class RevisionTests(unittest.TestCase):
    def test_nested_inventory_cannot_accept_a_replaced_folder_or_metadata_during_close(self):
        import os, revisions
        from unittest.mock import patch
        opening,closing=os.open,os.close
        for target in ('manifest.json','attempt.json'):
            for mode in ('equal','same inode','folder','failed close','clean'):
                path=self.folder/target
                data=path.read_bytes()
                handles=set()
                events=[]
                def start(p,*args):
                    fd=opening(p,*args)
                    if p==path:
                        handles.add(fd)
                    elif events:
                        events.append('later read')
                    return fd
                def end(fd):
                    closing(fd)
                    if fd not in handles:
                        return
                    handles.remove(fd)
                    events.append('close')
                    if mode=='folder':
                        moved=self.folder.with_name(self.folder.name+'-moved')
                        self.folder.rename(moved)
                        moved.rename(self.folder)
                        os.utime(self.folder,ns=(0,0))
                    elif mode=='same inode':
                        path.write_bytes(data)
                        os.utime(path,ns=(0,0))
                    elif mode!='clean':
                        temp=path.with_suffix('.tmp')
                        temp.write_bytes(data)
                        temp.replace(path)
                        if mode=='failed close':
                            raise OSError('private close error')
                with self.subTest(target=target,mode=mode),patch.object(os,'open',start),patch.object(os,'close',end):
                    if mode=='clean':
                        with revisions.reviewing((lambda:None,)):
                            self.assertFalse(matrix(self.folder,self.issuer)['blockers'])
                    else:
                        with self.assertRaises((ValueError,OSError)),revisions.reviewing((lambda:None,)):
                            matrix(self.folder,self.issuer)
                        self.assertEqual(events,['close'])
                    self.assertFalse(handles)
                with revisions.reviewing((lambda:None,)):
                    self.assertFalse(matrix(self.folder,self.issuer)['blockers'])

    def test_prior_metadata_rewrite_stops_the_next_reader_even_if_close_restores_bytes(self):
        import os, revisions
        from unittest.mock import patch
        opening,attach,closing=os.open,os.fdopen,os.close
        manifest=self.folder/'manifest.json'
        attempt=self.folder/'attempt.json'
        original=self.folder/self.manifest['documents'][0]['file']
        for earlier,later in [(manifest,attempt),(manifest,original),(attempt,original)]:
            for stage in ('read','failed read','failed close'):
                data=earlier.read_bytes()
                stamp=self.folder.stat().st_mtime_ns
                events=[]
                tracked=set()
                def start(path,*args):
                    fd=opening(path,*args)
                    if path==later:
                        tracked.add(fd)
                    elif events:
                        events.append('later file')
                    return fd
                class Reader:
                    def read(self,n):
                        raw=self.inner.read(n)
                        earlier.write_bytes(b' ' * len(data))
                        events.append('changed')
                        if stage=='failed read':
                            raise OSError('interrupted')
                        return raw
                    def close(self):
                        self.inner.close()
                        earlier.write_bytes(data)
                        events.append('closed')
                        if stage=='failed close':
                            raise OSError('failed close')
                def wrap(fd,*args,**kwargs):
                    stream=attach(fd,*args,**kwargs)
                    if fd not in tracked:
                        return stream
                    out=Reader()
                    out.inner=stream
                    return out
                def end(fd):
                    closing(fd)
                    tracked.discard(fd)
                with self.subTest(earlier=earlier,later=later,stage=stage),patch.object(os,'open',start), \
                        patch.object(os,'fdopen',wrap),patch.object(os,'close',end):
                    with self.assertRaises((ValueError,OSError)),revisions.reviewing((lambda:None,)):
                        matrix(self.folder,self.issuer)
                    self.assertEqual(events,['changed','closed'])
                    self.assertEqual(stamp,self.folder.stat().st_mtime_ns)
                    self.assertFalse(tracked)
                with revisions.reviewing((lambda:None,)):
                    self.assertFalse(matrix(self.folder,self.issuer)['blockers'])

    def test_failed_reads_and_cleanup_cannot_revive_an_interrupted_review(self):
        import os, capabilities, revisions
        from unittest.mock import patch
        path=self.folder/'manifest.json'
        original=os.fdopen
        for reader in (revisions.read_regular,capabilities.read):
            for stage in ('read','failed read','failed close','close'):
                approved=True
                calls=[]
                def check():
                    if not approved:
                        raise ValueError('withdrawn')
                class Stream:
                    def __init__(self,*args,**kwargs):
                        self.inner=original(*args,**kwargs)
                    def __enter__(self):
                        return self
                    def __exit__(self,*exc):
                        self.close()
                    def read(self,size):
                        nonlocal approved
                        calls.append('read')
                        data=self.inner.read(size)
                        if 'read' in stage:
                            approved=False
                            if stage=='failed read':
                                raise OSError('interrupted read')
                        return data
                    def close(self):
                        nonlocal approved
                        calls.append('close')
                        self.inner.close()
                        approved='read' in stage
                        if stage=='failed close':
                            raise OSError('interrupted cleanup')
                with self.subTest(reader=reader.__module__,stage=stage),patch.object(os,'fdopen',Stream):
                    with self.assertRaises(ValueError),revisions.reviewing((check,)):
                        try:reader(path)
                        except (OSError,ValueError):pass
                        approved=True
                        # A parser can catch failures and try the next proof.
                        try:reader(path)
                        except (OSError,ValueError):pass
                        approved=True
                    self.assertEqual(calls,['read','close'])
                # An independent comparison starts with its own checks.
                with revisions.reviewing((check,)):
                    self.assertEqual(reader(path),path.read_bytes())

    def test_matrix_observes_document_reads_and_disposal_inside_a_nested_review(self):
        import os, revisions
        from unittest.mock import patch
        source=self.folder/self.manifest['documents'][0]['file']
        data=source.read_bytes()
        open_fd,attach,close_fd=os.open,os.fdopen,os.close
        for mode in ('attach','failed attach','read','failed read','stream','failed stream',
                     'descriptor','failed descriptor','equal replacement','clean'):
            approved=True
            events=[]
            descriptors=set()
            def check():
                if not approved:
                    raise ValueError('withdrawn')
            def opening(path,*args):
                fd=open_fd(path,*args)
                if path==source:
                    events.append('open')
                    descriptors.add(fd)
                return fd
            def change(stage):
                nonlocal approved
                events.append(stage)
                approved=stage not in mode
                if mode=='equal replacement' and stage=='descriptor':
                    fresh=source.with_suffix('.new')
                    fresh.write_bytes(data)
                    fresh.replace(source)
                if mode=='failed '+stage:
                    raise OSError('private operation failed')
            class Stream:
                def read(self,size):
                    result=self.inner.read(size)
                    change('read')
                    return result
                def close(self):
                    self.inner.close()
                    change('stream')
            def attaching(fd,*args,**kwargs):
                if fd not in descriptors:
                    return attach(fd,*args,**kwargs)
                change('attach')
                stream=Stream()
                stream.inner=attach(fd,*args,**kwargs)
                return stream
            def closing(fd):
                close_fd(fd)
                if fd in descriptors:
                    descriptors.remove(fd)
                    change('descriptor')
            with self.subTest(mode=mode),patch.object(os,'open',opening),patch.object(os,'fdopen',attaching), \
                    patch.object(os,'close',closing):
                if mode=='clean':
                    with revisions.reviewing((check,)):
                        self.assertEqual(matrix(self.folder,self.issuer)['blockers'],[])
                else:
                    with self.assertRaises((ValueError,OSError)),revisions.reviewing((check,)):
                        matrix(self.folder,self.issuer)
                self.assertFalse(descriptors)
                self.assertEqual(events,['open','attach']+([] if 'attach' in mode else ['read'])+
                                 ([] if mode=='failed attach' else ['stream'])+['descriptor'])
            approved=True
            with revisions.reviewing((check,)):
                self.assertEqual(matrix(self.folder,self.issuer)['blockers'],[])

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

    def test_scoped_continuation_stays_pinned_during_later_lookups_and_cleanup(self):
        import json, os, revisions
        from copy import deepcopy
        from unittest.mock import patch
        current=self.manifest
        current.update(checked=2000,started=1800,listingHash=self.issuer['listingHash'])
        for doc,ref in zip(current['documents'],self.issuer['references']):
            doc['sourceId']=ref['id']
        prior=dict(deepcopy(current),status='incomplete',checked=1800,budgetStop=True)
        del prior['started']
        prior['documents'].pop()
        raw=json.dumps(prior,sort_keys=True).encode()
        key=current['resumedFrom']=digest(raw)
        self.issuer['verifiedContinuation']=dict(receipt=key,files={})
        self.save()
        archive=self.folder/(key+'.receipt.json')
        archive.write_bytes(raw)
        document=self.folder/current['documents'][0]['file']
        manifest=self.folder/'manifest.json'
        opening,closing,lookup=os.open,os.close,Path.lstat
        for mode in ('stamp','stamp error','document close','receipt close','nested withdrawal'):
            events=[]
            descriptors={}
            target=manifest if mode=='receipt close' else archive
            data=target.read_bytes()
            mtime=self.folder.stat().st_mtime_ns
            approved=True
            def approval():
                if not approved:
                    raise ValueError('review withdrawn')
            def change():
                nonlocal approved
                events.append('changed')
                if mode=='nested withdrawal':
                    approved=False
                else:
                    target.write_bytes(b' '*len(data))
                    target.write_bytes(data)
            def stamp(path):
                info=lookup(path)
                if path==document and mode.startswith('stamp') and not events:
                    change()
                    if mode=='stamp error':
                        raise OSError('interrupted')
                return info
            def start(path,*args):
                if events:
                    events.append('later read')
                fd=opening(path,*args)
                descriptors[fd]=path
                return fd
            def close(fd):
                closing(fd)
                path=descriptors.pop(fd)
                if (mode=='receipt close' and path==archive or
                        mode in ('document close','nested withdrawal') and path==document):
                    change()
            with self.subTest(mode=mode),patch.object(Path,'lstat',stamp),patch.object(os,'open',start), \
                    patch.object(os,'close',close):
                with self.assertRaises((ValueError,OSError)),revisions.reviewing((approval,)),revisions.reviewing((lambda:None,)):
                    matrix(self.folder,self.issuer)
                self.assertEqual(events,['changed'])
                self.assertFalse(descriptors)
                self.assertEqual(self.folder.stat().st_mtime_ns,mtime)
            approved=True
            with revisions.reviewing((approval,)):
                self.assertEqual(matrix(self.folder,self.issuer)['blockers'],[])

    def test_continuation_rechecks_every_prior_file_even_without_carry(self):
        import json
        from copy import deepcopy
        current=self.manifest
        current.update(checked=2000,started=1800,listingHash=self.issuer['listingHash'])
        for d,r in zip(current['documents'],self.issuer['references']):
            d['sourceId']=r['id']
        prior=dict(deepcopy(current),status='incomplete',checked=1800,budgetStop=True)
        del prior['started']
        prior['documents'].pop()
        def check(archive):
            raw=json.dumps(archive,sort_keys=True).encode()
            ref=digest(raw)
            current['resumedFrom']=ref
            (self.folder/(ref+'.receipt.json')).write_bytes(raw)
            carried={d['sourceId']:d['sha256'] for d in current['documents'] if 'carriedFrom' in d}
            self.issuer['verifiedContinuation']=dict(receipt=ref,files=carried)
            self.save()
            return matrix(self.folder,self.issuer)
        self.assertFalse(check(prior)['blockers'])
        for edit in [dict(sha256='a'*64,file='a'*64+'.pdf'),dict(size=1),dict(carriedFrom=1800),
                     dict(sourceId='notice '),dict(sourceId='schedule'),dict(file='b'*64+'.pdf')]:
            changed=deepcopy(prior)
            changed['documents'][0].update(edit)
            result=check(changed)
            self.assertIn('continuation mismatch',result['blockers'],edit)
            self.assertIn('current',result['stale'])
        current['documents'][1]['carriedFrom']=1800
        self.assertFalse(check(prior)['blockers'])
        # A later relisting cannot retroactively extend the prior inventory.
        current['documents'][2]['carriedFrom']=1800
        self.assertIn('continuation mismatch',check(prior)['blockers'])
        del current['documents'][2]['carriedFrom']
        current['started']=1800.0
        self.assertIn('continuation mismatch',check(prior)['blockers'])

    def test_ambiguous_attempt_or_nested_source_is_not_a_matching_manifest(self):
        for name in ('attempt.json','manifest.json'):
            path=self.folder/name
            raw=path.read_bytes()
            for change in [b'{"status":"withdrawn",'+raw[1:],
                           raw.replace(b'"sha256":',b'"sha256":"other","sha256":',1)]:
                path.write_bytes(change)
                with self.assertRaises(ValueError):
                    matrix(self.folder,self.issuer)
            path.write_bytes(raw)
        changed=dict(self.manifest,checked=1)
        write(self.folder/'attempt.json',changed)
        write(self.folder/'manifest.json',dict(changed,checked=True))
        self.assertIn('incomplete retrieval',matrix(self.folder,self.issuer)['blockers'])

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
