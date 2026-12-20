"""Local scan corroboration only. python scripts/scan_evidence.py ORIGINAL.pdf PAGE < excerpt.txt
Page numbers start at 1. Output is an unreviewed scan locator. Review the
whole original page and transcript, including adjacent qualifiers, before
setting visualConfirmed and transcriptionConfirmed on a clause's scan.
Never replace a text-layer citation, sign off an amount or infer authorization.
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


def read_page(page):
    if page.get_text().strip() or not page.get_images() or page.first_annot or page.first_widget:
        raise ValueError('review original page')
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
    return digest,list(lines.values())


def locate(result,excerpt):
    digest,lines=result
    value=' '.join(excerpt.split())
    if not 16<=len(value)<=1000:
        raise ValueError('review transcription')
    words,=[line for line in lines if ' '.join(w[0] for w in line)==value]
    if min(w[1] for w in words)<85:
        raise ValueError('review transcription')
    box=[fn(w[i] for w in words) for i,fn in enumerate([min,min,max,max],2)]
    return dict(renderHash=digest,pixelBox=box,excerptHash=sha256(value.encode()).hexdigest(),
                visualConfirmed=False,transcriptionConfirmed=False)


def confirmed(result,excerpt,scan):
    try:
        expected=locate(result,excerpt)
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
