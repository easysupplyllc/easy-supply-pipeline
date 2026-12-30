"""Small synthetic scans. No OCR or persistent evidence files."""
import unittest
from contextlib import contextmanager
from unittest.mock import patch
import fitz
import scan_evidence as se


class Boundaries(unittest.TestCase):
    def setUp(self):
        self.doc=fitz.open()
        self.addCleanup(self.doc.close)
        page=self.page=self.doc.new_page(width=160,height=120)
        page.insert_text((8,12),'Fixture title',fontsize=9)
        region=self.region=fitz.Rect(0,16,160,120)
        with fitz.open() as src:
            src.new_page(width=160,height=104).insert_text((12,35),'Test body')
            image=src[0].get_pixmap(matrix=fitz.Matrix(3,3))
            page.insert_image(region,stream=image.tobytes('png'))
        self.pix=page.get_pixmap(matrix=fitz.Matrix(3,3))
        self.valid=True

    def read(self,fn,*args,**kwargs):
        try:
            return fn(*args,**kwargs)
        finally:
            if not self.valid:
                raise ValueError('review changed')

    def test_geometry_not_inherited_from_a_restoring_second_lookup(self):
        case=self
        class Page:
            def __getattr__(self,key):
                case.valid=key!=boundary
                calls.append(key)
                return getattr(case.page,key)
        for boundary in ('rotation','cropbox','mediabox','rect'):
            self.valid=True
            calls=[]
            with self.subTest(boundary=boundary),self.assertRaisesRegex(ValueError,'review changed'):
                se.image_regions(Page(),read=self.read)
            self.assertEqual(calls[-1],boundary)

    def test_native_model_invalidated_on_open_entry_and_exit_always_closes(self):
        case=self
        new=fitz.open
        class Model:
            def __init__(self):
                self.doc=new()
                calls.append('open')
                case.valid=boundary!='open'
            def __enter__(self):
                calls.append('enter')
                case.valid=boundary!='enter'
                return self
            def new_page(self,**kwargs):
                calls.append('page')
                case.valid=True
                return self.doc.new_page(**kwargs)
            def __exit__(self,*args):
                self.close()
            def close(self):
                calls.append('close')
                self.doc.close()
                case.valid=boundary!='close'
        for boundary in ('open','enter','close','clean'):
            self.valid=True
            calls=[]
            with self.subTest(boundary=boundary),patch.object(fitz,'open',Model):
                def run():
                    return se.native_margins(self.page,self.pix,3,self.region,self.read)
                if boundary=='clean':
                    self.assertTrue(run()[1])
                else:
                    with self.assertRaisesRegex(ValueError,'review changed'):
                        run()
                self.assertEqual(calls.count('close'),1)
                self.assertEqual('page' in calls,boundary in ('close','clean'))
                self.assertEqual('enter' in calls,boundary!='open')

    def test_source_row_loss_stops_before_the_other_view_restores_it(self):
        case=self
        native=fitz.Pixmap.samples_mv
        class View:
            def __init__(self,v):self.v=v
            def __getitem__(self,key):
                calls.append(key)
                case.valid=len(calls)>1
                return self.v[key]
        calls=[]
        with patch.object(fitz.Pixmap,'samples_mv',property(lambda p:View(native.__get__(p)))), \
                self.assertRaisesRegex(ValueError,'review changed'):
            se.verify_panels(self.page,self.pix,3,[self.region],self.read)
        self.assertEqual(len(calls),1)

    def test_model_close_failure_and_suppressed_body_are_distinct(self):
        for stage in ('entry','exit','suppressed','ordinary'):
            calls=[]
            class Model:
                def __enter__(self):
                    if stage=='entry':
                        raise ValueError('entry')
                    return self
                def close(self):
                    calls.append('close')
                    if stage in ('entry','exit'):
                        raise RuntimeError('private close')
                def __exit__(self,*args):
                    self.close()
                    return stage=='suppressed'
            with self.subTest(stage=stage),patch.object(fitz,'open',Model):
                if stage in ('entry','exit'):
                    with self.assertRaisesRegex(se.ModelCloseError,'^review PDF cleanup$'):
                        with se._model(self.read):
                            raise ValueError('body')
                else:
                    with self.assertRaisesRegex(ValueError,'^body$'):
                        with se._model(self.read):
                            raise ValueError('body')
                self.assertEqual(calls,['close'])

    def test_counter_hash_uses_the_exact_model_checked_stream(self):
        with fitz.open() as doc:
            page=doc.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            raw=fitz.Document.xref_stream_raw
            for stage in ('repeat','empty','mutable','error','loss','clean'):
                sources=[]
                def stream(target,*args):
                    sources.append('source' if target is doc else 'model')
                    value=raw(target,*args)
                    if stage=='empty':
                        return None
                    if stage=='mutable':
                        return bytearray(value)
                    if stage in ('error','loss'):
                        self.valid=stage!='loss'
                        raise RuntimeError('read failed')
                    if stage=='repeat' and len(sources)>2:
                        return b'not compared'
                    return value
                self.valid=True
                with self.subTest(stage=stage),patch.object(fitz.Document,'xref_stream_raw',stream):
                    if stage in ('repeat','clean'):
                        self.assertEqual(se.printed_pagination(page,self.read),expected)
                        self.assertEqual(sources,['source','model'])
                    else:
                        with self.assertRaises(RuntimeError if stage=='error' else ValueError):
                            se.printed_pagination(page,self.read)
                        self.assertEqual(sources,['source'])

    def test_nested_model_failure_preserves_observed_loss_before_close(self):
        case=self
        for stage in ('entry','source','reference'):
            for broken in (False,True):
                calls=[]
                self.valid=True
                class Model:
                    def __enter__(self):
                        calls.append('entry')
                        if stage=='entry':
                            case.valid=False
                            raise RuntimeError('entry failed')
                        return self
                    def close(self):
                        calls.append('close')
                        case.valid=True
                        if broken:
                            raise RuntimeError('private cleanup')
                    def __exit__(self,*args):
                        self.close()
                def load(name):
                    calls.append(name)
                    if name==stage:
                        case.valid=False
                        raise RuntimeError('private failure')
                lost=[]
                def checked(fn,*args):
                    try:
                        return fn(*args)
                    finally:
                        if not self.valid:
                            lost.append(calls[-1])
                            raise ValueError('review changed')
                with self.subTest(stage=stage,broken=broken),patch.object(fitz,'open',Model):
                    with self.assertRaisesRegex(ValueError,'^review PDF cleanup$' if broken else '^review changed$'):
                        with se._model(checked):
                            checked(load,'source')
                            checked(load,'reference')
                    self.assertEqual(lost,[stage])
                    self.assertEqual(calls,['entry','source','reference'][:1+('entry','source','reference').index(stage)]+['close'])

    def test_render_lookup_cannot_resume_on_an_unreviewed_page_or_body(self):
        render=fitz.Page.get_pixmap
        for target in ('page','body','model'):
            for broken in (False,True):
                self.valid=True
                calls=[]
                def resolve(page):
                    stage='model' if page is not self.page else 'body' if calls else 'page'
                    calls.append(stage)
                    if target!=stage:
                        return render.__get__(page)
                    self.valid=False
                    if broken:
                        raise RuntimeError('private raster error')
                    def restore(**args):
                        calls.append('restored')
                        self.valid=True
                        return render(page,**args)
                    return restore
                with self.subTest(target=target,broken=broken), \
                        patch.object(fitz.Page,'get_pixmap',property(resolve)), \
                        patch.object(se,'printed_pagination',return_value={'rect':(0,0,120,10)}), \
                        patch.object(se.subprocess,'run') as ocr,patch.object(se,'ink_binding') as proof:
                    ocr.return_value.stdout=b'level\ttext\n'
                    with self.assertRaisesRegex(ValueError,'^review changed$'):
                        if target=='model':
                            se.native_margins(self.page,self.pix,3,self.region,self.read)
                        else:
                            se.reviewed_page(self.page,self.read)
                    self.assertEqual(calls,['page','body'] if target=='body' else [target])
                    self.assertEqual(ocr.call_count,int(target=='body'))
                    proof.assert_not_called()
                    self.assertIs(se._extraction.get(),se._direct)

    def test_page_method_resolution_stops_before_a_restoring_call(self):
        for method,verify in (
            ('insert_text',lambda:se.native_margins(self.page,self.pix,3,self.region,self.read)),
            ('get_images',lambda:se.reviewed_page(self.page,self.read)),
            ('get_images',lambda:se.verify_margin_raster(self.page,self.pix,3,self.region,self.read)),
            ('get_images',lambda:se.verify_panels(self.page,self.pix,3,[self.region],self.read)),
            ('get_image_info',lambda:se.verify_panels(self.page,self.pix,3,[self.region],self.read)),
            ('get_image_info',lambda:se.image_regions(self.page,read=self.read)),
            ('get_drawings',lambda:se.image_regions(self.page,read=self.read)),
            ('get_texttrace',lambda:se.image_regions(self.page,read=self.read)),
            ('get_text',lambda:se.image_regions(self.page,read=self.read)),
            ('annot_xrefs',lambda:se.printed_pagination(self.page,self.read)),
        ):
            native=getattr(fitz.Page,method)
            for broken in (False,True):
                calls=[]
                self.valid=True
                def resolve(page):
                    calls.append('lookup')
                    self.valid=False
                    if broken:
                        raise RuntimeError('private lookup')
                    def restore(*args,**kwargs):
                        calls.append('invoked')
                        self.valid=True
                        return native(page,*args,**kwargs)
                    return restore
                with self.subTest(method=method,broken=broken), \
                        patch.object(fitz.Page,method,property(resolve)),patch.object(se.subprocess,'run') as ocr:
                    with self.assertRaisesRegex(ValueError,'^review changed$'):
                        verify()
                    self.assertEqual(calls,['lookup'])
                    ocr.assert_not_called()
                    self.assertIs(se._extraction.get(),se._direct)
        self.valid=True
        self.assertEqual(se.image_regions(self.page,read=self.read),([self.region],True))

    def test_document_page_lookup_cannot_restore_a_withdrawn_review(self):
        native=fitz.Document.__getitem__
        def checkpoint():
            self.read(lambda:None)
        for broken in (False,True):
            for stage in ('size','preflight'):
                self.valid=True
                calls=[]
                def resolve(doc):
                    self.valid=False
                    calls.append('lookup')
                    if broken:
                        raise RuntimeError('private page lookup')
                    def restore(n):
                        calls.append('invoked')
                        self.valid=True
                        return native(doc,n)
                    return restore
                with self.subTest(stage=stage,broken=broken), \
                        patch.object(fitz.Document,'__getitem__',property(resolve)), \
                        patch.object(se.subprocess,'run') as ocr:
                    with self.assertRaisesRegex(ValueError,'^review changed$'):
                        if stage=='size':
                            se.original_size(self.doc,1,self.read)
                        else:
                            se.preflight_continuations(self.doc,[],[1],checkpoint)
                    self.assertEqual(calls,['lookup'])
                    ocr.assert_not_called()
        self.valid=True
        self.assertEqual(se.original_size(self.doc,1,self.read),se.scan_size(self.page))

    def test_counter_method_lookup_precedes_call_or_cleanup(self):
        with fitz.open() as doc:
            page=doc.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=doc.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            for method in ('xref_get_key','pdf_catalog','xref_is_stream','xref_stream_raw',
                           'xref_object','new_page','add_freetext_annot'):
                for original in (False,True):
                    if (original and method in ('new_page','add_freetext_annot') or
                            not original and method in ('pdf_catalog','xref_is_stream')):
                        continue
                    cls=fitz.Page if method=='add_freetext_annot' else fitz.Document
                    native=getattr(cls,method)
                    for broken in (False,True):
                        self.valid=True
                        calls=[]
                        def resolve(target):
                            if (target is doc)!=original:
                                return native.__get__(target)
                            calls.append('lookup')
                            self.valid=False
                            if broken:
                                raise RuntimeError('private counter lookup')
                            def restore(*args,**kwargs):
                                calls.append('invoked')
                                self.valid=True
                                return native(target,*args,**kwargs)
                            return restore
                        def close(model,*args):
                            calls.append('cleanup')
                            self.valid=True
                            model.close()
                            return True
                        with self.subTest(method=method,original=original,broken=broken), \
                                patch.object(cls,method,property(resolve)), \
                                patch.object(fitz.Document,'__exit__',close),patch.object(se.subprocess,'run') as ocr:
                            with self.assertRaisesRegex(ValueError,'^review changed$'):
                                se.printed_pagination(page,self.read)
                            self.assertEqual(calls,['lookup']+(['cleanup'] if not original or
                                             method in ('xref_stream_raw','xref_object') else []))
                            ocr.assert_not_called()
                        self.valid=True
                        self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_preflight_rejects_a_swapped_page_before_its_number_can_restore_ownership(self):
        native=fitz.Document.__getitem__
        for stage in ('layout','render'):
            for mode in ('restore','restore error','lose ownership','lose ownership error'):
                calls=[]
                restoring=mode.startswith('restore')
                class Replacement:
                    def __init__(self,original):
                        self.original=original
                        self.parent=None if restoring else original.parent
                        self.number=0
                    def __getattribute__(self,name):
                        if name=='number':
                            calls.append('number')
                            self.parent=self.original.parent if restoring else None
                            if mode.endswith('error'):
                                raise RuntimeError('private restore failure')
                        return object.__getattribute__(self,name)
                    def __getattr__(self,name):
                        return getattr(self.original,name)
                def select(doc,n):
                    page=native(doc,n)
                    if doc is self.doc:
                        calls.append('selected')
                        if len(calls)==(1 if stage=='layout' else 2):
                            return Replacement(page)
                    return page
                with self.subTest(stage=stage,mode=mode), \
                        patch.object(fitz.Document,'__getitem__',select), \
                        patch.object(se,'_raster',wraps=se._raster) as render, \
                        patch.object(se.subprocess,'run') as ocr:
                    with self.assertRaisesRegex(se.OriginalPageError,'review original page'):
                        se.preflight_continuations(self.doc,[],[1])
                    self.assertEqual(calls.count('number'),int(not restoring))
                    render.assert_not_called()
                    ocr.assert_not_called()
                self.assertEqual(len(se.preflight_continuations(self.doc,[],[1])[1]),64)

    def test_scan_dimensions_stop_before_the_next_property_can_restore_the_page(self):
        native=fitz.Document.__getitem__
        for stage in ('size','layout','render'):
            for boundary in ('rect','width','height'):
                for broken in (False,True):
                    calls=[]
                    def access(page,key):
                        calls.append(key)
                        page.parent=None if key==boundary else self.doc
                        if key==boundary and broken:
                            raise RuntimeError('private geometry failure')
                    class Region:
                        def __init__(self,page):
                            self.page=page
                        def __getattr__(self,key):
                            access(self.page,key)
                            return getattr(self.page.source.rect,key)
                        def __mul__(self,matrix):
                            access(self.page,'scale')
                            return self.page.source.rect*matrix
                    class Wrapper:
                        def __init__(self,page):
                            self.source=page
                            self.parent=page.parent
                            self.number=page.number
                        @property
                        def rect(self):
                            access(self,'rect')
                            return Region(self)
                        def __getattr__(self,key):
                            return getattr(self.source,key)
                    def select(doc,n):
                        page=native(doc,n)
                        if doc is self.doc:
                            calls.append('selected')
                            if calls.count('selected')==(2 if stage=='render' else 1):
                                return Wrapper(page)
                        return page
                    with self.subTest(stage=stage,boundary=boundary,broken=broken), \
                            patch.object(fitz.Document,'__getitem__',select), \
                            patch.object(se,'_raster',wraps=se._raster) as raster, \
                            patch.object(se.subprocess,'run') as ocr:
                        with self.assertRaisesRegex(se.OriginalPageError,'review original page'):
                            if stage=='size':
                                se.original_size(self.doc,1,self.read)
                            else:
                                se.preflight_continuations(self.doc,[],[1])
                        self.assertEqual(calls[-1],boundary)
                        raster.assert_not_called()
                        ocr.assert_not_called()
        self.assertEqual(se.original_size(self.doc,1,self.read),se.scan_size(self.page))
        self.assertEqual(len(se.preflight_continuations(self.doc,[],[1])[1]),64)

    def test_extraction_checks_page_and_panel_size_before_render_or_margin_proof(self):
        case=self
        class Region:
            def __init__(self,source,name):
                self.source,self.name=source,name
            def __eq__(self,other):
                return self.source==other
            def __getattr__(self,key):
                step=self.name+'.'+key
                calls.append(step)
                case.valid=step!=boundary
                if not case.valid and broken:
                    raise RuntimeError('untrusted size')
                return getattr(self.source,key)
        class Page:
            @property
            def rect(self):
                return Region(case.page.rect,'page')
            def __getattr__(self,key):
                calls.append(key)
                case.valid=True
                return getattr(case.page,key)
        for stage in ('extract','margin'):
            for boundary in ('page.width','page.height','panel.width','panel.height'):
                for broken in (False,True):
                    self.valid=True
                    calls=[]
                    panel=Region(self.region,'panel')
                    with self.subTest(stage=stage,boundary=boundary,broken=broken), \
                            patch.object(se,'image_regions',return_value=([panel],True)), \
                            patch.object(se,'_raster',wraps=se._raster) as render, \
                            patch.object(se.subprocess,'run') as ocr:
                        with self.assertRaisesRegex(ValueError,'review changed'):
                            if stage=='extract':
                                se.reviewed_page(Page(),self.read)
                            else:
                                se.verify_margin_raster(Page(),self.pix,3,panel,self.read)
                        self.assertEqual(calls[-1],boundary)
                        render.assert_not_called()
                        ocr.assert_not_called()
        self.valid=True
        self.assertEqual(se.verify_margin_raster(self.page,self.pix,3,self.region,self.read),
                         self.region*fitz.Matrix(3,3))
        self.assertIs(se._extraction.get(),se._direct)

    def test_counter_geometry_requires_review_before_each_following_measurement(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            case=self
            for boundary in ('page.contains','mark.height','mark.y1','mark.y0',
                             'page.height','page.width','model.height','mark.contains'):
                for broken in (False,True):
                    self.valid=True
                    calls=[]
                    class Box(fitz.Rect):
                        def __getattribute__(box,key):
                            value=super().__getattribute__(key)
                            if key in ('contains','width','height','y0','y1') and hasattr(box,'role'):
                                name=box.role+'.'+key
                                if name=='page.height' and 'page.width' in calls:
                                    name='model.height'
                                calls.append(name)
                                case.valid=name!=boundary
                                if not case.valid and broken:
                                    raise RuntimeError('private geometry failure')
                            return value
                    def wrapped(native,role):
                        def get(obj):
                            rect=native.__get__(obj)
                            if role=='page' and obj is not page:
                                return rect
                            box=Box(rect)
                            box.role=role
                            return box
                        return property(get)
                    with self.subTest(boundary=boundary,broken=broken), \
                            patch.object(fitz.Page,'rect',wrapped(fitz.Page.rect,'page')), \
                            patch.object(fitz.Annot,'rect',wrapped(fitz.Annot.rect,'mark')), \
                            patch.object(se.subprocess,'run') as ocr:
                        with self.assertRaisesRegex(ValueError,'^review changed$'):
                            se.printed_pagination(page,self.read)
                        self.assertEqual(calls[-1],boundary)
                        ocr.assert_not_called()
                    self.valid=True
                    self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_trace_and_coordinates_stop_before_restoring_reads(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            native=page.get_texttrace()[0]
            rect=fitz.Annot.rect
            case=self
            for boundary in ('chars','glyph.0','glyph.5','bbox','box.1','coord.0','coord.3'):
                for broken in (False,True):
                    calls=[]
                    self.valid=True
                    def touch(name):
                        calls.append(name)
                        case.valid=name!=boundary
                        if broken and not case.valid:
                            raise RuntimeError('private trace error')
                    class Trace(dict):
                        def __getitem__(self,k):
                            touch(k)
                            return super().__getitem__(k)
                    class Observed(tuple):
                        def __iter__(self):
                            for n,v in enumerate(super().__iter__()):
                                touch(self.role+'.'+str(n))
                                yield v
                    class Box(fitz.Rect):
                        def __iter__(self):
                            # Only the final serialization runs after trace.
                            for n in range(4):
                                if 'bbox' in calls:
                                    touch('coord.'+str(n))
                                yield self[n]
                    chars=Observed(native['chars'])
                    chars.role='glyph'
                    bbox=Observed(native['bbox'])
                    bbox.role='box'
                    trace=Trace(native,chars=chars,bbox=bbox)
                    def digest(value):
                        touch('hash')
                        return original(value)
                    original=se.sha256
                    with self.subTest(boundary=boundary,broken=broken), \
                            patch.object(fitz.Page,'get_texttrace',return_value=[trace]), \
                            patch.object(fitz.Annot,'rect',property(lambda a:Box(rect.__get__(a)))), \
                            patch.object(se,'sha256',digest):
                        with self.assertRaisesRegex(ValueError,'^review changed$'):
                            se.printed_pagination(page,self.read)
                        self.assertEqual(calls[-1],boundary)
                    self.valid=True
                    self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_metadata_must_remain_reviewed_until_each_reference_is_read(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            info=fitz.Annot.info
            lookup=fitz.Document.xref_get_key
            refs=fitz.Page.annot_xrefs
            opening=se._model
            case=self
            for boundary in ('content','id','ref.0','ref.1','Annots.1','AA.0','AP/N.0','AP/N.1',
                             'Resources/Font/Helv.1','Filter.0','model.AP/N.1','model.Resources/Font/Helv.1'):
                for broken in (False,True):
                    self.valid=True
                    calls=[]
                    def touch(name):
                        calls.append(name)
                        case.valid=name!=boundary
                        if broken and not case.valid:
                            raise RuntimeError('private metadata failure')
                    class Info(dict):
                        def __getitem__(self,k):
                            touch(k)
                            return super().__getitem__(k)
                    class Fields(tuple):
                        def __getitem__(self,n):
                            touch(self.role+'.'+str(n))
                            return super().__getitem__(n)
                        def __iter__(self):
                            for i in range(len(self)):
                                yield self[i]
                    def observed(values,role):
                        row=Fields(values)
                        row.role=role
                        return row
                    def keys(target,n,k):
                        touch('lookup')
                        return observed(lookup(target,n,k),('' if target is doc else 'model.')+k)
                    def model(read):
                        touch('opening')
                        return opening(read)
                    with self.subTest(boundary=boundary,broken=broken), \
                            patch.object(fitz.Annot,'info',property(lambda a:Info(info.__get__(a)))), \
                            patch.object(fitz.Page,'annot_xrefs',lambda p:[observed(refs(p)[0],'ref')]), \
                            patch.object(fitz.Document,'xref_get_key',keys),patch.object(se,'_model',model):
                        with self.assertRaisesRegex(ValueError,'^review changed$'):
                            se.printed_pagination(page,self.read)
                        self.assertEqual(calls[-1],boundary)
                        if not boundary.startswith('model.'):
                            self.assertNotIn('opening',calls)
                    self.valid=True
                    self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_objects_must_match_before_cleanup_can_restore_review(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            raw,exit_model=fitz.Document.xref_object,fitz.Document.__exit__
            class Delayed(str):
                def __eq__(value,other):
                    self.valid=False
                    return super(Delayed,value).__eq__(other)
            for boundary in range(1,7):
                for mode in ('withdraw','error','delayed','wrong'):
                    self.valid=True
                    calls,closed=[],[]
                    def object_text(target,*args,**kwargs):
                        calls.append(target is doc)
                        value=raw(target,*args,**kwargs)
                        self.valid=True
                        if len(calls)==boundary:
                            if mode=='delayed':
                                return Delayed(value)
                            if mode=='wrong':
                                return value.replace('/Type/','/Other/')
                            self.valid=False
                            if mode=='error':
                                raise RuntimeError('private object failure')
                        return value
                    def close(target,*args):
                        closed.append(target is doc)
                        self.valid=True
                        return exit_model(target,*args)
                    with self.subTest(boundary=boundary,mode=mode), \
                            patch.object(fitz.Document,'xref_object',object_text), \
                            patch.object(fitz.Document,'__exit__',close), \
                            patch.object(fitz.Document,'xref_stream_raw') as stream:
                        with self.assertRaisesRegex(ValueError,'^review changed$' if mode in ('withdraw','error')
                                                    else '^review original annotation$'):
                            se.printed_pagination(page,self.read)
                        if mode!='wrong':
                            self.assertEqual(len(calls),boundary)
                        self.assertEqual(closed,[False])
                        stream.assert_not_called()
            for absent in ('','null','<<>>'):
                with self.subTest(absent=absent),patch.object(fitz.Document,'xref_object',return_value=absent):
                    with self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,self.read)
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_object_numbers_are_positive_native_integers_before_use(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            class Deferred(int):
                def __format__(self,spec):
                    raise AssertionError('formatted an unverified reference')
                def __eq__(self,value):
                    raise AssertionError('compared an unverified reference')
            for boundary in ('page','annotation','catalog','model annotation','model page'):
                for change in (Deferred,lambda _:True,lambda _:0,lambda _:-1,lambda _:10**10):
                    seen=[]
                    targets=iter(('page','annotation','model annotation','model page'))
                    def read(fn,*args,**opts):
                        if seen and fn.__name__!='<lambda>':
                            raise AssertionError('continued after invalid object number')
                        value=self.read(fn,*args,**opts)
                        role=None
                        if fn is getattr and args[1]=='xref':
                            role=next(targets)
                        if getattr(fn,'__name__','')=='pdf_catalog':
                            role='catalog'
                        if role==boundary:
                            seen.append(role)
                            return change(value)
                        return value
                    with self.subTest(boundary=boundary,change=change), \
                            self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,read)
                    self.assertEqual(seen,[boundary])
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_metadata_requires_native_flags_rotation_and_page_index_before_use(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            class Deferred(int):
                def __eq__(self,other):
                    raise AssertionError('compared deferred value')
                def __add__(self,other):
                    raise AssertionError('added deferred value')
            for name in ('rotation','flags','number'):
                for make in (Deferred,float,lambda _:False,lambda _:-1,lambda _:1,lambda _:None):
                    hits=[]
                    def read(fn,*args,**kw):
                        if hits:
                            raise AssertionError('continued after invalid counter metadata')
                        value=self.read(fn,*args,**kw)
                        if fn is getattr and args[1]==name:
                            hits.append(name)
                            return make(value)
                        return value
                    with self.subTest(field=name,make=make),patch.object(se,'_model') as model, \
                            self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,read)
                    model.assert_not_called()
                    self.assertEqual(hits,[name])
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_metadata_rejects_aliases_and_inconsistent_document_totals(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            class Deferred(float):
                def __le__(self,other):
                    raise AssertionError('compared a deferred measurement')
                __ge__=__le__
            for name in ('height','y0','y1','width','page_count'):
                for make in (Deferred,lambda _:True,lambda _:None,lambda _:float('nan'),
                             lambda _:float('inf'),lambda _:-1):
                    with self.subTest(field=name,make=make),patch.object(se,'_render_hash') as digest:
                        def read(fn,*args,**kw):
                            value=self.read(fn,*args,**kw)
                            if fn is getattr and args[1]==name:
                                return make(value)
                            return value
                        with self.assertRaisesRegex(ValueError,'^review original annotation$'):
                            se.printed_pagination(page,read)
                        digest.assert_not_called()
            for total in (0,2,True,1.0):
                def read(fn,*args,**kw):
                    if fn is len and args[0] is doc:
                        return total
                    return self.read(fn,*args,**kw)
                with self.subTest(total=total),patch.object(se,'_model') as model, \
                        self.assertRaisesRegex(ValueError,'^review original annotation$'):
                    se.printed_pagination(page,read)
                model.assert_not_called()
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_box_comparison_stops_at_each_coordinate_without_native_equality(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page,self.read)
            case=self
            fields=('x0','y0','x1','y1')
            for box in ('rect','mediabox','cropbox'):
                for coordinate in fields:
                    for broken in (False,True):
                        self.valid=True
                        calls=[]
                        class Guarded(fitz.Rect):
                            def __getattribute__(obj,key):
                                value=super().__getattribute__(key)
                                if key in fields and hasattr(obj,'ready'):
                                    calls.append(key)
                                    case.valid=key!=coordinate
                                    if broken and not case.valid:
                                        raise RuntimeError('private coordinate')
                                return value
                            def __eq__(obj,other):
                                raise AssertionError('deferred rectangle comparison')
                        def read(fn,*args,**kwargs):
                            value=self.read(fn,*args,**kwargs)
                            if fn is getattr and args[0] is page and args[1]==box:
                                value=Guarded(value)
                                value.ready=True
                            return value
                        with self.subTest(box=box,coordinate=coordinate,broken=broken), \
                                patch.object(se,'_model') as model, \
                                self.assertRaisesRegex(ValueError,'^review changed$'):
                            se.printed_pagination(page,read)
                        model.assert_not_called()
                        self.assertEqual(calls[-1:], [coordinate])
            self.valid=True
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_box_rejects_a_false_equality_or_deferred_coordinate(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            class Alias(float):
                def __eq__(self,other):
                    raise AssertionError('deferred coordinate comparison')
            class Box(fitz.Rect):
                def __eq__(self,other):
                    return True
            for name in ('rect','mediabox','cropbox'):
                for replacement in (False,Alias(0),float('inf'),float('nan'),1.0,-1.0):
                    def read(fn,*args,**kwargs):
                        value=self.read(fn,*args,**kwargs)
                        if fn is getattr and args[0] is page and args[1]==name:
                            value=Box(value)
                            value.x0=replacement
                        return value
                    with self.subTest(box=name,replacement=replacement),patch.object(se,'_model') as model, \
                            self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,read)
                    model.assert_not_called()

    def test_counter_model_dimensions_match_the_checked_page_box(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            for field in ('width','height'):
                def read(fn,*args,**kwargs):
                    value=self.read(fn,*args,**kwargs)
                    if fn is getattr and args[1]==field and value in (480,300):
                        return value+1
                    return value
                with self.subTest(field=field),patch.object(se,'_render_hash') as digest:
                    with self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,read)
                    digest.assert_not_called()
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_output_must_match_the_box_reviewed_before_model_cleanup(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            native=fitz.Annot.rect
            class Alias(float):
                def __eq__(self,other):
                    raise AssertionError('deferred coordinate comparison')
            for pos in range(4):
                for replacement in (False,Alias(expected['rect'][pos]),float('nan'),expected['rect'][pos]+1):
                    models=[]
                    class Box(fitz.Rect):
                        def __iter__(self):
                            for n in range(4):
                                if n==pos and models and models[0].is_closed:
                                    yield replacement
                                else:
                                    yield self[n]
                    def observe(read):
                        with model(read) as document:
                            models.append(document)
                            yield document
                    model=se._model
                    with self.subTest(pos=pos,replacement=replacement), \
                            patch.object(fitz.Annot,'rect',property(lambda a:Box(native.__get__(a)))), \
                            patch.object(se,'_model',contextmanager(observe)), \
                            patch.object(se,'_render_hash') as digest, \
                            self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,self.read)
                    self.assertEqual(len(models),1)
                    self.assertTrue(models[0].is_closed)
                    digest.assert_not_called()
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_trace_must_enclose_the_same_glyphs_before_containment(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page)
            trace=page.get_texttrace()[0]
            class Deferred(float):
                def __float__(self):
                    raise AssertionError('deferred coercion')
            for n,value in enumerate(trace['bbox']):
                for change in (Deferred(value),False,float('nan'),value+(.1 if n<2 else -.1)):
                    box=list(trace['bbox'])
                    box[n]=change
                    original=fitz.Annot.rect
                    class Mark(fitz.Rect):
                        def contains(self,*args):
                            raise AssertionError('unverified trace passed to containment')
                    with self.subTest(n=n,change=change), \
                            patch.object(fitz.Page,'get_texttrace',return_value=[dict(trace,bbox=box)]), \
                            patch.object(fitz.Annot,'rect',property(lambda a:Mark(original.__get__(a)))), \
                            patch.object(se,'_render_hash') as digest, \
                            self.assertRaisesRegex(ValueError,'^review original annotation$'):
                        se.printed_pagination(page,self.read)
                    digest.assert_not_called()
            chars=list(trace['chars'])
            chars[3]=(*chars[3][:3],(180.,270.,301.,280.))
            with patch.object(fitz.Page,'get_texttrace',return_value=[dict(trace,chars=chars)]), \
                    self.assertRaisesRegex(ValueError,'^review original annotation$'):
                se.printed_pagination(page,self.read)
            self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_interior_glyph_requires_independent_geometry_after_cleanup(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page,self.read)
            native=fitz.Page.get_texttrace
            for replace_model in (False,True):
                models=[]
                def changed(target):
                    result=native(target)
                    model=target.parent is not doc
                    if model:
                        models.append(target.parent)
                    if model==replace_model:
                        chars=list(result[0]['chars'])
                        left,top,right,bottom=chars[3][3]
                        chars[3]=(*chars[3][:3],(left+.25,top,right,bottom))
                        result[0]['chars']=chars
                    return result
                with self.subTest(model=replace_model), \
                        patch.object(fitz.Page,'get_texttrace',changed), \
                        patch.object(se,'_render_hash') as digest, \
                        self.assertRaisesRegex(ValueError,'^review original annotation$'):
                    se.printed_pagination(page,self.read)
                digest.assert_not_called()
                self.assertEqual(len(models),1)
                self.assertTrue(models[0].is_closed)
                self.assertFalse(doc.is_closed)
                self.assertEqual(se.printed_pagination(page,self.read),expected)

    def test_counter_coordinate_review_loss_closes_model_without_advancing(self):
        with fitz.open() as src:
            page=src.new_page(width=480,height=300)
            page.add_freetext_annot(fitz.Rect(180,268,300,290),'Page 1 of 1',fontsize=11)
            data=src.tobytes()
        with fitz.open(stream=data,filetype='pdf') as doc:
            page=doc[0]
            expected=se.printed_pagination(page,self.read)
            native=fitz.Page.get_texttrace
            for model in (True,False):
                for position in range(4):
                    models=[]
                    visited=[]
                    def coordinates(box):
                        for i,value in enumerate(box):
                            visited.append(i)
                            self.valid=i!=position
                            yield value
                    def interrupted(target):
                        spans=native(target)
                        reference=target.parent is not doc
                        if reference:
                            models.append(target.parent)
                        if reference==model:
                            chars=list(spans[0]['chars'])
                            chars[3]=(*chars[3][:3],coordinates(chars[3][3]))
                            spans[0]['chars']=chars
                        return spans
                    with self.subTest(model=model,position=position), \
                            patch.object(fitz.Page,'get_texttrace',interrupted), \
                            patch.object(se,'_render_hash') as digest, \
                            self.assertRaisesRegex(ValueError,'^review changed$'):
                        se.printed_pagination(page,self.read)
                    self.valid=True
                    digest.assert_not_called()
                    self.assertEqual(visited,list(range(position+1)))
                    self.assertEqual(len(models),1)
                    self.assertTrue(models[0].is_closed)
                    self.assertFalse(doc.is_closed)
                    self.assertEqual(se.printed_pagination(page,self.read),expected)
