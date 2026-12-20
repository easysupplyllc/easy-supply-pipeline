"""Local item-spec comparison. python scripts/pdf_schedule.py CURRENT.pdf [PRIOR.pdf]
Recognizes repeated Item/Whse bid schedules and ruled item/description/UOM tables.
Preserves unpriced section rows. Results require visual and amendment review.
"""
from collections import Counter
from decimal import Decimal, localcontext
import csv
import io
import json
from pathlib import Path
import re
import subprocess
import sys
import fitz
from packet import digest
from schedules import numeric


def region(words):
    return [round(f(w[i] for w in words),2) for i,f in enumerate((min,min,max,max))]


def recognize(page):
    zoom=min(3,3000/max(page.rect.width,page.rect.height,1))
    image=page.get_pixmap(matrix=fitz.Matrix(zoom,zoom),colorspace=fitz.csGRAY)
    tsv=subprocess.run(['tesseract','stdin','stdout','-l','eng','tsv'],
        input=image.tobytes('png'),capture_output=True,timeout=25,check=True).stdout
    words=[]
    for t in csv.DictReader(io.StringIO(tsv.decode('utf8','replace')),delimiter='\t',quoting=csv.QUOTE_NONE):
        if t['level']!='5' or not t['text']:
            continue
        x,y,w,h=[int(t[k])/zoom for k in ('left','top','width','height')]
        words.append((x,y,x+w,y+h,t['text'],float(t['conf'])))
    return words


def cell(words,ocr):
    if not words:
        return None
    result=dict(text=' '.join(w[4] for w in words),bbox=region(words))
    if ocr:
        result['minConfidence']=min(w[5] for w in words)
    return result


def parse(words,number,ocr=False):
    out=dict(page=number,ocr=ocr,rows=[],flags=['verify OCR'] if ocr else [])
    def anchors(label):
        return [w for w in words if w[4].casefold()==label]
    if len(words)>5000 or any(len(anchors(label))>12 for label in ('quantity','description','price')):
        out['flags'].append('complex page')
        return out
    headers=[]
    for q in anchors('quantity'):
        near=lambda label:[w for w in anchors(label) if abs(w[1]-q[1])<20]
        for d in near('description'):
            for p in near('price'):
                units=[w for w in near('unit') if q[2]<w[0]<p[0]-5]
                # OCR may confuse uppercase I with lowercase l. Never
                # normalize identifiers or quantities on this basis.
                labels=near('item/')+(near('ltem/') if ocr else [])
                ids=[w for w in labels if w[0]<d[0]]
                if (len(units)==len(ids)==1 and d[2]<q[0] and near('whse/') and
                        any(abs(w[0]-q[0])<30 for w in near('to')) and near('bid')):
                    headers.append((ids[0],d,q,units[0],p))
    if len(headers)!=1:
        out['flags'].append('verify layout')
        return out
    item,desc,qty,unit,price=headers[0]
    out['header']=region(headers[0])
    start=max(desc[1],price[1])+9
    # Use the observed header positions on each page. Never borrow column
    # coordinates or identifiers from another page without a repeated header.
    left=desc[0]-3
    middle=qty[0]-3
    right=(qty[2]+unit[0])/2
    end=price[0]-4
    body=[w for w in words if w[1]>start]
    foot=[w for w in body if w[4].lower()=='items' and w[0]<left]
    if foot:
        bottom=min(w[1] for w in foot)
        count=[w for w in body if w[0]<foot[0][0] and abs(w[1]-bottom)<3 and w[4].isdigit()]
        if len(count)==1:
            out['reportedItems']=int(count[0][4])
        else:
            out['flags'].append('verify footer')
        body=[w for w in body if w[1]<bottom-3]
    ids=sorted((w for w in body if item[0]-6<=w[0]<left and re.fullmatch(r'[0-9]{3,12}',w[4])),key=lambda w:w[1])
    if len(ids)>250:
        out['flags'].append('complex page')
        return out
    if not ids or any(left<=w[0]<end and w[1]<ids[0][1]-3 for w in body):
        out['flags'].append('check continuation')
    for i,code in enumerate(ids):
        bottom=ids[i+1][1]-3 if i+1<len(ids) else float('inf')
        band=sorted((w for w in body if code[1]-3<=w[1]<bottom),key=lambda w:(round(w[1],1),w[0]))
        description=[w for w in band if left<=w[0]<middle]
        quantities=[w for w in band if middle<=w[0]<right]
        units=[w for w in band if right<=w[0]<end]
        flags=list(out['flags'])
        value=None
        if len(quantities)==1 and abs(quantities[0][1]-code[1])<=3 and not ocr:
            value=numeric(quantities[0][4])
        if value is None:
            flags.append('verify quantity or section')
        if len(units)!=1 or abs(units[0][1]-code[1])>3:
            flags.append('verify unit')
        if not description:
            flags.append('verify description')
        text=cell(description,ocr)
        pack=re.findall(r'\b[0-9][0-9,]*\s+(?:[a-z]+\s*)?(?:/|per\s+)(?:case|cs|box|carton|pack)\b',
                        text['text'] if text else '',re.I)
        out['rows'].append(dict(item=cell([code],ocr),description=text,quantity=cell(quantities,ocr),
            unit=cell(units,ocr),value=value,basis='quantity',packMentions=pack,flags=flags))
    return out


def dollars(text):
    # Explicit US decimal amounts only, no evaluation or inferred rounding.
    if not re.fullmatch(r'\$?(?:[0-9]{1,12}|[0-9]{1,3}(?:,[0-9]{3}){1,3})(?:\.[0-9]{1,6})?',text):
        return None
    return Decimal(text.replace('$','').replace(',',''))


def ruled(page):
    # Keep parser notices out of the JSON stream. Require the header again
    # on each page. Do not join an unlabelled row to a prior item.
    import contextlib
    from schedules import role
    from types import SimpleNamespace
    out=dict(page=page.number+1,ocr=False,rows=[],flags=[])
    if len(page.get_drawings())>1500:
        return None
    with contextlib.redirect_stdout(io.StringIO()):
        tables=page.find_tables(strategy='lines_strict').tables
        for table in tables:
            if table.row_count>300 or table.col_count>40:
                continue
            values=table.extract()
            if not values:
                continue
            keys=[]
            for title in values[0]:
                name=' '.join((title or '').lower().split()).strip('.')
                key={'mata part no':'item','part no':'item','unit price':'unitPrice',
                     'extended price':'extension','extension':'extension'}.get(name)
                keys.append(key or role(SimpleNamespace(value=name,data_type='s')))
            measures=[k for k in keys if k in ('quantity','annualEstimate','termEstimate','releaseQuantity')]
            if not {'item','description','uom'}.issubset(keys) or len(measures)!=1:
                continue
            if any(k and keys.count(k)>1 for k in keys):
                out['flags'].append('ambiguous columns')
                continue
            for row,coords in zip(values[1:],table.rows[1:]):
                fields={key:dict(text=' '.join((v or '').split()),bbox=[round(n,2) for n in box])
                        for key,v,box in zip(keys,row,coords.cells) if key and box}
                if not all(k in fields for k in ('item','description','uom',measures[0])):
                    out['flags'].append('check merged or continued row')
                    continue
                if fields['item']['text'].lower() in ('total','subtotal','grand total',''):
                    out['flags'].append('check total or unidentified row')
                    continue
                q=fields.pop(measures[0])
                fields['unit']=fields.pop('uom')
                flags=[]
                value=numeric(q['text'])
                if value is None:
                    flags.append('verify quantity')
                for k in ('unit','description'):
                    if not fields[k]['text']:
                        flags.append('missing '+k)
                if 'unitPrice' in fields or 'extension' in fields:
                    price,ext=[dollars(fields.get(k,{}).get('text','')) for k in ('unitPrice','extension')]
                    if value is None or price is None or ext is None:
                        flags.append('verify extension')
                    else:
                        with localcontext() as arithmetic:
                            arithmetic.prec=48
                            if Decimal(str(value))*price!=ext:
                                flags.append('extension mismatch')
                fields.update(quantity=q,value=value,flags=flags,basis=measures[0],
                              packMentions=[fields['pack']['text']] if 'pack' in fields else [])
                out['rows'].append(fields)
    return out if out['rows'] or out['flags'] else None


def inspect(path):
    if path.stat().st_size>60000000:
        raise ValueError('Review oversized schedule manually')
    result=dict(sha256=digest(path),visualReviewRequired=True,precedenceRequired=True,
                coordinates='unrotated page points from top left',pages=[],flags=[])
    remaining=12
    with fitz.open(path) as doc:
        if not doc.is_pdf or doc.needs_pass or not 1<=len(doc)<=200:
            raise ValueError('Review PDF separately')
        if doc.is_repaired:
            result['flags'].append('check document structure')
        for page in doc:
            n=page.number+1
            words=page.get_text('words')
            sparse=len(words)<15
            if page.rotation or len(words)>5000 or sparse and not remaining:
                entry=dict(page=n,flags=['manual page review'],rows=[])
            elif sparse:
                remaining-=1
                try:
                    words=recognize(page)
                    entry=parse(words,n,True)
                    if not entry['rows']:
                        entry['reviewWords']=[cell([w],True) for w in words[:500]]
                        if len(words)>500:
                            entry['flags'].append('word preview truncated')
                except (OSError,ValueError,KeyError,subprocess.SubprocessError):
                    entry=dict(page=n,flags=['unreadable scan'],rows=[])
            else:
                entry=parse(words,n)
                if not entry['rows'] and re.search(r'\b(?:uom|unit of measure)\b',page.get_text(),re.I):
                    try:
                        entry=ruled(page) or entry
                    except (ValueError,IndexError,RuntimeError,AttributeError):
                        entry['flags'].append('verify table structure')
                if page.get_images() and not entry['rows']:
                    entry['flags'].append('inspect image layer')
            result['pages'].append(entry)
    rows=[r for p in result['pages'] for r in p['rows']]
    counts=[p['reportedItems'] for p in result['pages'] if 'reportedItems' in p]
    result['itemCount']=len(rows)
    result['quantityCount']=sum(r['value'] is not None for r in rows)
    if counts!=[len(rows)] or not rows:
        result['flags'].append('verify item count')
    if any(p['flags'] for p in result['pages']) or any(r['flags'] for r in rows):
        result['flags'].append('review unresolved rows or pages')
    return result


def compare(previous,current):
    def index(doc):
        rows=[(p['page'],r) for p in doc['pages'] for r in p['rows']]
        counts=Counter(r['item']['text'] for _,r in rows)
        return {r['item']['text']:(n,r) for n,r in rows if counts[r['item']['text']]==1},counts
    a,ca=index(previous)
    b,cb=index(current)
    changes=[]
    for key in sorted(ca.keys()|cb.keys()):
        if max(ca[key],cb[key])>1:
            fields=['ambiguous identity']
        elif key not in a or key not in b:
            fields=['new or unmatched' if key in b else 'missing or unmatched']
        else:
            def read(row,k):
                return row.get(k) if k in ('packMentions','basis') else (row.get(k) or {}).get('text')
            fields=[k for k in ('description','quantity','unit','packMentions','basis','unitPrice','extension') if read(a[key][1],k)!=read(b[key][1],k)]
        if fields:
            changes.append(dict(item=key,fields=fields,priorPage=a[key][0] if key in a else None,
                                currentPage=b[key][0] if key in b else None))
    return dict(priorHash=previous['sha256'],currentHash=current['sha256'],changes=changes,
                priorFlags=previous['flags'],reviewRequired=True)


if __name__=='__main__':
    if len(sys.argv) not in (2,3):
        raise SystemExit(__doc__)
    result=inspect(Path(sys.argv[1]))
    if len(sys.argv)==3:
        result['comparison']=compare(inspect(Path(sys.argv[2])),result)
    print(json.dumps(result,indent=2))
