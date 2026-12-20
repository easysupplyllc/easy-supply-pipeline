"""Local scan corroboration only. python scripts/scan_evidence.py ORIGINAL.pdf PAGE < excerpt.txt
Page numbers start at 1. Output is an unreviewed scan locator. Review the
whole original page and transcript, including adjacent qualifiers, before
setting visualConfirmed and transcriptionConfirmed on a clause's scan.
On mixed pages, review the entire separate header/footer before setting
adjacentTextConfirmed. For stacked scans confirm all panels, order and
neighboring qualifiers with allPanelsConfirmed. Never replace a text-layer citation, sign off an amount or infer authorization.
"""
import csv
from hashlib import sha256
import io
import json
import math
from pathlib import Path
import subprocess
import sys
import fitz


def image_regions(page):
    """Allow up to eight vertically separated upright scan panels.

    Only printed headers and footers may accompany the stack. Keep the
    original reading order unambiguous, with no overlaid text or drawings.
    """
    if page.rotation or page.cropbox!=page.mediabox:
        raise ValueError('review page geometry')
    images=page.get_image_info()
    if not 1<=len(images)<=8 or page.get_drawings():
        raise ValueError('review scan panels')
    boxes=[]
    for image in images:
        rect=fitz.Rect(image['bbox'])
        a,b,c,d,_,_=image['transform']
        if not (a>0 and d>0 and b==c==0 and not rect.is_empty and page.rect.contains(rect)):
            raise ValueError('review image placement')
        boxes.append(rect)
    boxes.sort(key=lambda rect:rect.y0)
    if any(top.y1+2>bottom.y0 for top,bottom in zip(boxes,boxes[1:])):
        raise ValueError('review overlapping panels')
    glyphs=0
    for span in page.get_texttrace():
        if span['type']!=0 or span['opacity']!=1:
            raise ValueError('review text layer')
        for code,_,_,box in span['chars']:
            if (code in (0,65533) or not page.rect.contains(fitz.Rect(box))
                    or not (box[3]+2<=boxes[0].y0 or box[1]>=boxes[-1].y1+2)):
                raise ValueError('review text overlap')
            glyphs+=1
    mixed=bool(page.get_text().strip())
    if bool(glyphs)!=mixed:
        raise ValueError('review text layer')
    return boxes,mixed


def read_page(page):
    if not page.get_images() or page.first_annot or page.first_widget or page.annot_xrefs():
        raise ValueError('review original page')
    regions,mixed=image_regions(page)
    zoom=min(3,3000/max(page.rect.width,page.rect.height,1))
    pix=page.get_pixmap(matrix=fitz.Matrix(zoom,zoom),colorspace=fitz.csRGB,alpha=False)
    png=pix.tobytes('png')
    digest=sha256(png).hexdigest()
    output=subprocess.run(['tesseract','stdin','stdout','-l','eng','tsv'],
                          input=png,capture_output=True,check=True,timeout=25).stdout
    if not 0<len(output)<=2000000:
        raise ValueError('review scan')
    lines={}
    for row in csv.DictReader(io.StringIO(output.decode('utf8')),delimiter='\t',quoting=csv.QUOTE_NONE):
        if row['level']!='5' or not row['text'].strip():
            continue
        x,y,w,h=[int(row[k]) for k in ('left','top','width','height')]
        score=float(row['conf'])
        if (not math.isfinite(score) or not 0<=score<=100 or not 0<=x<x+w<=pix.width
                or not 0<=y<y+h<=pix.height):
            raise ValueError('review scan')
        key=tuple(row[k] for k in ('page_num','block_num','par_num','line_num'))
        lines.setdefault(key,[]).append((row['text'],score,x,y,x+w,y+h))
    bounds=[list(r*fitz.Matrix(zoom,zoom)) for r in regions]
    if len(bounds)>1:
        return digest,list(lines.values()),dict(panels=bounds,mixed=mixed)
    if mixed:
        return digest,list(lines.values()),bounds[0]
    # Preserve the original single-image locator shape. Require complete
    # coverage here, otherwise explicitly check the citation coordinates.
    if regions[0]!=page.rect:
        return digest,list(lines.values()),dict(panels=bounds,mixed=False)
    return digest,list(lines.values())


def locate(result,excerpt):
    digest,lines,*regions=result
    value=' '.join(excerpt.split())
    if not 16<=len(value)<=1000:
        raise ValueError('review transcription')
    words,=[line for line in lines if ' '.join(w[0] for w in line)==value]
    if min(w[1] for w in words)<85:
        raise ValueError('review transcription')
    box=[fn(w[i] for w in words) for i,fn in enumerate([min,min,max,max],2)]
    extra={}
    if regions:
        bounds,=regions
        if isinstance(bounds,dict):
            panels=bounds['panels']
            index,=[i for i,r in enumerate(panels) if fitz.Rect(r).contains(fitz.Rect(box))]
            extra=dict(imageBox=panels[index])
            if len(panels)>1:
                extra.update(panel=index+1,panelBoxes=panels,allPanelsConfirmed=False)
            if bounds['mixed']:
                extra.update(adjacentTextConfirmed=False)
        else:
            if not fitz.Rect(bounds).contains(fitz.Rect(box)):
                raise ValueError('check image citation')
            extra=dict(imageBox=bounds,adjacentTextConfirmed=False)
    return dict(**extra,renderHash=digest,pixelBox=box,excerptHash=sha256(value.encode()).hexdigest(),
                visualConfirmed=False,transcriptionConfirmed=False)


def confirmed(result,excerpt,scan):
    try:
        expected=locate(result,excerpt)
        if 'allPanelsConfirmed' in expected:
            expected['allPanelsConfirmed']=True
        if 'adjacentTextConfirmed' in expected:
            expected['adjacentTextConfirmed']=True
        expected.update(visualConfirmed=True,transcriptionConfirmed=True)
        return json.dumps(expected,sort_keys=True)==json.dumps(scan,sort_keys=True)
    except (TypeError,ValueError,AttributeError):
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
            candidate=locate(read_page(doc[n-1]),sys.stdin.read(4096))
            if fitz.TOOLS.mupdf_warnings().strip():
                raise ValueError()
            print(json.dumps(candidate))
    except Exception:
        sys.exit('Review original scan manually')
