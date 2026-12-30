import json
import tempfile
import unittest
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path

import fitz
import clauses
import revisions


RENDER=sha256(b'synthetic render').hexdigest()
SECOND_RENDER=sha256(b'second synthetic render').hexdigest()


class Clauses(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder=self.folder=Path(tmp.name)
        with fitz.open() as doc:
            for scope in clauses.scopes:
                doc.new_page().insert_text((50,50),'Synthetic clause for '+scope)
            data=doc.tobytes()
        h=self.h=sha256(data).hexdigest()
        self.pdf=folder/(h+'.pdf')
        self.pdf.write_bytes(data)
        base=dict(event='a'*64,key='b'*24,code='TEST',page='https://example.org/test')
        m=dict(base,status='new',documents=[dict(sha256=h,size=len(data),file=self.pdf.name)])
        for name in ('manifest','attempt'):
            (folder/(name+'.json')).write_text(json.dumps(m))
        issuer=dict(base,status='open',inventoryChecked=True,listingHash='c'*64,
                    references=[dict(id='notice',kind='notice',locator='file',sha256=h,controlling=True)])
        (folder/'issuer.json').write_text(json.dumps(issuer))
        matrix=revisions.matrix(folder,issuer)
        entities=dict(bidder='Private bidder',manufacturer='Private maker',partner='Private partner',sku='Private product')
        binding=dict(line='line1',path='partner',entities=entities,revision=matrix['revision'])
        rows=[dict(binding,id=str(i),scope=s,subject=entities.get(s),source='notice',sha256=h,page=i,
                   excerpt='Synthetic clause for '+s,reviewed=True,basis='Private evidence',
                   status='not applicable' if s=='approvals' else 'supported') for i,s in enumerate(clauses.scopes,1)]
        facts=dict(event=base['event'],revision=matrix['revision'],verified=True,method='portal',rule='by',
                   kind='response deadline',local='2027-03-15T11:00:00',zone='America/New_York',
                   utc='2027-03-15T15:00:00Z',destinationEvidence='Private instructions',
                   deadlineEvidence='Private closing clause',timezoneEvidence='Private zone clause')
        for row in rows:
            if row['scope'] in ('deadline','route'):row['response']=deepcopy(facts)
        self.request=dict(binding,response=facts,event=base['event'],key=base['key'],inventoryChecked=True,clauses=rows,
                          reviewedSources=dict(notice=dict(sha256=h,pages=len(rows),visual=True,fullText=True)))

    def run_check(self,request=None):
        return clauses.check(self.folder,request or self.request,datetime(2026,12,20,tzinfo=timezone.utc))

    def test_initial_text_and_close_cannot_restore_withdrawn_review_or_spend_later_scans(self):
        from unittest.mock import patch
        import scan_evidence as se
        get_text=fitz.Page.get_text
        close=fitz.Document.__exit__
        # Add two later PDF references to put the review on the
        # deferred path. No image processing should begin after a hold.
        for i in (0,1):
            with fitz.open() as doc:
                doc.new_page().insert_text((50,50),'Synthetic appendix '+str(i))
                data=doc.tobytes()
            row=self.install_office(data,'pdf',source='appendix'+str(i),index=i,pages=1)
            row.update(page=1,scan={})
        for stage in ('text','text error','exit','exit error','exit replaced','text then replaced'):
            for incomplete in (False,True):
                q=deepcopy(self.request)
                if incomplete:
                    q['response']['verified']=False
                reads=[]
                opened=[]
                def native(page,*args,**kwargs):
                    text=get_text(page,*args,**kwargs)
                    if kwargs.get('sort') and len(page.parent)==len(clauses.scopes):
                        reads.append(page.number)
                        if stage.startswith('text'):
                            q['inventoryChecked']=False
                            if stage=='text error':
                                raise RuntimeError('private page')
                    return text
                def closing(doc,*args):
                    size=len(doc)
                    result=close(doc,*args)
                    if reads and size==len(clauses.scopes):
                        q['inventoryChecked']=not stage.startswith('exit')
                        if stage.endswith('replaced'):
                            temp=self.pdf.with_suffix('.new')
                            temp.write_bytes(self.pdf.read_bytes())
                            temp.replace(self.pdf)
                        if stage=='exit error':
                            q['inventoryChecked']=True
                            raise RuntimeError('private close')
                    return result
                def preflight(doc,*args):
                    opened.append(len(doc))
                    q['inventoryChecked']=True
                    return {}
                with self.subTest(stage=stage,incomplete=incomplete),patch.object(fitz.Page,'get_text',native), \
                        patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(se,'preflight_continuations',side_effect=preflight),patch.object(se,'read_page') as ocr:
                    out=self.run_check(q)
                    reason=('issuer changed during review' if stage.endswith('replaced') else
                            'verify PDF evidence' if stage=='exit error' else 'clause inventory changed during review')
                    expected=[reason]+(['verify response route and deadline'] if incomplete else [])
                    self.assertEqual(opened,[len(clauses.scopes)])
                    self.assertEqual(len(reads),1 if stage.startswith('text') else len(clauses.scopes)-2)
                    self.assertEqual(out,dict(reviewRequired=True,blockers=expected,rows=[]))
                    ocr.assert_not_called()

    def test_failed_entry_may_have_released_the_native_source_already(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as later:
            later.new_page().insert_text((50,50),'Another synthetic file')
            payload=later.tobytes()
        self.install_office(payload,'pdf',source='later',index=1,pages=1).update(page=1,scan={})
        self.request['clauses'][0]['scan']={}
        enter,close=fitz.Document.__enter__,fitz.Document.close
        shrink=fitz.TOOLS.store_shrink
        for visit in (1,3):
            for lost in (False,True):
                q=deepcopy(self.request)
                opened=[]
                events=[]
                def entering(doc):
                    opened.append(doc)
                    if len(opened)!=visit:
                        return enter(doc)
                    events.append('entry')
                    doc.close()
                    if lost:
                        q['inventoryChecked']=1
                    raise RuntimeError('private entry')
                def closing(doc):
                    if len(opened)==visit and doc is opened[-1]:
                        events.append('close')
                    return close(doc)
                def cleanup(amount):
                    if events and events[-1]!='cleanup':
                        events.append('cleanup')
                        q['inventoryChecked']=True
                    return shrink(amount)
                with self.subTest(visit=visit,lost=lost),patch.object(fitz.Document,'__enter__',entering), \
                        patch.object(fitz.Document,'close',closing),patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(se,'scan_size',return_value=(20,20)), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}) as preflight, \
                        patch.object(se,'reviewed_page',side_effect=ValueError('local')) as ocr:
                    out=self.run_check(q)
                    self.assertEqual(events,['entry','close','cleanup'])
                    self.assertTrue(all(doc.is_closed for doc in opened))
                    if lost or visit==3:
                        self.assertEqual(len(opened),visit)
                        self.assertEqual(preflight.call_count,visit-1)
                        ocr.assert_not_called()
                        reason='clause inventory changed during review' if lost else 'issuer changed during review'
                        self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))
                    else:
                        self.assertEqual(len(opened),3)
                        self.assertEqual(preflight.call_count,1)
                        ocr.assert_called_once()
                        self.assertIn('verify PDF evidence',out['blockers'])

    def test_context_exit_must_dispose_the_entered_source_before_any_later_scan(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as later:
            later.new_page().insert_text((50,50),'Another synthetic page')
            payload=later.tobytes()
        self.install_office(payload,'pdf',source='later',index=1,pages=1).update(page=1,scan={})
        self.request['clauses'][0]['scan']={}
        original,shrink=fitz.open,fitz.TOOLS.store_shrink
        for visit in (1,3):
            for mode in ('silent','suppressed','revoked exit','revoked inspect','inspection error',
                         'revoked close','failed close','replace','normal'):
                q=deepcopy(self.request)
                events=[]
                opened=[]
                class Source:
                    def __init__(self,doc):
                        self.doc=doc
                    def __enter__(self):
                        events.append('enter')
                        return self.doc
                    def __exit__(self,*args):
                        events.append('exit')
                        if mode in ('normal','inspection error','revoked inspect'):
                            self.doc.close()
                        if mode=='revoked exit':
                            q['inventoryChecked']=1
                        return True
                    @property
                    def is_closed(self):
                        events.append('inspect')
                        q['inventoryChecked']=1 if mode=='revoked inspect' else True
                        if mode=='inspection error':
                            raise RuntimeError('private state')
                        return self.doc.is_closed
                    def close(self):
                        events.append('close')
                        self.doc.close()
                        q['inventoryChecked']=1 if mode=='revoked close' else True
                        if mode=='failed close':
                            raise RuntimeError('private release')
                def opening(*args,**kwargs):
                    doc=original(*args,**kwargs)
                    opened.append(doc)
                    return Source(doc) if len(opened)==visit else doc
                def preflight(*args):
                    if len(opened)==visit and mode in ('suppressed','revoked inspect','normal'):
                        raise ValueError('private local page')
                    return {1:RENDER}
                def cleanup(amount):
                    if 'exit' in events and 'cleanup' not in events:
                        events.append('cleanup')
                        q['inventoryChecked']=True
                        if mode=='replace':
                            tmp=self.pdf.with_suffix('.new')
                            tmp.write_bytes(self.pdf.read_bytes())
                            tmp.replace(self.pdf)
                    return shrink(amount)
                with self.subTest(visit=visit,mode=mode),patch.object(fitz,'open',opening), \
                        patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(se,'scan_size',return_value=(20,20)), \
                        patch.object(se,'preflight_continuations',side_effect=preflight), \
                        patch.object(se,'reviewed_page',side_effect=ValueError('local')) as ocr:
                    try:
                        out=self.run_check(q)
                        if mode=='normal':
                            self.assertEqual(ocr.call_count,1 if visit==1 else 2)
                            self.assertIn('verify PDF evidence',out['blockers'])
                        else:
                            self.assertEqual(ocr.call_count,int(visit==3))
                            self.assertEqual(len(opened),visit)
                            reason=('issuer changed during review' if mode=='replace' else
                                    'clause inventory changed during review' if mode.startswith('revoked')
                                    else 'verify PDF evidence')
                            self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))
                        manual=[] if mode in ('normal','inspection error','revoked inspect') else ['close']
                        self.assertEqual(events,['enter','exit','inspect',*manual,'cleanup'])
                        self.assertTrue(all(doc.is_closed for doc in opened))
                    finally:
                        for doc in opened:
                            if not doc.is_closed:
                                doc.close()

    def test_failed_entry_requires_confirmed_disposal_before_later_ocr(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as later:
            later.new_page().insert_text((50,50),'Additional synthetic source')
            payload=later.tobytes()
        self.install_office(payload,'pdf',source='later',index=1,pages=1).update(page=1,scan={})
        self.request['clauses'][0]['scan']={}
        original,shrink=fitz.open,fitz.TOOLS.store_shrink
        for visit in (1,3):
            for mode in ('inspect','revoked inspect','silent','revoked close','unknown','revoked confirmation'):
                q=deepcopy(self.request)
                events=[]
                opened=[]
                class Source:
                    def __enter__(self):
                        events.append('entry')
                        raise RuntimeError('private native entry')
                    def __exit__(self,*args):
                        raise AssertionError('no context established')
                    @property
                    def is_closed(self):
                        after='close' in events
                        events.append('confirm' if after else 'inspect')
                        if mode==('revoked confirmation' if after else 'revoked inspect'):
                            q['inventoryChecked']=1
                            raise RuntimeError('private inspection')
                        if mode==('unknown' if after else 'inspect'):
                            raise RuntimeError('private state')
                        if after:
                            q['inventoryChecked']=True
                        return opened[-1].is_closed
                    def close(self):
                        events.append('close')
                        q['inventoryChecked']=mode!='revoked close'
                        if mode!='silent':
                            opened[-1].close()
                def opening(*args,**kwargs):
                    doc=original(*args,**kwargs)
                    opened.append(doc)
                    return Source() if len(opened)==visit else doc
                def cleanup(amount):
                    if events and 'cleanup' not in events:
                        events.append('cleanup')
                        q['inventoryChecked']=True
                    return shrink(amount)
                with self.subTest(visit=visit,mode=mode),patch.object(fitz,'open',opening), \
                        patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(se,'scan_size',return_value=(20,20)), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}), \
                        patch.object(se,'reviewed_page',side_effect=ValueError('local')) as ocr:
                    try:
                        out=self.run_check(q)
                        if mode=='inspect' and visit==1:
                            ocr.assert_called_once()
                            self.assertIn('verify PDF evidence',out['blockers'])
                        else:
                            ocr.assert_not_called()
                            self.assertEqual(len(opened),visit)
                            reason=('clause inventory changed during review' if mode.startswith('revoked')
                                    else 'issuer changed during review' if visit==3 else 'verify PDF evidence')
                            self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))
                        self.assertEqual(events,['entry','inspect','close','confirm','cleanup'])
                    finally:
                        for doc in opened:
                            if not doc.is_closed:
                                doc.close()

    def test_failed_source_entry_closes_once_before_initial_or_deferred_cleanup(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as later:
            later.new_page().insert_text((50,50),'Synthetic later original')
            payload=later.tobytes()
        self.install_office(payload,'pdf',source='later',index=1,pages=1).update(page=1,scan={})
        self.request['clauses'][0]['scan']={}
        enter,close=fitz.Document.__enter__,fitz.Document.close
        shrink=fitz.TOOLS.store_shrink
        for visit in (1,3):
            for stage in ('typed','close','close revoked','replace','cleanup'):
                q=deepcopy(self.request)
                opened=[]
                events=[]
                def entering(doc):
                    opened.append(doc)
                    if len(opened)!=visit:
                        return enter(doc)
                    events.append('entry')
                    if stage in ('typed','replace','cleanup'):
                        q['reviewedSources']['later']['visual']=1
                    raise RuntimeError('private source entry')
                def closing(doc):
                    if len(opened)!=visit or doc is not opened[-1]:
                        return close(doc)
                    events.append('close')
                    close(doc)
                    q['reviewedSources']['later']['visual']=1 if stage=='close revoked' else True
                    if stage.startswith('close'):
                        raise RuntimeError('private release')
                def cleanup(amount):
                    if events:
                        events.append('cleanup')
                        q['reviewedSources']['later']['visual']=True
                        if stage=='replace':
                            tmp=self.pdf.with_suffix('.tmp')
                            tmp.write_bytes(self.pdf.read_bytes())
                            tmp.replace(self.pdf)
                        if stage=='cleanup':
                            raise RuntimeError('private cleanup')
                    shrink(amount)
                with self.subTest(visit=visit,stage=stage),patch.object(fitz.Document,'__enter__',entering), \
                        patch.object(fitz.Document,'close',closing),patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(se,'scan_size',return_value=(20,20)), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}) as preflight, \
                        patch.object(se,'reviewed_page') as ocr:
                    out=self.run_check(q)
                    self.assertEqual(events,['entry','close','cleanup'])
                    self.assertEqual(len(opened),visit)
                    self.assertTrue(all(doc.is_closed for doc in opened))
                    self.assertEqual(preflight.call_count,visit-1)
                    ocr.assert_not_called()
                    reason=('issuer changed during review' if stage=='replace' or visit==3 and stage=='close'
                            else 'verify PDF evidence' if stage=='close' else 'clause inventory changed during review')
                    self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))

    def test_model_close_cannot_be_suppressed_by_the_original_or_cleanup(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as doc:
            doc.new_page().insert_text((50,50),'Synthetic later source')
            data=doc.tobytes()
        later=self.install_office(data,'pdf',source='later',index=1,pages=1)
        later.update(page=1,scan={})
        self.request['clauses'][0]['scan']={}
        exit_doc=fitz.Document.__exit__
        shrink=fitz.TOOLS.store_shrink
        for outer in ('suppress','raise','propagate'):
            for stage in ('plain','typed','cleanup','replace','typed and replace'):
                q=deepcopy(self.request)
                if stage=='cleanup':
                    q['response']['verified']=False
                events=[]
                def preflight(doc,pairs,singles,checkpoint):
                    events.append('source')
                    def checked(fn,*args):
                        try:
                            return fn(*args)
                        finally:
                            checkpoint()
                    with se._model(checked):
                        events.append('model')
                    return {}
                def closing(doc,*args):
                    model=len(doc)==0
                    result=exit_doc(doc,*args)
                    if not events:
                        return result
                    if model:
                        events.append('model exit')
                        if stage.startswith('typed'):
                            q['reviewedSources']['later']['visual']=1
                        raise RuntimeError('private temporary close')
                    events.append('original exit')
                    q['reviewedSources']['later']['visual']=True
                    if outer=='raise':
                        raise RuntimeError('private document close')
                    return outer=='suppress'
                def cleanup(amount):
                    shrink(amount)
                    if not events:
                        return
                    events.append('cleanup')
                    if stage.endswith('replace'):
                        tmp=self.pdf.with_suffix('.new')
                        tmp.write_bytes(self.pdf.read_bytes())
                        tmp.replace(self.pdf)
                    if stage in ('cleanup','typed and replace'):
                        raise RuntimeError('private store failure')
                with self.subTest(outer=outer,stage=stage),patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(fitz.TOOLS,'store_shrink',side_effect=cleanup), \
                        patch.object(se,'preflight_continuations',side_effect=preflight), \
                        patch.object(se,'read_page') as ocr:
                    out=self.run_check(q)
                    self.assertEqual(events,['source','model','model exit','original exit','cleanup'])
                    ocr.assert_not_called()
                    reason=('issuer changed during review' if stage.endswith('replace') else
                            'clause inventory changed during review' if stage=='typed' else 'verify PDF evidence')
                    expected=[reason]+(['verify response route and deadline'] if stage=='cleanup' else [])
                    self.assertEqual(out,dict(reviewRequired=True,blockers=expected,rows=[]))

    def test_native_warning_and_metadata_reads_stop_before_a_later_restoration(self):
        from unittest.mock import patch
        import scan_evidence as se
        enter=fitz.Document.__enter__
        count=fitz.Document.__len__
        fetch=fitz.Document.__getitem__
        text=fitz.Page.get_text
        warnings=fitz.TOOLS.mupdf_warnings
        close=fitz.Document.__exit__
        for step in ('clear','entry','count','page','warnings','page and file','clean'):
            q=deepcopy(self.request)
            calls=[]
            def mark(which):
                calls.append(which)
                q['inventoryChecked']=which!=step and not (step=='page and file' and which=='page')
                if step=='page and file' and which=='page':
                    new=self.pdf.with_suffix('.tmp')
                    new.write_bytes(self.pdf.read_bytes())
                    new.replace(self.pdf)
            def inspect():
                result=warnings()
                mark('warnings' if 'entry' in calls else 'clear')
                return result
            def opening(doc):
                result=enter(doc)
                mark('entry')
                return result
            def length(doc):
                result=count(doc)
                mark('count')
                return result
            def lookup(doc,n):
                result=fetch(doc,n)
                mark('page')
                return result
            def reading(page,*args,**kwargs):
                mark('text')
                return text(page,*args,**kwargs)
            def closing(doc,*args):
                result=close(doc,*args)
                mark('exit')
                return result
            with self.subTest(step=step),patch.object(fitz.TOOLS,'mupdf_warnings',inspect), \
                    patch.object(fitz.Document,'__enter__',opening),patch.object(fitz.Document,'__len__',length), \
                    patch.object(fitz.Document,'__getitem__',lookup),patch.object(fitz.Document,'__exit__',closing), \
                    patch.object(fitz.Page,'get_text',reading),patch.object(se,'read_page') as ocr:
                out=self.run_check(q)
                ocr.assert_not_called()
                if step=='clean':
                    self.assertFalse(out['blockers'])
                    self.assertIn('text',calls)
                    continue
                reason='issuer changed during review' if step=='page and file' else 'clause inventory changed during review'
                self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]),calls)
                if step!='warnings':
                    self.assertNotIn('text',calls)
                if step=='clear':
                    self.assertNotIn('entry',calls)
                else:
                    self.assertIn('exit',calls)

    def test_scan_layout_and_render_recheck_each_review_before_the_next_read(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as doc:
            with fitz.open() as src:
                src.new_page(width=120,height=120).insert_text((8,30),'Fixture')
                png=src[0].get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
            for n in range(3):
                doc.new_page(width=120,height=120).insert_image(fitz.Rect(0,0,120,120),stream=png)
            data=doc.tobytes()
        row=self.install_office(data,'pdf',pages=3,source='scan',index=0)
        row.update(page=1,nextPage=2,scan={})
        self.request['clauses'][1].update(source='scan',sha256=row['sha256'],page=3,scan={})
        size=se.scan_size
        panels=fitz.Page.get_image_info
        render=fitz.Page.get_pixmap
        close=fitz.Document.__exit__
        get=fitz.Document.__getitem__
        for step in ('number','number and file','size','panels','count','count and file',
                     'render','panels error','render and file','renderer','renderer error','renderer and file',
                     'listing','listing error','listing and file','listing suppressed','listing suppressed file'):
            q=deepcopy(self.request)
            visits=[]
            def revoke(stage,page):
                visits.append((stage,page.number))
                if stage==step.split()[0]:
                    q['inventoryChecked']=False
                    if step.endswith('file'):
                        tmp=self.pdf.with_suffix('.new')
                        tmp.write_bytes(self.pdf.read_bytes())
                        tmp.replace(self.pdf)
                    if step.endswith('error'):
                        raise RuntimeError('private scan failure')
                else:
                    q['inventoryChecked']=True
            def lookup(doc,n):
                page=get(doc,n)
                if not step.startswith('number') or len(doc)!=3:
                    return page
                class NumberCheck:
                    def __init__(self):
                        # Start with a valid wrapper so this still exercises
                        # withdrawal during the guarded number lookup.
                        vars(self).update(parent=doc,number=page.number)
                    @property
                    def number(self):
                        revoke('number',page)
                        return page.number
                return NumberCheck()
            def bounds(page,read=se._direct):
                result=size(page,read)
                revoke('size',page)
                return result
            def images(page,*args,**kwargs):
                result=panels(page,*args,**kwargs)
                revoke('panels',page)
                if step.startswith('count'):
                    class ImageCount(list):
                        def __len__(self):
                            revoke('count',page)
                            return super().__len__()
                    return ImageCount(result)
                return result
            def listing(page):
                if step.startswith('listing'):
                    revoke('listing',page)
                return images.__get__(page)
            def raster(page,*args,**kwargs):
                result=render(page,*args,**kwargs)
                revoke('render',page)
                return result
            def renderer(page):
                if step.startswith('renderer'):
                    revoke('renderer',page)
                return raster.__get__(page)
            def restore(doc,*args):
                q['inventoryChecked']=True
                closed=close(doc,*args)
                return True if 'suppressed' in step else closed
            with self.subTest(step=step),patch.object(fitz.Document,'__getitem__',lookup), \
                    patch.object(se,'scan_size',bounds), \
                    patch.object(fitz.Page,'get_image_info',property(listing)),patch.object(fitz.Page,'get_pixmap',property(renderer)), \
                    patch.object(fitz.Document,'__exit__',restore),patch.object(se,'verify_panels') as verify, \
                    patch.object(se,'read_page') as ocr:
                out=self.run_check(q)
                reason='issuer changed during review' if step.endswith('file') else 'clause inventory changed during review'
                self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))
                self.assertEqual(visits[-1],(step.split()[0],0))
                verify.assert_not_called()
                ocr.assert_not_called()

    def test_nested_scan_checks_stop_before_restoration_or_another_render(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as doc:
            with fitz.open() as src:
                src.new_page(width=120,height=120).insert_text((8,30),'Fixture')
                png=src[0].get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
            for n in range(2):
                doc.new_page(width=120,height=120).insert_image(fitz.Rect(0,0,120,120),stream=png)
            data=doc.tobytes()
        row=self.install_office(data,'pdf',pages=2,source='scan',index=0)
        row.update(page=1,nextPage=2,scan={})
        refs,resources,info=fitz.Page.annot_xrefs,fitz.Page.get_images,fitz.Page.get_image_info
        encode,close=fitz.Pixmap.tobytes,fitz.Document.__exit__
        for step in ('annotations','resources','placement','placement error','png','hash','digest','hash file'):
            q=deepcopy(self.request)
            visits=[]
            def record(name):
                visits.append(name)
                q['inventoryChecked']=name!=step.split()[0]
                if not q['inventoryChecked']:
                    if step.endswith('file'):
                        temp=self.pdf.with_suffix('.replacement')
                        temp.write_bytes(self.pdf.read_bytes())
                        temp.replace(self.pdf)
                    if step.endswith('error'):
                        raise RuntimeError('private metadata')
            def wrap(fn,name):
                def call(obj,*args,**kwargs):
                    value=fn(obj,*args,**kwargs)
                    if name!='annotations' or len(obj.parent)==2:
                        record(name)
                    return value
                return call
            def placements(page,*args,**kwargs):
                value=info(page,*args,**kwargs)
                record('placement' if kwargs.get('xrefs') else 'layout')
                return value
            class Digest:
                def __init__(self,data):
                    self.result=sha256(data)
                    record('hash')
                def hexdigest(self):
                    record('digest')
                    return self.result.hexdigest()
            def restore(doc,*args):
                q['inventoryChecked']=True
                return close(doc,*args)
            with self.subTest(step=step),patch.object(fitz.Page,'annot_xrefs',wrap(refs,'annotations')), \
                    patch.object(fitz.Page,'get_images',wrap(resources,'resources')), \
                    patch.object(fitz.Page,'get_image_info',placements), \
                    patch.object(fitz.Pixmap,'tobytes',wrap(encode,'png')),patch.object(se,'sha256',Digest), \
                    patch.object(fitz.Document,'__exit__',restore),patch.object(se,'read_page') as ocr:
                out=self.run_check(q)
                reason='issuer' if step.endswith('file') else 'clause inventory'
                self.assertEqual(out,dict(reviewRequired=True,blockers=[reason+' changed during review'],rows=[]))
                self.assertEqual(visits[-1],step.split()[0])
                self.assertEqual(visits.count(step.split()[0]),1)
                ocr.assert_not_called()

    def test_all_scopes_private_and_digest_bound(self):
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertTrue(result['reviewRequired'])
        self.assertNotIn('Private',json.dumps(result))
        self.request['clauses'][0]['basis']='New evidence'
        self.assertNotEqual(result['digest'],self.run_check()['digest'])

    def test_no_substitution_or_unsupported_dispositions(self):
        for override in [dict(page=2),dict(page=True),dict(subject='Private partner'),dict(path='direct'),
                         dict(revision='0'*64),dict(line='line2'),dict(reviewed=False),dict(id='2'),
                         dict(sha256='0'*64),dict(source='attachment'),dict(excerpt='Not found on this page'),
                         dict(status='not applicable'),dict(basis=''),dict(status='pending')]:
            q=deepcopy(self.request)
            q['clauses'][0].update(override)
            self.assertIn('bidder',self.run_check(q)['missing'],override)
        self.request['clauses'][6]['status']='supported'
        self.assertIn('human approval required',self.run_check()['blockers'])
        self.request['clauses'].pop()
        self.assertIn('route',self.run_check()['missing'])

    def test_corrupt_stale_unreviewed_and_incomplete(self):
        for override in [dict(pages=1),dict(visual=False),dict(fullText=False),dict(sha256='f'*64)]:
            q=deepcopy(self.request)
            q['reviewedSources']['notice'].update(override)
            self.assertIn('verify PDF evidence' if 'pages' in override else 'verify controlling document',self.run_check(q)['blockers'])
        self.assertFalse(self.run_check(dict(self.request,revision='0'*64))['rows'])
        self.pdf.write_bytes(b'changed')
        self.assertIn('damaged cache',self.run_check()['blockers'])
        (self.folder/'attempt.json').write_text('{}')
        self.assertIn('incomplete retrieval',self.run_check()['blockers'])

    def install_office(self,data,ext,*,source='form',index=0,**review):
        h=sha256(data).hexdigest()
        name=h+'.'+ext
        (self.folder/name).write_bytes(data)
        for f in ['attempt','manifest']:
            path=self.folder/(f+'.json')
            m=json.loads(path.read_bytes())
            m['documents'].append(dict(sha256=h,size=len(data),file=name))
            path.write_text(json.dumps(m))
        path=self.folder/'issuer.json'
        issuer=json.loads(path.read_bytes())
        issuer['references'].append(dict(id=source,kind='form',sha256=h,locator='local',controlling=True))
        path.write_text(json.dumps(issuer))
        self.assertIn('stale clause inventory',self.run_check()['blockers'])
        q=self.request
        q['revision']=revisions.matrix(self.folder,issuer)['revision']
        q['response']['revision']=q['revision']
        for c in q['clauses']:
            c['revision']=q['revision']
            if 'response' in c:c['response']['revision']=q['revision']
        q['reviewedSources'][source]=dict(sha256=h,visual=True,fullText=True,**review)
        row=q['clauses'][index]
        row.pop('page')
        row.update(source=source,sha256=h)
        return row

    def test_shared_office_inventory_cannot_change_during_final_replay(self):
        from io import BytesIO
        from unittest.mock import patch
        from openpyxl import Workbook
        book=Workbook()
        for i,row in enumerate(self.request['clauses'][:2],1):
            book.active['A'+str(i)]=row['excerpt']
        data=BytesIO()
        book.save(data)
        first=self.install_office(data.getvalue(),'xlsx',sheets=book.sheetnames)
        first.update(sheet='Sheet',cell='A1')
        second=self.request['clauses'][1]
        second.pop('page')
        second.update(sheet='Sheet',cell='A2',source='form',sha256=first['sha256'])
        initial=self.run_check()
        self.assertEqual(initial['blockers'],[])
        original=revisions.matrix
        issuer=self.folder/'issuer.json'
        appendix=self.folder/(first['sha256']+'.xlsx')
        for target in (issuer,appendix,self.pdf,self.folder/'manifest.json',self.folder/'attempt.json'):
            saved=target.read_bytes()
            for mode in ('remove','replace','restore'):
                calls=[]
                def during_replay(*args):
                    matrix=original(*args)
                    calls.append(True)
                    if len(calls)==2:
                        if mode=='remove':
                            target.unlink()
                        elif mode=='replace':
                            target.write_bytes(b'changed')
                        else:
                            target.unlink()
                            target.write_bytes(saved)
                    return matrix
                try:
                    with patch.object(revisions,'matrix',side_effect=during_replay):
                        out=self.run_check()
                    self.assertEqual(out,dict(reviewRequired=True,blockers=['issuer changed during review'],rows=[]),mode)
                finally:
                    target.write_bytes(saved)
                self.assertEqual(self.run_check(),initial)
        bad=deepcopy(self.request)
        del bad['reviewedSources']['form']
        result=self.run_check(bad)
        self.assertIn('verify clause inventory',result['blockers'])
        self.assertTrue({'bidder','partner'}<=set(result['missing']))
        self.assertNotIn('Private',json.dumps(result))

    def test_initial_matrix_and_accepted_read_failures_stop_before_citations(self):
        from unittest.mock import patch
        saved=self.pdf.read_bytes()
        reader=revisions.read_regular
        for mode in ('matrix','removed','withdrawn','read','wrong bytes'):
            request=deepcopy(self.request)
            def fail(*args):
                if mode=='removed':
                    self.pdf.unlink()
                if mode=='withdrawn':
                    request['clauses'][0]['reviewed']=False
                raise RuntimeError('private evidence path')
            def read(path):
                if path==self.pdf:
                    if mode=='wrong bytes':
                        return b'different'
                    return fail()
                return reader(path)
            matrix=fail if mode in ('matrix','removed','withdrawn') else revisions.matrix
            try:
                with self.subTest(mode=mode),patch.object(revisions,'matrix',side_effect=matrix), \
                        patch.object(revisions,'read_regular',side_effect=read),patch.object(fitz,'open') as pdf:
                    out=self.run_check(request)
                    reason={'matrix':'verify issuer inventory','withdrawn':'clause inventory changed during review'}.get(
                        mode,'issuer changed during review')
                    self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason]))
                    pdf.assert_not_called()
            finally:
                if not self.pdf.exists():
                    self.pdf.write_bytes(saved)
        self.assertEqual(self.run_check()['blockers'],[])

    def test_confirmation_types_and_invalid_inventory(self):
        for i in (-1,-2):
            q=deepcopy(self.request)
            q['clauses'][i]['response']['verified']=1
            self.assertIn(q['clauses'][i]['scope'],self.run_check(q)['missing'])
        for edit in (lambda q:q['clauses'].append(None),
                     lambda q:q['clauses'][0].update(id=[]),
                     lambda q:q['clauses'][0].update(source={}),
                     lambda q:q['clauses'][0].update(page=[]),
                     lambda q:q.update(entities=None),
                     lambda q:q['reviewedSources'].update(notice=True)):
            q=deepcopy(self.request)
            edit(q)
            result=self.run_check(q)
            self.assertTrue(result['blockers'])
            self.assertNotIn('Private',json.dumps(result))

    def test_workbook_literal_versus_hidden_formula_and_changed_cells(self):
        from io import BytesIO
        from openpyxl import Workbook
        w=Workbook()
        s=w.active
        excerpt=self.request['clauses'][0]['excerpt']
        for c in ('A1','B1','A2','A3','E1'):s[c]=excerpt
        s['A4']='="'+excerpt+'"'
        s.row_dimensions[2].hidden=True
        s.column_dimensions['B'].hidden=True
        s.merge_cells('A3:B3')
        s['E1'].hyperlink='https://example.org/'
        w.create_sheet('Private')['A1']=excerpt
        w['Private'].sheet_state='hidden'
        data=BytesIO()
        w.save(data)
        row=self.install_office(data.getvalue(),'xlsx',sheets=w.sheetnames)
        row.update(sheet='Sheet',cell='A1')
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertNotIn('Private',json.dumps(result))
        for change in [dict(cell=c) for c in ('B1','A2','A3','A4','A5','E1','A1:B1','a1')]+[
                dict(sheet='Private'),dict(page=1),dict(sheet='other')]:
            q=deepcopy(self.request)
            q['clauses'][0].update(change)
            self.assertIn('bidder',self.run_check(q)['missing'])
        self.request['reviewedSources']['form']['sheets'].pop()
        self.assertIn('verify Office evidence',self.run_check()['blockers'])

    def test_table_cell_split_runs_and_coordinates(self):
        from io import BytesIO
        from zipfile import ZipFile
        data=BytesIO()
        with ZipFile(data,'w') as z:
            z.writestr('[Content_Types].xml','<Types/>')
            z.writestr('word/document.xml','''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
              <w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Synthetic clause</w:t></w:r>
              <w:r><w:t> for bidder</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
              <w:tbl><w:tr><w:tc><w:p><w:r><w:rPr><w:vanish/></w:rPr>
              <w:t>Synthetic clause for bidder</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>''')
        row=self.install_office(data.getvalue(),'docx',tables=2)
        row.update(table=1,row=1,column=1)
        self.assertFalse(self.run_check()['blockers'])
        for change in [dict(table=2),dict(row=True),dict(column=0),dict(cell='A1'),dict(table=3)]:
            q=deepcopy(self.request)
            q['clauses'][0].update(change)
            self.assertIn('bidder',self.run_check(q)['missing'])

    def test_vertical_merge_requires_empty_continuations_and_reviewed_anchor(self):
        from io import BytesIO
        from zipfile import ZipFile
        from office_evidence import citations
        def package(xml):
            data=BytesIO()
            with ZipFile(data,'w') as z:
                z.writestr('[Content_Types].xml','<Types/>')
                z.writestr('word/document.xml',xml)
            return data.getvalue()
        text='Synthetic clause for bidder'
        anchor='<w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr>'
        rest='<w:tcPr><w:gridSpan w:val="2"/><w:vMerge/></w:tcPr><w:p/>'
        xml=f'''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body><w:tbl><w:tblGrid><w:gridCol/><w:gridCol/><w:gridCol/></w:tblGrid>
          <w:tr><w:tc>{anchor}<w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc><w:tc/></w:tr>
          <w:tr><w:tc>{rest}</w:tc><w:tc/></w:tr>
          <w:tr><w:tc>{rest}</w:tc><w:tc><w:p><w:r><w:t>Adjacent review field</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl></w:body></w:document>'''
        row=self.install_office(package(xml),'docx',tables=1)
        row.update(table=1,row=1,column=1,columnSpan=2,rowSpan=3,gridColumns=3,gridConfirmed=True)
        self.assertFalse(self.run_check()['blockers'])
        for change in [dict(row=2),dict(column=2),dict(rowSpan=2),dict(gridConfirmed=False),
                       dict(rowSpan=True),dict(columnSpan=1),dict(gridColumns=4)]:
            q=deepcopy(self.request)
            q['clauses'][0].update(change)
            self.assertIn('bidder',self.run_check(q)['missing'])
        def cite(value,**changes):
            return citations(package(value),'.docx',dict(tables=1),[dict(row,**changes)])
        self.assertEqual(cite(xml,row=3,column=3,rowSpan=1,columnSpan=1)[row['id']],'Adjacent review field')
        self.assertFalse(cite(xml,row=2,rowSpan=2))
        self.assertTrue(cite(xml.replace('<w:vMerge/>','<w:vMerge w:val="continue"/>')))
        for old,new in [(anchor,rest),('restart','bad'),('<w:p/>','<w:p><w:r><w:t>Not empty</w:t></w:r></w:p>'),
                        ('<w:vMerge/>',''),('<w:vMerge/>','<w:vMerge/><w:vMerge/>'),
                        ('<w:vMerge/>','<w:vMerge w:val="restart"/>'),
                        (rest,rest.replace('val="2"','val="1"')+'</w:tc><w:tc>'),
                        ('<w:tbl>','<w:tbl><w:vMerge/>')]:
            self.assertFalse(cite(xml.replace(old,new,1)))
        row.pop('rowSpan')
        self.assertIn('bidder',self.run_check()['missing'])

    def test_horizontal_grid_requires_reviewed_visual_coordinates_and_exact_revision(self):
        from io import BytesIO
        from zipfile import ZipFile
        from office_evidence import citations
        def package(xml):
            data=BytesIO()
            with ZipFile(data,'w') as z:
                z.writestr('[Content_Types].xml','<Types/>')
                z.writestr('word/document.xml',xml)
            return data.getvalue()
        text='Synthetic clause for bidder'
        xml=f'''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body><w:tbl><w:tblGrid><w:gridCol/><w:gridCol/><w:gridCol/></w:tblGrid>
          <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>
          <w:p><w:r><w:t>Header for two columns</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc/><w:tc/><w:tc/></w:tr></w:tbl></w:body></w:document>'''
        data=package(xml)
        row=self.install_office(data,'docx',tables=1)
        row.update(table=1,row=1,column=3,gridColumns=3,columnSpan=1,gridConfirmed=True)
        result=self.run_check()
        self.assertFalse(result['blockers'])
        self.assertNotIn(text,json.dumps(result))
        for change in [dict(column=2),dict(column=1),dict(gridColumns=2),dict(gridConfirmed=1),
                       dict(columnSpan=True),dict(columnSpan=2),dict(gridConfirmed=False),dict(row=2)]:
            q=deepcopy(self.request)
            q['clauses'][0].update(change)
            self.assertIn('bidder',self.run_check(q)['missing'])
        q=deepcopy(self.request)
        q['clauses'][0].update(column=1,columnSpan=2,excerpt='Header for two columns')
        self.assertFalse(self.run_check(q)['blockers'])
        del q['clauses'][0]['columnSpan']
        self.assertIn('bidder',self.run_check(q)['missing'])
        for old,new in [('<w:tc/>',''),('w:val="2"','w:val="0"'),('w:val="2"','w:val="02"'),
                        ('<w:tcPr>','<w:tcPr><w:vMerge/>'),('<w:tbl>','<w:tbl><w:bidiVisual/>'),
                        ('<w:gridCol/>',''),('<w:tcPr>','<w:tcPr><w:gridSpan w:val="1"/>')]:
            self.assertFalse(citations(package(xml.replace(old,new,1)),'.docx',dict(tables=1),[row]))
        # An issuer replacement may preserve the words but move the column.
        changed=package(xml.replace('w:val="2"','w:val="1"').replace('<w:gridCol/>','',1)
                        .replace('<w:tc/>','',1))
        h=sha256(changed).hexdigest()
        (self.folder/(h+'.docx')).write_bytes(changed)
        for name in ('attempt.json','manifest.json'):
            path=self.folder/name
            m=json.loads(path.read_bytes())
            m.update(status='changed',removed=[row['sha256']])
            m['documents'][-1]=dict(file=h+'.docx',sha256=h,size=len(changed))
            path.write_text(json.dumps(m))
        path=self.folder/'issuer.json'
        issuer=json.loads(path.read_bytes())
        issuer['references'][-1].update(sha256=h,kind='amendment')
        path.write_text(json.dumps(issuer))
        self.assertIn('verify removed files',self.run_check()['blockers'])
        issuer['reviewedRemoved']=[row['sha256']]
        path.write_text(json.dumps(issuer))
        self.assertIn('stale clause inventory',self.run_check()['blockers'])
        revision=revisions.matrix(self.folder,issuer)['revision']
        self.request['revision']=self.request['response']['revision']=revision
        for c in self.request['clauses']:
            c['revision']=revision
            if 'response' in c:c['response']['revision']=revision
        self.assertIn('verify controlling document',self.run_check()['blockers'])
        self.request['reviewedSources']['form']['sha256']=row['sha256']=h
        self.assertIn('bidder',self.run_check()['missing'])
        row.update(column=2,gridColumns=2)
        renewed=self.run_check()
        self.assertFalse(renewed['blockers'])
        self.assertTrue(renewed['reviewRequired'])
        self.assertNotEqual(renewed['digest'],result['digest'])

    def test_response_instant_and_channel_require_matching_reviewed_terms(self):
        req=self.request
        result=self.run_check()
        self.assertEqual(result['responseUTC'],'2027-03-15T15:00:00Z')
        for edit in [dict(zone='EST'),dict(zone='America/Chicago'),dict(zone='America/Unknown'),
                     dict(zone='../bad'),dict(timezoneEvidence=''),dict(method='unknown'),
                     dict(destinationEvidence=''),dict(kind='opening'),dict(verified=False),
                     dict(local='2027-03-14T02:30:00',utc='2027-03-14T07:30:00Z'),
                     dict(local='2027-11-07T01:30:00',utc='2027-11-07T05:30:00Z'),
                     dict(local='2027-03-15'),dict(utc='2027-03-15T16:00:00Z')]:
            q=deepcopy(req)
            q['response'].update(edit)
            for c in q['clauses']:
                if 'response' in c:c['response'].update(edit)
            self.assertIn('verify response route and deadline',self.run_check(q)['blockers'])
        due=datetime(2027,3,15,15,tzinfo=timezone.utc)
        self.assertIn('deadline',clauses.check(self.folder,req,due)['missing'])
        req['clauses'][-1]['response']['method']='email'
        self.assertIn('route',self.run_check()['missing'])
        req['response']['method']=req['clauses'][-2]['response']['method']='email'
        self.assertFalse(self.run_check()['blockers'])
        self.assertNotEqual(self.run_check()['digest'],result['digest'])

    def test_printed_counter_requires_original_and_independent_review(self):
        import scan_evidence as se
        from unittest.mock import patch
        excerpt='Synthetic clause for bidder'
        with fitz.open() as doc:
            p=doc.new_page(width=480,height=220)
            p.insert_text((32,80),excerpt,fontsize=18)
            png=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            p=doc.new_page(width=480,height=300)
            p.insert_image(fitz.Rect(0,40,480,260),stream=png)
            p.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            result=se.read_page(doc[0])
        candidate=se.locate(result,excerpt)
        self.assertEqual(candidate['pagination']['rect'],[180,268,300,290])
        self.assertFalse(candidate['printedCounterConfirmed'])
        row=self.install_office(data,'pdf',pages=1)
        candidate.update(visualConfirmed=True,transcriptionConfirmed=True,adjacentTextConfirmed=True)
        row.update(page=1,scan=candidate)
        with patch('scan_evidence.read_page',return_value=result):
            for change in [{},dict(printedCounterConfirmed=1),dict(printedCounterConfirmed=True,
                           pagination=dict(candidate['pagination'],page=2))]:
                row['scan']=dict(candidate,**change)
                self.assertIn('bidder',self.run_check()['missing'])
        row['scan']=dict(candidate,printedCounterConfirmed=True)
        self.assertFalse(self.run_check()['blockers'])

        # The model stream must not restore a review lost while reading
        # the issuer's counter appearance, even if the bytes would match.
        raw=fitz.Document.xref_stream_raw
        q=deepcopy(self.request)
        calls=[]
        def stream(document,*args):
            value=raw(document,*args)
            calls.append(True)
            q['inventoryChecked']=len(calls)>1
            return value
        with patch.object(fitz.Document,'xref_stream_raw',stream),patch.object(se,'read_page') as ocr:
            out=self.run_check(q)
            self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=['clause inventory changed during review']))
            self.assertEqual(len(calls),1)
            ocr.assert_not_called()
        self.assertFalse(self.run_check()['blockers'])

    def test_annotated_full_width_scan_checks_source_edges_before_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        scale=fitz.Matrix(3,3)
        excerpt='All bidders must submit samples.'
        for header in (True,False):
            def build(edge=None,zoom=3):
                with fitz.open() as doc,fitz.open() as src:
                    page=doc.new_page(width=480,height=320)
                    top=40 if header else 0
                    image=src.new_page(width=480,height=280)
                    image.insert_text((60,140),excerpt,fontsize=16)
                    if edge:
                        x=444 if edge=='right' else 8
                        y=265 if edge=='bottom' else 22
                        image.insert_text((x,y),'Tax',fontsize=13)
                    page.insert_image(fitz.Rect(0,top,480,top+280),
                                      stream=image.get_pixmap(matrix=fitz.Matrix(zoom,zoom)).tobytes('png'))
                    if edge:
                        ref,=page.get_contents()
                        rect={'top':f'0 0 480 {320-top-40}','bottom':f'0 {80-top} 480 280',
                              'left':'45 0 435 320','right':'0 0 435 320'}[edge]
                        doc.update_stream(ref,b'q '+rect.encode()+b' re W n '+doc.xref_stream(ref)+b' Q')
                    y=8 if header else 288
                    page.add_freetext_annot(fitz.Rect(180,y,300,y+22),'Page 1 of 1',fontsize=11)
                    return doc.tobytes()
            with fitz.open(stream=build(),filetype='pdf') as doc:
                expected=doc[0].get_pixmap(matrix=scale).samples
                result=se.read_page(doc[0])
                se.numbered_body(result,se.scan_size(doc[0]),1)
                locator=se.locate(result,excerpt)
                for key in ('printedCounterConfirmed','visualConfirmed','transcriptionConfirmed','adjacentTextConfirmed'):
                    self.assertIs(locator[key],False)
            for edge in ('left','right','top','bottom',None):
                with self.subTest(header=header,edge=edge),fitz.open(stream=build(edge,3 if edge else 2),filetype='pdf') as doc:
                    if edge:
                        self.assertEqual(doc[0].get_pixmap(matrix=scale).samples,expected)
                    with patch('scan_evidence.subprocess.run') as ocr:
                        with self.assertRaisesRegex(ValueError,'review scan panels'):
                            se.read_page(doc[0])
                        ocr.assert_not_called()

    def test_printed_counter_rejects_changed_appearance_actions_hidden_marks_and_overlaps(self):
        import scan_evidence as se
        from unittest.mock import patch
        with fitz.open() as doc:
            p=doc.new_page(width=480,height=220)
            p.insert_text((32,80),'Review original',fontsize=18)
            png=p.get_pixmap().tobytes('png')
        for change in ['hidden','active','different','overlap','extra','font','action','appearance','text','redact','field','automatic']:
            with self.subTest(change=change),fitz.open() as doc:
                p=doc.new_page(width=480,height=300)
                p.insert_image(fitz.Rect(0,40,480,260),stream=png)
                a=p.add_freetext_annot(fitz.Rect(180,258 if change=='overlap' else 268,300,290),
                    'Page 1 of 2' if change=='different' else 'Page 1 of 1',fontsize=11)
                ap=int(doc.xref_get_key(a.xref,'AP/N')[1].split()[0])
                if change=='hidden':
                    a.set_flags(6)
                if change=='automatic':
                    doc.xref_set_key(doc.pdf_catalog(),'OpenAction','<< /S /Named /N /NextPage >>')
                if change=='active':
                    doc.xref_set_key(a.xref,'AA','<</E << /S /Named /N /NextPage >> >>')
                if change=='action':
                    doc.xref_set_key(p.xref,'AA','<</O << /S /Named /N /NextPage >> >>')
                if change=='extra':
                    p.add_text_annot((20,20),'Check')
                if change=='appearance':
                    doc.update_stream(ap,doc.xref_stream(ap).replace(b'1 of 1',b'1 of 2'),compress=False)
                if change=='font':
                    face=int(doc.xref_get_key(ap,'Resources/Font/Helv')[1].split()[0])
                    doc.xref_set_key(face,'BaseFont','/Courier')
                if change=='text':
                    p.insert_text((20,20),'Also check')
                if change=='redact':
                    p.add_redact_annot(fitz.Rect(20,10,90,30))
                if change=='field':
                    widget=fitz.Widget()
                    widget.field_type=fitz.PDF_WIDGET_TYPE_TEXT
                    widget.field_name='test'
                    widget.rect=fitz.Rect(20,10,90,30)
                    p.add_widget(widget)
                data=doc.tobytes()
                with fitz.open(stream=data,filetype='pdf') as original,patch('scan_evidence.subprocess.run') as ocr:
                    with self.assertRaises(ValueError):
                        se.read_page(original[0])
                    ocr.assert_not_called()

    def test_stacked_scans_require_all_panels_and_separate_text_review(self):
        import scan_evidence as se
        from unittest.mock import patch
        excerpt='Synthetic clause for bidder'
        def panel(text):
            with fitz.open() as doc:
                page=doc.new_page(width=480,height=120)
                page.insert_text((32,72),text,fontsize=18)
                return page.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        top=panel('Review all printed terms')
        bottom=panel(excerpt)
        with fitz.open() as doc:
            page=doc.new_page(width=480,height=340)
            page.insert_image(fitz.Rect(0,210,480,330),stream=bottom)
            page.insert_image(fitz.Rect(0,60,480,180),stream=top)
            plain=se.read_page(page)
            first=se.locate(plain,excerpt)
            self.assertNotIn('adjacentTextConfirmed',first)
            self.assertFalse(first['allPanelsConfirmed'])
            self.assertEqual(first['panel'],2)
            page.insert_text((32,32),'Review entire document',fontsize=15)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            result=se.read_page(doc[0])
        row=self.install_office(data,'pdf',pages=1)
        candidate=se.locate(result,excerpt)
        self.assertEqual(candidate['panelBoxes'],[[0,180,1440,540],[0,630,1440,990]])
        self.assertEqual(candidate['imageBox'],candidate['panelBoxes'][1])
        self.assertFalse(candidate['adjacentTextConfirmed'])
        candidate.update(visualConfirmed=True,transcriptionConfirmed=True,
                         adjacentTextConfirmed=True,allPanelsConfirmed=True)
        row.update(page=1,scan=candidate)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertNotIn(excerpt,json.dumps(checked))
        with patch('scan_evidence.read_page',return_value=result):
            for change in [dict(panel=1),dict(panelBoxes=candidate['panelBoxes'][1:]),
                           dict(allPanelsConfirmed=1),dict(adjacentTextConfirmed=False),
                           dict(allPanelsConfirmed=False),dict(imageBox=candidate['panelBoxes'][0]),
                           dict(renderHash=first['renderHash'])]:
                row['scan']=dict(candidate,**change)
                self.assertIn('bidder',self.run_check()['missing'])
        digest,lines,regions=result
        with self.assertRaises(ValueError):
            se.locate((digest,lines+lines,regions),excerpt)
        with self.assertRaises(ValueError):
            se.locate((digest,[[(excerpt,99,32,520,1080,660)]],regions),excerpt)

    def test_plain_raster_requires_complete_unscaled_source_before_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        scale=fitz.Matrix(3,3)
        excerpt='All bidders must submit samples.'
        for inset in (0,12):
            def build(edge=None,zoom=3):
                with fitz.open() as doc,fitz.open() as src:
                    page=doc.new_page(width=480,height=320)
                    box=fitz.Rect(inset,inset,480-inset,320-inset)
                    image=src.new_page(width=box.width,height=box.height)
                    image.insert_text((60,150),excerpt,fontsize=16)
                    if edge:
                        x=box.width-34 if edge=='right' else 8
                        y=box.height-10 if edge=='bottom' else 24
                        image.insert_text((x,y),'Tax',fontsize=13)
                    page.insert_image(box,stream=image.get_pixmap(matrix=fitz.Matrix(zoom,zoom)).tobytes('png'))
                    if edge:
                        ref,=page.get_contents()
                        clip={'top':b'0 0 480 270','bottom':b'0 50 480 270',
                              'left':b'50 0 430 320','right':b'0 0 430 320'}[edge]
                        doc.update_stream(ref,b'q '+clip+b' re W n '+doc.xref_stream(ref)+b' Q')
                    return doc.tobytes()
            with fitz.open(stream=build(),filetype='pdf') as doc:
                expected=doc[0].get_pixmap(matrix=scale).samples
                locator=se.locate(se.read_page(doc[0]),excerpt)
                self.assertFalse(locator['visualConfirmed'])
                self.assertFalse(locator['transcriptionConfirmed'])
            for edge in ('top','bottom','left','right',None):
                with self.subTest(inset=inset,edge=edge),fitz.open(stream=build(edge,3 if edge else 2),filetype='pdf') as doc:
                    if edge:
                        self.assertEqual(expected,doc[0].get_pixmap(matrix=scale).samples)
                    with patch('scan_evidence.subprocess.run') as ocr:
                        with self.assertRaisesRegex(ValueError,'review scan panels'):
                            se.read_page(doc[0])
                        ocr.assert_not_called()

    def test_small_mixed_scan_requires_intact_source_before_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        scale=fitz.Matrix(3,3)
        for x in (0,12):
            for header in (True,False):
                def build(edge):
                    with fitz.open() as doc, fitz.open() as src:
                        p=doc.new_page(width=480,height=320)
                        raster=src.new_page(width=480-2*x,height=200)
                        raster.insert_text((32,102),'All bidders must submit samples.',fontsize=16)
                        if edge:
                            raster.insert_text((32,25 if edge=='top' else 184),'Unless waived in writing.',fontsize=14)
                        png=raster.get_pixmap(matrix=scale).tobytes('png')
                        p.insert_image(fitz.Rect(x,60,480-x,260),stream=png)
                        if edge:
                            ref,=p.get_contents()
                            clip=b'0 60 480 160' if edge=='top' else b'0 100 480 160'
                            doc.update_stream(ref,b'q '+clip+b' re W n '+doc.xref_stream(ref)+b' Q')
                        p.insert_text((32,30 if header else 296),'Terms and Conditions',fontsize=14)
                        return doc.tobytes()
                with fitz.open(stream=build(None),filetype='pdf') as doc:
                    expected=doc[0].get_pixmap(matrix=scale).samples
                    result=se.read_page(doc[0])
                    self.assertEqual(result[2],[3*x,180,1440-3*x,780])
                    self.assertFalse(se.locate(result,'All bidders must submit samples.')['adjacentTextConfirmed'])
                for edge in ('top','bottom'):
                    with self.subTest(x=x,header=header,edge=edge),fitz.open(stream=build(edge),filetype='pdf') as doc:
                        self.assertEqual(doc[0].get_pixmap(matrix=scale).samples,expected)
                        with patch('scan_evidence.subprocess.run') as ocr:
                            with self.assertRaisesRegex(ValueError,'review scan panels'):
                                se.read_page(doc[0])
                            ocr.assert_not_called()

    def test_stacked_scans_reject_clipped_qualifiers_in_either_panel_before_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        scale=fitz.Matrix(3,3)
        def render(panel,mode):
            with fitz.open() as doc:
                p=doc.new_page(width=500,height=380)
                # Draw in reverse order. Both panels are inset.
                for i in (1,0):
                    top=60+150*i
                    with fitz.open() as src:
                        raster=src.new_page(width=480,height=120)
                        raster.insert_text((24,65),'Printed paragraph number '+str(i+1),fontsize=16)
                        if i==panel and mode in ('clip','cover'):
                            raster.insert_text((24,24 if i else 110),'Except on written approval.',fontsize=14)
                        png=raster.get_pixmap(matrix=fitz.Matrix(2,2) if i==panel and mode=='scale' else scale).tobytes('png')
                    p.insert_image(fitz.Rect(10,top,490,top+120),stream=png)
                    if i==panel and mode=='clip':
                        ref=p.get_contents()[-1]
                        clip=b'10 50 480 88' if i else b'10 232 480 88'
                        doc.update_stream(ref,b'q '+clip+b' re W n '+doc.xref_stream(ref)+b' Q')
                    if i==panel and mode=='cover':
                        edge=top if i else top+88
                        p.draw_rect(fitz.Rect(10,edge,490,edge+32),color=None,fill=(1,1,1))
                p.insert_text((24,30),'Printed header',fontsize=14)
                p.insert_text((24,360),'Printed footer',fontsize=14)
                return doc.tobytes()
        with fitz.open(stream=render(0,'clean'),filetype='pdf') as doc:
            expected=doc[0].get_pixmap(matrix=scale).samples
            self.assertEqual(len(se.read_page(doc[0])[2]['panels']),2)
        for i in (0,1):
            for mode in ('clip','cover','scale'):
                with self.subTest(panel=i,mode=mode),fitz.open(stream=render(i,mode),filetype='pdf') as doc:
                    if mode!='scale':
                        self.assertEqual(doc[0].get_pixmap(matrix=scale).samples,expected)
                    with patch('scan_evidence.subprocess.run') as ocr:
                        with self.assertRaisesRegex(ValueError,'review scan panels'):
                            se.read_page(doc[0])
                        ocr.assert_not_called()

    def test_scan_geometry_rejects_annotation_links_overlays_and_ambiguous_panels_before_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        with fitz.open() as doc:
            p=doc.new_page(width=100,height=100)
            png=p.get_pixmap().tobytes('png')
        with patch('scan_evidence.subprocess.run') as ocr:
            for action in [lambda p:p.set_rotation(180),
                           lambda p:p.insert_image(fitz.Rect(0,90,100,190),stream=png),
                           lambda p:p.insert_image(fitz.Rect(0,101,100,201),stream=png),
                           lambda p:p.insert_text((10,80),'Conflicting'),
                           lambda p:p.draw_rect(fitz.Rect(2,2,40,40)),
                           lambda p:p.add_text_annot((20,20),'Review exception'),
                           lambda p:p.insert_link(dict(kind=fitz.LINK_URI,uri='https://example.org/',
                                                       **{'from':fitz.Rect(2,2,40,40)}))]:
                with fitz.open() as doc:
                    page=doc.new_page(width=100,height=220)
                    page.insert_image(fitz.Rect(0,0,100,100),stream=png)
                    action(page)
                    data=doc.tobytes()
                with fitz.open(stream=data,filetype='pdf') as doc:
                    with self.assertRaises(ValueError):
                        se.read_page(doc[0])
            ocr.assert_not_called()

    def test_scan_separate_printed_header_requires_review_and_exact_bounds(self):
        import scan_evidence
        excerpt='Synthetic clause for bidder'
        header='Review all printed terms'
        with fitz.open() as canvas:
            p=canvas.new_page(width=480,height=220)
            p.insert_text((32,80),excerpt,fontsize=18)
            png=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as scan:
            p=scan.new_page(width=480,height=300)
            p.insert_text((32,40),header,fontsize=18)
            p.insert_image(fitz.Rect(0,80,480,300),stream=png)
            data=scan.tobytes()
            result=scan_evidence.read_page(p)
            with self.assertRaises(ValueError):
                scan_evidence.locate(result,header)
            p.set_rotation(90)
            with self.assertRaises(ValueError):
                scan_evidence.image_regions(p)
            p.set_rotation(0)
            p.insert_text((32,140),'Conflict',fontsize=12)
            with self.assertRaises(ValueError):
                scan_evidence.read_page(p)
        row=self.install_office(data,'pdf',pages=1)
        candidate=scan_evidence.locate(result,excerpt)
        self.assertEqual(candidate['imageBox'],[0,240,1440,900])
        candidate.update(visualConfirmed=True,transcriptionConfirmed=True)
        row.update(page=1,scan=candidate)
        self.assertIn('bidder',self.run_check()['missing'])
        candidate['adjacentTextConfirmed']=True
        self.assertFalse(self.run_check()['blockers'])
        candidate['imageBox'][0]=1
        self.assertIn('bidder',self.run_check()['missing'])
        row.pop('scan')
        row['excerpt']=header
        self.assertFalse(self.run_check()['blockers'])

    def test_scan_requires_unique_render_and_independent_confirmation(self):
        import scan_evidence
        from unittest.mock import patch
        excerpt='Synthetic clause for bidder'
        with fitz.open() as canvas:
            p=canvas.new_page(width=480,height=220)
            p.insert_text((32,80),excerpt,fontsize=18)
            png=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as scan:
            p=scan.new_page(width=480,height=220)
            p.insert_image(p.rect,stream=png)
            data=scan.tobytes()
        row=self.install_office(data,'pdf',pages=1)
        row.update(page=1)
        self.assertIn('bidder',self.run_check()['missing'])
        with fitz.open(stream=data,filetype='pdf') as doc:
            original=scan_evidence.read_page(doc[0])
        candidate=scan_evidence.locate(original,excerpt)
        self.assertFalse(candidate['visualConfirmed'])
        with patch('scan_evidence.read_page',return_value=original):
            row['scan']=candidate
            self.assertIn('bidder',self.run_check()['missing'])
            candidate.update(visualConfirmed=True,transcriptionConfirmed=True)
            self.assertFalse(self.run_check()['blockers'])
            for change in [dict(renderHash='0'*64),dict(visualConfirmed=1),dict(transcriptionConfirmed=False),
                           dict(pixelBox=[0,0,0,0]),dict(excerptHash='0'*64)]:
                row['scan']=dict(candidate,**change)
                self.assertIn('bidder',self.run_check()['missing'])
        row['scan']=candidate
        self.assertFalse(self.run_check()['blockers'])
        digest,lines=original
        self.assertFalse(scan_evidence.confirmed((digest,lines+lines),excerpt,candidate))
        self.assertFalse(scan_evidence.confirmed(original,'Synthetic clause',candidate))
        lines[0][0]=(lines[0][0][0],84,*lines[0][0][2:])
        self.assertFalse(scan_evidence.confirmed(original,excerpt,candidate))
        self.request['clauses'][1]['scan']=candidate
        self.assertIn('partner',self.run_check()['missing'])

    def test_ogs_response_must_match_stated_local_deadline_not_opening(self):
        facts=self.request['response']
        now=datetime(2026,12,20,tzinfo=timezone.utc)
        data=dict(opening='2027-03-16',submissionLocal='2027-03-15 11:00 AM',zone=None)
        manifest=dict(suggestedInventory=dict(issuerDates=data))
        self.assertEqual(clauses.response_cutoff(self.request,{},manifest,now),facts['utc'])
        data['submissionLocal']='2027-03-15 11:30 AM'
        with self.assertRaises(ValueError):
            clauses.response_cutoff(self.request,{},manifest,now)

    def test_wrapped_scan_replays_private_qualification_with_adjacent_review(self):
        import scan_evidence as se
        from unittest.mock import patch
        excerpt='Synthetic clause for bidder\nunless waived in writing'
        with fitz.open() as doc:
            p=doc.new_page(width=480,height=200)
            p.insert_text((32,75),excerpt,fontsize=18)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            p=doc.new_page(width=480,height=260)
            p.insert_text((32,30),'Review all conditions')
            p.insert_image(fitz.Rect(0,50,480,250),stream=image)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            result=se.read_page(doc[0])
        row=self.install_office(data,'pdf',pages=1)
        candidate=se.locate(result,excerpt)
        self.assertEqual(len(candidate['lineBoxes']),2)
        self.assertFalse(candidate['wrappedTextConfirmed'])
        self.assertFalse(candidate['qualifiersConfirmed'])
        self.assertNotIn('unless',json.dumps(candidate))
        row.update(page=1,excerpt=excerpt,scan=candidate)
        candidate.update(visualConfirmed=True,transcriptionConfirmed=True,wrappedTextConfirmed=True,
                         adjacentTextConfirmed=True,qualifiersConfirmed=True)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        self.assertNotIn('unless',json.dumps(checked))
        with patch('scan_evidence.read_page',return_value=result):
            for change in [dict(wrappedTextConfirmed=1),dict(qualifiersConfirmed=False),dict(adjacentTextConfirmed=False),
                           dict(lineBoxes=[]),dict(contextHash='a'*64),dict(transcriptionConfirmed=False)]:
                row['scan']=dict(candidate,**change)
                self.assertIn('bidder',self.run_check()['missing'])
        for bad in [*excerpt.splitlines(),excerpt.replace('unless','if'),excerpt.replace(' in ',' ')]:
            with self.assertRaises(ValueError):
                se.locate(result,bad)

    def test_two_prose_columns_require_full_context_and_explicit_order_review(self):
        import scan_evidence as se
        from unittest.mock import patch
        left='Each bidder must submit\na complete product sample\nfor evaluation and testing\nbefore the stated deadline.'
        right='The supplier must deliver\nall goods to the warehouse\non the required date\nunless waived in writing.'
        with fitz.open() as tmp:
            p=tmp.new_page(width=680,height=360)
            p.insert_text((30,70),left,fontsize=17)
            p.insert_text((385,79),right,fontsize=17)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            p=doc.new_page(width=680,height=360)
            p.insert_image(p.rect,stream=image)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            result=se.read_page(doc[0])
        self.assertEqual(se.locate(result,left)['column'],1)
        candidate=se.locate(result,right)
        self.assertEqual(candidate['column'],2)
        self.assertFalse(candidate['independentProseConfirmed'])
        self.assertFalse(candidate['columnOrderConfirmed'])
        self.assertNotIn('supplier',json.dumps(candidate))
        for short in [right.rsplit('\n',1)[0],left+' '+right,right.splitlines()[-1]]:
            with self.assertRaises(ValueError):
                se.locate(result,short)
        row=self.install_office(data,'pdf',pages=1)
        row.update(excerpt=right,page=1,scan=candidate)
        candidate.update(wrappedTextConfirmed=True,qualifiersConfirmed=True,visualConfirmed=True,
                         transcriptionConfirmed=True,independentProseConfirmed=True,columnOrderConfirmed=True)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        with patch('scan_evidence.read_page',return_value=result):
            for change in [dict(column=1),dict(columnOrderConfirmed=1),dict(columnBoxes=[]),
                           dict(qualifiersConfirmed=False),dict(independentProseConfirmed=False)]:
                row['scan']=dict(candidate,**change)
                self.assertIn('bidder',self.run_check()['missing'])
        digest,lines=result
        def shift(group,x=0,y=0):
            return [[(t,s,a+x,b+y,r+x,d+y,key) for t,s,a,b,r,d,key in line] for line in group]
        first,last=lines[:4],lines[4:]
        bad=deepcopy(first)
        bad[0][0]=('Other',*bad[0][0][1:])
        self.assertFalse(se.confirmed((digest,bad+last),right,candidate))
        bad[0][0]=('Other',84,*bad[0][0][2:])
        for layout in [first+shift(last,y=-27),first+shift(last,x=-400),
                       first+shift(last,x=-1400),first+shift(last,y=70),
                       first[1:]+last,bad+last,[z for pair in zip(first,last) for z in pair]]:
            with self.assertRaises(ValueError):
                se.locate((digest,layout),right)
        with self.assertRaises(ValueError):
            se.locate((digest,lines,[0,0,2040,1080]),right)

    def test_four_distinct_column_paragraphs_require_boundary_review(self):
        import scan_evidence as se
        from unittest.mock import patch
        paragraphs=['Each bidder must submit\na complete product sample\nfor evaluation and testing\nbefore the stated deadline.',
        'The sample must include\na printed list of materials\nand handling instructions.',
        'The supplier must deliver\nall goods to the warehouse\non the required date\nunless waived in writing.',
        'All cartons must contain\nthe stated quantity of goods\nfor the receiving office.']
        with fitz.open() as tmp:
            p=tmp.new_page(width=680,height=420)
            for i,para in enumerate(paragraphs):
                p.insert_text((30+355*(i//2),70+9*(i//2)+130*(i%2)),para,fontsize=17)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            p=doc.new_page(width=680,height=420)
            p.insert_image(p.rect,stream=image)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            result=se.read_page(doc[0])
        digest,lines=result
        for i,excerpt in enumerate(paragraphs):
            candidate=se.locate(result,excerpt)
            col,n=divmod(i,2)
            self.assertEqual(candidate['column'],col+1)
            self.assertEqual(candidate['columnParagraph'],n+1)
            self.assertEqual(candidate['paragraphBoxes'][col][n],candidate['pixelBox'])
            self.assertFalse(candidate['paragraphBoundariesConfirmed'])
            self.assertNotIn('cartons',json.dumps(candidate))
        row=self.install_office(data,'pdf',pages=1)
        row.update(excerpt=excerpt,page=1,scan=candidate)
        candidate.update(wrappedTextConfirmed=True,qualifiersConfirmed=True,visualConfirmed=True,
                         transcriptionConfirmed=True,independentProseConfirmed=True,columnOrderConfirmed=True)
        with patch('scan_evidence.read_page',return_value=result):
            self.assertIn('bidder',self.run_check()['missing'])
            candidate['paragraphBoundariesConfirmed']=True
            self.assertFalse(self.run_check()['blockers'])
            for change in [dict(column=1),dict(columnParagraph=1),dict(paragraphBoxes=[]),
                           dict(paragraphBoundariesConfirmed=1),dict(qualifiersConfirmed=False)]:
                row['scan']=dict(candidate,**change)
                self.assertIn('bidder',self.run_check()['missing'])
        row['scan']=candidate
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        for bad in [paragraphs[1].splitlines()[0],paragraphs[1]+' '+paragraphs[2],excerpt.splitlines()[-1]]:
            with self.assertRaises(ValueError):
                se.locate(result,bad)
        def move(group,x=0,y=0):
            return [[(t,s,a+x,b+y,r+x,d+y,key) for t,s,a,b,r,d,key in line] for line in group]
        a,b,c,d=lines[:4],lines[4:7],lines[7:11],lines[11:]
        incomplete=deepcopy(b)
        last=incomplete[-1][-1]
        incomplete[-1][-1]=(last[0][:-1],*last[1:])
        for bad in [a+b+c,a+c+d,a+c+b+d,a+b+move(d,y=-27)+c,a+incomplete+c+d,
                    a+move(b,y=-90)+c+d,a+move(b,x=100)+c+d,a+b+c+move(d,y=-27)]:
            with self.assertRaises(ValueError):
                se.locate((digest,bad),paragraphs[0])
        changed=deepcopy(lines)
        changed[0][0]=('Other',*changed[0][0][1:])
        self.assertFalse(se.confirmed((digest,changed),excerpt,candidate))

    def test_asymmetric_scan_needs_blank_space_and_explicit_short_column_review(self):
        import scan_evidence as se
        paragraphs=['Each bidder must submit\na complete product sample\nfor evaluation and testing\nbefore the stated deadline.',
        'The sample must include\na printed list of materials\nand handling instructions.',
        'The supplier must deliver\nall goods to the warehouse\non the required date\nunless waived in writing.',
        'All cartons must contain\nthe stated quantity of goods\nfor the receiving office.']
        for indices in [(0,1,2),(0,2,3)]:
            with fitz.open() as tmp:
                p=tmp.new_page(width=680,height=420)
                for i in indices:
                    p.insert_text((30+355*(i//2),70+9*(i//2)+130*(i%2)),paragraphs[i],fontsize=17)
                image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
            with fitz.open() as doc:
                p=doc.new_page(width=680,height=420)
                p.insert_image(p.rect,stream=image)
                data=doc.tobytes()
            with fitz.open(stream=data,filetype='pdf') as doc:
                result=se.read_page(doc[0])
                pix=doc[0].get_pixmap(matrix=fitz.Matrix(3,3),colorspace=fitz.csRGB,alpha=False)
            digest,lines,proof=result
            self.assertTrue(proof['inkProof'])
            for i in indices:
                candidate=se.locate(result,paragraphs[i])
                self.assertEqual((candidate['column'],candidate['columnParagraph']),(1+i//2,1+i%2))
                self.assertFalse(candidate['shortColumnConfirmed'])
                self.assertFalse(candidate['singleLanguageConfirmed'])
                self.assertNotIn('warehouse',json.dumps(candidate))
                review={k:True if k.endswith('Confirmed') else v for k,v in candidate.items()}
                self.assertTrue(se.confirmed(result,paragraphs[i],review))
                for key in ('shortColumnConfirmed','columnOrderConfirmed','independentProseConfirmed',
                            'paragraphBoundariesConfirmed','singleLanguageConfirmed','qualifiersConfirmed'):
                    self.assertFalse(se.confirmed(result,paragraphs[i],dict(review,**{key:False})))
                self.assertFalse(se.confirmed((digest,lines),paragraphs[i],review))
                self.assertFalse(se.confirmed(('0'*64,lines,proof),paragraphs[i],review))
            # Dropping an entire block leaves unexplained ink even if OCR
            # numbers the remaining paragraphs consecutively.
            self.assertIsNone(se.ink_proof(pix,lines[:-3],digest))
            x=1300 if indices[-1]==2 else 150
            pix.set_rect(fitz.IRect(x,900,x+80,930),(0,0,0))
            self.assertIsNone(se.ink_proof(pix,lines,digest))
            for altered in [lines[1:]+lines[:1],lines[:-1],lines[::-1]]:
                with self.assertRaises(ValueError):
                    se.locate((digest,altered,proof),paragraphs[0])
            with self.assertRaises(ValueError):
                se.locate(result,paragraphs[indices[0]]+' '+paragraphs[indices[1]])

    def test_mixed_columns_require_complete_pixels_and_matching_printed_margin(self):
        import scan_evidence as se
        paragraphs=['Each bidder must submit\na complete product sample\nfor evaluation and testing\nbefore the stated deadline.',
                    'The sample must include\na printed list of materials\nand handling instructions.',
                    'The supplier must deliver\nall goods to the warehouse\non the required date\nunless waived in writing.']
        with fitz.open() as tmp:
            p=tmp.new_page(width=680,height=420)
            for i,text in enumerate(paragraphs):
                p.insert_text((30+355*(i//2),70+9*(i//2)+130*(i%2)),text,fontsize=17)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        for header in (True,False):
            with fitz.open() as doc:
                p=doc.new_page(width=680,height=480)
                region=fitz.Rect(0,60,680,480) if header else fitz.Rect(0,0,680,420)
                p.insert_image(region,stream=image)
                stream,=p.get_contents()
                p.insert_text((30,36) if header else (250,456),'General Conditions',fontsize=16)
                result=se.read_page(p)
                digest,lines,bounds=result
                for i,text in enumerate(paragraphs):
                    scan=se.locate(result,text)
                    self.assertEqual(scan['marginSide'],'header' if header else 'footer')
                    self.assertEqual((scan['column'],scan['columnParagraph']),(1+i//2,1+i%2))
                    self.assertNotIn('Conditions',json.dumps(scan))
                    review={k:True if k.endswith('Confirmed') else v for k,v in scan.items()}
                    self.assertTrue(se.confirmed(result,text,review))
                    for key in ('marginConfirmed','adjacentTextConfirmed','singleLanguageConfirmed',
                                'columnOrderConfirmed','shortColumnConfirmed','qualifiersConfirmed'):
                        self.assertFalse(se.confirmed(result,text,dict(review,**{key:False})))
                    self.assertFalse(se.confirmed((digest,lines,dict(bounds,marginBox=[])),text,review))
                    self.assertFalse(se.confirmed((digest,lines[1:],bounds),text,review))
                with self.assertRaises(ValueError):
                    se.locate(result,'General Conditions')
                marker=0 if header else -1
                pix=p.get_pixmap(matrix=fitz.Matrix(3,3))
                for changed in (lines[:marker] if marker else lines[1:],deepcopy(lines)):
                    if len(changed)==len(lines):
                        word=changed[marker][0]
                        changed[marker][0]=('Special',*word[1:])
                    with self.assertRaises(ValueError):
                        se.margin_columns(p,pix,3,region,changed,digest)
                # Clip only the lower paragraph. Placement stays unchanged.
                doc.update_stream(stream,b'q 0 265 680 215 re W n '+doc.xref_stream(stream)+b' Q')
                self.assertEqual(fitz.Rect(p.get_image_info()[0]['bbox']),region)
                clipped=p.get_pixmap(matrix=fitz.Matrix(3,3))
                with self.assertRaisesRegex(ValueError,'scan extent'):
                    se.margin_columns(p,clipped,3,region,lines,digest)

    def test_native_header_and_footer_bind_both_complete_margins_and_column_order(self):
        from unittest.mock import patch
        import scan_evidence as se
        paragraphs=['Each bidder must submit\na complete product sample\nfor evaluation and testing\nbefore the stated deadline.',
                    'The sample must include\na printed list of materials\nand handling instructions.',
                    'The supplier must deliver\nall goods to the warehouse\non the required date\nunless waived in writing.']
        with fitz.open() as tmp:
            p=tmp.new_page(width=680,height=420)
            for i,text in enumerate(paragraphs):
                p.insert_text((30+355*(i//2),70+9*(i//2)+130*(i%2)),text,fontsize=17)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            p=doc.new_page(width=680,height=520)
            region=fitz.Rect(0,50,680,470)
            p.insert_image(region,stream=image)
            p.insert_text((30,34),'General Conditions',fontsize=16)
            p.insert_text((285,504),'Additional Terms',fontsize=16)
            result=se.read_page(p)
            digest,lines,bounds=result
            self.assertEqual(bounds['marginSide'],'both')
            for text in paragraphs:
                scan=se.locate(result,text)
                self.assertEqual(set(scan['marginBoxes']),{'header','footer'})
                review={k:True if k.endswith('Confirmed') else v for k,v in scan.items()}
                self.assertTrue(se.confirmed(result,text,review))
                for key in ('headerConfirmed','footerConfirmed','marginConfirmed','columnOrderConfirmed',
                            'adjacentTextConfirmed','singleLanguageConfirmed','shortColumnConfirmed'):
                    self.assertFalse(se.confirmed(result,text,dict(review,**{key:False})))
            pix=p.get_pixmap(matrix=fitz.Matrix(3,3))
            for text in ('General Conditions','Additional Terms'):
                with self.assertRaises(ValueError):
                    se.locate(result,text)
            for changed in (lines[1:],lines[:-1],lines[::-1],lines[:1]+lines[2:3]+lines[1:2]+lines[3:]):
                with self.assertRaises(ValueError):
                    proof=se.margin_columns(p,pix,3,region,changed,digest)
                    se.locate((digest,changed,proof),paragraphs[-1])
            for side in (0,-1):
                shifted=deepcopy(lines)
                shifted[side][0]=('Changed',*shifted[side][0][1:])
                with self.assertRaises(ValueError):
                    se.margin_columns(p,pix,3,region,shifted,digest)
                self.assertFalse(se.confirmed((digest,shifted,bounds),paragraphs[-1],review))
            with patch('scan_evidence.subprocess.run') as run:
                run.return_value.stdout=b'level\ttext\n'
                with self.assertRaises(ValueError):
                    se.read_page(p)
            for stream,clip in zip(p.get_contents(),[b'0 240 680 280',b'0 0 680 492',b'0 20 680 500']):
                original=doc.xref_stream(stream)
                doc.update_stream(stream,b'q '+clip+b' re W n '+original+b' Q')
                clipped=p.get_pixmap(matrix=fitz.Matrix(3,3))
                with self.assertRaises(ValueError):
                    se.margin_columns(p,clipped,3,region,lines,digest)
                doc.update_stream(stream,original)

    def test_single_column_between_exact_margins_requires_complete_body_and_qualifiers(self):
        import scan_evidence as se
        first=('Each bidder must submit a product sample\nfor evaluation before the stated deadline.\n'
               'The supplier must deliver all goods on time\nunless the buyer grants a written waiver.')
        second='The sample must include printed instructions\nfor handling and storage of the materials.'
        with fitz.open() as tmp:
            p=tmp.new_page(width=520,height=420)
            p.insert_text((30,70),first,fontsize=17)
            p.insert_text((30,210),second,fontsize=17)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            p=doc.new_page(width=520,height=520)
            region=fitz.Rect(0,50,520,470)
            p.insert_image(region,stream=image)
            p.insert_text((30,34),'General Conditions',fontsize=16)
            p.insert_text((285,504),'Additional Terms',fontsize=16)
            result=se.read_page(p)
            digest,lines,bounds=result
            pix=p.get_pixmap(matrix=fitz.Matrix(3,3))
            for i,text in enumerate((first,second),1):
                scan=se.locate(result,text)
                self.assertEqual(scan['bodyParagraph'],i)
                self.assertEqual(len(scan['paragraphBoxes'][0]),2)
                self.assertNotIn('columnBoxes',scan)
                review={k:True if k.endswith('Confirmed') else v for k,v in scan.items()}
                self.assertTrue(se.confirmed(result,text,review))
                for flag in ('headerConfirmed','footerConfirmed','singleColumnConfirmed','marginConfirmed',
                             'paragraphBoundariesConfirmed','qualifiersConfirmed','singleLanguageConfirmed',
                             'wrappedTextConfirmed','adjacentTextConfirmed','transcriptionConfirmed'):
                    self.assertFalse(scan[flag])
                    self.assertFalse(se.confirmed(result,text,dict(review,**{flag:False})))
            for text in (first.split('\nunless')[0],first+'\n'+second,'General Conditions','Additional Terms'):
                with self.assertRaises(ValueError):
                    se.locate(result,text)
            for changed in (lines[:4]+lines[5:],lines[:5]+lines[-1:],lines[:-1],lines[1:]):
                with self.assertRaises(ValueError):
                    se.margin_columns(p,pix,3,region,changed,digest)
            for label,score in [('unless',84),('unless',96)]:
                changed=deepcopy(lines)
                word=changed[4][-1]
                changed[4][-1]=(word[0] if score<85 else label,score,*word[2:])
                # Even an uncited neighboring paragraph must pass the prose tests.
                proof=se.margin_columns(p,pix,3,region,changed,digest)
                with self.assertRaises(ValueError):
                    se.locate((digest,changed,proof),second)
                self.assertFalse(se.confirmed((digest,changed,bounds),second,review))
            for stream,clip in zip(p.get_contents(),[b'0 240 520 280',b'0 0 520 492',b'0 20 520 500']):
                original=doc.xref_stream(stream)
                doc.update_stream(stream,b'q '+clip+b' re W n '+original+b' Q')
                with self.assertRaises(ValueError):
                    se.margin_columns(p,p.get_pixmap(matrix=fitz.Matrix(3,3)),3,region,lines,digest)
                doc.update_stream(stream,original)

    def test_short_single_margin_reconstructs_native_line_and_every_qualifier(self):
        import scan_evidence as se
        body=('Each bidder must submit a product sample\nfor evaluation before the stated deadline\n'
              'unless the buyer grants a written waiver.')
        with fitz.open() as tmp:
            src=tmp.new_page(width=520,height=420)
            src.insert_text((30,70),body,fontsize=17)
            image=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        for header in (True,False):
            with self.subTest(header=header), fitz.open() as doc:
                p=doc.new_page(width=520,height=480)
                region=fitz.Rect(0,60,520,480) if header else fitz.Rect(0,0,520,420)
                p.insert_image(region,stream=image)
                p.insert_text((30,36) if header else (250,456),'General Conditions',fontsize=16)
                result=se.read_page(p)
                digest,lines,bounds=result
                scan=se.locate(result,body)
                self.assertEqual(scan['marginSide'],'header' if header else 'footer')
                self.assertEqual(scan['bodyParagraph'],1)
                self.assertNotIn('waiver',json.dumps(scan))
                review={k:True if k.endswith('Confirmed') else v for k,v in scan.items()}
                self.assertTrue(se.confirmed(result,body,review))
                for key in ('adjacentTextConfirmed','marginConfirmed','singleLanguageConfirmed',
                            'qualifiersConfirmed','singleColumnConfirmed','paragraphBoundariesConfirmed',
                            'visualConfirmed','transcriptionConfirmed','wrappedTextConfirmed'):
                    self.assertFalse(scan[key])
                    self.assertFalse(se.confirmed(result,body,dict(review,**{key:False})))
                for excerpt in (body.rsplit('\n',1)[0],'General Conditions'):
                    with self.assertRaises(ValueError):
                        se.locate(result,excerpt)
                pix=p.get_pixmap(matrix=fitz.Matrix(3,3))
                for i in range(len(lines)):
                    with self.assertRaises(ValueError):
                        se.margin_columns(p,pix,3,region,lines[:i]+lines[i+1:],digest)
                # Keep OCR unchanged, but remove part of the native line.
                native=p.get_contents()[-1]
                doc.update_stream(native,b'q 0 0 300 480 re W n '+doc.xref_stream(native)+b' Q'
                                  if not header else b'q 0 0 110 480 re W n '+doc.xref_stream(native)+b' Q')
                with self.assertRaises(ValueError):
                    se.margin_columns(p,p.get_pixmap(matrix=fitz.Matrix(3,3)),3,region,lines,digest)
        # A missing second native margin cannot use the single-margin path.
        with fitz.open() as doc:
            p=doc.new_page(width=520,height=520)
            p.insert_image(fitz.Rect(0,50,520,470),stream=image)
            p.insert_text((30,34),'General Conditions',fontsize=16)
            with self.assertRaises(ValueError):
                se.read_page(p)

    def test_short_body_between_native_margins_needs_every_line_and_pixel(self):
        import scan_evidence as se
        for body in ('Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
                     'Each bidder must submit a product sample\nfor evaluation before the stated deadline\nunless the buyer grants a written waiver.'):
            with self.subTest(body=body), fitz.open() as tmp, fitz.open() as doc:
                src=tmp.new_page(width=520,height=420)
                src.insert_text((30,70),body,fontsize=17)
                p=doc.new_page(width=520,height=520)
                region=fitz.Rect(0,50,520,470)
                p.insert_image(region,stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                p.insert_text((30,34),'General Conditions',fontsize=16)
                p.insert_text((285,504),'Additional Terms',fontsize=16)
                result=se.read_page(p)
                digest,lines,bounds=result
                scan=se.locate(result,body)
                self.assertEqual(scan['paragraphBoxes'],[[scan['pixelBox']]])
                self.assertEqual(scan['bodyParagraph'],1)
                review={k:True if k.endswith('Confirmed') else v for k,v in scan.items()}
                self.assertTrue(se.confirmed(result,body,review))
                for k in ('headerConfirmed','footerConfirmed','singleColumnConfirmed','visualConfirmed',
                          'qualifiersConfirmed','transcriptionConfirmed','paragraphBoundariesConfirmed'):
                    self.assertFalse(scan[k])
                    self.assertFalse(se.confirmed(result,body,dict(review,**{k:False})))
                for excerpt in (body.rsplit('\n',1)[0],body.split('\n',1)[1],'General Conditions','Additional Terms'):
                    with self.assertRaises(ValueError):
                        se.locate(result,excerpt)
                pix=p.get_pixmap(matrix=fitz.Matrix(3,3))
                for i in range(len(lines)):
                    with self.assertRaises(ValueError):
                        se.margin_columns(p,pix,3,region,lines[:i]+lines[i+1:],digest)
                for label,score in [('waiver',96),('waiver.',84)]:
                    changed=deepcopy(lines)
                    changed[-2][-1]=(label,score,*changed[-2][-1][2:])
                    proof=se.margin_columns(p,pix,3,region,changed,digest)
                    excerpt=' '.join(w[0] for line in changed[1:-1] for w in line)
                    with self.assertRaises(ValueError):
                        se.locate((digest,changed,proof),excerpt)
                for stream,clip in zip(p.get_contents(),[b'0 394 520 126',b'0 0 520 492',b'0 20 520 500']):
                    saved=doc.xref_stream(stream)
                    doc.update_stream(stream,b'q '+clip+b' re W n '+saved+b' Q')
                    with self.assertRaises(ValueError):
                        se.margin_columns(p,p.get_pixmap(matrix=fitz.Matrix(3,3)),3,region,lines,digest)
                    doc.update_stream(stream,saved)

    def test_merged_columns_never_become_a_single_line_citation(self):
        import scan_evidence as se
        line=[('Require',96,10,20,120,45,(1,1,1,1,1)),('exceptions',95,360,20,490,45,(1,1,1,1,2))]
        with self.assertRaises(ValueError):
            se.locate(('d'*64,[line]),'Require exceptions')

    def test_wrap_requires_contiguous_unambiguous_single_panel_paragraph(self):
        import scan_evidence as se
        def line(n,y,label,x=10,score=99,para=1):
            return [(label,score,x,y,x+100,y+20,(1,1,para,n,1))]
        a=line(1,10,'Check every sample')
        b=line(2,35,'before award')
        c=line(3,60,'unless exempt')
        excerpt='Check every sample before award unless exempt'
        def locate(lines,*bounds):
            return se.locate(('d'*64,lines,*bounds),excerpt)
        panels=dict(panels=[[0,0,125,85],[0,90,125,140]],mixed=False)
        ok=locate([a,b,c],panels)
        self.assertEqual(ok['panel'],1)
        self.assertFalse(ok['allPanelsConfirmed'])
        self.assertEqual(ok['pixelBox'],[10,10,110,80])
        before=line(1,95,'Applies to all',para=2)
        after=line(1,95,'Exceptions below',para=2)
        self.assertNotEqual(locate([a,b,c,before])['contextHash'],locate([a,b,c,after])['contextHash'])
        repeated=[line(i+1,100+25*i,word,para=2) for i,word in enumerate(excerpt.split())]
        with self.assertRaises(ValueError):
            locate([a,b,c]+repeated)
        for lines in [[a,b,c]*2,[a,b,c,line(1,95,excerpt,para=2)],[a,c,b],
                      [a,b,c,line(4,85,'except as noted')],[a,b,c,line(1,31,'not',para=2)],
                      [a,b,line(3,60,'unless exempt',score=84)],[a,b,line(3,60,'unless exempt',para=2)],
                      [a,b,line(4,60,'unless exempt')],[a,b,line(3,60,'unless exempt',x=80)],
                      [a,b,line(3,53,'unless exempt')],[a,b,line(3,90,'unless exempt')]]:
            with self.assertRaises(ValueError):
                locate(lines)
        with self.assertRaises(ValueError):
            locate([a,b,c],dict(panels=[[0,0,125,56],[0,59,125,110]],mixed=False))

    def test_distinct_counters_do_not_prove_distinct_scanned_content(self):
        import scan_evidence as se
        top,bottom='unless waived in writing','Synthetic clause for bidder'
        with fitz.open() as tmp:
            p=tmp.new_page(width=480,height=250)
            for y,text in [(45,top),(214,bottom)]:
                p.insert_text((32,y),text,fontsize=18)
            image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        with fitz.open() as doc:
            for n in (1,2):
                page=doc.new_page(width=480,height=300)
                page.insert_image(fitz.Rect(0,15,480,265),stream=image)
                page.add_freetext_annot(fitz.Rect(180,272,300,294),f'Page {n} of 2',fontsize=11)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            pair=[(se.read_page(p),se.scan_size(p)) for p in doc]
        self.assertNotEqual(pair[0][0][0],pair[1][0][0])
        self.assertEqual(pair[0][0][2]['bodyHash'],pair[1][0][2]['bodyHash'])
        with self.assertRaisesRegex(ValueError,'review printed sequence'):
            se.continuation(pair,1,bottom+'\f'+top)

    def test_second_sheet_stack_or_mixed_counter_is_held_before_first_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        def raster(height,text,y):
            with fitz.open() as tmp:
                p=tmp.new_page(width=480,height=height)
                p.insert_text((32,y),text,fontsize=16)
                return p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        front=raster(250,'Synthetic clause for bidder',214)
        back=raster(250,'unless waived in writing',45)
        upper=raster(120,'unless waived in writing',35)
        lower=raster(120,'Except sealed cartons',109)
        for mode in ('stack','reverse','native','absent','offset','other size'):
            with self.subTest(mode=mode),fitz.open() as doc:
                for n in (1,2):
                    page=doc.new_page(width=480,height=301 if n==2 and mode=='other size' else 300)
                    if n==2 and mode in ('stack','reverse'):
                        parts=[(15,upper),(145,lower)]
                        for y,image in parts[::1 if mode=='stack' else -1]:
                            page.insert_image(fitz.Rect(0,y,480,y+120),stream=image)
                    else:
                        page.insert_image(fitz.Rect(0,15,480,265),stream=front if n==1 else back)
                    if n==2 and mode=='absent':
                        continue
                    if n==2 and mode=='native':
                        page.insert_text((180,288),'Page 2 of 2',fontsize=11)
                    else:
                        x=190 if n==2 and mode=='offset' else 180
                        page.add_freetext_annot(fitz.Rect(x,272,x+120,294),f'Page {n} of 2',fontsize=11)
                data=doc.tobytes()
                with fitz.open(stream=data,filetype='pdf') as check:
                    with self.assertRaises(ValueError):
                        se.preflight_continuation(check,1)
                case=Clauses()
                self.addCleanup(case.doCleanups)
                case.setUp()
                row=case.install_office(data,'pdf',pages=2)
                row.update(page=1,nextPage=2,excerpt='Synthetic clause for bidder\funless waived in writing',scan={})
                with patch('scan_evidence.subprocess.run') as ocr:
                    self.assertIn('bidder',case.run_check()['missing'])
                    ocr.assert_not_called()

    def test_overlapping_continuations_preflight_all_originals_once_before_any_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        scale=fitz.Matrix(3,3)
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.',
               'The supplier must deliver all goods\nto the warehouse on the required date.',
               'All samples must have a printed label\nwith the item and the order number.']
        def build(clip=False):
            with fitz.open() as doc:
                for n in range(3):
                    p=doc.new_page(width=520,height=520)
                    with fitz.open() as tmp:
                        src=tmp.new_page(width=520,height=520)
                        if n:
                            src.insert_text((30,60),terms[n*2-1],fontsize=17)
                        if n<2:
                            src.insert_text((30,455),terms[n*2],fontsize=17)
                        if n==2 and clip:
                            src.insert_text((30,495),'Except for sealed cartons.',fontsize=14)
                        p.insert_image(fitz.Rect(0,0,520,520),stream=src.get_pixmap(matrix=scale).tobytes('png'))
                    if n==2 and clip:
                        ref=p.get_contents()[0]
                        doc.update_stream(ref,b'q 0 70 520 450 re W n '+doc.xref_stream(ref)+b' Q')
                return doc.tobytes(deflate=True)
        data=build()
        with fitz.open(stream=data,filetype='pdf') as doc:
            pages=[(se.read_page(p),se.scan_size(p)) for p in doc]
        quotes=['\f'.join(terms[:2]),'\f'.join(terms[2:]),terms[1]]
        scans=[se.continuation(pages[n:n+2],n+1,quotes[n],3) for n in range(2)]
        scans.append(se.locate(pages[1][0],quotes[2]))
        for scan in scans:
            for part in [scan]+scan.get('pages',[]):
                for key in part:
                    if key.endswith('Confirmed'):
                        part[key]=True
        def install(case,original):
            unit=case.install_office(original,'pdf',pages=3)
            for i,row in enumerate(case.request['clauses'][:3]):
                row.update(source='form',sha256=unit['sha256'],excerpt=quotes[i],page=min(2,i+1),scan=scans[i])
                if i<2:
                    row['nextPage']=i+2
        install(self,data)
        checks=[]
        verify=se.verify_panels
        def checked(page,*args):
            checks.append(page.number)
            return verify(page,*args)
        with patch.object(se,'verify_panels',side_effect=checked),patch.object(se,'read_page',wraps=se.read_page) as ocr:
            self.assertFalse(self.run_check()['blockers'])
            self.assertEqual(ocr.call_count,3)
            # Each original is preflighted once and rechecked by read_page.
            self.assertEqual(checks[:3],[0,1,2])
            self.assertEqual(sorted(checks[3:]),[0,1,2])
        # Preflight has already passed. A later reader can restore a
        # withdrawal during the independent extraction of the same page.
        from contextlib import ExitStack
        real_page=se.read_page
        for stage in ('images','render','samples','encode','ocr','ocr error'):
            q=deepcopy(self.request)
            flag=q['clauses'][0]
            visits=[]
            def observe(name):
                if visits and not flag['reviewed']:
                    flag['reviewed']=True
                visits.append(name)
                if name==stage or name=='ocr' and stage=='ocr error':
                    flag['reviewed']=False
                    if stage=='ocr error':
                        raise RuntimeError('private OCR text')
            def watch(fn,name):
                def call(*args,**kwargs):
                    value=fn(*args,**kwargs)
                    observe(name)
                    return value
                return call
            def read(p):
                def ocr(*args,**kwargs):
                    observe('ocr')
                    raise ValueError('private OCR output')
                with ExitStack() as hooks:
                    for kind,method,name in [(fitz.Page,'get_images','images'),
                                             (fitz.Page,'get_image_info','layout'),
                                             (fitz.Page,'get_pixmap','render'),
                                             (fitz.Pixmap,'tobytes','encode')]:
                        hooks.enter_context(patch.object(kind,method,watch(getattr(kind,method),name)))
                    samples=fitz.Pixmap.samples_mv
                    hooks.enter_context(patch.object(fitz.Pixmap,'samples_mv',property(watch(samples.fget,'samples'))))
                    hooks.enter_context(patch.object(se.subprocess,'run',side_effect=ocr))
                    return real_page(p)
            with self.subTest(stage=stage),patch.object(se,'read_page',side_effect=read):
                out=self.run_check(q)
                self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=['clause inventory changed during review']))
                self.assertEqual(visits[-1],'ocr' if stage=='ocr error' else stage)
                self.assertEqual(visits.count('ocr'),int(stage.startswith('ocr')))
        self.assertFalse(self.run_check()['blockers'])
        hidden=build(True)
        with fitz.open(stream=hidden,filetype='pdf') as doc:
            for i,p in enumerate(doc):
                self.assertEqual(sha256(p.get_pixmap(matrix=scale).tobytes('png')).hexdigest(),pages[i][0][0])
            se.preflight_continuation(doc,1)
            with self.assertRaises(ValueError):
                se.preflight_continuations(doc,[1,2])
        case=Clauses()
        self.addCleanup(case.doCleanups)
        case.setUp()
        install(case,hidden)
        with patch.object(se,'read_page') as ocr:
            for reverse in (False,True):
                if reverse:
                    case.request['clauses'].reverse()
                result=case.run_check()
                self.assertIn('verify PDF evidence',result['blockers'])
                self.assertEqual([r['status'] for r in result['rows'] if r['source']=='form'],['review']*3)
            ocr.assert_not_called()

    def test_native_triple_compares_the_final_footer_before_reading_a_shared_page(self):
        self.native_triple(False)

    def test_preflight_and_pending_bounds_never_follow_a_transferred_page(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as other:
            other.new_page().insert_text((50,50),'Independent source')
            self.install_office(other.tobytes(),'pdf',source='later',index=1,pages=1).update(page=1,scan={})
            self.request['clauses'][0]['scan']={}
            get,size,close=fitz.Document.__getitem__,se.scan_size,fitz.Document.__exit__
            for stage in ('layout','pending'):
                for mode in ('lookup','size','size error'):
                    events=[]
                    saved=[]
                    def transfer(page):
                        saved.append((page,page.parent))
                        page.parent=other
                        events.append('lost')
                    def lookup(doc,n):
                        if saved:
                            events.append('later lookup')
                        page=get(doc,n)
                        if n==0 and not saved:
                            if mode=='lookup':
                                transfer(page)
                        return page
                    def measure(page,read=se._direct):
                        events.append('size')
                        result=size(page,read)
                        if not saved:
                            transfer(page)
                        if mode=='size error':
                            raise ValueError('private native failure')
                        return result
                    def closing(doc,*args):
                        if saved:
                            events.append('exit')
                            page,parent=saved[0]
                            page.parent=parent
                            close(doc,*args)
                            return True
                        return close(doc,*args)
                    preflight=se.preflight_continuations if stage=='layout' else lambda *args:{1:RENDER}
                    with self.subTest(stage=stage,mode=mode),patch.object(fitz.Document,'__getitem__',lookup), \
                            patch.object(fitz.Document,'__exit__',closing),patch.object(se,'scan_size',measure), \
                            patch.object(se,'preflight_continuations',preflight),patch.object(se,'printed_pagination') as counter, \
                            patch.object(clauses,'current_scan',return_value=True),patch.object(se,'reviewed_page') as ocr:
                        result=self.run_check()
                        self.assertEqual(result,dict(reviewRequired=True,blockers=['issuer changed during review'],rows=[]))
                        self.assertEqual(events,['size']*int(mode!='lookup')+['lost','exit'])
                        counter.assert_not_called()
                        ocr.assert_not_called()

    def test_prior_native_page_transfer_stops_the_next_citation_even_when_exit_restores_it(self):
        from unittest.mock import patch
        import scan_evidence as se
        get,text,close=fitz.Document.__getitem__,fitz.Page.get_text,fitz.Document.__exit__
        with fitz.open(stream=self.pdf.read_bytes(),filetype='pdf') as other:
            for mode in ('lookup','failed lookup','text','iterator','inventory'):
                events=[]
                saved=[]
                q=deepcopy(self.request)
                q['clauses'][0]['scan']={}
                def transfer():
                    events.append('lost')
                    saved[0][0].parent=other

                def lookup(doc,n):
                    if events:
                        events.append('later lookup')
                    page=get(doc,n)
                    if not saved:
                        saved.append((page,doc))
                    elif not events and mode.endswith('lookup'):
                        transfer()
                        if mode=='failed lookup':
                            raise ValueError('private lookup')
                    return page

                def lines():
                    try:
                        yield 'review'
                    finally:
                        transfer()
                        if mode=='inventory':
                            q['inventoryChecked']=False
                        raise RuntimeError('private iterator')

                def extract(page,*args,**kwargs):
                    if events:
                        events.append('later text')
                    result=text(page,*args,**kwargs)
                    if page is not saved[0][0] and not events:
                        if mode=='text':
                            transfer()
                        if mode in ('iterator','inventory'):
                            list(lines())
                    return result

                def closing(doc,*args):
                    events.append('exit')
                    q['inventoryChecked']=True
                    saved[0][0].parent=doc
                    close(doc,*args)
                    return mode=='iterator'

                with self.subTest(mode=mode),patch.object(fitz.Document,'__getitem__',lookup), \
                        patch.object(fitz.Page,'get_text',extract),patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}), \
                        patch.object(clauses,'current_scan',return_value=True),patch.object(se,'reviewed_page') as ocr:
                    result=self.run_check(q)
                    self.assertEqual(events,['lost','exit'])
                    ocr.assert_not_called()
                    reason='clause inventory changed during review' if mode=='inventory' else 'issuer changed during review'
                    self.assertEqual(result,dict(reviewRequired=True,blockers=[reason],rows=[]))

    def test_single_source_page_transfer_stops_text_and_ocr_before_cleanup_can_restore_it(self):
        from unittest.mock import patch
        import scan_evidence as se
        self.request['clauses'][0]['scan']={}
        lookup,text,close=fitz.Document.__getitem__,fitz.Page.get_text,fitz.Document.__exit__
        size,shrink=se.scan_size,fitz.TOOLS.store_shrink
        with fitz.open(stream=self.pdf.read_bytes(),filetype='pdf') as other:
            for mode in ('text lookup','text','text error','ocr lookup','ocr','ocr failure',
                         'model close','inner restore','geometry','geometry failure'):
                events=[]
                lost=[]
                def transfer(page):
                    events.append('lost')
                    lost.append((page,page.parent))
                    page.parent=other
                def get(doc,n):
                    if lost:
                        events.append('later lookup')
                    page=lookup(doc,n)
                    if not lost and mode==('ocr lookup' if n==0 else 'text lookup'):
                        transfer(page)
                    return page
                def extract(page,*args,**kwargs):
                    if lost:
                        events.append('later text')
                    value=text(page,*args,**kwargs)
                    if mode in ('text','text error') and not lost:
                        transfer(page)
                        if mode=='text error':
                            raise ValueError('private text')
                    return value
                def reading(page,read):
                    if lost:
                        events.append('later OCR')
                    if mode=='inner restore':
                        try:
                            read(transfer,page)
                            read(events.append,'later native read')
                        finally:
                            page.parent=lost[0][1]
                    elif not lost and not mode.startswith('geometry'):
                        transfer(page)
                    if mode=='model close':
                        raise se.ModelCloseError('private close')
                    if mode=='ocr failure':
                        raise ValueError('private OCR')
                    return (RENDER,[])
                def measure(page,read=se._direct):
                    if lost:
                        events.append('later geometry')
                    result=size(page,read)
                    if mode.startswith('geometry'):
                        transfer(page)
                        if mode=='geometry failure':
                            raise ValueError('private geometry')
                    return result
                def closing(doc,*args):
                    events.append('exit')
                    for page,parent in lost:
                        page.parent=parent
                    close(doc,*args)
                    if mode in ('model close','text error'):
                        raise RuntimeError('private exit failure')
                    return True
                def cleanup(amount):
                    events.append('cleanup')
                    return shrink(amount)
                with self.subTest(mode=mode),patch.object(fitz.Document,'__getitem__',get), \
                        patch.object(fitz.Document,'__exit__',closing),patch.object(fitz.Page,'get_text',extract), \
                        patch.object(fitz.TOOLS,'store_shrink',cleanup),patch.object(se,'scan_size',measure), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}), \
                        patch.object(clauses,'current_scan',return_value=True),patch.object(se,'reviewed_page',reading):
                    result=self.run_check()
                    self.assertEqual(events,['lost','exit','cleanup'])
                    self.assertEqual(result,dict(reviewRequired=True,blockers=['issuer changed during review'],rows=[]))

    def test_later_scan_cannot_supply_prior_words_or_panel_bounds(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as doc:
            doc.new_page().insert_text((35,50),'Independent source')
            later=self.install_office(doc.tobytes(),'pdf',source='later',index=1,pages=1)
        later.update(page=1,scan={})
        first=self.request['clauses'][0]
        target=(RENDER,[[(first['excerpt'],96,12,15,130,30)]],
                dict(panels=[[0,0,150,40]],mixed=False))
        first['scan']=dict(deepcopy(se.locate(target,first['excerpt'])),
                           visualConfirmed=True,transcriptionConfirmed=True)
        for stage in ('line','panel','proxy','clean'):
            observed=[]
            class Lines(list):
                def __iter__(self):
                    observed.append('unexpected reader')
                    return super().__iter__()

            source=deepcopy(target)
            if stage=='line':
                source[1][0][0]=('A different clause',96,12,15,130,30)
            if stage=='panel':
                source[2]['panels'][0][2]=100
            if stage=='proxy':
                source[1][0]=Lines(source[1][0])

            def reading(page,read):
                observed.append('ocr')
                if len(observed)==1:
                    return source
                # A reused buffer now contains the requested evidence.
                source[1][0][:]=target[1][0]
                source[2]['panels'][0][:]=target[2]['panels'][0]
                return (RENDER,[])

            with self.subTest(stage=stage),patch.object(clauses,'current_scan',return_value=True), \
                    patch.object(se,'preflight_continuations',return_value={1:RENDER}), \
                    patch.object(se,'reviewed_page',side_effect=reading):
                out=self.run_check()
                if stage=='proxy':
                    self.assertEqual(observed,['ocr'])
                    self.assertEqual(out['rows'],[])
                else:
                    self.assertEqual(observed,['ocr','ocr'])
                    self.assertEqual('bidder' in out['missing'],stage!='clean')
                    self.assertIn('partner',out['missing'])

    def test_continuation_keeps_both_pages_before_independent_source_reuses_buffers(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as doc:
            for _ in range(2):
                doc.new_page(width=400,height=300)
            first=self.install_office(doc.tobytes(),'pdf',pages=2)
        with fitz.open() as doc:
            doc.new_page().insert_text((35,50),'Independent source')
            later=self.install_office(doc.tobytes(),'pdf',source='later',index=1,pages=1)
        later.update(page=1,scan={})
        excerpt='Synthetic clause for bidder\funless waived in writing'
        left,right=excerpt.split('\f')
        size=(400.,300.,1200,900)
        def line(text,y,n):
            return [(text,96,40,y,360,y+30,(1,n,1,1,1))]
        target=[(RENDER,[line('Earlier conditions',100,1),line(left,790,2)]),
                (SECOND_RENDER,[line(right,80,1),line('Later conditions',340,2)])]
        scan=se.continuation([(r,size) for r in target],1,excerpt,2)
        for page in scan['pages']:
            page.update(visualConfirmed=True,transcriptionConfirmed=True)
        scan.update(sequenceConfirmed=True,continuationConfirmed=True,qualifiersConfirmed=True)
        first.update(page=1,nextPage=2,excerpt=excerpt,scan=scan)
        for stage in ('before','after','box','invalid','expanded','dimensions','model','withdraw','clean'):
            q=deepcopy(self.request)
            pair=deepcopy(target)
            if stage=='before':
                pair[0][1][0]=line('Earlier exception',100,1)
            if stage=='after':
                pair[1][1][1]=line('Later exception',340,2)
            if stage=='box':
                pair[1][1][0]=line(right,81,1)
            if stage=='expanded':
                pair[1]+=({'panels':[[0]*2000]*1001},)
            if stage=='invalid':
                pair[1]+=({'panels':[[0,0,float('nan'),200]]},)
            seen=[]
            def reading(page,read):
                seen.append(page.number)
                if len(seen)<=2:
                    return pair[page.number]
                for actual,expected in zip(pair,target):
                    actual[1][:]=deepcopy(expected[1])
                if stage=='withdraw':
                    q['inventoryChecked']=False
                if stage in ('model','withdraw'):
                    raise se.ModelCloseError('private cleanup')
                return (RENDER,[])
            measure=se.original_size
            def original(doc,n,read):
                result=measure(doc,n,read)
                return list(result) if stage=='dimensions' and n==2 else result
            with self.subTest(stage=stage),patch.object(clauses,'current_scan',return_value=True), \
                    patch.object(se,'preflight_continuations',return_value={1:RENDER,2:SECOND_RENDER}), \
                    patch.object(se,'original_size',side_effect=original),patch.object(se,'reviewed_page',side_effect=reading):
                result=self.run_check(q)
                if stage in ('invalid','expanded','dimensions','model','withdraw'):
                    self.assertEqual(seen,{'invalid':[0,1],'expanded':[0,1],'dimensions':[]}.get(stage,[0,1,0]))
                    self.assertEqual(result['rows'],[])
                    reason={'model':'verify PDF evidence','withdraw':'clause inventory changed during review'}
                    self.assertEqual(result['blockers'],[reason.get(stage,'issuer changed during review')])
                else:
                    self.assertEqual(seen,[0,1,0])
                    self.assertEqual('bidder' in result['missing'],stage!='clean')
                    self.assertIn('partner',result['missing'])
                self.assertNotIn('private cleanup',str(result))
                self.assertTrue(result['reviewRequired'])

    def test_preflight_identifiers_are_pinned_before_later_geometry_and_source_reuse(self):
        from unittest.mock import patch
        import scan_evidence as se
        for i in range(2):
            with fitz.open() as doc:
                doc.new_page().insert_text((50,50),'Synthetic source '+str(i))
                row=self.install_office(doc.tobytes(),'pdf',source='appendix'+str(i),index=i,pages=1)
                row.update(page=1,scan={})
        original=se.original_size
        first,second=sha256(b'first').hexdigest(),sha256(b'second').hexdigest()
        for stage in ('mutable','subclass','mapping','missing','wrong key','oversize','swap','reuse','clean'):
            events=[]
            class Identifier(str):
                def __eq__(self,other):
                    events.append('compared')
                    return True
            class Lookup(dict):
                def __getitem__(self,key):
                    events.append('lookup')
                    return first
            shared={1:first}
            def preflight(doc,pairs,singles,checkpoint):
                if not singles:
                    return {}
                if not events:
                    events.append('first')
                    return {'mutable':{1:bytearray(first.encode())},'subclass':{1:Identifier(first)},
                            'mapping':Lookup(shared),'missing':{},'wrong key':{True:first},
                            'oversize':{1:first+'a'}}.get(stage,shared)
                events.append('second')
                shared[1]=first
                return {1:second}
            def size(doc,n,read):
                if stage in ('swap','reuse') and events==['first']:
                    shared[1]=second
                return original(doc,n,read)
            def reading(page,read):
                events.append('read')
                return (second if stage=='swap' or events.count('read')==2 else first,[])
            with self.subTest(stage=stage),patch.object(se,'preflight_continuations',side_effect=preflight), \
                    patch.object(clauses,'current_scan',return_value=True),patch.object(se,'original_size',side_effect=size), \
                    patch.object(se,'reviewed_page',side_effect=reading):
                result=self.run_check()
                if stage in ('clean','reuse'):
                    self.assertEqual(events,['first','second','read','read'])
                    self.assertIn('bidder',result['missing'])
                    self.assertIn('partner',result['missing'])
                else:
                    self.assertEqual(events,['first','second','read'] if stage=='swap' else ['first'])
                    self.assertEqual(result,dict(reviewRequired=True,rows=[],blockers=['issuer changed during review']))

    def test_bad_last_pair_render_stops_before_independent_page_and_cleanup(self):
        from unittest.mock import patch
        import scan_evidence as se
        # The independent page is in the same original. A failure in
        # its model must never mask the invalid second continuation.
        pair,single=self.request['clauses'][:2]
        pair.update(page=1,nextPage=2,scan={})
        single.update(page=3,scan={})
        close,shrink=fitz.Document.__exit__,fitz.TOOLS.store_shrink
        for stage in ('clean','model','cleanup','close','inventory','replacement'):
            q=deepcopy(self.request)
            events=[]
            def panels(page,*args):
                events.append(page.number+1)
                if page.number==2 and stage=='model':
                    raise se.ModelCloseError('private model failure')
            class Digest:
                def __init__(self,data):
                    self.value=sha256(data).hexdigest()
                def hexdigest(self):
                    if events==[1,2]:
                        if stage=='inventory':
                            q['inventoryChecked']=False
                        return self.value[:-1]
                    return self.value
            def exit_doc(doc,*args):
                value=close(doc,*args)
                if events and type(events[-1]) is int:
                    events.append('exit')
                    q['inventoryChecked']=True
                    if stage=='close':
                        raise RuntimeError('private exit')
                return value
            def cleanup(amount):
                value=shrink(amount)
                if events and events[-1]=='exit':
                    events.append('cleanup')
                    if stage=='replacement':
                        self.pdf.write_bytes(self.pdf.read_bytes())
                    if stage=='cleanup':
                        raise RuntimeError('private cleanup')
                return value
            with self.subTest(stage=stage),patch.object(se,'sha256',Digest), \
                    patch.object(se,'printed_pagination',return_value=None), \
                    patch.object(se,'image_regions',return_value=([fitz.Rect(0,0,50,50)],False)), \
                    patch.object(se,'verify_panels',side_effect=panels), \
                    patch.object(clauses,'current_scan',return_value=True), \
                    patch.object(fitz.Document,'__exit__',exit_doc),patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                    patch.object(se,'reviewed_page') as ocr:
                result=self.run_check(q)
                ocr.assert_not_called()
                self.assertEqual(events,[1,2,'exit','cleanup'])
                reason='clause inventory' if stage=='inventory' else 'issuer'
                self.assertEqual(result,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']))

    def test_failed_pair_render_before_an_independent_original(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as doc:
            doc.new_page().insert_text((50,50),'Synthetic independent original')
            data=doc.tobytes()
        single=self.install_office(data,'pdf',source='later',index=1,pages=1)
        single.update(page=1,scan={})
        self.request['clauses'][0].update(page=1,nextPage=2,scan={})
        close,shrink=fitz.Document.__exit__,fitz.TOOLS.store_shrink
        encode=fitz.Pixmap.tobytes
        for stage in ('local','mismatch','lost','inventory','cleanup','replace'):
            for failure in ('construct','read','lookup','restore','png lookup','png restore'):
                if failure.endswith('restore') and stage not in ('lost','inventory'):
                    continue
                q=deepcopy(self.request)
                events=[]
                independent=[]
                def panels(page,*args):
                    events.append(page.number+1)
                    current[:]=[page]
                current=[]
                def fail():
                    if events==[1,2]:
                        if stage=='inventory':
                            q['inventoryChecked']=False
                        if stage=='lost':
                            vars(current[0])['number']=0
                        raise RuntimeError('private digest failure')
                def png_method(pix):
                    if failure=='png lookup':
                        fail()
                    if failure=='png restore' and events==[1,2]:
                        if stage=='lost':
                            vars(current[0])['number']=0
                        else:
                            q['inventoryChecked']=False
                        def restore(fmt):
                            events.append('encoded after withdrawal')
                            vars(current[0])['number']=1
                            q['inventoryChecked']=True
                            return encode(pix,fmt)
                        return restore
                    return encode.__get__(pix)
                class Digest:
                    def __init__(self,data):
                        if failure=='construct':
                            fail()
                        self.value=sha256(data).hexdigest()
                    @property
                    def hexdigest(self):
                        if failure=='lookup':
                            fail()
                        if failure=='restore' and events==[1,2]:
                            if stage=='lost':
                                vars(current[0])['number']=0
                            else:
                                q['inventoryChecked']=False
                            def restore():
                                events.append('called after withdrawal')
                                vars(current[0])['number']=1
                                q['inventoryChecked']=True
                                return self.value
                            return restore
                        return self.finish
                    def finish(self):
                        fail()
                        if events[-2:]==['cleanup',1]:
                            independent.append(self.value)
                        return self.value
                def read_later(page,read):
                    return (independent[0] if stage=='local' else RENDER),[]
                def exit_doc(doc,*args):
                    if events==[1,2]:
                        q['inventoryChecked']=True
                        vars(current[0])['number']=1
                        events.append('exit')
                        close(doc,*args)
                        return True
                    return close(doc,*args)
                def cleanup(amount):
                    shrink(amount)
                    if events and events[-1]=='exit':
                        events.append('cleanup')
                        if stage=='replace':
                            self.pdf.write_bytes(self.pdf.read_bytes())
                        if stage=='cleanup':
                            raise RuntimeError('private cleanup failure')
                with self.subTest(stage=stage,failure=failure),patch.object(se,'sha256',Digest), \
                        patch.object(fitz.Pixmap,'tobytes',property(png_method)), \
                        patch.object(se,'printed_pagination',return_value=None), \
                        patch.object(se,'image_regions',return_value=([fitz.Rect(0,0,50,50)],False)), \
                        patch.object(se,'verify_panels',side_effect=panels), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(fitz.Document,'__exit__',exit_doc),patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                        patch.object(se,'reviewed_page',side_effect=read_later) as ocr:
                    result=self.run_check(q)
                    self.assertNotIn('private',str(result))
                    self.assertEqual(events,[1,2,'exit','cleanup']+([1] if stage in ('local','mismatch') else []))
                    if stage=='local':
                        self.assertIn('verify PDF evidence',result['blockers'])
                        self.assertEqual(ocr.call_count,1)
                    else:
                        self.assertEqual(ocr.call_count,int(stage=='mismatch'))
                        reason={'inventory':'clause inventory changed during review',
                                'cleanup':'verify PDF evidence'}.get(stage,'issuer changed during review')
                        self.assertEqual(result,dict(reviewRequired=True,rows=[],blockers=[reason]))

    def test_last_preflight_rejects_invalid_digests_before_close_or_cleanup_can_restore_evidence(self):
        from unittest.mock import patch
        import scan_evidence as se
        for i in range(2):
            with fitz.open() as doc:
                doc.new_page().insert_text((50,50),'Synthetic appendix '+str(i))
                self.install_office(doc.tobytes(),'pdf',source='appendix'+str(i),index=i,pages=1).update(page=1,scan={})
        close,shrink=fitz.Document.__exit__,fitz.TOOLS.store_shrink
        token=sha256(b'page').hexdigest()
        for bad in (token[:-1],token.upper(),'0'*63+'g','0'*63+'\n','０'*64,token):
            for stage in ('clean','suppressed','close','cleanup','inventory','replaced'):
                q=deepcopy(self.request)
                events=[]
                def preflight(doc,pairs,singles,checkpoint):
                    if not singles:
                        return {}
                    events.append('prepare')
                    if len(events)==1:
                        return {1:token}
                    if stage=='inventory':
                        q['inventoryChecked']=False
                    return {1:bad}
                def closing(doc,*args):
                    result=close(doc,*args)
                    if events==['prepare','prepare']:
                        events.append('exit')
                        q['inventoryChecked']=True
                        if stage=='close':
                            raise RuntimeError('private exit')
                        if stage=='suppressed':
                            return True
                    return result
                def cleanup(amount):
                    result=shrink(amount)
                    if events==['prepare','prepare','exit']:
                        events.append('cleanup')
                        if stage=='replaced':
                            temp=self.pdf.with_suffix('.new')
                            temp.write_bytes(self.pdf.read_bytes())
                            temp.replace(self.pdf)
                        if stage=='cleanup':
                            raise RuntimeError('private cleanup')
                    return result
                with self.subTest(token=bad,stage=stage),patch.object(se,'preflight_continuations',side_effect=preflight), \
                        patch.object(clauses,'current_scan',return_value=True),patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(fitz.TOOLS,'store_shrink',cleanup),patch.object(se,'reviewed_page',return_value=(token,[])) as ocr:
                    result=self.run_check(q)
                    self.assertEqual(events,['prepare','prepare','exit','cleanup'])
                    if bad==token and stage in ('clean','suppressed'):
                        self.assertEqual(ocr.call_count,2)
                        self.assertIn('bidder',result['missing'])
                        self.assertIn('partner',result['missing'])
                        continue
                    ocr.assert_not_called()
                    reason='issuer changed during review'
                    if stage=='inventory':
                        reason='clause inventory changed during review'
                    elif bad==token and stage in ('close','cleanup'):
                        reason='verify PDF evidence'
                    self.assertEqual(result,dict(reviewRequired=True,rows=[],blockers=[reason]))

    def test_prior_deferred_page_loss_stops_geometry_warning_and_other_document(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open(stream=self.pdf.read_bytes(),filetype='pdf') as other:
            with fitz.open() as appendix:
                appendix.new_page().insert_text((50,50),'Synthetic independent original')
                self.install_office(appendix.tobytes(),'pdf',source='later',index=2,pages=1).update(page=1,scan={})
            for i in (0,1):
                self.request['clauses'][i]['scan']={}
            measure,warnings,close=se.scan_size,fitz.TOOLS.mupdf_warnings,fitz.Document.__exit__
            lookup=fitz.Document.__getitem__
            for stage in ('geometry','warning','iterator','inventory','lookup','number','lookup inventory',
                          'render','render inventory','empty','model','model inventory',
                          'compare','compare inventory','truth','truth inventory','late proof','clean'):
                for suppress in (False,True):
                    seen=[]
                    events=[]
                    q=deepcopy(self.request)

                    def transfer():
                        events.append('transfer')
                        seen[0][0].parent=other

                    def get(doc,n):
                        if len(seen)==1 and n==1 and stage in ('lookup','number','lookup inventory'):
                            events.append('transfer')
                            # Invalidate the first live citation before
                            # the second lookup returns or raises.
                            seen[0][0].number=1 if stage=='number' else False
                            if stage=='lookup inventory':
                                q['inventoryChecked']=False
                            if suppress:
                                raise RuntimeError('private lookup failure')
                        return lookup(doc,n)

                    def stream():
                        try:
                            yield 'synthetic'
                        finally:
                            transfer()
                            if stage=='inventory':
                                q['inventoryChecked']=False
                            raise RuntimeError('private iterator failure')

                    def renumber():
                        events.append('transfer')
                        seen[0][0].number=False
                        if stage.endswith('inventory'):
                            q['inventoryChecked']=False

                    class Comparison:
                        def __bool__(self):
                            renumber()
                            return True

                    class Bounds(tuple):
                        def __eq__(self,other):
                            if stage.startswith('truth'):
                                return Comparison()
                            renumber()
                            return True

                    class LateProof(tuple):
                        # A tuple proxy can present a valid render now
                        # and different evidence after the source closes.
                        def __bool__(self):
                            events.append('late proof' if 'exit' in events else 'transfer')
                            return True

                    class Proof(tuple):
                        def __bool__(self):
                            if stage=='empty':
                                renumber()
                                return False
                            return True

                        def __getitem__(self,key):
                            renumber()
                            return super().__getitem__(key)

                    def reading(page,read):
                        events.append('ocr')
                        seen.append((page,page.parent))
                        if len(seen)==2 and stage in ('iterator','inventory'):
                            list(stream())
                        if len(seen)==2 and (stage.startswith('render') or stage=='empty'):
                            return Proof((RENDER,[]))
                        if len(seen)==2 and stage=='late proof':
                            return LateProof((RENDER,[]))
                        if len(seen)==2 and stage.startswith('model'):
                            with se._model(read) as model:
                                read(renumber)
                            events.append('late model')
                        return (RENDER,[])

                    def size(page,read=se._direct):
                        if 'transfer' in events:
                            events.append('late size')
                        result=measure(page,read)
                        if len(seen)==2 and stage.startswith(('compare','truth')):
                            return Bounds(result)
                        if stage=='geometry' and len(seen)==1 and page.number==1:
                            transfer()
                            if suppress:
                                raise ValueError('private geometry')
                        return result

                    def warn(*args):
                        if 'transfer' in events:
                            events.append('late warning')
                            # A later callback could conceal the loss.
                            seen[0][0].number=0
                            q['inventoryChecked']=True
                        result=warnings(*args)
                        if stage=='warning' and len(seen)==2:
                            transfer()
                            if suppress:
                                raise ValueError('private warning')
                        return result

                    def exit_doc(doc,*args):
                        if seen and doc is seen[0][1]:
                            events.append('exit')
                            seen[0][0].parent=doc
                            seen[0][0].number=0
                            q['inventoryChecked']=True
                            close(doc,*args)
                            return suppress
                        if len(seen)==2 and stage.startswith('model'):
                            events.append('model close')
                            seen[0][0].number=0
                            q['inventoryChecked']=True
                            close(doc,*args)
                            if suppress:
                                raise RuntimeError('private model cleanup')
                            return False
                        return close(doc,*args)

                    with self.subTest(stage=stage,suppress=suppress),patch.object(fitz.Document,'__exit__',exit_doc), \
                            patch.object(fitz.Document,'__getitem__',get), \
                            patch.object(fitz.TOOLS,'mupdf_warnings',warn),patch.object(se,'scan_size',size), \
                            patch.object(clauses,'current_scan',return_value=True), \
                            patch.object(se,'preflight_continuations',return_value={1:RENDER,2:RENDER}), \
                            patch.object(se,'reviewed_page',side_effect=reading):
                        out=self.run_check(q)
                        if stage=='clean':
                            self.assertEqual(events,['ocr','ocr','exit','ocr'])
                        else:
                            early=stage in ('geometry','lookup','number','lookup inventory')
                            cleanup=['model close'] if stage.startswith('model') else []
                            self.assertEqual(events,['ocr']*(1 if early else 2)+['transfer']+cleanup+['exit'])
                            reason='clause inventory' if stage.endswith('inventory') else 'issuer'
                            self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']))
                        self.assertTrue(all(doc.is_closed for _,doc in seen))

    def test_deferred_same_size_page_transfer_precedes_geometry_and_model_failures(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as other:
            other.new_page().insert_text((50,50),'Alternate synthetic original')
            self.install_office(other.tobytes(),'pdf',source='later',index=1,pages=1).update(page=1,scan={})
            self.request['clauses'][0]['scan']={}
            size,close,warnings=se.scan_size,fitz.Document.__exit__,fitz.TOOLS.mupdf_warnings
            for mode in ('success','error','model','during size','during failed size'):
                observed=[]
                saved=[]
                def reading(page,read):
                    observed.append('ocr')
                    saved.append((page,page.parent))
                    if not mode.startswith('during'):
                        page.parent=other
                    if mode=='error':
                        raise ValueError('private OCR detail')
                    if mode=='model':
                        raise se.ModelCloseError('private model detail')
                    return (RENDER,[])
                def measure(page,read=se._direct):
                    if not saved:
                        return size(page,read)
                    observed.append('geometry')
                    result=size(page,read)
                    page.parent=other
                    if mode=='during failed size':
                        raise RuntimeError('private size error')
                    return result
                def warning(*args):
                    if saved:
                        observed.append('warning')
                    return warnings(*args)
                def closing(doc,*args):
                    if saved:
                        observed.append('exit')
                        page,parent=saved[0]
                        page.parent=parent
                        close(doc,*args)
                        return True
                    return close(doc,*args)
                with self.subTest(mode=mode),patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(fitz.TOOLS,'mupdf_warnings',warning), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}), \
                        patch.object(se,'reviewed_page',side_effect=reading),patch.object(se,'scan_size',measure):
                    result=self.run_check()
                    self.assertEqual(observed,['ocr']+['geometry']*int(mode.startswith('during'))+['exit'])
                    self.assertEqual(result,dict(reviewRequired=True,blockers=['issuer changed during review'],rows=[]))

    def test_deferred_ocr_error_cannot_hide_loss_of_its_original_page(self):
        from unittest.mock import patch
        import scan_evidence as se
        with fitz.open() as later:
            later.new_page().insert_text((50,50),'Independent synthetic original')
            payload=later.tobytes()
        self.install_office(payload,'pdf',source='later',index=1,pages=1).update(page=1,scan={})
        self.request['clauses'][0]['scan']={}
        close,shrink=fitz.Document.__exit__,fitz.TOOLS.store_shrink
        for mode in ('local','orphan','resize','revoked','replaced'):
            for exit_mode in ('suppress','raise','normal'):
                q=deepcopy(self.request)
                events=[]
                def pages(page):
                    try:
                        yield page
                    finally:
                        events.append('iterator')
                        if mode=='orphan':
                            page.parent.delete_page(page.number)
                        if mode=='resize':
                            page.set_cropbox(fitz.Rect(0,0,200,200))
                        if mode=='revoked':
                            q['inventoryChecked']=1
                        raise RuntimeError('private iterator cleanup')
                def reading(page,read):
                    if events:
                        events.append('later')
                        raise ValueError('private second page')
                    stream=pages(page)
                    next(stream)
                    stream.close()
                def closing(doc,*args):
                    result=close(doc,*args)
                    if events==['iterator']:
                        events.append('source')
                        q['inventoryChecked']=True
                        if exit_mode=='raise':
                            raise RuntimeError('private source cleanup')
                        return exit_mode=='suppress'
                    return result
                def cleanup(amount):
                    if events==['iterator','source']:
                        events.append('store')
                        if mode=='replaced':
                            tmp=self.pdf.with_suffix('.new')
                            tmp.write_bytes(self.pdf.read_bytes())
                            tmp.replace(self.pdf)
                    return shrink(amount)
                with self.subTest(mode=mode,exit=exit_mode),patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(fitz.TOOLS,'store_shrink',cleanup), \
                        patch.object(clauses,'current_scan',return_value=True), \
                        patch.object(se,'preflight_continuations',return_value={1:RENDER}), \
                        patch.object(se,'reviewed_page',side_effect=reading):
                    out=self.run_check(q)
                    if mode=='local' and exit_mode!='raise':
                        self.assertEqual(events,['iterator','source','store','later'])
                        self.assertIn('verify PDF evidence',out['blockers'])
                        continue
                    self.assertEqual(events,['iterator','source','store'])
                    reason=('verify PDF evidence' if mode=='local' else
                            'clause inventory changed during review' if mode=='revoked' else
                            'issuer changed during review')
                    self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))

    def test_deferred_original_loss_stops_later_scans_and_invalidates_intervening_workbook(self):
        from io import BytesIO
        from unittest.mock import patch
        from openpyxl import Workbook
        import scan_evidence as se
        import office_evidence
        # Independent originals share page number 1. The workbook has
        # already been reviewed when deferred reading starts.
        excerpt='All bidders must submit samples.'
        readings={}
        originals={}
        for index,source in enumerate(('alpha','terms','beta','gamma')):
            if source=='terms':
                book=Workbook()
                book.active['A1']=self.request['clauses'][index]['excerpt']
                data=BytesIO()
                book.save(data)
                row=self.install_office(data.getvalue(),'xlsx',index=index,source=source,sheets=book.sheetnames)
                row.update(sheet='Sheet',cell='A1')
                continue
            width=480+index*10
            with fitz.open() as doc,fitz.open() as src:
                page=doc.new_page(width=width,height=320)
                image=src.new_page(width=width,height=320)
                image.insert_text((60,150),excerpt,fontsize=16)
                page.insert_image(page.rect,stream=image.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                payload=doc.tobytes()
            with fitz.open(stream=payload,filetype='pdf') as doc:
                reading=se.read_page(doc[0])
                scan=se.locate(reading,excerpt)
                for key in scan:
                    if key.endswith('Confirmed'):
                        scan[key]=True
            readings[width]=reading
            originals[source]=payload
            row=self.install_office(payload,'pdf',index=index,source=source,pages=1)
            row.update(page=1,excerpt=excerpt,scan=scan)

        open_doc=fitz.open
        size=se.scan_size
        enter=fitz.Document.__enter__
        warnings=fitz.TOOLS.mupdf_warnings
        for mode in ('clean','initial','reopen','withdraw','resize','ocr','revoked-ocr',
                     'open restored','warning raised','warning text','warning withdrawal','clean'):
            q=deepcopy(self.request)
            calls=[]
            reopened=[]
            def entering(doc):
                if mode=='open restored' and reopened:
                    q['inventoryChecked']=True
                return enter(doc)
            def inspect():
                text=warnings()
                if reopened and calls==[480]:
                    if mode=='warning raised':
                        raise RuntimeError('private warning')
                    if mode=='warning text':
                        return 'private warning'
                    if mode=='warning withdrawal':
                        q['inventoryChecked']=False
                        raise RuntimeError('private warning')
                return text
            def opening(*args,**kwargs):
                if kwargs.get('stream')==originals['beta']:
                    if calls:
                        if mode in ('reopen','withdraw'):
                            if mode=='withdraw':
                                q['reviewedSources']['terms']['visual']=False
                            raise RuntimeError('private second open')
                        doc=open_doc(*args,**kwargs)
                        reopened.append(doc)
                        if mode=='open restored':
                            q['inventoryChecked']=False
                        return doc
                    if mode=='initial' and not calls:
                        raise ValueError('synthetic initial problem')
                return open_doc(*args,**kwargs)
            def measure(page,read=se._direct):
                if mode=='resize' and calls==[480,500] and page.rect.width==500:
                    raise ValueError('private late dimensions')
                return size(page,read)
            def replay(page):
                self.assertEqual(office.call_count,1)
                calls.append(int(page.rect.width))
                if calls[-1]==500 and mode in ('ocr','revoked-ocr'):
                    if mode=='revoked-ocr':
                        q['clauses'][0]['reviewed']=1
                    raise RuntimeError('private OCR failure')
                return readings[calls[-1]]
            with self.subTest(mode=mode),patch.object(fitz,'open',side_effect=opening), \
                    patch.object(fitz.Document,'__enter__',entering),patch.object(fitz.TOOLS,'mupdf_warnings',inspect), \
                    patch.object(se,'read_page',side_effect=replay),patch.object(se,'scan_size',side_effect=measure), \
                    patch.object(office_evidence,'citations',wraps=office_evidence.citations) as office:
                out=self.run_check(q)
                if mode=='clean':
                    self.assertEqual(out['blockers'],[])
                    self.assertEqual(calls,[480,500,510])
                elif mode in ('initial','ocr'):
                    self.assertIn('verify PDF evidence',out['blockers'])
                    self.assertEqual(calls,[480,510] if mode=='initial' else [480,500,510])
                    self.assertEqual([r['source'] for r in out['rows'] if r['status']=='review'],['beta'])
                else:
                    self.assertTrue(all(doc.is_closed for doc in reopened))
                    reason='clause inventory' if mode in ('withdraw','revoked-ocr','open restored','warning withdrawal') else 'issuer'
                    self.assertEqual(out,dict(reviewRequired=True,blockers=[reason+' changed during review'],rows=[]))
                    self.assertEqual(calls,[480,500] if mode in ('resize','revoked-ocr') else [480])

    def test_independent_single_preflight_precedes_all_native_pair_ocr(self):
        self.native_triple(True)

    def test_stacked_counter_and_native_pair_keep_independent_originals(self):
        self.native_triple(False,stack=True)

    def check_deferred_cleanup(self,attach,data,extra,quote,proof,replay):
        from io import BytesIO
        from unittest.mock import patch
        from openpyxl import Workbook
        import scan_evidence as se
        import office_evidence
        case=Clauses()
        self.addCleanup(case.doCleanups)
        case.setUp()
        attach(case,data)
        book=Workbook()
        book.active['A1']=case.request['clauses'][4]['excerpt']
        payload=BytesIO()
        book.save(payload)
        office=case.install_office(payload.getvalue(),'xlsx',source='workbook',index=4,sheets=book.sheetnames)
        office.update(sheet='Sheet',cell='A1')
        row=case.install_office(extra,'pdf',pages=1,source='appendix',index=3)
        row.update(page=1,excerpt=quote,scan=deepcopy(proof))
        original_exit=fitz.Document.__exit__
        shrink=fitz.TOOLS.store_shrink
        for stage in ('clean','preflight','exit','cleanup','exit after OCR error','cleanup after OCR error',
                      'withdraw on exit','withdraw on cleanup','late cleanup','model close','model withdraw','clean'):
            q=deepcopy(case.request)
            visits=[]
            def read(page):
                visits.append((len(page.parent),page.number))
                if stage.startswith('model ') and len(visits)==2:
                    if stage=='model withdraw':
                        q['reviewedSources']['workbook']['fullText']=False
                    raise se.ModelCloseError('private temporary document')
                if 'OCR error' in stage and len(visits)==2:
                    raise RuntimeError('private OCR error')
                return replay(page)
            def fail():
                if 'withdraw' in stage:
                    q['reviewedSources']['workbook']['fullText']=False
                raise RuntimeError('private original path')
            def closing(doc,*args):
                pair=len(doc)==3
                result=original_exit(doc,*args)
                if pair and visits and 'exit' in stage:
                    fail()
                return result
            def cleanup(amount):
                result=shrink(amount)
                if (stage=='preflight' and not visits or stage=='late cleanup' and len(visits)==4 or
                        stage in ('cleanup','withdraw on cleanup','cleanup after OCR error') and visits):
                    fail()
                return result
            with self.subTest(stage=stage),patch.object(fitz.Document,'__exit__',closing), \
                    patch.object(fitz.TOOLS,'store_shrink',side_effect=cleanup), \
                    patch.object(office_evidence,'citations',wraps=office_evidence.citations) as office_read, \
                    patch.object(se,'read_page',side_effect=read):
                out=case.run_check(q)
                self.assertEqual(office_read.call_count,0 if stage=='preflight' else 1)
                count=0 if stage=='preflight' else 4 if stage in ('clean','late cleanup') else 2 if 'OCR error' in stage or stage.startswith('model ') else 3
                self.assertEqual(visits,[(3,0),(3,1),(3,2),(1,0)][:count])
                if stage=='clean':
                    self.assertFalse(out['blockers'])
                else:
                    reason='clause inventory changed during review' if 'withdraw' in stage else 'verify PDF evidence'
                    self.assertEqual(out,dict(reviewRequired=True,blockers=[reason],rows=[]))

        # Cleanup may be the last place a different original changes.
        # Exercise both the first preflight and the final deferred exit.
        path=case.folder/(office['sha256']+'.xlsx')
        for stage in ('preflight','first replay','exit','final'):
            for broken in (True,False):
                q=deepcopy(case.request)
                visits=[]
                def replace(amount):
                    result=shrink(amount)
                    target={'preflight':0,'first replay':3,'exit':3,'final':4}[stage]
                    if len(visits)==target:
                        replacement=path.with_suffix('.replacement')
                        replacement.write_bytes(path.read_bytes())
                        replacement.replace(path)
                        if broken:
                            raise RuntimeError('private cache')
                    return result
                def close(doc,*args):
                    result=original_exit(doc,*args)
                    if stage=='exit' and len(visits)==3:
                        raise RuntimeError('private original path')
                    return result
                with self.subTest(stage=stage,broken=broken),patch.object(fitz.Document,'__exit__',close), \
                        patch.object(fitz.TOOLS,'store_shrink',side_effect=replace), \
                        patch.object(office_evidence,'citations',wraps=office_evidence.citations) as office_read, \
                        patch.object(se,'read_page',side_effect=read):
                    out=case.run_check(q)
                    self.assertEqual(out,dict(reviewRequired=True,blockers=['issuer changed during review'],rows=[]))
                    self.assertEqual(len(visits),0 if stage=='preflight' else 4 if stage=='final' else 3)
                    self.assertEqual(office_read.call_count,0 if stage=='preflight' else 1)
        # On the last scan both inputs can be withdrawn together, or
        # independently across document close and native cache cleanup.
        for stage in ('cleanup','exit then cleanup','cleanup then error','terminal'):
            for incomplete in (True,False):
                q=deepcopy(case.request)
                visits=[]
                if incomplete:
                    q['reviewedSources']['workbook']['visual']=False
                def change():
                    replacement=path.with_suffix('.replacement')
                    replacement.write_bytes(path.read_bytes())
                    replacement.replace(path)
                    q['clauses'][0]['reviewed']=False
                def closing(doc,*args):
                    result=original_exit(doc,*args)
                    if stage=='exit then cleanup' and len(visits)==4:
                        q['clauses'][0]['reviewed']=False
                        raise RuntimeError('private file')
                    return result
                def final_cleanup(amount):
                    result=shrink(amount)
                    if stage!='terminal' and len(visits)==4:
                        change()
                        if stage=='cleanup then error':
                            raise RuntimeError('private cache')
                    return result
                matrix=revisions.matrix
                def recheck(*args):
                    result=matrix(*args)
                    if stage=='terminal' and len(visits)==4:
                        change()
                    return result
                def read_last(page):
                    visits.append(page.number)
                    return replay(page)
                with self.subTest(stage=stage,incomplete=incomplete),patch.object(fitz.Document,'__exit__',closing), \
                        patch.object(fitz.TOOLS,'store_shrink',side_effect=final_cleanup), \
                        patch.object(revisions,'matrix',side_effect=recheck) as checks, \
                        patch.object(se,'read_page',side_effect=read_last):
                    out=case.run_check(q)
                    expected=['issuer changed during review']
                    if incomplete:
                        expected.append('verify controlling document')
                    self.assertEqual(visits,[0,1,2,0])
                    self.assertEqual(checks.call_count,2 if stage=='terminal' else 1)
                    self.assertEqual(out,dict(reviewRequired=True,blockers=expected,rows=[]))
        # Failed OCR can withdraw review before a document exit restores
        # the flag. A failed workbook close is fatal even with clean bytes.
        close_book=Workbook.close
        matrix=revisions.matrix
        archive_exit=office_evidence.ZipFile.__exit__
        for mode in ('workbook','workbook revoked','workbook replaced','archive','archive and workbook',
                     'archive restored','archive missing','ocr restored',
                     'ocr missing','terminal error','terminal missing'):
            for incomplete in (False,True):
                q=deepcopy(case.request)
                if incomplete:
                    q['response']['verified']=False
                visits=[]
                saved=path.read_bytes()
                def fail_book(book):
                    close_book(book)
                    if mode.startswith('workbook') or mode in ('archive and workbook','archive restored','archive missing'):
                        if mode not in ('workbook','archive and workbook'):
                            q['clauses'][0]['reviewed']=False
                        if mode=='workbook replaced':
                            path.unlink()
                            path.write_bytes(saved)
                        raise RuntimeError('private workbook')
                def exit_archive(archive,*args):
                    result=archive_exit(archive,*args)
                    if mode.startswith('archive'):
                        q['clauses'][0]['reviewed']=True
                        if mode=='archive missing':
                            path.unlink()
                        raise RuntimeError('private archive')
                    return result
                def fail_scan(page):
                    visits.append(page.number)
                    if mode.startswith('ocr') and len(visits)==2:
                        q['clauses'][0]['reviewed']=False
                        if mode=='ocr missing':
                            path.unlink()
                        raise RuntimeError('private OCR')
                    return replay(page)
                def restore(doc,*args):
                    result=original_exit(doc,*args)
                    if mode.startswith('ocr') and len(visits)==2:
                        q['clauses'][0]['reviewed']=True
                        if not path.exists():
                            path.write_bytes(saved)
                    return result
                def final(*args):
                    if mode.startswith('terminal') and visits:
                        q['clauses'][0]['reviewed']=False
                        if mode=='terminal missing':
                            path.unlink()
                        raise RuntimeError('private matrix')
                    return matrix(*args)
                with self.subTest(mode=mode,incomplete=incomplete),patch.object(Workbook,'close',fail_book), \
                        patch.object(office_evidence.ZipFile,'__exit__',exit_archive), \
                        patch.object(fitz.Document,'__exit__',restore),patch.object(se,'read_page',side_effect=fail_scan), \
                        patch.object(revisions,'matrix',side_effect=final):
                    try:
                        out=case.run_check(q)
                        reason={'archive':'verify Office evidence','archive and workbook':'verify Office evidence',
                                'archive restored':'clause inventory changed during review',
                                'workbook':'verify Office evidence','workbook revoked':'clause inventory changed during review',
                                'ocr restored':'clause inventory changed during review'}.get(mode,'issuer changed during review')
                        expected=[reason]
                        if incomplete:
                            expected.append('verify response route and deadline')
                        self.assertEqual(visits,[] if mode.startswith(('workbook','archive')) else [0,1] if mode.startswith('ocr') else [0,1,2,0])
                        self.assertEqual(out,dict(reviewRequired=True,blockers=expected,rows=[]))
                    finally:
                        if not path.exists():
                            path.write_bytes(saved)
        q=deepcopy(case.request)
        q['response']['verified']=False
        with patch.object(fitz.TOOLS,'store_shrink',side_effect=RuntimeError('private path')), \
                patch.object(se,'read_page') as ocr:
            out=case.run_check(q)
            self.assertEqual(out,dict(reviewRequired=True,
                blockers=['verify PDF evidence','verify response route and deadline'],rows=[]))
            ocr.assert_not_called()

    def native_triple(self,separate,stack=False):
        import scan_evidence as se
        from unittest.mock import patch
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.',
               'The supplier must deliver all goods\nto the warehouse on the required date.',
               'Each bidder must submit a product sample\nfor evaluation before the stated deadline.']
        def build(damaged):
            with fitz.open() as doc:
                for n in range(3):
                    page=doc.new_page(width=520,height=250)
                    with fitz.open() as tmp:
                        body=tmp.new_page(width=520,height=200)
                        if n:
                            body.insert_text((30,38),terms[2*n-1],fontsize=17)
                        if n<2:
                            body.insert_text((30,151),terms[2*n],fontsize=17)
                        pix=body.get_pixmap(matrix=fitz.Matrix(3,3))
                        page.insert_image(fitz.Rect(0,25,520,225),stream=pix.tobytes('png'))
                    page.insert_text((30,17),'General Conditions',fontsize=16)
                    page.insert_text((250,244),'Additional Terms',fontsize=16)
                    if damaged and n==2 and not separate:
                        # The text trace and the source raster stay intact.
                        # Only the bottom of the last printed line is lost.
                        ref=page.get_contents()[-1]
                        doc.update_stream(ref,b'q 0 10 520 240 re W n '+doc.xref_stream(ref)+b' Q')
                if separate:
                    page=doc.new_page(width=480,height=220)
                    with fitz.open() as tmp:
                        body=tmp.new_page(width=480,height=220)
                        body.insert_text((32,80),'Synthetic clause for bidder',fontsize=18)
                        if damaged:
                            body.insert_text((32,198),'Except on weekends.',fontsize=18)
                        pix=body.get_pixmap(matrix=fitz.Matrix(3,3))
                        page.insert_image(page.rect,stream=pix.tobytes('png'))
                    if damaged:
                        ref=page.get_contents()[0]
                        doc.update_stream(ref,b'q 0 45 480 175 re W n '+doc.xref_stream(ref)+b' Q')
                return doc.tobytes(deflate=True)
        data=build(False)
        with fitz.open(stream=data,filetype='pdf') as doc:
            pages=[(se.read_page(p),se.scan_size(p)) for p in doc]
        quotes=['\f'.join(terms[:2]),'\f'.join(terms[2:]),terms[1]]
        scans=[se.continuation(pages[n:n+2],n+1,quotes[n],len(pages)) for n in range(2)]
        scans.append(se.locate(pages[1][0],quotes[2]))
        if separate:
            quotes.append('Synthetic clause for bidder')
            scans.append(se.locate(pages[3][0],quotes[-1]))
        for scan in scans:
            for part in [scan]+scan.get('pages',[]):
                for key in part:
                    if key.endswith('Confirmed'):
                        part[key]=True
        def attach(case,original):
            unit=case.install_office(original,'pdf',pages=len(pages))
            for i,row in enumerate(case.request['clauses'][:len(scans)]):
                row.update(source='form',sha256=unit['sha256'],excerpt=quotes[i],page=4 if i==3 else min(2,i+1),scan=deepcopy(scans[i]))
                if i<2:
                    row['nextPage']=i+2
        if stack:
            # A separate controlling file starts at page one too. Never
            # reuse its counters, panel geometry or proofs across originals.
            def stacked(mode):
                with fitz.open() as doc:
                    page=doc.new_page(width=480,height=300)
                    for n,title in enumerate(['All sizes required','Synthetic clause for bidder']):
                        with fitz.open() as tmp:
                            panel=tmp.new_page(width=480,height=120)
                            panel.insert_text((32,72),title,fontsize=18)
                            if n and mode:
                                panel.insert_text((32,109),'Except on weekends.',fontsize=15)
                            y=10+n*130
                            page.insert_image(fitz.Rect(0,y,480,y+120),stream=panel.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                    if mode=='clip':
                        ref=page.get_contents()[-1]
                        doc.update_stream(ref,b'q 0 73 480 227 re W n '+doc.xref_stream(ref)+b' Q')
                    page.add_freetext_annot(fitz.Rect(180,270,300,292),'Page 1 of 1',fontsize=11)
                    return doc.tobytes()
            clean=stacked(None)
            with fitz.open(stream=clean,filetype='pdf') as doc:
                reference=se.read_page(doc[0])
            quote='Synthetic clause for bidder'
            proof=se.locate(reference,quote)
            self.assertEqual(proof['panel'],2)
            for key in proof:
                if key.endswith('Confirmed'):
                    proof[key]=True
            for mode in ('clip','change',None):
                case=Clauses()
                self.addCleanup(case.doCleanups)
                case.setUp()
                attach(case,data)
                row=case.install_office(stacked(mode) if mode else clean,'pdf',pages=1,source='appendix',index=3)
                row.update(page=1,excerpt=quote,scan=deepcopy(proof))
                def replay(p):
                    if len(p.parent)==1:
                        return reference
                    return pages[p.number][0]
                if not mode:
                    self.check_deferred_cleanup(attach,data,clean,quote,proof,replay)
                    # The printed scan body is read after OCR. A change
                    # here must prevent binding its proof or returning any
                    # earlier rows, including those from another original.
                    for replace in (False,True):
                        q=deepcopy(case.request)
                        path=case.folder/'issuer.json'
                        visits=[]
                        original_page=se.read_page
                        def body_digest(samples):
                            value=sha256(samples)
                            if isinstance(samples,memoryview):
                                visits.append('digest')
                                q['clauses'][0]['reviewed']=False
                                if replace:
                                    path.write_bytes(path.read_bytes())
                            return value
                        def printed(p):
                            if len(p.parent)!=1:
                                return replay(p)
                            with patch.object(se,'sha256',side_effect=body_digest), \
                                    patch.object(se.subprocess,'run') as engine, \
                                    patch.object(se,'ink_binding') as binding:
                                engine.return_value.stdout=b'level\ttext\n'
                                try:
                                    return original_page(p)
                                finally:
                                    visits.append((engine.call_count,binding.call_count))
                        with self.subTest(printed_body=replace),patch.object(se,'read_page',side_effect=printed):
                            out=case.run_check(q)
                            reason='issuer' if replace else 'clause inventory'
                            self.assertEqual(visits,['digest',(1,0)])
                            self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']))
                with patch.object(se,'read_page',side_effect=replay) as ocr:
                    for reverse in (False,True):
                        if reverse:
                            case.request['clauses'].reverse()
                        ocr.reset_mock()
                        out=case.run_check()
                        self.assertEqual(ocr.call_count,3 if mode else 4)
                        self.assertEqual('verify PDF evidence' in out['blockers'],mode=='clip')
                        self.assertTrue(all(r['status']!='review' for r in out['rows'] if r['source']=='form'))
                        self.assertEqual([r['status'] for r in out['rows'] if r['source']=='appendix'],
                                         ['review' if mode else 'supported'])
                        self.assertNotIn(quote,json.dumps(out))
                    if not mode:
                        for flag in ('printedCounterConfirmed','allPanelsConfirmed','reviewed'):
                            q=deepcopy(case.request)
                            appendix=next(c for c in q['clauses'] if c['source']=='appendix')
                            if flag=='reviewed':
                                appendix[flag]=False
                            else:
                                appendix['scan'][flag]=False
                            ocr.reset_mock()
                            out=case.run_check(q)
                            self.assertTrue(out['blockers'])
                            self.assertEqual(ocr.call_count,3)
                            self.assertTrue(all(r['status']!='review' for r in out['rows'] if r['source']=='form'))
                            self.assertEqual([r['status'] for r in out['rows'] if r['source']=='appendix'],['review'])
                        # Revoke both edges. The shared single and independent
                        # stack must each use their own original, once.
                        q=deepcopy(case.request)
                        for c in q['clauses']:
                            if 'nextPage' in c:
                                c['reviewed']=False
                        ocr.reset_mock()
                        out=case.run_check(q)
                        self.assertEqual(ocr.call_count,2)
                        self.assertEqual(sum(r['blocker']=='renew clause review' for r in out['rows']),2)
                        self.assertEqual([r['status'] for r in out['rows'] if r['source']=='appendix'],['supported'])
                    if not mode:
                        # A withdrawn review on a different original can
                        # invalidate a previously checked native margin.
                        # No earlier OCR may run before this last preflight.
                        original=se.native_margins
                        # A later margin operation or model close can
                        # restore a flag before the outer call returns.
                        from contextlib import ExitStack
                        for boundary in ('images','trace','first glyph','model','model error','both','close error','exit both','enter both','clean'):
                            q=deepcopy(case.request)
                            path=case.folder/'issuer.json'
                            saved=path.read_bytes()
                            flag=next(c for c in q['clauses'] if c['source']=='form')
                            seen=[]
                            def observe(name):
                                if seen and flag['reviewed'] is False:
                                    flag['reviewed']=True
                                seen.append(name)
                                if name=='close' and boundary=='close error':
                                    raise RuntimeError('private native cleanup')
                                if (name==boundary or name=='model' and boundary=='model error' or
                                        name=='first glyph' and boundary=='both' or
                                        name=='enter' and boundary=='enter both' or
                                        name=='close' and boundary=='exit both'):
                                    flag['reviewed']=False
                                    if boundary in ('both','enter both','exit both'):
                                        path.write_bytes(saved)
                                    if boundary=='exit both':
                                        raise RuntimeError('private native cleanup')
                                    if boundary=='model error':
                                        raise RuntimeError('private model render')
                            def watch(fn,name):
                                def call(*args,**kwargs):
                                    value=fn(*args,**kwargs)
                                    observe('next glyph' if name=='first glyph' and name in seen else name)
                                    return value
                                return call
                            def inspect(*args):
                                if seen:
                                    return original(*args)
                                with ExitStack() as hooks:
                                    if boundary=='enter both':
                                        hooks.enter_context(patch.object(fitz.Document,'__enter__',watch(fitz.Document.__enter__,'enter')))
                                    for kind,method,name in [(fitz.Page,'get_images','images'),
                                                             (fitz.Page,'get_texttrace','trace'),
                                                             (fitz.Page,'insert_text','first glyph'),
                                                             (fitz.Page,'get_pixmap','model'),
                                                             (fitz.Document,'__exit__','close')]:
                                        hooks.enter_context(patch.object(kind,method,watch(getattr(kind,method),name)))
                                    return original(*args)
                            ocr.reset_mock()
                            with self.subTest(boundary=boundary),patch.object(se,'native_margins',side_effect=inspect):
                                out=case.run_check(q)
                                if boundary=='clean':
                                    self.assertEqual(ocr.call_count,4)
                                    self.assertEqual(seen,['images','trace','first glyph','next glyph','model','close'])
                                else:
                                    ocr.assert_not_called()
                                    reason='issuer' if boundary.endswith('both') else 'clause inventory'
                                    blocker='verify PDF evidence' if boundary=='close error' else reason+' changed during review'
                                    self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[blocker]))
                                    stop={'both':'first glyph','model error':'model','enter both':'enter',
                                          'exit both':'close','close error':'close'}.get(boundary,boundary)
                                    self.assertEqual(seen[seen.index(stop)+1:],[] if stop in ('images','trace','close') else ['close'])
                        panels=se.verify_panels
                        for stage in ('margin','appendix','failed appendix'):
                            for kind in ('typed','issuer','both'):
                                q=deepcopy(case.request)
                                path=case.folder/'issuer.json'
                                saved=path.read_bytes()
                                visits=[]
                                def revoke():
                                    if kind in ('typed','both'):
                                        next(c for c in q['clauses'] if c['source']=='form')['reviewed']=1
                                    if kind in ('issuer','both'):
                                        path.write_bytes(saved)
                                def margin(*args):
                                    value=original(*args)
                                    visits.append(args[0].number)
                                    if stage=='margin':
                                        revoke()
                                    return value
                                def raster(*args):
                                    value=panels(*args)
                                    if len(args[0].parent)==1 and stage!='margin':
                                        revoke()
                                        if stage=='failed appendix':
                                            raise ValueError('private panel')
                                    return value
                                ocr.reset_mock()
                                with patch.object(se,'native_margins',side_effect=margin), \
                                        patch.object(se,'verify_panels',side_effect=raster), \
                                        patch.object(fitz.TOOLS,'store_shrink',wraps=fitz.TOOLS.store_shrink) as shrink:
                                    out=case.run_check(q)
                                reason='issuer' if kind!='typed' else 'clause inventory'
                                self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']))
                                self.assertEqual(len(visits),1 if stage=='margin' else 3)
                                ocr.assert_not_called()
                                self.assertGreaterEqual(shrink.call_count,1)
                        # A failed read of the second original must not
                        # inherit any of the first file's already read rows
                        # if either authority changed during the failure.
                        q=deepcopy(case.request)
                        calls=[]
                        def failed(page):
                            calls.append(len(page.parent))
                            if len(page.parent)==1:
                                next(c for c in q['clauses'] if c['source']=='form')['reviewed']=False
                                path.write_bytes(saved)
                                raise ValueError('private read failure')
                            return replay(page)
                        with patch.object(se,'read_page',side_effect=failed), \
                                patch.object(fitz.TOOLS,'store_shrink',wraps=fitz.TOOLS.store_shrink) as shrink:
                            out=case.run_check(q)
                        self.assertEqual(calls,[3,3,3,1])
                        self.assertEqual(shrink.call_count,4)
                        self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=['issuer changed during review']))
                        ocr.reset_mock()
                        self.assertFalse(case.run_check()['blockers'])
                        self.assertEqual(ocr.call_count,4)
                        # A deferred page must match both its original
                        # bounds and render even after earlier OCR succeeded.
                        load=fitz.Document.__getitem__
                        regular=revisions.read_regular
                        appendix=case.folder/(row['sha256']+'.pdf')
                        for stage in ('bytes','unreadable','bounds','index','lookup','render'):
                            q=deepcopy(case.request)
                            calls=[]
                            def reread(p,*args,**kwargs):
                                value=regular(p,*args,**kwargs)
                                if stage=='unreadable' and len(calls)==3 and p==appendix:
                                    raise OSError('private read')
                                if stage=='bytes' and len(calls)==3 and p==appendix:
                                    return value+b' changed'
                                return value
                            def lookup(doc,n):
                                page=load(doc,n)
                                if len(doc)==1 and len(calls)==3:
                                    if stage=='index':
                                        raise IndexError('private page')
                                    if stage=='lookup':
                                        q['clauses'][0]['reviewed']=1
                                    if stage=='bounds':
                                        page.set_cropbox(fitz.Rect(0,0,480,280))
                                return page
                            def replay_late(page):
                                calls.append(len(page.parent))
                                value=replay(page)
                                if len(page.parent)==1 and stage=='render':
                                    return ('0'*64,*value[1:])
                                return value
                            with patch.object(revisions,'read_regular',side_effect=reread), \
                                    patch.object(fitz.Document,'__getitem__',lookup), \
                                    patch.object(se,'read_page',side_effect=replay_late), \
                                    patch.object(fitz.TOOLS,'store_shrink',wraps=fitz.TOOLS.store_shrink) as shrink:
                                out=case.run_check(q)
                            reason='clause inventory' if stage=='lookup' else 'issuer'
                            self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']),stage)
                            self.assertEqual(calls,[3,3,3]+([1] if stage=='render' else []),stage)
                            self.assertEqual(shrink.call_count,4)
                        ocr.reset_mock()
                        self.assertFalse(case.run_check()['blockers'])
                        self.assertEqual(ocr.call_count,4)
            return
        attach(self,data)
        with patch.object(se,'read_page',wraps=se.read_page) as ocr:
            self.assertFalse(self.run_check()['blockers'])
            self.assertEqual(ocr.call_count,len(pages))
        if not separate:
            # A stale edge must not schedule either page by itself.
            # Keep OCR for a shared page only under an independent proof.
            for reason in ('render','excerpt','order','page','dimensions','proof','original','revoked','party','header'):
                q=deepcopy(self.request)
                left,right,single=q['clauses'][:3]
                if reason=='revoked':
                    left['reviewed']=1
                if reason=='party':
                    left['entities']=dict(left['entities'],manufacturer='replaced')
                if reason=='header':
                    left['scan']['pages'][1]['headerConfirmed']=False
                if reason=='render':
                    left['scan']['pages'][1]['renderHash']='0'*64
                if reason=='excerpt':
                    left['excerpt']+=' on weekends'
                if reason=='order':
                    left['scan']['pages'].reverse()
                if reason=='page':
                    left['scan']['pages'][0]['page']=True
                if reason=='dimensions':
                    left['scan']['dimensions'][0]+=1
                if reason=='proof':
                    left['scan']['sequenceConfirmed']=1
                if reason=='original':
                    left['sha256']='0'*64
                for reverse in (False,True):
                    if reverse:
                        q['clauses'].reverse()
                    seen=[]
                    def replay(p):
                        seen.append(p.number)
                        return pages[p.number][0]
                    with patch.object(se,'read_page',side_effect=replay):
                        out=self.run_check(q)
                    self.assertEqual(sorted(seen),[1,2],reason)
                    statuses={r['id']:r['status'] for r in out['rows']}
                    self.assertEqual(statuses[left['id']],'review')
                    self.assertNotEqual(statuses[right['id']],'review')
                    self.assertNotEqual(statuses[single['id']],'review')
                    self.assertNotIn(terms[0],json.dumps(out))
            # A nested confirmation can be withdrawn after both edges
            # have replayed, while the final issuer revision is checked.
            # Never attach a passing digest to the newly revoked input.
            real_matrix=revisions.matrix
            for page in (0,1):
                for edge in (0,1):
                    q=deepcopy(self.request)
                    seen=[]
                    def final_review(*args,**kwargs):
                        matrix=real_matrix(*args,**kwargs)
                        if seen:
                            q['clauses'][edge]['scan']['pages'][page]['visualConfirmed']=1
                        return matrix
                    def replay(p):
                        seen.append(p.number)
                        return pages[p.number][0]
                    with patch.object(revisions,'matrix',side_effect=final_review), patch.object(se,'read_page',side_effect=replay):
                        result=self.run_check(q)
                    self.assertEqual(sorted(seen),[0,1,2])
                    self.assertEqual(result,dict(reviewRequired=True,rows=[],blockers=['clause inventory changed during review']))
            with patch.object(se,'read_page',side_effect=lambda p:pages[p.number][0]) as fresh:
                self.assertFalse(self.run_check()['blockers'])
                self.assertEqual(fresh.call_count,3)
            # A metadata-only change leaves every rendered pixel intact.
            # Existing review hashes must still name this exact original.
            with fitz.open(stream=data,filetype='pdf') as doc:
                doc.set_metadata({'subject':'different original'})
                alternate=doc.tobytes(deflate=True)
            case=Clauses()
            self.addCleanup(case.doCleanups)
            case.setUp()
            attach(case,alternate)
            before=sha256(data).hexdigest()
            self.assertNotEqual(before,sha256(alternate).hexdigest())
            for r in case.request['clauses'][:3]:
                r['sha256']=before
            with patch.object(se,'read_page') as ocr:
                out=case.run_check()
                ocr.assert_not_called()
                self.assertEqual([r['status'] for r in out['rows'] if r['source']=='form'],['review']*3)
            case.request['clauses'][2]['sha256']=sha256(alternate).hexdigest()
            with patch.object(se,'read_page',return_value=pages[1][0]) as ocr:
                out=case.run_check()
                self.assertEqual(ocr.call_count,1)
                self.assertEqual([r['status']=='review' for r in out['rows'] if r['source']=='form'],[True,True,False])
        bad=build(True)
        with fitz.open(stream=bad,filetype='pdf') as doc:
            se.preflight_continuation(doc,1)
            if separate:
                se.preflight_continuations(doc,[1,2])
                pix=doc[3].get_pixmap(matrix=fitz.Matrix(3,3))
                self.assertEqual(sha256(pix.tobytes('png')).hexdigest(),pages[3][0][0])
            else:
                with self.assertRaisesRegex(ValueError,'review printed margin'):
                    se.preflight_continuations(doc,[1,2])
        broken=Clauses()
        self.addCleanup(broken.doCleanups)
        broken.setUp()
        attach(broken,bad)
        with patch.object(se,'read_page') as ocr:
            for reverse in (False,True):
                if reverse:
                    broken.request['clauses'].reverse()
                result=broken.run_check()
                self.assertIn('verify PDF evidence',result['blockers'])
                self.assertEqual([r['status'] for r in result['rows'] if r['source']=='form'],['review']*len(scans))
            ocr.assert_not_called()
        with patch.object(se,'read_page',wraps=se.read_page) as ocr:
            self.assertFalse(self.run_check()['blockers'])
            self.assertEqual(ocr.call_count,len(pages))

        if separate:
            # A valid pair cannot confirm the independent single.
            self.request['clauses'][3]['scan']['visualConfirmed']=False
            with patch.object(se,'read_page',side_effect=lambda p:pages[p.number][0]):
                result=self.run_check()
                self.assertTrue(result['blockers'])
                self.assertEqual(result['rows'][3]['status'],'review')

    def test_second_page_clipped_final_term_blocks_both_pages_before_ocr(self):
        import scan_evidence as se
        from unittest.mock import patch
        import subprocess
        import sys
        excerpt='Synthetic clause for bidder\funless waived in writing'
        scale=fitz.Matrix(3,3)
        def make(style,clip):
            with fitz.open() as doc:
                for i,part in enumerate(excerpt.split('\f')):
                    top,bottom=(0,300) if style=='plain' else (15,265) if style=='printed' else (0,260)
                    page=doc.new_page(width=480,height=300)
                    with fitz.open() as src:
                        raster=src.new_page(width=480,height=bottom-top)
                        raster.insert_text((32,44 if i else 225),part,fontsize=16)
                        if clip and i:
                            raster.insert_text((32,bottom-top-8),'Except for sealed cartons.',fontsize=14)
                        page.insert_image(fitz.Rect(0,top,480,bottom),stream=raster.get_pixmap(matrix=scale).tobytes('png'))
                    if clip and i:
                        ref=page.get_contents()[0]
                        rect=('0 %d 480 300 re W n '%(300-bottom+36)).encode()
                        doc.update_stream(ref,b'q '+rect+doc.xref_stream(ref)+b' Q')
                    if style=='printed':
                        page.add_freetext_annot(fitz.Rect(180,272,300,294),f'Page {i+1} of 2',fontsize=11)
                    if style=='native':
                        page.insert_text((180,288),f'Page {i+1} of 2',fontsize=11)
                return doc.tobytes()
        for style in ('plain','printed','native'):
            with self.subTest(style=style):
                data=make(style,True)
                with fitz.open(stream=data,filetype='pdf') as doc,fitz.open(stream=make(style,False),filetype='pdf') as clean:
                    se.preflight_continuation(clean,1)
                    self.assertEqual(doc[1].get_pixmap(matrix=scale).samples,clean[1].get_pixmap(matrix=scale).samples)
                    self.assertEqual(doc[1].get_image_info()[0]['bbox'],clean[1].get_image_info()[0]['bbox'])
                    with self.assertRaises(ValueError):
                        se.preflight_continuation(doc,1)
                case=Clauses()
                self.addCleanup(case.doCleanups)
                case.setUp()
                row=case.install_office(data,'pdf',pages=2)
                row.update(page=1,nextPage=2,excerpt=excerpt,scan={})
                with patch('scan_evidence.subprocess.run') as ocr:
                    self.assertIn('bidder',case.run_check()['missing'])
                    ocr.assert_not_called()
                path=case.folder/(row['sha256']+'.pdf')
                result=subprocess.run([sys.executable,str(Path(se.__file__)),str(path),'1','--continuation'],
                                      input=excerpt.encode(),capture_output=True,timeout=30)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse(result.stdout)
                self.assertEqual(result.stderr.strip(),b'Review original scan manually')

    def test_stacked_printed_pages_bind_every_panel_but_never_continue(self):
        import scan_evidence as se
        from unittest.mock import patch
        def raster(text):
            with fitz.open() as tmp:
                p=tmp.new_page(width=480,height=120)
                p.insert_text((32,72),text,fontsize=18)
                return p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
        top=raster('Synthetic clause for bidder')
        bottom=raster('All sizes required')
        changed=raster('Only one size required')
        with fitz.open() as doc:
            for n,image in enumerate([bottom,bottom,changed],1):
                page=doc.new_page(width=480,height=300)
                page.insert_image(fitz.Rect(0,140,480,260),stream=image)
                page.insert_image(fitz.Rect(0,10,480,130),stream=top)
                page.add_freetext_annot(fitz.Rect(180,270,300,292),f'Page {n} of 3',fontsize=11)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            results=[se.read_page(p) for p in doc]
            hashes=[r[2]['bodyHash'] for r in results]
            self.assertEqual(hashes[0],hashes[1])
            self.assertNotEqual(hashes[0],hashes[2])
            with self.assertRaisesRegex(ValueError,'review continuation panels'):
                se.numbered_body(results[0],se.scan_size(doc[0]),1)
        excerpt='All sizes required'
        candidate=se.locate(results[0],excerpt)
        self.assertEqual(candidate['panel'],2)
        for key in ('allPanelsConfirmed','printedCounterConfirmed','adjacentTextConfirmed',
                    'transcriptionConfirmed','visualConfirmed'):
            self.assertIs(candidate[key],False)
            candidate[key]=True
        self.assertTrue(se.confirmed(results[0],excerpt,candidate))
        self.assertFalse(se.confirmed(results[2],excerpt,candidate))
        row=self.install_office(data,'pdf',pages=3)
        row.update(page=1,nextPage=2,excerpt=excerpt+'\fSynthetic clause for bidder',scan=candidate)
        with patch('scan_evidence.subprocess.run') as ocr:
            self.assertIn('bidder',self.run_check()['missing'])
            ocr.assert_not_called()

    def test_continuation_with_verified_printed_footers(self):
        self.check_printed_sequence(False)

    def test_continuation_with_verified_printed_headers(self):
        self.check_printed_sequence(True)

    def check_printed_sequence(self,header):
        import scan_evidence as se
        excerpt='Synthetic clause for bidder\funless waived in writing'
        with fitz.open() as doc:
            for i,(y,part) in enumerate(zip((214,30) if header else (214,45),excerpt.split('\f')),1):
                with fitz.open() as tmp:
                    p=tmp.new_page(width=480,height=250)
                    p.insert_text((32,y),part,fontsize=18)
                    image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
                page=doc.new_page(width=480,height=300)
                box=fitz.Rect(0,35,480,285) if header else fitz.Rect(0,15,480,265)
                page.insert_image(box,stream=image)
                margin=fitz.Rect(180,6,300,28) if header else fitz.Rect(180,272,300,294)
                page.add_freetext_annot(margin,f'Page {i} of 2',fontsize=11)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            pair=[(se.read_page(p),se.scan_size(p)) for p in doc]
        row=self.install_office(data,'pdf',pages=2)
        candidate=se.continuation(pair,1,excerpt)
        self.assertNotIn('waived',json.dumps(candidate))
        self.assertFalse(se.confirmed_continuation(pair,1,excerpt,candidate))
        candidate.update(sequenceConfirmed=True,continuationConfirmed=True,qualifiersConfirmed=True)
        for item in candidate['pages']:
            self.assertFalse(item['printedCounterConfirmed'])
            item.update(printedCounterConfirmed=True,adjacentTextConfirmed=True,
                        visualConfirmed=True,transcriptionConfirmed=True)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=candidate)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        for i in (0,1):
            for field in ('printedCounterConfirmed','adjacentTextConfirmed','visualConfirmed','transcriptionConfirmed'):
                changed=deepcopy(candidate)
                changed['pages'][i][field]=1
                self.assertFalse(se.confirmed_continuation(pair,1,excerpt,changed))
        # Replacing the lower edge or body digest of a cached second
        # page must not produce a fresh locator for identical OCR words.
        for change in ('edge','body','same edges'):
            altered=deepcopy(pair)
            bounds=altered[1][0][2]
            if change=='body':
                bounds['bodyHash']='0'*64
            else:
                bounds['panels'][0][3]-=3
                if change=='same edges':
                    altered[0][0][2]['panels'][0][3]-=3
            with self.assertRaises(ValueError):
                se.locate(altered[1][0],excerpt.split('\f')[1])
            with self.assertRaises(ValueError):
                se.continuation(altered,1,excerpt)
            self.assertFalse(se.confirmed_continuation(altered,1,excerpt,candidate))
        for change in ('total','page','panel','duplicate','extra','counter','uncertain','offset','order','overlap','joined','skipped'):
            bad=deepcopy(pair)
            _,lines,bounds=bad[1][0]
            marker=lines[0 if header else -1]
            if change=='order':
                lines.reverse()
            elif change=='overlap':
                marker[1]=(*marker[1][:2],marker[0][2],*marker[1][3:])
            elif change=='joined':
                marker[0]=(*marker[0][:6],lines[-1 if header else 0][0][6])
            elif change=='skipped':
                lines.insert(1,[('unless',98,96,112,180,138,(1,3,1,1,1))])
            elif change in ('total','page'):
                bounds['pagination'][change]+=1
            elif change=='panel':
                bounds['panels'].append(bounds['panels'][0])
            elif change=='duplicate':
                bounds['bodyHash']=bad[0][0][2]['bodyHash']
            elif change=='extra':
                lines.append([('unless',99,550,820,580,840,(1,3,1,1,1))])
            elif change=='offset':
                bounds['pagination']['rect'][0]+=2
            elif change=='uncertain':
                marker[0]=('Page',84,*marker[0][2:])
            else:
                marker[1]=('1',*marker[1][1:])
            with self.assertRaises(ValueError):
                se.continuation(bad,1,excerpt)
        with self.assertRaises(ValueError):
            se.continuation(pair,2,excerpt)
        with self.assertRaises(ValueError):
            se.continuation(pair,1,excerpt.replace('unless ',''))
        with self.assertRaises(ValueError):
            se.continuation([pair[0],(pair[1][0][:2],pair[1][1])],1,excerpt)

    def test_continuation_with_intervening_native_footer_and_header(self):
        import scan_evidence as se
        texts=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(texts)
        def page(doc,i,x=30,y=None,marker=None,body=None):
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=420)
                src.insert_text((x,y or (60 if i else 355)),body or texts[i],fontsize=17)
                p=doc.new_page(width=520,height=480)
                region=fitz.Rect(0,60,520,480) if i else fitz.Rect(0,0,520,420)
                p.insert_image(region,stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                p.insert_text((30,36) if i else (250,456),
                              marker or ('Sample Exceptions' if i else 'General Conditions'),fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with fitz.open() as doc:
            pair=[page(doc,0),page(doc,1)]
            data=doc.tobytes()
        candidate=se.continuation(pair,1,excerpt)
        self.assertNotIn('waiver',json.dumps(candidate))
        self.assertFalse(candidate['marginTransitionConfirmed'])
        self.assertFalse(se.confirmed_continuation(pair,1,excerpt,candidate))
        review=deepcopy(candidate)
        for part in [review]+review['pages']:
            for key in part:
                if key.endswith('Confirmed'):
                    self.assertIs(part[key],False)
                    part[key]=True
        self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review))
        for index,part in enumerate([review]+review['pages']):
            for key in part:
                if key.endswith('Confirmed'):
                    copy=deepcopy(review)
                    ([copy]+copy['pages'])[index][key]=False
                    self.assertFalse(se.confirmed_continuation(pair,1,excerpt,copy))
        row=self.install_office(data,'pdf',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        self.assertNotIn('waiver',json.dumps(checked))
        changed=deepcopy(pair)
        changed[0][0][1].pop()
        for bad in [pair[::-1],changed,[pair[0],pair[0]]]:
            self.assertFalse(se.confirmed_continuation(bad,1,excerpt,review))
        with fitz.open() as doc:
            for options in [dict(x=80),dict(y=110),dict(marker='Page Two'),dict(body=texts[0])]:
                with self.subTest(options=options):
                    other=page(doc,1,**options)
                    with self.assertRaises(ValueError):
                        se.continuation([pair[0],other],1,texts[0]+'\f'+options.get('body',texts[1]))
            revised=page(doc,1,marker='Other Exceptions')
            self.assertFalse(se.confirmed_continuation([pair[0],revised],1,excerpt,review))

    def test_continuation_replays_four_independent_native_lines(self):
        import scan_evidence as se
        texts=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(texts)
        def framed(doc,i,header='General Conditions',footer='Additional Terms',top=50):
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=420)
                src.insert_text((30,60 if i else 355),texts[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,top,520,420+top),
                               stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                p.insert_text((30,34),header,fontsize=16)
                p.insert_text((250,504),footer,fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with fitz.open() as doc:
            pair=[framed(doc,0),framed(doc,1)]
            data=doc.tobytes()
        review=se.continuation(pair,1,excerpt)
        self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review))
        self.assertNotIn('Conditions',json.dumps(review))
        self.assertNotIn('waiver',json.dumps(review))
        for part in [review]+review['pages']:
            for key in part:
                if key.endswith('Confirmed'):
                    self.assertIs(part[key],False)
                    part[key]=True
        self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review))
        for index,page in enumerate(review['pages']):
            self.assertTrue(page['headerConfirmed'] and page['footerConfirmed'])
            for key in page:
                if key.endswith('Confirmed'):
                    altered=deepcopy(review)
                    altered['pages'][index][key]=False
                    self.assertFalse(se.confirmed_continuation(pair,1,excerpt,altered))
            for edge in (0,-1):
                altered=deepcopy(pair)
                altered[index][0][1].pop(edge)
                self.assertFalse(se.confirmed_continuation(altered,1,excerpt,review))
        with fitz.open() as doc:
            for i,change in [(0,dict(header='Page One')),(1,dict(footer='Page Two')),(1,dict(top=52))]:
                altered=pair.copy()
                altered[i]=framed(doc,i,**change)
                with self.assertRaises(ValueError):
                    se.continuation(altered,1,excerpt)
            revised=framed(doc,1,footer='Other Terms')
            self.assertFalse(se.confirmed_continuation([pair[0],revised],1,excerpt,review))
        with self.assertRaises(ValueError):
            se.continuation(pair,1,excerpt.replace('Only the buyer ',''))
        row=self.install_office(data,'pdf',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        row['scan']['pages'][0]['headerConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_mixed_native_margins_require_three_bound_lines_and_shared_raster_edges(self):
        import scan_evidence as se
        texts=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(texts)

        def page(doc,i,both,drift=0):
            top=50 if both or i else 0
            bottom=470 if both or not i else 520
            if both:
                if i:
                    bottom-=drift
                else:
                    top+=drift
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=bottom-top)
                src.insert_text((30,60 if i else bottom-top-65),texts[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,top,520,bottom),
                               stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                if top:
                    p.insert_text((30,34),'General Conditions',fontsize=16)
                if bottom<520:
                    p.insert_text((250,504),'Additional Terms',fontsize=16)
                return se.read_page(p),se.scan_size(p)

        for double in (0,1):
            with self.subTest(double=double),fitz.open() as doc:
                pair=[page(doc,i,i==double) for i in (0,1)]
                data=doc.tobytes(deflate=True)
                review=se.continuation(pair,1,excerpt)
                self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review))
                self.assertNotIn('waiver',json.dumps(review))
                for part in [review]+review['pages']:
                    for key in part:
                        if key.endswith('Confirmed'):
                            self.assertIs(part[key],False)
                            part[key]=True
                self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review))
                for i,part in enumerate(review['pages']):
                    self.assertEqual(part['marginSide'],'both' if i==double else ('header' if i else 'footer'))
                    for key in ('marginConfirmed','headerConfirmed','footerConfirmed','qualifiersConfirmed'):
                        if key in part:
                            bad=deepcopy(review)
                            bad['pages'][i][key]=False
                            self.assertFalse(se.confirmed_continuation(pair,1,excerpt,bad))
                    for edge in ((0,-1) if i==double else (0 if i else -1,)):
                        changed=deepcopy(pair)
                        changed[i][0][1].pop(edge)
                        self.assertFalse(se.confirmed_continuation(changed,1,excerpt,review))
                shifted=pair.copy()
                shifted[double]=page(doc,double,True,2)
                with self.assertRaises(ValueError):
                    se.continuation(shifted,1,excerpt)
                with self.assertRaises(ValueError):
                    se.continuation(pair[::-1],1,'\f'.join(reversed(texts)))
                if double:
                    row=self.install_office(data,'pdf',pages=2)
                    row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
                    out=self.run_check()
                    self.assertFalse(out['blockers'])
                    self.assertTrue(out['reviewRequired'])
                    review['marginTransitionConfirmed']=False
                    self.assertTrue(self.run_check()['blockers'])

    def test_native_page_break_counters_need_exact_physical_sequence_and_outer_markers(self):
        import scan_evidence as se
        texts=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(texts)
        def build(i,inner=None,x=220,outer=None,y=34):
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=420)
                src.insert_text((30,60 if i else 355),texts[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,50,520,470),
                               stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                counter=inner or f'Page {i+1} of 2'
                p.insert_text((x if i else 30,y),counter if i else outer or 'General Conditions',fontsize=16)
                p.insert_text((250 if i else x,504),(outer or 'Additional Terms') if i else counter,fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with fitz.open() as doc:
            pair=[build(0),build(1)]
            data=doc.tobytes(deflate=True)
            review=se.continuation(pair,1,excerpt,2)
            self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review,2))
            for part in [review]+review['pages']:
                for key in part:
                    if key.endswith('Confirmed'):
                        self.assertIs(part[key],False)
                        part[key]=True
            self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review,2))
            for count in (None,True,3,2.0):
                self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review,count))
            for i,side in enumerate(('footer','header')):
                self.assertEqual(review['pages'][i]['nativeCounterSide'],side)
                for key in ('printedCounterConfirmed','footerConfirmed','headerConfirmed','marginConfirmed'):
                    altered=deepcopy(review)
                    altered['pages'][i][key]=False
                    self.assertFalse(se.confirmed_continuation(pair,1,excerpt,altered,2))
            for args in [dict(inner='Page 1 of 2'),dict(inner='Page 2 of 3'),dict(inner='Other Terms'),
                         dict(outer='Page Two'),dict(x=228),dict(y=30)]:
                with self.subTest(args=args),self.assertRaises(ValueError):
                    se.continuation([pair[0],build(1,**args)],1,excerpt,2)
            self.assertFalse(se.confirmed_continuation(pair[::-1],1,excerpt,review,2))
        row=self.install_office(data,'pdf',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        self.assertNotIn('waiver',json.dumps(checked))
        review['pages'][1]['printedCounterConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_aligned_native_footers_require_two_plain_headers_and_reviewed_counters(self):
        import scan_evidence as se
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(terms)
        def build(i,header='General Conditions',footer=None,x=220,y=504,top=50):
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=420)
                src.insert_text((30,60 if i else 355),terms[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,top,520,470),keep_proportion=False,
                               stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                p.insert_text((30,34),header,fontsize=16)
                p.insert_text((x,y),footer or f'Page {i+1} of 2',fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with fitz.open() as doc:
            pair=[build(0),build(1)]
            data=doc.tobytes(deflate=True)
            review=se.continuation(pair,1,excerpt,2)
            for part in [review]+review['pages']:
                for key in part:
                    if key.endswith('Confirmed'):
                        self.assertIs(part[key],False)
                        part[key]=True
            self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review,2))
            for i,part in enumerate(review['pages']):
                self.assertEqual(part['nativeCounterSide'],'footer')
                self.assertEqual(part['nativeCounterTotal'],2)
                for key in ('printedCounterConfirmed','headerConfirmed','footerConfirmed','adjacentTextConfirmed'):
                    altered=deepcopy(review)
                    altered['pages'][i][key]=False
                    self.assertFalse(se.confirmed_continuation(pair,1,excerpt,altered,2))
            for args in [dict(header='Different Terms'),dict(header='Page 2 of 2'),dict(footer='Page 1 of 2'),
                         dict(footer='Page 2 of 3'),dict(footer='Additional Terms'),dict(x=225),dict(y=500),dict(top=52)]:
                with self.subTest(args=args),self.assertRaises(ValueError):
                    se.continuation([pair[0],build(1,**args)],1,excerpt,2)
            for count in (None,True,3,2.0):
                self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review,count))
            self.assertFalse(se.confirmed_continuation(pair[::-1],1,excerpt,review,2))
        row=self.install_office(data,'pdf',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        review['marginTransitionConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_aligned_native_headers_require_matched_footers_and_full_replay(self):
        import scan_evidence as se
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(terms)
        def build(i,header=None,footer='General Conditions',x=220,y=34,bottom=470,left=30):
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=420)
                src.insert_text((30,60 if i else 355),terms[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,50,520,bottom),keep_proportion=False,
                               stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                p.insert_text((x,y),header or f'Page {i+1} of 2',fontsize=16)
                p.insert_text((left,504),footer,fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with fitz.open() as doc:
            pair=[build(0),build(1)]
            data=doc.tobytes(deflate=True)
            review=se.continuation(pair,1,excerpt,2)
            self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review,2))
            for part in [review]+review['pages']:
                for key in part:
                    if key.endswith('Confirmed'):
                        self.assertIs(part[key],False)
                        part[key]=True
            self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review,2))
            for i,part in enumerate(review['pages']):
                self.assertEqual(part['nativeCounterSide'],'header')
                self.assertEqual(part['nativeCounterTotal'],2)
                for key in ('printedCounterConfirmed','headerConfirmed','footerConfirmed','adjacentTextConfirmed',
                            'marginConfirmed','visualConfirmed','transcriptionConfirmed'):
                    altered=deepcopy(review)
                    altered['pages'][i][key]=False
                    self.assertFalse(se.confirmed_continuation(pair,1,excerpt,altered,2))
            for args in [dict(footer='Different Terms'),dict(footer='Page 2 of 2'),dict(header='Page 1 of 2'),
                         dict(header='Page 2 of 3'),dict(header='Additional Terms'),dict(x=225),dict(y=30),
                         dict(bottom=468),dict(left=34)]:
                with self.subTest(args=args),self.assertRaises(ValueError):
                    se.continuation([pair[0],build(1,**args)],1,excerpt,2)
            for count in (None,True,3,2.0):
                self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review,count))
            self.assertFalse(se.confirmed_continuation(pair[::-1],1,excerpt,review,2))
        row=self.install_office(data,'pdf',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        self.assertNotIn('waiver',json.dumps(checked))
        review['pages'][0]['footerConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_native_header_counters_only_need_both_rasters_to_reach_bottom(self):
        self.check_single_counter_pair('header')

    def test_native_footer_counters_only_need_both_rasters_to_reach_top(self):
        self.check_single_counter_pair('footer')

    def test_single_numbered_header_then_both_margins(self):
        self.check_single_counter_pair('header',True)

    def test_single_numbered_footer_then_both_margins(self):
        self.check_single_counter_pair('footer',True)

    def test_native_header_after_both_margins(self):
        self.check_single_counter_pair('header',removed=True)

    def test_native_footer_after_both_margins(self):
        self.check_single_counter_pair('footer',removed=True)

    def check_single_counter_pair(self,side,added=False,removed=False):
        import scan_evidence as se
        header=side=='header'
        both=0 if removed else 1 if added else None
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(terms)
        def build(i,text=None,x=220,strip=50,gap=0,plain='General Conditions'):
            if i==both:
                gap=50
            top,bottom=(strip,gap) if header else (gap,strip)
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=520-top-bottom)
                src.insert_text((30,60 if i else 370 if removed else 405),terms[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,top,520,520-bottom),keep_proportion=False,
                               stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                if i==both and not header:
                    p.insert_text((30,34),plain,fontsize=16)
                p.insert_text((x,34 if header else 504),text or f'Page {i+1} of 2',fontsize=16)
                if i==both and header:
                    p.insert_text((30,504),plain,fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with fitz.open() as doc:
            pair=[build(0),build(1)]
            data=doc.tobytes(deflate=True)
            review=se.continuation(pair,1,excerpt,2)
            for part in [review]+review['pages']:
                for key in part:
                    if key.endswith('Confirmed'):
                        self.assertIs(part[key],False)
                        part[key]=True
            self.assertTrue(se.confirmed_continuation(pair,1,excerpt,review,2))
            for i,part in enumerate(review['pages']):
                self.assertEqual(part['nativeCounterSide'],side)
                edge=3 if header else 1
                if i==both:
                    self.assertEqual(part['marginSide'],'both')
                    for key in ('headerConfirmed','footerConfirmed'):
                        altered=deepcopy(review)
                        altered['pages'][i][key]=False
                        self.assertFalse(se.confirmed_continuation(pair,1,excerpt,altered,2))
                else:
                    self.assertEqual(part['imageBox'][edge],pair[i][1][3] if header else 0)
                for key in ('printedCounterConfirmed','marginConfirmed','visualConfirmed',
                            'transcriptionConfirmed','adjacentTextConfirmed','qualifiersConfirmed'):
                    altered=deepcopy(review)
                    altered['pages'][i][key]=False
                    self.assertFalse(se.confirmed_continuation(pair,1,excerpt,altered,2))
            if both is not None:
                def replaced(plain):
                    changed=pair.copy()
                    changed[both]=build(both,plain=plain)
                    return changed
                for plain in (f'Page {both+1} of 2','General 2'):
                    with self.assertRaises(ValueError):
                        se.continuation(replaced(plain),1,excerpt,2)
                changed=replaced('Different Conditions')
                self.assertFalse(se.confirmed_continuation(changed,1,excerpt,review,2))
            for args in [dict(text='Page 1 of 2'),dict(text='Page 2 of 3'),dict(text='Other Terms'),
                         dict(x=230),dict(strip=55)]+([] if added else [dict(gap=4)]):
                with self.subTest(args=args),self.assertRaises(ValueError):
                    se.continuation([pair[0],build(1,**args)],1,excerpt,2)
            with self.assertRaises(ValueError):
                se.continuation([build(0,'General Terms'),build(1,None if both is not None else 'General Terms')],1,excerpt,2)
            with self.assertRaises(ValueError):
                se.continuation([build(0,gap=4),build(1,gap=4)],1,excerpt,2)
            for count in (None,True,3,2.0):
                self.assertFalse(se.confirmed_continuation(pair,1,excerpt,review,count))
            self.assertFalse(se.confirmed_continuation(pair[::-1],1,excerpt,review,2))
        row=self.install_office(data,'pdf',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=review)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        review['pages'][0]['printedCounterConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_ninth_header_with_tenth_bottom_edge(self):
        self.mixed_outer_strip(0)

    def test_tenth_footer_with_ninth_top_edge(self):
        self.mixed_outer_strip(1)

    def mixed_outer_strip(self,double):
        import scan_evidence as se
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(terms)
        def build(i,double,clip=False,gap=False,scale=3):
            top=50 if double or i else int(gap)
            bottom=470 if double or not i else 520-int(gap)
            with fitz.open() as tmp:
                src=tmp.new_page(width=520,height=bottom-top)
                src.insert_text((30,60 if i else bottom-top-65),terms[i],fontsize=17)
                p=doc.new_page(width=520,height=520)
                p.insert_image(fitz.Rect(0,top,520,bottom),keep_proportion=False,
                               stream=src.get_pixmap(matrix=fitz.Matrix(scale,scale)).tobytes('png'))
                if i:
                    p.insert_text((220,34),'Page 10 of 10',fontsize=16)
                    if double:
                        p.insert_text((250,520 if clip else 504),'Additional Terms',fontsize=16)
                else:
                    if double:
                        p.insert_text((30,5 if clip else 34),'General Conditions',fontsize=16)
                    p.insert_text((220,504),'Page 9 of 10',fontsize=16)
                return se.read_page(p),se.scan_size(p)
        with self.subTest(double=double),fitz.open() as doc:
            for _ in range(8):
                doc.new_page(width=520,height=520)
            pair=[build(i,i==double) for i in (0,1)]
            data=doc.tobytes(deflate=True)
            review=se.continuation(pair,9,excerpt,10)
            self.assertEqual([p['nativeCounterSide'] for p in review['pages']],['footer','header'])
            for part in [review]+review['pages']:
                for key in part:
                    if key.endswith('Confirmed'):
                        self.assertIs(part[key],False)
                        part[key]=True
            self.assertTrue(se.confirmed_continuation(pair,9,excerpt,review,10))
            for i in (0,1):
                with self.assertRaises(ValueError):
                    bad=pair.copy()
                    bad[i]=build(i,i==double,clip=i==double,gap=i!=double)
                    se.continuation(bad,9,excerpt,10)
                # Resampling breaks the exact pixel correspondence.
                with self.assertRaises(ValueError):
                    build(i,i==double,scale=2.75)
            row=self.install_office(data,'pdf',pages=10)
            row.update(page=9,nextPage=10,excerpt=excerpt,scan=review)
            self.assertFalse(self.run_check()['blockers'])
            review['pages'][double]['footerConfirmed' if double else 'headerConfirmed']=False
            self.assertTrue(self.run_check()['blockers'])

    def test_mixed_counters_reject_hidden_raster_terms_even_with_identical_render(self):
        import scan_evidence as se
        scale=fitz.Matrix(3,3)
        for i in (0,1):
            with self.subTest(page=i+9),fitz.open() as doc,fitz.open() as src:
                for _ in range(8+i):
                    doc.new_page(width=520,height=520)
                top,bottom=(50,520) if i else (0,470)
                raster=src.new_page(width=520,height=470)
                raster.insert_text((30,60 if i else 405),
                    'Each bidder must submit a product sample\nfor evaluation before the stated deadline.',fontsize=17)
                rect=fitz.Rect(0,top,520,bottom)
                def render(mode):
                    p=doc.new_page(width=520,height=520)
                    p.insert_image(rect,stream=raster.get_pixmap(matrix=scale).tobytes('png'))
                    if mode=='clip':
                        # Exclude only the far edge, leaving the visible
                        # paragraph, printed counter and image bbox intact.
                        ref=p.get_contents()[0]
                        clip=b'0 60 520 460' if i else b'0 0 520 460'
                        doc.update_stream(ref,b'q '+clip+b' re W n '+doc.xref_stream(ref)+b' Q')
                    elif mode=='cover':
                        p.draw_rect(fitz.Rect(0,460,520,520) if i else fitz.Rect(0,0,520,60),
                                    color=None,fill=(1,1,1))
                    p.insert_text((220,34 if i else 504),'Page %d of 10'%(9+i),fontsize=16)
                    return p
                clean=render('plain')
                pixels=clean.get_pixmap(matrix=scale).samples
                self.assertIn('marginProof',se.read_page(clean)[2])
                doc.delete_page(-1)
                raster.insert_text((30,445 if i else 35),'Except for sealed cartons.',fontsize=16)
                for mode in ('clip','cover'):
                    page=render(mode)
                    self.assertEqual(page.get_pixmap(matrix=scale).samples,pixels)
                    self.assertEqual(fitz.Rect(page.get_image_info()[0]['bbox']),rect)
                    with self.assertRaisesRegex(ValueError,'review printed margin and scan extent' if mode=='clip' else 'review scan panels'):
                        se.read_page(page)
                    doc.delete_page(-1)

    def test_ninth_footer_to_tenth_header_preserves_both_outer_strips(self):
        import scan_evidence as se
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(terms)
        def document(header=50,y=34,x=220,outer=504):
            with fitz.open() as doc:
                for _ in range(8):
                    doc.new_page(width=520,height=520)
                for i,term in enumerate(terms):
                    top=header if i else 50
                    with fitz.open() as tmp:
                        src=tmp.new_page(width=520,height=470-top)
                        src.insert_text((30,60 if i else 355),term,fontsize=17)
                        p=doc.new_page(width=520,height=520)
                        p.insert_image(fitz.Rect(0,top,520,470),
                                       stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                        p.insert_text((x,y) if i else (30,34),'Page 10 of 10' if i else 'General Conditions',fontsize=16)
                        p.insert_text((250,outer) if i else (220,504),'Additional Terms' if i else 'Page 9 of 10',fontsize=16)
                return doc.tobytes(deflate=True)
        def read(data):
            with fitz.open(stream=data,filetype='pdf') as doc:
                return [(se.read_page(doc[n]),se.scan_size(doc[n])) for n in (8,9)]
        data=document()
        pair=read(data)
        review=se.continuation(pair,9,excerpt,10)
        self.assertEqual([p['nativeCounterSide'] for p in review['pages']],['footer','header'])
        for change in (dict(y=31),dict(x=224),dict(header=52),dict(outer=520)):
            with self.subTest(change=change),self.assertRaises(ValueError):
                se.continuation(read(document(**change)),9,excerpt,10)
        for part in [review]+review['pages']:
            for key in part:
                if key.endswith('Confirmed'):
                    self.assertIs(part[key],False)
                    part[key]=True
        self.assertTrue(se.confirmed_continuation(pair,9,excerpt,review,10))
        for i in (0,1):
            single=se.locate(pair[i][0],terms[i])
            single={k:True if k.endswith('Confirmed') else v for k,v in single.items()}
            self.assertTrue(se.confirmed(pair[i][0],terms[i],single))
            altered=deepcopy(pair)
            altered[i][0][2]['marginProof']=pair[1-i][0][2]['marginProof']
            self.assertFalse(se.confirmed_continuation(altered,9,excerpt,review,10))
            self.assertFalse(se.confirmed(altered[i][0],terms[i],single))
        row=self.install_office(data,'pdf',pages=10)
        row.update(page=9,nextPage=10,excerpt=excerpt,scan=review)
        self.assertFalse(self.run_check()['blockers'])
        review['pages'][0]['headerConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_counter_transition_from_nine_to_ten_in_narrow_header(self):
        self.check_tenth_page(False)

    def test_counter_transition_from_nine_to_ten_in_narrow_footer(self):
        self.check_tenth_page(True)

    def check_tenth_page(self,footer):
        import scan_evidence as se
        terms=['Each bidder must submit a product sample\nfor evaluation before the stated deadline.',
               'Only the buyer may grant an exception\nwhen a written waiver is provided.']
        excerpt='\f'.join(terms)
        def document(last=508,total=10):
            with fitz.open() as doc:
                for _ in range(8):
                    doc.new_page(width=520,height=520)
                for i,term in enumerate(terms):
                    top,bottom=((0 if i else 50),480) if footer else (40,520-50*i)
                    with fitz.open() as tmp:
                        src=tmp.new_page(width=520,height=bottom-top)
                        src.insert_text((30,60 if i else 370 if footer else 405),term,fontsize=17)
                        p=doc.new_page(width=520,height=520)
                        p.insert_image(fitz.Rect(0,top,520,bottom),keep_proportion=False,
                                       stream=src.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png'))
                        if footer and not i:
                            p.insert_text((30,34),'General Conditions',fontsize=16)
                        y=(last if i else 508) if footer else 28
                        p.insert_text((220,y),f'Page {9+i} of {total}',fontsize=16)
                        if not footer and i:
                            p.insert_text((30,504),'General Conditions',fontsize=16)
                return doc.tobytes(deflate=True)
        def read(data):
            with fitz.open(stream=data,filetype='pdf') as doc:
                return [(se.read_page(doc[n]),se.scan_size(doc[n])) for n in (8,9)],doc.page_count
        data=document()
        pair,count=read(data)
        review=se.continuation(pair,9,excerpt,count)
        if footer:
            self.assertEqual([r['marginSide'] for r in review['pages']],['both','footer'])
            for change in (dict(last=505),dict(last=519),dict(total=11)):
                with self.subTest(change=change),self.assertRaises(ValueError):
                    changed,actual=read(document(**change))
                    se.continuation(changed,9,excerpt,actual)
        self.assertFalse(se.confirmed_continuation(pair,9,excerpt,review,count))
        for part in [review]+review['pages']:
            for key in part:
                if key.endswith('Confirmed'):
                    self.assertIs(part[key],False)
                    part[key]=True
        self.assertTrue(se.confirmed_continuation(pair,9,excerpt,review,count))
        for start,total in [(8,10),(9,11),(9,None),(9,10.0)]:
            self.assertFalse(se.confirmed_continuation(pair,start,excerpt,review,total))
        row=self.install_office(data,'pdf',pages=count)
        row.update(page=9,nextPage=10,excerpt=excerpt,scan=review)
        self.assertFalse(self.run_check()['blockers'])
        review['pages'][1]['transcriptionConfirmed']=False
        self.assertTrue(self.run_check()['blockers'])

    def test_reviewed_continuation_replays_both_full_pages(self):
        import scan_evidence as se
        from unittest.mock import patch
        excerpt='Synthetic clause for bidder\funless waived in writing'
        with fitz.open() as doc:
            for y,part in zip((210,45),excerpt.split('\f')):
                with fitz.open() as tmp:
                    p=tmp.new_page(width=480,height=250)
                    p.insert_text((32,y),part,fontsize=18)
                    image=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
                page=doc.new_page(width=480,height=250)
                page.insert_image(page.rect,stream=image)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            pair=[(se.read_page(p),se.scan_size(p)) for p in doc]
        row=self.install_office(data,'pdf',pages=2)
        candidate=se.continuation(pair,1,excerpt)
        import subprocess
        import sys
        cmd=[sys.executable,str(Path(se.__file__)),str(self.folder/(row['sha256']+'.pdf')),'1','--continuation']
        preview=subprocess.run(cmd,input=excerpt.encode(),capture_output=True,check=True,timeout=45)
        self.assertEqual(json.loads(preview.stdout),candidate)
        self.assertNotIn('waived',json.dumps(candidate))
        self.assertFalse(candidate['sequenceConfirmed'])
        self.assertFalse(se.confirmed_continuation(pair,1,excerpt,candidate))
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=candidate)
        for item in candidate['pages']:
            item.update(visualConfirmed=True,transcriptionConfirmed=True)
        candidate.update(sequenceConfirmed=True,continuationConfirmed=True,qualifiersConfirmed=True)
        checked=self.run_check()
        self.assertFalse(checked['blockers'])
        self.assertTrue(checked['reviewRequired'])
        self.assertEqual(checked['rows'][0]['nextPage'],2)
        self.assertNotIn('waived',json.dumps(checked))
        with patch('scan_evidence.read_page',side_effect=lambda page:pair[page.number][0]):
            for change in [dict(page=2,nextPage=1),dict(nextPage=3),dict(nextPage=2.0),
                           dict(excerpt=excerpt.replace('unless','if')),dict(excerpt=excerpt.replace('\f',' ')),
                           dict(scan=dict(candidate,sequenceConfirmed=1)),dict(scan=dict(candidate,qualifiersConfirmed=False)),
                           dict(scan=dict(candidate,continuationConfirmed=False)),dict(scan=dict(candidate,pages=candidate['pages'][::-1]))]:
                q=deepcopy(self.request)
                q['clauses'][0].update(change)
                self.assertIn('bidder',self.run_check(q)['missing'])
        first,second=pair
        for bad in [pair[::-1],[first,first],[first,(second[0],(1440,900))],
                    [first,((*second[0],[0,0,1440,750]),second[1])]]:
            self.assertFalse(se.confirmed_continuation(bad,1,excerpt,candidate))
        for extra in [('except',99,96,680,160,715,(1,2,1,1,1)),('column',99,800,635,945,681,(1,2,1,1,1))]:
            other=deepcopy(pair)
            other[0][0][1].append([extra])
            with self.assertRaises(ValueError):
                se.continuation(other,1,excerpt)

    def test_resumed_workbook_and_scan_share_stable_evidence_from_initial_matrix(self):
        import scan_evidence as se
        from io import BytesIO
        from unittest.mock import patch
        from openpyxl import Workbook
        book=Workbook()
        book.active['B2']=self.request['clauses'][1]['excerpt']
        buf=BytesIO()
        book.save(buf)
        form=self.install_office(buf.getvalue(),'xlsx',index=1,sheets=book.sheetnames)
        form.update(sheet='Sheet',cell='B2')
        excerpt='Synthetic clause for bidder\funless waived in writing'
        with fitz.open() as doc:
            for y,line in zip((210,45),excerpt.split('\f')):
                with fitz.open() as tmp:
                    page=tmp.new_page(width=480,height=250)
                    page.insert_text((32,y),line,fontsize=18)
                    image=page.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes('png')
                page=doc.new_page(width=480,height=250)
                page.insert_image(page.rect,stream=image)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            pair=[(se.read_page(p),se.scan_size(p)) for p in doc]
        scan=se.continuation(pair,1,excerpt)
        for item in scan['pages']:
            item.update(visualConfirmed=True,transcriptionConfirmed=True)
        scan.update(sequenceConfirmed=True,continuationConfirmed=True,qualifiersConfirmed=True)
        row=self.install_office(data,'pdf',source='appendix',pages=2)
        row.update(page=1,nextPage=2,excerpt=excerpt,scan=scan)
        folder=self.folder
        issuer=revisions.read_metadata(folder/'issuer.json')
        current=revisions.read_metadata(folder/'manifest.json')
        current.update(checked=4000,started=1800,listingHash=issuer['listingHash'])
        for d,r in zip(current['documents'],issuer['references']):
            d['sourceId']=r['id']
        prior=dict(deepcopy(current),status='incomplete',checked=1800,budgetStop=True)
        del prior['started']
        prior['documents'].pop()
        raw=json.dumps(prior,sort_keys=True).encode()
        ref=current['resumedFrom']=sha256(raw).hexdigest()
        receipt=folder/(ref+'.receipt.json')
        receipt.write_bytes(raw)
        original=revisions.matrix
        for carry in (False,True):
            if carry:
                current['documents'][1]['carriedFrom']=1800
            issuer['verifiedContinuation']=dict(receipt=ref,files={'form':form['sha256']} if carry else {})
            for name,obj in [('issuer',issuer),('manifest',current),('attempt',current)]:
                (folder/(name+'.json')).write_text(json.dumps(obj))
            with patch.object(se,'read_page',side_effect=lambda p:pair[p.number][0]) as ocr:
                baseline=self.run_check()
                self.assertEqual(baseline['blockers'],[])
                self.assertTrue(baseline['reviewRequired'])
                self.assertEqual(ocr.call_count,2)
                self.assertNotIn('waived',json.dumps(baseline))
                # The preflight can be expensive. A withdrawn proof at that
                # boundary must stop before either OCR call, even if OCR
                # would have restored it. Failed OCR cannot mask a change.
                for stage in ('preflight','first','last'):
                    for change in ('typed','issuer','both'):
                        q=deepcopy(self.request)
                        calls=[]
                        path=folder/'issuer.json'
                        saved=path.read_bytes()
                        original_preflight=se.preflight_continuations
                        def revoke():
                            if change in ('issuer','both'):
                                path.write_text(json.dumps(dict(issuer,status='withdrawn')))
                            if change in ('typed','both'):
                                q['clauses'][1]['reviewed']=1
                        def preflight(*args):
                            result=original_preflight(*args)
                            if stage=='preflight' and args[1]:
                                revoke()
                            return result
                        def failed(page):
                            calls.append(page.number)
                            if stage==('first' if len(calls)==1 else 'last'):
                                revoke()
                                raise ValueError('private OCR failure')
                            return pair[page.number][0]
                        try:
                            with patch.object(se,'preflight_continuations',side_effect=preflight), \
                                    patch.object(se,'read_page',side_effect=failed), \
                                    patch.object(fitz.TOOLS,'store_shrink',wraps=fitz.TOOLS.store_shrink) as shrink:
                                out=self.run_check(q)
                            shrink.assert_called_once_with(100)
                            reason='issuer' if change in ('issuer','both') else 'clause inventory'
                            self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']))
                            self.assertEqual(len(calls),{'preflight':0,'first':1,'last':2}[stage])
                        finally:
                            path.write_bytes(saved)
                for target in (receipt,folder/(form['sha256']+'.xlsx'),folder/(row['sha256']+'.pdf'),
                               folder/'issuer.json',folder/'attempt.json',self.pdf):
                    saved=target.read_bytes()
                    for stage in (1,2):
                        for remove in (False,True):
                            ocr.reset_mock()
                            def interrupt(*args):
                                result=original(*args)
                                if replay.call_count==stage:
                                    target.unlink()
                                    if not remove:
                                        target.write_bytes(saved)
                                return result
                            try:
                                with patch.object(revisions,'matrix',side_effect=interrupt) as replay:
                                    result=self.run_check()
                                self.assertEqual(result,dict(reviewRequired=True,rows=[],
                                    blockers=['issuer changed during review']),(target.name,carry,stage,remove))
                                self.assertEqual(ocr.call_count,0 if stage==1 else 2)
                            finally:
                                target.write_bytes(saved)
                self.assertEqual(self.run_check(),baseline)
                # Stop at the operation that invalidated the review, even
                # if a later page would restore the old confirmation.
                import office_evidence
                for stage in ('office','first','last'):
                    for change in ('typed','withdraw','issuer','both'):
                        q=deepcopy(self.request)
                        calls=[]
                        path=folder/'issuer.json'
                        saved=path.read_bytes()
                        def revoke(where):
                            if where!=stage:
                                return
                            if change in ('issuer','both'):
                                path.write_text(json.dumps(dict(issuer,status='withdrawn')))
                            if change in ('typed','both'):
                                q['clauses'][1]['reviewed']=1
                            if change=='withdraw':
                                q['clauses'][0]['scan']['pages'][1]['visualConfirmed']=False
                        cite=office_evidence.citations
                        def office(*args):
                            result=cite(*args)
                            revoke('office')
                            return result
                        def read(page):
                            calls.append(page.number)
                            revoke('first' if len(calls)==1 else 'last')
                            return pair[page.number][0]
                        try:
                            with patch.object(office_evidence,'citations',side_effect=office), patch.object(se,'read_page',side_effect=read):
                                out=self.run_check(q)
                            reason='issuer' if change in ('issuer','both') else 'clause inventory'
                            self.assertEqual(out,dict(reviewRequired=True,rows=[],blockers=[reason+' changed during review']))
                            self.assertEqual(len(calls),{'office':0,'first':1,'last':2}[stage],(stage,change,carry))
                        finally:
                            path.write_bytes(saved)
                self.assertEqual(self.run_check(),baseline)
