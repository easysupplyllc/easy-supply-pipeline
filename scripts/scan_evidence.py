"""Local scan corroboration only. python scripts/scan_evidence.py ORIGINAL.pdf PAGE < excerpt.txt
For two full scans or matching scans with verified printed headers or footers use ORIGINAL.pdf PAGE --continuation and a form feed between
complete boundary paragraphs. Set nextPage to PAGE+1 in the clause. Confirm each
page independently, original sequence, continuity and all surrounding qualifiers.
For scanned single columns separated by a native footer and header, compare
both printed lines and their scope before setting marginTransitionConfirmed.
When both pages have headers and footers, review all four printed lines
independently, including the outer lines, before confirming the transition.
Page numbers start at 1. Output is an unreviewed scan locator. Review the
whole original page and transcript, including adjacent qualifiers, before
setting visualConfirmed and transcriptionConfirmed on a clause's scan.
For wrapped text confirm the complete paragraph and reading order with
wrappedTextConfirmed and review surrounding qualifiers with qualifiersConfirmed.
For two columns, confirm the entire reading order with columnOrderConfirmed
and independentProseConfirmed only after verifying these are separate complete
prose paragraphs, not a table, parallel versions or a continued clause.
For two paragraphs in either column review every boundary and exception before
setting paragraphBoundariesConfirmed. With three blocks verify the shorter
column actually ends and the lower space is blank before setting
shortColumnConfirmed. Confirm singleLanguageConfirmed only for single-language
prose after excluding parallel translations. On mixed pages, review the entire separate header/footer before setting
adjacentTextConfirmed. For mixed columns also verify the full printed line,
its scope and all image edges before setting marginConfirmed. For two margins, also check each line independently with
headerConfirmed and footerConfirmed. For a single column with one or two printed
margins check singleColumnConfirmed, paragraph boundaries and all qualifiers. For stacked scans confirm all panels, order and
neighboring qualifiers with allPanelsConfirmed. Independently check printed
pagination against the original and page count before setting printedCounterConfirmed. Never replace a text-layer citation, sign off an amount or infer authorization.
"""
from contextvars import ContextVar
from contextlib import contextmanager
import csv
from hashlib import sha256
import io
import json
import math
import re
from pathlib import Path
import subprocess
import sys
import operator
import fitz


def image_regions(page,*,read=None,paired=False):
    """Allow up to eight vertically separated upright scan panels.

    Only printed headers and footers may accompany the stack. Keep the
    original reading order unambiguous, with no overlaid text or drawings.
    """
    if read is None:
        read=_direct
    if read(getattr,page,'rotation') or read(getattr,page,'cropbox')!=read(getattr,page,'mediabox'):
        raise ValueError('review page geometry')
    bounds=read(getattr,page,'rect')
    images=_checked_call(read,page,'get_image_info')
    count=read(lambda:len(images))
    if paired and count!=1:
        raise ValueError('review continuation panels')
    if not 1<=count<=8 or _checked_call(read,page,'get_drawings'):
        raise ValueError('review scan panels')
    boxes=[]
    for image in images:
        rect=fitz.Rect(image['bbox'])
        a,b,c,d,_,_=image['transform']
        if not (a>0 and d>0 and b==c==0 and not rect.is_empty and bounds.contains(rect)):
            raise ValueError('review image placement')
        boxes.append(rect)
    boxes.sort(key=lambda rect:rect.y0)
    if any(top.y1+2>bottom.y0 for top,bottom in zip(boxes,boxes[1:])):
        raise ValueError('review overlapping panels')
    glyphs=0
    for span in _checked_call(read,page,'get_texttrace'):
        if span['type']!=0 or span['opacity']!=1:
            raise ValueError('review text layer')
        for code,_,_,box in span['chars']:
            if (code in (0,65533) or not bounds.contains(fitz.Rect(box))
                    or not (box[3]+2<=boxes[0].y0 or box[1]>=boxes[-1].y1+2)):
                raise ValueError('review text overlap')
            glyphs+=1
    mixed=bool(_checked_call(read,page,'get_text').strip())
    if bool(glyphs)!=mixed:
        raise ValueError('review text layer')
    return boxes,mixed


def _direct(fn,*args,**kwargs):
    return fn(*args,**kwargs)


def _checked_call(read,target,name,*args,**options):
    # A descriptor can withdraw the review and return a method that
    # restores it. Check lookup and execution separately, even on error.
    method=read(getattr,target,name)
    return read(method,*args,**options)


def _raster(page,zoom,read,**options):
    return _checked_call(read,page,'get_pixmap',matrix=fitz.Matrix(zoom,zoom),
                      colorspace=fitz.csRGB,alpha=False,**options)


def _render_png(pix,read):
    # A failed encoder lookup can unwind directly to document cleanup.
    # Check the original before cleanup or the encoder can restore it.
    encode=read(getattr,pix,'tobytes')
    return read(encode,'png')


def _render_hash(data,read):
    # Resolve the method inside its own checkpoint. A descriptor can
    # fail or invalidate the page before the returned method runs.
    digest=read(sha256,data)
    return read(read(getattr,digest,'hexdigest'))


class ModelCloseError(ValueError):
    """A failed temporary PDF cleanup invalidates the scan session."""


@contextmanager
def _model(read):
    # Keep the handle even when the checkpoint following construction
    # raises. Entry and exit may independently change a review. A failed
    # entry still needs cleanup, after observing the failure.
    doc=None
    entered=False
    body_error=None
    def create():
        nonlocal doc
        doc=fitz.open()
        return doc
    try:
        with read(create) as model:
            entered=True
            try:
                yield read(lambda:model)
            except Exception as error:
                body_error=error
                raise
        # A native context must never turn a body failure into success.
        if body_error is not None:
            raise body_error
    except Exception as error:
        if entered and error is not body_error:
            raise ModelCloseError('review PDF cleanup') from None
        raise
    finally:
        try:
            read(lambda:None)
        finally:
            if doc is not None and not entered:
                try:
                    doc.close()
                except Exception:
                    raise ModelCloseError('review PDF cleanup') from None
                finally:
                    read(lambda:None)


def _span(view,start,end,read):
    # Built-in memoryview slicing cannot call a Python reader. Avoid
    # thousands of inventory replays per image for native byte views.
    if type(view) is memoryview:
        return view[start:end]
    return _checked_call(read,view,'__getitem__',slice(start,end))


def printed_pagination(page,read=_direct):
    """Allow only one static, printed page counter matching the original.

    Reconstruct its complete inert FreeText dictionary, appearance and font
    in memory. Match all objects, not just the display string or flags.
    Other producers/layouts stay on manual review.
    """
    doc=read(getattr,page,'parent')
    refs=_checked_call(read,page,'annot_xrefs')
    def attr(obj,name):
        return read(getattr,obj,name)
    def require(ok):
        if not ok:
            raise ValueError('review original annotation')
    # A native result can defer reads to individual fields. Guard each
    # before another lookup, comparison or model open could restore review.
    def field(row,index,expected=str):
        value=read(operator.getitem,row,index)
        require(type(value) is expected)
        return value
    def pair(target,key,path):
        values=_checked_call(read,target,'xref_get_key',key,path)
        require(read(len,values)==2)
        return field(values,0),field(values,1)
    def object_number(value):
        # Match the same decimal range as the generation-zero links.
        # Never invoke a custom equality or formatter between checkpoints.
        require(type(value) is int and 0<value<10**10)
        return value
    def ref(target,key,path):
        kind,value=pair(target,key,path)
        require(kind=='xref' and re.fullmatch(r'[1-9][0-9]{0,9} 0 R',value))
        return int(value[:-4])
    require(not attr(page,'first_widget'))
    a=attr(page,'first_annot')
    page_ref=object_number(attr(page,'xref'))
    annots=pair(doc,page_ref,'Annots')
    count=read(len,refs)
    if not count and a is None and annots in (('null','null'),('array','[]')):
        return None
    require(count==1 and a is not None)
    entry=read(operator.getitem,refs,0)
    require(field(entry,1,int)==fitz.PDF_ANNOT_FREE_TEXT)
    annot_ref=object_number(attr(a,'xref'))
    require(annot_ref==field(entry,0,int))
    flags=attr(a,'flags')
    require(type(flags) is int and flags==fitz.PDF_ANNOT_IS_PRINT and
            annots==('array',f'[{annot_ref} 0 R]'))
    rect=attr(page,'rect')
    rotation=attr(page,'rotation')
    require(type(rotation) is int and rotation==0)
    # Rect equality can read several coordinates before returning or
    # dispatch to a subclass. Check each lookup and compare only native
    # values, before opening the independent appearance model.
    def coordinates(box):
        values=[]
        for key in ('x0','y0','x1','y1'):
            value=attr(box,key)
            require(type(value) in (float,int) and 0<=value<math.inf)
            values.append(value)
        require(values[0]<values[2] and values[1]<values[3])
        return tuple(values)
    page_bounds=coordinates(rect)
    require(page_bounds==coordinates(attr(page,'mediabox'))==coordinates(attr(page,'cropbox')))
    require(all(pair(doc,page_ref,k)[0]=='null' for k in ('AA','A','Dur','Trans','UserUnit')))
    catalog=object_number(_checked_call(read,doc,'pdf_catalog'))
    require(all(pair(doc,catalog,k)[0]=='null'
                for k in ('AA','OpenAction','AcroForm','OCProperties','Names/JavaScript','Names/EmbeddedFiles')))
    r=attr(a,'rect')
    mark=coordinates(r)
    require(page_bounds[0]<=mark[0]<mark[2]<=page_bounds[2] and
            page_bounds[1]<=mark[1]<mark[3]<=page_bounds[3])
    total=read(len,doc)
    require(type(total) is int and total>0)
    # len() can coerce integer-like objects. Confirm the direct native
    # count independently before using it in the reconstructed label.
    pages=attr(doc,'page_count')
    require(type(pages) is int and pages==total)
    index=attr(page,'number')
    require(type(index) is int and 0<=index<total)
    number=index+1
    text=f'Page {number} of {total}'
    info=attr(a,'info')
    # Resolve geometry under the same review as native annotation reads.
    # A later measurement or appearance call must not restore a lost page.
    def measure(box,key):
        value=attr(box,key)
        # Native page coordinates are floats. Reject deferred comparisons,
        # nonfinite values and dimensions that could change the model.
        require(type(value) in (float,int) and 0<=value<math.inf and (value>0 or key=='y0'))
        if box is rect:
            axis=0 if key=='width' else 1
            require(value==page_bounds[axis+2]-page_bounds[axis])
        else:
            require(value=={'height':mark[3]-mark[1],'y0':mark[1],'y1':mark[3]}[key])
        return value
    require(_checked_call(read,rect,'contains',r) and 16<=measure(r,'height')<=40 and
            (measure(r,'y1')<=60 or measure(r,'y0')>=measure(rect,'height')-60) and
            field(info,'content')==text and field(info,'id')=='fitz-A0')
    appearance=ref(doc,annot_ref,'AP/N')
    font=ref(doc,appearance,'Resources/Font/Helv')
    require(not _checked_call(read,doc,'xref_is_stream',annot_ref) and
            not _checked_call(read,doc,'xref_is_stream',font) and
            _checked_call(read,doc,'xref_is_stream',appearance) and
            pair(doc,appearance,'Filter')[0]=='null')
    # Iterating inside list(), join() or Rect() performs multiple
    # reads under one checkpoint. Stop on the first lost review even
    # when the next glyph, coordinate or digest would restore it.
    def exact_values(values,count):
        iterator=read(iter,values)
        end=object()
        for _ in range(count):
            value=read(next,iterator,end)
            require(value is not end)
            yield value
        require(read(next,iterator,end) is end)
    # A replacement span box can still fit inside the annotation. Compare
    # its literal extent with the glyphs before invoking native containment.
    def trace_box(values):
        coords=[]
        for n,value in enumerate(exact_values(values,4)):
            require(type(value) in (float,int) and mark[n%2]<=value<=mark[2+n%2])
            coords.append(value)
        require(coords[0]<coords[2] and coords[1]<coords[3])
        return tuple(coords)
    def counter_geometry(target):
        trace=_checked_call(read,target,'get_texttrace')
        require(read(len,trace)==1)
        span=read(operator.getitem,trace,0)
        chars=read(operator.getitem,span,'chars')
        glyphs=[]
        for n,glyph in enumerate(exact_values(chars,len(text))):
            require(field(glyph,0,int)==ord(text[n]))
            glyphs.append(trace_box(read(operator.getitem,glyph,3)))
        extent=trace_box(read(operator.getitem,span,'bbox'))
        require(extent==tuple((min if n<2 else max)(axis) for n,axis in enumerate(zip(*glyphs))))
        return tuple(glyphs),extent
    with _model(read) as model:
        blank=_checked_call(read,model,'new_page',width=measure(rect,'width'),height=measure(rect,'height'))
        expected=_checked_call(read,blank,'add_freetext_annot',fitz.Rect(mark),text,fontsize=11)
        def object_text(target,x,role):
            # Require native dictionary text before replacement or equality.
            # Identical missing objects and deferred string operations cannot
            # establish that the original matches this independent model.
            value=_checked_call(read,target,'xref_object',x,compressed=True)
            require(type(value) is str and value.startswith('<</Type/'+role+'/') and value.endswith('>>'))
            return value
        expected_ref=object_number(attr(expected,'xref'))
        ap=ref(model,expected_ref,'AP/N')
        face=ref(model,ap,'Resources/Font/Helv')
        standard=object_text(model,expected_ref,'Annot').replace(f"/P {object_number(attr(blank,'xref'))} 0 R",f'/P {page_ref} 0 R')
        standard=standard.replace(f'/N {ap} 0 R',f'/N {appearance} 0 R')
        form=object_text(model,ap,'XObject').replace(f'/Helv {face} 0 R',f'/Helv {font} 0 R')
        require(object_text(doc,annot_ref,'Annot')==standard and object_text(doc,appearance,'XObject')==form and
                object_text(doc,font,'Font')==object_text(model,face,'Font'))
        # Hash only the immutable original that actually matched this
        # model. A second native read after cleanup can supply different
        # bytes, and two missing streams must never count as a match.
        original=_checked_call(read,doc,'xref_stream_raw',appearance)
        require(type(original) is bytes and original)
        reference=_checked_call(read,model,'xref_stream_raw',ap)
        require(type(reference) is bytes and original==reference)
        # Capture independent immutable geometry while the verified
        # model is alive. Equal unions can hide a shifted interior glyph.
        reference_geometry=counter_geometry(blank)
    # In this narrow path the counter must be the only native text.
    require(_checked_call(read,_checked_call(read,page,'get_text'),'strip')==text)
    glyphs,extent=counter_geometry(page)
    require((glyphs,extent)==reference_geometry)
    bounds=read(fitz.Rect,extent)
    require(coordinates(bounds)==extent and _checked_call(read,r,'contains',bounds))
    require(coordinates(bounds)==extent)
    # Native iteration can diverge from the named fields after cleanup.
    # Only serialize the immutable geometry that built the matching model.
    require(coordinates(r)==mark)
    for n,value in enumerate(exact_values(r,4)):
        require(type(value) in (float,int) and value==mark[n])
    return dict(page=number,total=total,rect=list(mark),appearanceHash=_render_hash(original,read))


def verify_panels(page,pix,zoom,regions,read=_direct):
    """Compare every panel to its own source, including uncited margins.
    The image bbox alone can survive a clipping path that removes a term.
    Check dimensions before decoding or matching embedded image references.
    """
    def require(ok):
        if not ok:
            raise ValueError('review scan panels')
    resources=_checked_call(read,page,'get_images')
    require(len(resources)==len(regions))
    expected={}
    extent=fitz.Rect(read(getattr,pix,'irect'))
    for region in regions:
        box=region*fitz.Matrix(zoom,zoom)
        require(box==fitz.Rect(box.irect) and extent.contains(box.irect))
        expected[tuple(region)]=box.irect
    shapes=sorted((r.width,r.height) for r in expected.values())
    require(sorted((r[2],r[3]) for r in resources)==shapes)
    require(all(r[0]>0 and not r[1] and r[4]==8 and r[5] in ('DeviceRGB','ICCBased') for r in resources))
    refs={r[0] for r in resources}
    require(len(refs)==len(regions))
    samples=read(getattr,pix,'samples_mv')
    stride=read(getattr,pix,'stride')
    for placement in _checked_call(read,page,'get_image_info',xrefs=True):
        ref=placement.get('xref')
        box=expected.pop(tuple(placement['bbox']),None)
        require(ref in refs and box is not None)
        refs.remove(ref)
        source=read(fitz.Pixmap,read(getattr,page,'parent'),ref)
        require(read(getattr,source,'n')==3 and not read(getattr,source,'alpha') and
                read(getattr,source,'width')==box.width and read(getattr,source,'height')==box.height)
        original=read(getattr,source,'samples_mv')
        source_stride=read(getattr,source,'stride')
        for y in range(box.height):
            start=(box.y0+y)*stride+box.x0*3
            require(_span(samples,start,start+box.width*3,read)==
                    _span(original,y*source_stride,(y+1)*source_stride,read))
        del original,source
    require(not refs and not expected)


class OriginalPageError(ValueError):
    """The page no longer belongs to the reviewed document."""


def check_original(doc,page,n):
    # Read only wrapper fields, even when a native operation failed.
    try:
        state=vars(page)
        if (state.get('parent') is doc and type(state.get('number')) is int
                and state['number']==n-1):
            return
    except Exception:
        pass
    raise OriginalPageError('review original page')


def original_size(doc,n,read=_direct):
    page=_checked_call(read,doc,'__getitem__',n-1)
    check_original(doc,page,n)
    def checked(fn,*args):
        try:
            return read(fn,*args)
        finally:
            check_original(doc,page,n)
    return checked(scan_size,page,checked)


def preflight_continuation(doc,number):
    preflight_continuations(doc,[number])


def preflight_continuations(doc,numbers,singles=(),checkpoint=None):
    """Check each edge, then each distinct original before starting OCR.

    All layout metadata is local to this open document. Never reuse a
    check by page number across reviews, or cache rendered pixels.
    """
    # Sample at native boundaries even on failure. A later metadata
    # callback or document exit could restore a withdrawn review.
    current=None
    def checked(fn,*args,**kwargs):
        try:
            return fn(*args,**kwargs)
        finally:
            if checkpoint:
                checkpoint()
            if current is not None:
                check_original(doc,*current)

    def original(n):
        nonlocal current
        page=_checked_call(checked,doc,'__getitem__',n-1)
        # Validate the newly selected wrapper before any property on
        # it can restore a lost parent. From here the read guard must
        # check this page even if its number lookup raises.
        current=(page,n)
        check_original(doc,page,n)
        if checked(getattr,page,'number')!=n-1:
            raise OriginalPageError('review scan page')
        check_original(doc,page,n)
        return page

    def layout(n,paired):
        page=original(n)
        size=checked(scan_size,page,checked)
        counter=checked(printed_pagination,page,checked)
        return size,counter,checked(image_regions,page,read=checked,paired=paired)

    layouts={}
    for number in numbers:
        if type(number) is not int or not 1<=number<checked(len,doc):
            raise ValueError('review page sequence')
        for n in (number,number+1):
            if n not in layouts:
                layouts[n]=layout(n,True)
        size,left,first=layouts[number]
        other,right,second=layouts[number+1]
        if size!=other:
            raise ValueError('review page sequence')
        if left or right:
            if not left or not right or left['rect']!=right['rect']:
                raise ValueError('review printed sequence')
            if first!=second:
                raise ValueError('review scan alignment')
    # Independent citations can have a different page size or a stack
    # of panels. They share the document gate, never pair alignment.
    for n in singles:
        if type(n) is not int or not 1<=n<=checked(len,doc):
            raise ValueError('review scan page')
        if n not in layouts:
            layouts[n]=layout(n,False)
    # Clipping can hide a final qualifier without changing the page
    # render. Compare even the last raster to its complete original.
    renders={}
    for n,(size,counter,(regions,mixed)) in layouts.items():
        if checkpoint:
            checkpoint()
        page=original(n)
        if checked(scan_size,page,checked)!=size:
            raise ValueError('review scan dimensions')
        if counter:
            check_counter_gap(counter,regions,mixed)
        region=regions[0]
        zoom=min(3,3000/max(size[0],size[1],1))
        pix=_raster(page,zoom,checked)
        if len(regions)==1 and not counter and mixed and region.width==size[0] and region.height>=.8*size[1]:
            checked(native_margins,page,pix,zoom,region,checked)
        else:
            checked(verify_panels,page,pix,zoom,regions,checked)
        token=_render_hash(_render_png(pix,checked),checked)
        # Stop before another page can run native code or overwrite
        # the cause of this failure. The caller still pins the full map.
        if type(token) is not str or not re.fullmatch(r'[0-9a-f]{64}',token):
            raise OriginalPageError('review original render')
        renders[n]=token
        del pix
    return renders


def check_counter_gap(pagination,regions,mixed):
    if pagination:
        r=fitz.Rect(pagination['rect'])
        if not mixed or not (r.y1+4<=regions[0].y0 or r.y0>=regions[-1].y1+4):
            raise ValueError('review margin overlap')


# Keep the single-page reader usable independently and isolate its
# guard to the current extraction, including nested or failed reads.
_extraction=ContextVar('scan_extraction',default=_direct)


def reviewed_page(page,read):
    token=_extraction.set(read)
    try:
        return read_page(page)
    finally:
        _extraction.reset(token)


def _dimensions(region,read):
    # Each property can enter native code. Check the first read before
    # another property or a renderer can restore a withdrawn review.
    return read(getattr,region,'width'),read(getattr,region,'height')


def _framed(region,width,height,read):
    return (read(getattr,region,'width')==width and
            read(getattr,region,'height')>=.8*height)


def read_page(page):
    read=_extraction.get()
    if not _checked_call(read,page,'get_images'):
        raise ValueError('review original page')
    pagination=read(printed_pagination,page,read)
    regions,mixed=read(image_regions,page,read=read)
    check_counter_gap(pagination,regions,mixed)
    rect=read(getattr,page,'rect')
    page_width,page_height=_dimensions(rect,read)
    zoom=min(3,3000/max(page_width,page_height,1))
    framed=_framed(regions[0],page_width,page_height,read)
    pix=_raster(page,zoom,read)
    # Large full-width mixed pages compare against the complete source
    # in margin_columns. Plain pages (including full-bleed images)
    # can otherwise skip both margin and ink checks. Require the exact
    # source raster before OCR on every path without that later proof.
    # Printed annotations return directly with a body hash, so even a
    # full-width annotated scan never reaches margin_columns.
    if pagination or len(regions)>1 or not (mixed and framed):
        read(verify_panels,page,pix,zoom,regions,read)
    png=_render_png(pix,read)
    digest=_render_hash(png,read)
    width,height=read(getattr,pix,'width'),read(getattr,pix,'height')
    output=read(subprocess.run,['tesseract','stdin','stdout','-l','eng','tsv'],
                          input=png,capture_output=True,check=True,timeout=25).stdout
    if not 0<len(output)<=2000000:
        raise ValueError('review scan')
    lines={}
    for row in csv.DictReader(io.StringIO(output.decode('utf8')),delimiter='\t',quoting=csv.QUOTE_NONE):
        if row['level']!='5' or not row['text'].strip():
            continue
        x,y,w,h=[int(row[k]) for k in ('left','top','width','height')]
        score=float(row['conf'])
        if (not math.isfinite(score) or not 0<=score<=100 or not 0<=x<x+w<=width
                or not 0<=y<y+h<=height):
            raise ValueError('review scan')
        key=tuple(row[k] for k in ('page_num','block_num','par_num','line_num'))
        order=tuple(int(v) for v in (*key,row['word_num']))
        if min(order)<1 or order[0]!=1 or (key in lines and key!=next(reversed(lines))):
            raise ValueError('review OCR order')
        lines.setdefault(key,[]).append((row['text'],score,x,y,x+w,y+h,order))
    bounds=[list(r*fitz.Matrix(zoom,zoom)) for r in regions]
    if pagination:
        # A different counter cannot turn duplicate scan bodies into distinct pages.
        # Single-page citations also support stacks. Bind their entire
        # visible body, including gutters, in physical reading order.
        extent=fitz.Rect(regions[0])
        for region in regions[1:]:
            extent.include_rect(region)
        body=_raster(page,zoom,read,clip=extent)
        rows=list(lines.values())
        meta=dict(panels=bounds,mixed=True,pagination=pagination,bodyHash=_render_hash(read(getattr,body,'samples_mv'),read))
        return digest,rows,dict(meta,panelProof=read(ink_binding,[rows,meta],digest))
    if len(bounds)>1:
        return digest,list(lines.values()),dict(panels=bounds,mixed=mixed)
    if mixed:
        rows=list(lines.values())
        boxes=list(map(pixel_box,rows))
        # A clipped or OCR-omitted column must not downgrade a page
        # with two native margins into a simple single-panel citation.
        traces=_checked_call(read,page,'get_texttrace')
        both=(any(t['bbox'][3]<=regions[0].y0 for t in traces) and
              any(t['bbox'][1]>=regions[0].y1 for t in traces))
        # A full-width scan occupying at least 80% of the page must
        # account for every unscanned edge, even if OCR dropped a line.
        if framed or both or any(a[3]>b[1] for a,b in zip(boxes,boxes[1:])):
            return digest,rows,read(margin_columns,page,pix,zoom,regions[0],rows,digest,read)
        return digest,rows,bounds[0]
    # Preserve the original single-image locator shape. Require complete
    # coverage here, otherwise explicitly check the citation coordinates.
    if regions[0]!=rect:
        return digest,list(lines.values()),dict(panels=bounds,mixed=False)
    rows=list(lines.values())
    if 6<=len(rows)<=12 and len({w[6][1] for row in rows for w in row})==3:
        boxes=list(map(pixel_box,rows))
        if sum(a[3]>b[1] for a,b in zip(boxes,boxes[1:]))==1:
            # Asymmetric columns can indicate a dropped OCR block. Only
            # accept clean full-page images with no unexplained ink.
            return digest,rows,dict(inkProof=ink_proof(pix,rows,digest,read))
    return digest,rows


def verify_margin_raster(page,pix,zoom,region,read=_direct):
    def require(ok):
        if not ok:
            raise ValueError('review printed margin and scan extent')
    rect=read(getattr,page,'rect')
    require(rect==read(getattr,page,'mediabox'))
    width,height=_dimensions(rect,read)
    require(_framed(region,width,height,read) and region!=rect)
    box=region*fitz.Matrix(zoom,zoom)
    require(box==fitz.Rect(box.irect) and box.x0==0 and box.x1==read(getattr,pix,'width'))
    image,=_checked_call(read,page,'get_images')
    ref,mask,width,height,bits=image[:5]
    require(ref>0 and not mask and bits==8 and (width,height)==(box.width,box.height))
    source=read(fitz.Pixmap,read(getattr,page,'parent'),ref)
    stride=read(getattr,pix,'stride')
    require(read(getattr,source,'n')==3 and not read(getattr,source,'alpha') and
            read(getattr,source,'stride')==stride)
    original=read(getattr,source,'samples_mv')
    actual=read(getattr,pix,'samples_mv')
    require(original==_span(actual,int(box.y0)*stride,int(box.y1)*stride,read))
    return box


def native_margins(page,pix,zoom,region,read=_direct):
    """Reproduce every native line before any continuation is read.

    The raster alone does not prove that the native glyphs outside it
    are intact. Recheck at extraction, independent of any prior review.
    """
    def require(ok):
        if not ok:
            raise ValueError('review printed margin and scan extent')
    box=verify_margin_raster(page,pix,zoom,region,read)
    rect=read(getattr,page,'rect')
    page_width,page_height=_dimensions(rect,read)
    header,footer=region.y0>0,region.y1<page_height
    traces=_checked_call(read,page,'get_texttrace')
    require(len(traces)==int(header)+int(footer))
    texts=[''.join(chr(c[0]) for c in trace['chars']) for trace in traces]
    require(_checked_call(read,page,'get_text').strip().splitlines()==texts)
    for trace,text in zip(traces,texts):
        require(trace['dir']==(1,0) and text.isascii() and text.isprintable() and
                4<=len(text)<=120 and text==' '.join(text.split()))
    # OCR may still read a partially clipped glyph. Reproduce all
    # complete native lines and compare every exterior rendered pixel.
    with _model(read) as check_doc:
        create=read(getattr,check_doc,'new_page')
        blank=read(create,width=page_width,height=page_height)
        for trace,text in zip(traces,texts):
            require(trace['font']=='Helvetica' and 8<=trace['size']<=32)
            _checked_call(read,blank,'insert_text',trace['chars'][0][2],text,fontsize=trace['size'])
        check_pix=_raster(blank,zoom,read)
        stride=read(getattr,pix,'stride')
        top,bottom=int(box.y0)*stride,int(box.y1)*stride
        model=read(getattr,check_pix,'samples_mv')
        actual=read(getattr,pix,'samples_mv')
        require(_span(model,None,top,read)==_span(actual,None,top,read) and
                _span(model,bottom,None,read)==_span(actual,bottom,None,read))
    return box,header,footer,traces,texts


def margin_columns(page,pix,zoom,region,rows,digest,read=_direct):
    """One complete native line above and/or below one unscaled RGB raster.
    Require all the source pixels, including any OCR-omitted third block.
    A placement bbox alone does not rule out clipping in a PDF stream.
    """
    def require(ok):
        if not ok:
            raise ValueError('review printed margin and scan extent')
    box,header,footer,traces,texts=read(native_margins,page,pix,zoom,region,read)
    require(len(rows)>=len(traces)+2)
    body=rows[int(header):len(rows)-int(footer)]
    boxes={}
    for i,(trace,text) in enumerate(zip(traces,texts)):
        above=header and i==0
        marker=rows[0] if above else rows[-1]
        block=1 if above else body[-1][0][6][1]+1
        require([w[0] for w in marker]==text.split() and
                all(w[6]==(1,block,1,1,j) and w[1]>=85 for j,w in enumerate(marker,1)) and
                transcript(rows,text)[0]==marker)
        extent=fitz.Rect(trace['bbox'])*fitz.Matrix(zoom,zoom)
        outer=fitz.Rect(pixel_box(marker))
        require((extent+(-3,-3,3,3)).contains(outer) and
                (outer.y1+4*zoom<=box.y0 if above else outer.y0>=box.y1+4*zoom))
        boxes['header' if above else 'footer']=list(outer)
    # Keep a blank border on every side. No word or glyph cut at an edge.
    inset=box+(6,6,-6,-6)
    require(all(inset.contains(fitz.Rect(pixel_box(line))) for line in body) and
            ink_proof(pix,rows,digest,read))
    if header and footer:
        meta=dict(imageBox=list(box),marginBoxes=boxes,marginSide='both')
    else:
        meta=dict(imageBox=list(box),marginBox=list(outer),marginSide='header' if header else 'footer')
    return dict(meta,marginProof=ink_binding([rows,meta],digest))


def ink_proof(pix,rows,digest,read=_direct):
    # Ignore a two-pixel antialiasing fringe around recognized words.
    if sum(map(len,rows))>300 or read(getattr,pix,'n')!=3:
        return None
    width,height,stride=(read(getattr,pix,k) for k in ('width','height','stride'))
    if stride!=3*width:
        return None
    remaining=bytearray(read(getattr,pix,'samples_mv'))
    for line in rows:
        for _,_,x,y,r,b,_ in line:
            start=3*max(0,x-2)
            end=3*min(width,r+2)
            blank=b'\xff'*(end-start)
            for top in range(max(0,y-2),min(height,b+2)):
                offset=top*stride
                remaining[offset+start:offset+end]=blank
    if min(remaining)<245:
        return None
    return ink_binding(rows,digest)


def ink_binding(rows,digest):
    return sha256(json.dumps([digest,rows],separators=(',',':')).encode()).hexdigest()


def pixel_box(words):
    return [fn(w[i] for w in words) for i,fn in enumerate([min,min,max,max],2)]


def transcript(lines,value):
    """Match once across complete lines. Never repair spelling or hyphenation."""
    labels=[' '.join(w[0] for w in line) for line in lines]
    matches=[]
    for start,label in enumerate(labels):
        if not label or not value.startswith(label):
            continue
        remaining=value
        for i in range(start,len(lines)):
            if labels[i]==remaining:
                matches.append((start,i+1))
                break
            if not remaining.startswith(labels[i]+' '):
                break
            remaining=remaining[len(labels[i])+1:]
    (start,end),=matches
    if end-start>4:
        raise ValueError('review long passage')
    selected=lines[start:end]
    words=[w for line in selected for w in line]
    if not all(85<=w[1]<=100 for w in words):
        raise ValueError('review transcription')
    # The TSV paragraph must be complete, even when only its first
    # line was requested. Legacy single-line test locators have no IDs.
    if len(words[0])==6 and len(selected)==1:
        return words,{}
    paragraph=words[0][6][:3]
    if [i for i,line in enumerate(lines) if line[0][6][:3]==paragraph]!=list(range(start,end)):
        raise ValueError('review complete paragraph')
    for n,line in enumerate(selected,1):
        if any(w[6]!=(*paragraph,n,j) for j,w in enumerate(line,1)):
            raise ValueError('review reading order')
    boxes=list(map(pixel_box,selected))
    for line,(x,y,right,bottom) in zip(selected,boxes):
        height=bottom-y
        if any(b[2]<a[4] or b[2]-a[4]>2*height or max(a[3],b[3])>=min(a[5],b[5])
               for a,b in zip(line,line[1:])):
            raise ValueError('review columns')
    if len(selected)==1:
        return words,{}
    for a,b in zip(boxes,boxes[1:]):
        unit=min(a[3]-a[1],b[3]-b[1])
        if not (0<b[1]-a[3]<=unit and abs(a[0]-b[0])<=unit and max(a[0],b[0])<min(a[2],b[2])):
            raise ValueError('review line wrap')
    extent=fitz.Rect(pixel_box(words))
    if any(extent.intersects(fitz.Rect(pixel_box(line))) for i,line in enumerate(lines) if not start<=i<end):
        raise ValueError('review intervening text')
    # Bind neighboring OCR and line breaks without emitting private text.
    context=json.dumps([[w[:1]+w[2:] for w in line] for line in lines],separators=(',',':'))
    return words,dict(lineBoxes=boxes,contextHash=sha256(context.encode()).hexdigest(),
                      wrappedTextConfirmed=False,qualifiersConfirmed=False)


def column_context(lines,words,regions,ink=False,offset=0,verified_margin=False):
    """Two aligned columns or a verified body between printed margins. Never split a TSV line,
    join columns, or infer an exception from an adjacent passage.
    """
    boxes=list(map(pixel_box,lines))
    single=all(a[3]<=b[1] for a,b in zip(boxes,boxes[1:]))
    if single and not verified_margin:
        return {}
    minimum=2 if single and verified_margin and ink else 4
    if regions or not minimum<=len(lines)<=16:
        raise ValueError('review page layout')
    # One vertical restart, left-to-right OCR order. Never reorder TSV
    # blocks to make a side-by-side table resemble prose.
    if single:
        columns=[lines]
    else:
        split,=[i for i in range(1,len(lines)) if boxes[i][1]<boxes[i-1][3]]
        columns=[lines[:split],lines[split:]]
    unit=max(b-y for x,y,r,b in boxes)
    bounds=[]
    passages=[]
    block=offset
    for group in columns:
        parts=[]
        for line in group:
            if len(line)<2 or any(len(w)!=7 for w in line):
                raise ValueError('review column sequence')
            if not parts or line[0][6][1]!=block:
                block+=1
                parts.append([])
            n=len(parts[-1])+1
            if any(w[6]!=(1,block,1,n,j) for j,w in enumerate(line,1)):
                raise ValueError('review column sequence')
            parts[-1].append(line)
        if len(parts)>2:
            raise ValueError('review column length')
        rects=[]
        for part in parts:
            if not 2<=len(part)<=4:
                raise ValueError('review column length')
            text=' '.join(w[0] for line in part for w in line)
            if not 16<=len(text)<=1000 or not text.endswith(('.', '?', '!')):
                raise ValueError('review column continuation')
            body,_=transcript(lines,text)
            rects.append(pixel_box(body))
        if len(rects)==2:
            a,b=rects
            if not 2*unit<=b[1]-a[3]<=6*unit or abs(a[0]-b[0])>unit:
                raise ValueError('review paragraph separation')
        passages.append(rects)
        bounds.append(pixel_box([w for line in group for w in line]))
    if single:
        # The full image and all printed lines were matched before this call.
        # Require a single left edge, prose widths and separate complete blocks.
        left=min(x for x,_,_,_ in boxes)
        if any(x-left>unit or r-x<6*unit or (b-y)*2<unit for x,y,r,b in boxes) or any(
                not line[0][0][:1].isupper() for line in lines if line[0][6][3]==1):
            raise ValueError('review single column')
        return dict(singleColumnConfirmed=False,paragraphBoundariesConfirmed=False,
                    paragraphBoxes=passages,bodyParagraph=words[0][6][1]-offset)
    left,right=bounds
    unequal=len(passages[0])!=len(passages[1])
    if unequal:
        long,short=sorted(passages,key=len,reverse=True)
        if not ink or long[1][1]-short[0][3]<2*unit:
            raise ValueError('review incomplete column')
    if (right[0]-left[2]<3*unit
            or any(r-x<4*unit or (b-y)*2<unit for x,y,r,b in boxes)):
        raise ValueError('review gutter or table')
    # Check the stagger and overlap independently at every paragraph.
    for a,b in zip(*passages):
        if not unit/3<=abs(a[1]-b[1])<=unit or min(a[3],b[3])-max(a[1],b[1])<unit:
            raise ValueError('review gutter or table')
    index=words[0][6][1]-1-offset
    column=int(index>=len(passages[0]))
    paragraph=index-column*len(passages[0])
    extra={}
    if max(map(len,passages))==2:
        extra=dict(columnParagraph=paragraph+1,paragraphBoxes=passages,paragraphBoundariesConfirmed=False)
    if unequal:
        if any(not line[0][0][:1].isupper() for line in lines if line[0][6][3]==1):
            raise ValueError('review possible continuation')
        extra.update(shortColumnConfirmed=False,singleLanguageConfirmed=False)
    return dict(column=column+1,columnBoxes=bounds,columnOrderConfirmed=False,
                independentProseConfirmed=False,**extra)


def verify_printed_binding(digest,lines,bounds):
    # Bind the in-memory panel edges and body digest to this OCR pass.
    # The locator stays unchanged. Confirmation replays the original.
    meta=dict(bounds)
    proof=meta.pop('panelProof',None)
    if (set(meta)!={'panels','mixed','pagination','bodyHash'} or
            proof!=ink_binding([lines,meta],digest)):
        raise ValueError('review printed panel binding')


def locate(result,excerpt):
    digest,lines,*regions=result
    if regions and isinstance(regions[0],dict) and ('pagination' in regions[0] or 'panelProof' in regions[0]):
        verify_printed_binding(digest,lines,regions[0])
    value=' '.join(excerpt.split())
    if not 16<=len(value)<=1000:
        raise ValueError('review transcription')
    words,extra=transcript(lines,value)
    ink=False
    if len(regions)==1 and isinstance(regions[0],dict) and set(regions[0])=={'inkProof'}:
        if regions[0]['inkProof']!=ink_binding(lines,digest):
            raise ValueError('review unmatched scan ink')
        regions=[]
        ink=True
    if len(regions)==1 and isinstance(regions[0],dict) and 'marginProof' in regions[0]:
        meta=dict(regions[0])
        proof=meta.pop('marginProof')
        both=meta.get('marginSide')=='both'
        if (meta.get('marginSide') not in ('header','footer','both') or
                set(meta)!={'marginSide','imageBox','marginBoxes' if both else 'marginBox'} or
                proof!=ink_binding([lines,meta],digest)):
            raise ValueError('review margin binding')
        header=both or meta['marginSide']=='header'
        body=lines[1:-1] if both else lines[1:] if header else lines[:-1]
        if both:
            extra.update(headerConfirmed=False,footerConfirmed=False)
        if not fitz.Rect(meta['imageBox']).contains(fitz.Rect(pixel_box(words))):
            raise ValueError('review margin citation')
        columns=column_context(body,words,[],True,int(header),verified_margin=True)
        if not columns:
            raise ValueError('review column sequence')
        extra.update(columns)
        extra.update(meta,marginConfirmed=False,adjacentTextConfirmed=False,singleLanguageConfirmed=False)
        regions=[]
    else:
        extra.update(column_context(lines,words,regions,ink))
    box=pixel_box(words)
    if regions:
        bounds,=regions
        if isinstance(bounds,dict):
            panels=bounds['panels']
            index,=[i for i,r in enumerate(panels) if fitz.Rect(r).contains(fitz.Rect(box))]
            extra.update(imageBox=panels[index])
            if len(panels)>1:
                extra.update(panel=index+1,panelBoxes=panels,allPanelsConfirmed=False)
            if 'pagination' in bounds:
                extra.update(pagination=bounds['pagination'],printedCounterConfirmed=False)
            if bounds['mixed']:
                extra.update(adjacentTextConfirmed=False)
        else:
            if not fitz.Rect(bounds).contains(fitz.Rect(box)):
                raise ValueError('check image citation')
            extra.update(imageBox=bounds,adjacentTextConfirmed=False)
    return dict(**extra,renderHash=digest,pixelBox=box,excerptHash=sha256(value.encode()).hexdigest(),
                visualConfirmed=False,transcriptionConfirmed=False)


def confirmed(result,excerpt,scan):
    try:
        expected=locate(result,excerpt)
        if 'headerConfirmed' in expected:
            expected.update(headerConfirmed=True,footerConfirmed=True)
        if 'marginConfirmed' in expected:
            expected.update(marginConfirmed=True,singleLanguageConfirmed=True)
        if 'shortColumnConfirmed' in expected:
            expected.update(shortColumnConfirmed=True,singleLanguageConfirmed=True)
        if 'singleColumnConfirmed' in expected:
            expected['singleColumnConfirmed']=True
        if 'paragraphBoxes' in expected:
            expected['paragraphBoundariesConfirmed']=True
        if 'columnBoxes' in expected:
            expected.update(columnOrderConfirmed=True,independentProseConfirmed=True)
        if 'wrappedTextConfirmed' in expected:
            expected.update(wrappedTextConfirmed=True,qualifiersConfirmed=True)
        if 'printedCounterConfirmed' in expected:
            expected['printedCounterConfirmed']=True
        if 'allPanelsConfirmed' in expected:
            expected['allPanelsConfirmed']=True
        if 'adjacentTextConfirmed' in expected:
            expected['adjacentTextConfirmed']=True
        expected.update(visualConfirmed=True,transcriptionConfirmed=True)
        return json.dumps(expected,sort_keys=True)==json.dumps(scan,sort_keys=True)
    except (TypeError,ValueError,AttributeError,IndexError,KeyError):
        return False



def numbered_body(result,size,number):
    # read_page has already reconstructed and checked the inert annotation.
    # Exclude only its exact, isolated OCR line from boundary selection.
    _,lines,bounds=result
    if not isinstance(bounds,dict) or not bounds.get('pagination') or len(lines)<2:
        raise ValueError('review printed counter')
    if len(bounds['panels'])!=1:
        raise ValueError('review continuation panels')
    verify_printed_binding(result[0],lines,bounds)
    panel,=bounds['panels']
    counter=bounds['pagination']
    w,h,width,height=size
    zoom=min(3,3000/max(w,h,1))
    rect=fitz.Rect(counter['rect'])*fitz.Matrix(zoom,zoom)
    box=fitz.Rect(panel)
    header=rect.y1+4*zoom<=box.y0
    if header:
        marker,body=lines[0],lines[1:]
        margins=box.y0<=height*.2 and box.y1>=height*.9
    else:
        marker,body=lines[-1],lines[:-1]
        margins=rect.y0>=box.y1+4*zoom and box.y0<=height*.1 and box.y1>=height*.8
    text=f"Page {number} of {counter['total']}"
    if (not bounds['mixed'] or counter['page']!=number or not number<=counter['total']<=1000
            or box.x0!=0 or abs(box.x1-width)>=1 or not margins
            or not rect.contains(fitz.Rect(pixel_box(marker)))
            or [word[0] for word in marker]!=text.split()
            or transcript(lines,text)[0]!=marker
            or any(b[2]<a[4] or max(a[3],b[3])>=min(a[5],b[5]) for a,b in zip(marker,marker[1:]))
            or any(not box.contains(fitz.Rect(pixel_box(line))) for line in body)):
        raise ValueError('review printed counter')
    return body,(header,panel,counter['total'],counter['rect']),bounds['bodyHash']


def continuation(pages,number,excerpt,page_count=None):
    """Two consecutive scans, optionally with validated printed headers or footers, one explicit form feed in the quote.
    Require complete paragraphs at the bottom and top of one aligned column.
    Nothing here determines whether two paragraphs form a single requirement.
    """
    left,right=excerpt.split('\f')
    if type(number) is not int or not 1<=number<1000 or len(' '.join(excerpt.split()))>1000:
        raise ValueError('review page break')
    first,second=pages
    if first[1]!=second[1] or first[0][0]==second[0][0]:
        raise ValueError('review page sequence')
    _,_,width,height=first[1]
    framed=all(len(result)==3 and isinstance(result[2],dict) and 'marginProof' in result[2]
               for result,_ in pages)
    numbered=len(first[0])==3 and not framed
    counter_sides=None
    if framed:
        # Except for aligned numbered pairs, both intervening lines
        # must exist. An outer margin is optional
        # only when the raster reaches that physical page edge. Compare
        # every boundary with the same printed side on both pages.
        sides=[result[2].get('marginSide') for result,_ in pages]
        single_side=sides[0]==sides[1] and sides[0] in ('header','footer')
        # A plain opposite strip may appear or disappear. Only treat
        # that as an aligned pair if the shared side has both counters.
        # Otherwise retain the original intervening-margin checks.
        shared=sides[1] if sides[0]=='both' else sides[0]
        transition=(sides.count('both')==1 and shared in ('header','footer') and
                    all(result[1][0 if shared=='header' else -1][0][0]=='Page'
                        for result,_ in pages))
        if not (single_side or transition) and (sides[0] not in ('footer','both') or sides[1] not in ('header','both')):
            raise ValueError('review intervening margins')
        a,b=(fitz.Rect(result[2]['imageBox']) for result,_ in pages)
        if not transition and ((sides[0]=='both' and a.y0!=b.y0) or
                               (sides[1]=='both' and a.y1!=b.y1)):
            raise ValueError('review scan alignment')
        markers=[]
        bodies=[]
        for (result,_),side in zip(pages,sides):
            lines=result[1]
            if side in ('header','both'):
                markers.append(lines[0])
                lines=lines[1:]
            if side in ('footer','both'):
                markers.append(lines[-1])
                lines=lines[:-1]
            bodies.append(lines)
        left_body,right_body=bodies
        # Counters can straddle the break or occupy the same margin
        # on both pages. In the latter case the opposite strips must
        # match in content and placement. Never infer a missing marker.
        pair=[first[0][1][-1],second[0][1][0]]
        positions=('footer','header')
        if transition:
            header=shared=='header'
            pair=[result[1][0 if header else -1] for result,_ in pages]
            positions=(shared,shared)
            single,double=(a,b) if sides[1]=='both' else (b,a)
            if ((single.y1!=height or single.y0!=double.y0 or double.y1>=height) if header else
                    (single.y0!=0 or single.y1!=double.y1 or double.y0<=0)):
                raise ValueError('review opposite printed margin')
        elif single_side:
            # With no opposite strip, both images must reach the same
            # physical edge. Equal inset boxes alone could hide a line.
            header=sides[0]=='header'
            pair=[result[1][0 if header else -1] for result,_ in pages]
            positions=tuple(sides)
            if (a!=b or (a.y1!=height if header else a.y0!=0) or
                    not all(line[0][0]=='Page' for line in pair)):
                raise ValueError('review complete numbered pages')
        elif sides==['both','both']:
            upper=[result[1][0] for result,_ in pages]
            lower=[result[1][-1] for result,_ in pages]
            headers=upper[0][0][0]=='Page'
            footers=lower[1][0][0]=='Page'
            if headers or footers:
                plain=lower if headers else upper
                if (headers and footers or a!=b or pixel_box(plain[0])!=pixel_box(plain[1]) or
                        [w[0] for w in plain[0]]!=[w[0] for w in plain[1]]):
                    raise ValueError('review matching printed margins')
                pair=upper if headers else lower
                positions=('header','header') if headers else ('footer','footer')
        if any(line[0][0]=='Page' for line in pair):
            if type(page_count) is not int or not number<page_count<=1000:
                raise ValueError('review document length')
            for i,line in enumerate(pair):
                text=f'Page {number+i} of {page_count}'
                if ([w[0] for w in line]!=text.split() or
                        any(not 85<=w[1]<=100 for w in line) or
                        any(v[2]<u[4] or max(u[3],v[3])>=min(u[5],v[5])
                            for u,v in zip(line,line[1:]))):
                    raise ValueError('review native page number')
            # Compare ink in the local coordinates of equal printed
            # strips, allowing the width of the page number to change.
            boxes=[fitz.Rect(pixel_box(line)) for line in pair]
            origins=[box.y1 if side=='footer' else 0 for box,side in zip((a,b),positions)]
            if ((positions[0]!=positions[1] and height-a.y1!=b.y0) or boxes[0].x0!=boxes[1].x0 or
                    boxes[0].y0-origins[0]!=boxes[1].y0-origins[1] or
                    boxes[0].height!=boxes[1].height):
                raise ValueError('review native counter alignment')
            counter_sides=positions
        for marker in markers:
            if counter_sides and any(marker is line for line in pair):
                continue
            if any(not w[0].isascii() or not w[0].isalpha() or w[0].lower() in ('page','pg')
                   for w in marker):
                raise ValueError('review printed sequence')
        def prose(body):
            return ''.join(c for line in body for w in line for c in w[0].lower() if c.isalnum())
        if prose(left_body)==prose(right_body):
            raise ValueError('review duplicate scan')

    if len(second[0])!=len(first[0]):
        raise ValueError('review pagination sequence')
    if numbered:
        left_body,layout,left_hash=numbered_body(first[0],first[1],number)
        right_body,other,right_hash=numbered_body(second[0],second[1],number+1)
        if layout!=other or left_hash==right_hash:
            raise ValueError('review printed sequence')
    locators=[]
    column=None
    for i,((result,_),part) in enumerate(zip(pages,(left,right))):
        if numbered or framed:
            lines=(left_body,right_body)[i]
        else:
            _,lines=result
        locator=locate(result,part)
        if counter_sides:
            locator.update(printedCounterConfirmed=False,nativeCounterSide=counter_sides[i],
                           nativeCounterTotal=page_count)
        if framed:
            # locate replays the margin ink binding, block order, complete
            # paragraph and qualifiers. Require proximity to the image edge
            # as well as the physical page edge checked below.
            box=fitz.Rect(locator['imageBox'])
            quote=fitz.Rect(locator['pixelBox'])
            gap=quote.y0-box.y0 if i else box.y1-quote.y1
            if ('singleColumnConfirmed' not in locator or 'wrappedTextConfirmed' not in locator or
                    not 6<=gap<=box.height*.15 or box.x0!=0 or box.x1!=width or
                    (not (single_side or transition) and sides[i]!='both' and (box.y1!=height if i else box.y0!=0))):
                raise ValueError('review intervening edge')
        count=len(locator.get('lineBoxes',[locator['pixelBox']]))
        edge=lines[:count] if i else lines[-count:]
        if ' '.join(w[0] for line in edge for w in line)!=' '.join(part.split()):
            raise ValueError('review boundary paragraph')
        bottom=0
        for line in lines:
            x,y,r,b=pixel_box(line)
            if column is None:
                column=x
            if (not 0<=x<r<=width or not bottom<y<b<=height or abs(column-x)>b-y
                    or any(len(w)!=7 or not 85<=w[1]<=100 for w in line)
                    or any(v[2]<u[4] or v[2]-u[4]>2*(b-y) or max(u[3],v[3])>=min(u[5],v[5])
                           for u,v in zip(line,line[1:]))):
                raise ValueError('review column order')
            bottom=b
        if (not i and (bottom<height*.75 or edge[-1][-1][0].endswith(('-', '‐', '‑','\xad')))) or (
                i and pixel_box(edge[0])[1]>height*.25):
            raise ValueError('review page margins')
        locator.update(page=number+i,contextHash=sha256(json.dumps(result[1],separators=(',',':'),
                                                                  allow_nan=False).encode()).hexdigest())
        locators.append(locator)
    return dict(pages=locators,dimensions=list(first[1]),sequenceConfirmed=False,
                **({'marginTransitionConfirmed':False} if framed else {}),
                continuationConfirmed=False,qualifiersConfirmed=False)


def scan_size(page,read=_direct):
    # Each geometry lookup can run native code. Stop at the first loss
    # of the wrapper or review, before a later read can restore it.
    region=read(getattr,page,'rect')
    width,height=_dimensions(region,read)
    zoom=min(3,3000/max(width,height,1))
    scaled=read(lambda:region*fitz.Matrix(zoom,zoom))
    pixels=read(getattr,scaled,'irect')
    return (width,height,*read(lambda:pixels[2:]))


def confirmed_continuation(pages,number,excerpt,scan,page_count=None):
    try:
        expected=continuation(pages,number,excerpt,page_count)
        expected.update(sequenceConfirmed=True,continuationConfirmed=True,qualifiersConfirmed=True)
        if 'marginTransitionConfirmed' in expected:
            expected['marginTransitionConfirmed']=True
        for part in expected['pages']:
            if 'marginConfirmed' in part:
                part.update(marginConfirmed=True,adjacentTextConfirmed=True,singleLanguageConfirmed=True,
                            singleColumnConfirmed=True,paragraphBoundariesConfirmed=True)
            if part.get('marginSide')=='both':
                part.update(headerConfirmed=True,footerConfirmed=True)
            if 'printedCounterConfirmed' in part:
                part.update(printedCounterConfirmed=True,adjacentTextConfirmed=True)
            part.update(visualConfirmed=True,transcriptionConfirmed=True)
            if 'wrappedTextConfirmed' in part:
                part.update(wrappedTextConfirmed=True,qualifiersConfirmed=True)
        return json.dumps(expected,sort_keys=True)==json.dumps(scan,sort_keys=True)
    except (TypeError,ValueError,AttributeError,IndexError,KeyError):
        return False


if __name__=='__main__':
    try:
        path=Path(sys.argv[1])
        if path.is_symlink() or not path.is_file() or path.stat().st_size>12000000:
            raise ValueError()
        fitz.TOOLS.mupdf_warnings()
        with fitz.open(stream=path.read_bytes(),filetype='pdf') as doc:
            n=int(sys.argv[2])
            if not doc.is_pdf or doc.is_repaired or doc.needs_pass or not 1<=n<=len(doc)<=1000:
                raise ValueError()
            excerpt=sys.stdin.read(4097)
            if len(excerpt)>4096:
                raise ValueError()
            if sys.argv[3:]==['--continuation'] and n<len(doc):
                preflight_continuation(doc,n)
                pair=[(read_page(doc[i]),scan_size(doc[i])) for i in (n-1,n)]
                candidate=continuation(pair,n,excerpt,len(doc))
            elif not sys.argv[3:] and '\f' not in excerpt:
                candidate=locate(read_page(doc[n-1]),excerpt)
            else:
                raise ValueError()
            if fitz.TOOLS.mupdf_warnings().strip():
                raise ValueError()
            print(json.dumps(candidate))
    except Exception:
        sys.exit('Review original scan manually')
