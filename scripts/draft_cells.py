"""Private, in-memory draft of reviewed literal SKU and manufacturer cells.

prepare(folder, store, request) returns (redacted exceptions, optional XLSX bytes).
A list of 2–12 independently reviewed versioned lines targets one table.
See test_draft_cells for the intentionally narrow input contract. Bind to a
fresh capabilities review and an independently reviewed map of empty unlocked
cells in a single-sheet form. No free-form values, prices, signature fields,
certifications, release, disk writes, formula evaluation or network access.
"""
from hashlib import sha256
from io import BytesIO
import json
import re
import stat
import warnings
from xml.etree.ElementTree import fromstring
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

import openpyxl
import capabilities
import revisions
from schedules import preflight

EACH_UNITS=('EA','Each','EACH')
CASE_UNITS=('CS','Case','CASE')
SHEET='xl/worksheets/sheet1.xml'
NS='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
LABELS={'sku':{'SKU','Manufacturer SKU','Product SKU'},'manufacturer':{'Manufacturer','Manufacturer Name'}}
PARTS={'[Content_Types].xml','_rels/.rels','docProps/app.xml','docProps/core.xml','xl/workbook.xml',
       'xl/_rels/workbook.xml.rels','xl/sharedStrings.xml','xl/styles.xml','xl/theme/theme1.xml',SHEET}


def require(ok):
    if not ok:
        raise ValueError()


def table_labels(sheet,cells,mapping):
    """One exact reviewed item in a three-, four-, six- or seven-column schedule.
    A locked B description requires its own reviewed header, coordinate and
    SHA-256 of the exact UTF-8 text. Optional locked C/D quantity and unit
    move the two draft fields to E/F. Case schedules additionally require
    a locked count in E (exactly 1 on each rows) and fill only F/G. The number
    of cases is never converted to a quantity, price or commitment.
    An optional locked destination follows the last quantity field and
    precedes both editable columns on each-only and packed forms.
    Never infer a line from its position, copy into sibling lines, or
    accept mixed side labels and header references.
    """
    fields=mapping['fields']
    described='description' in mapping
    quantified='quantity' in mapping
    cases='eachPerCase' in mapping
    destination='destination' in mapping
    require(not destination or quantified)
    require(not cases or quantified)
    require(quantified==('unit' in mapping) and (not quantified or described))
    if not described and not any('header' in entry for entry in fields):
        # A description reading 'SKU' is not a side label.
        require(sheet['A1'].value not in ('Line','Line Number','Item Number'))
        return None
    require(len(fields)==2 and {e['role'] for e in fields}==set(LABELS))
    cols='ABCDEFGH'[:6+cases+destination] if quantified else 'ABCD' if described else 'ABC'
    targets=cols[-2:]
    require(2<=sheet.max_row<=501 and sheet.max_column==len(cols))
    expected=[col+str(i) for i in range(1,sheet.max_row+1) for col in cols]
    require(list(cells)==expected if described else set(cells)==set(expected))
    def literal(ref):
        c=sheet[ref]
        require(c.data_type=='s' and c.protection.locked is True and c.value)
        if described:
            require(c.number_format in ('General','@') and not c.protection.hidden and
                    not re.search(r'_x[0-9a-fA-F]{4}_',c.value))
        return c.value
    require(literal('A1') in ('Line','Line Number','Item Number'))
    lines=[literal('A'+str(i)) for i in range(2,sheet.max_row+1)]
    require(all(re.fullmatch('[A-Za-z0-9][A-Za-z0-9._-]{0,49}',v) for v in lines))
    require(len({v.casefold() for v in lines})==len(lines))
    row=str(2+lines.index(mapping['line']))
    if described:
        label=literal('B1')
        require(label in ('Description','Item Description','Product Description'))
        for i in range(2,sheet.max_row+1):
            text=literal('B'+str(i))
            require(0<len(text)<=500 and text==text.strip() and text.isprintable())
        require(mapping['description']==dict(cell='B'+row,header='B1',label=label,
                sha256=sha256(literal('B'+row).encode('utf-8')).hexdigest()))
    if destination:
        # A reviewed delivery address is immutable issuer text, never
        # a fill target or a way to share approvals between line IDs.
        address='F' if cases else 'E'
        label=literal(address+'1')
        require(label in ('Ship To','Delivery Address','Ship To Address'))
        for i in range(1,sheet.max_row+1):
            ref=address+str(i)
            text=literal(ref)
            node=cells[ref]
            require(node.get('t')=='inlineStr' and len(node)==1 and node[0].tag==NS+'is' and
                    len(node[0])==1 and node[0][0].tag==NS+'t' and not len(node[0][0]) and
                    node[0][0].text==text and not node[0][0].attrib and
                    1<=len(text)<=300 and text==text.strip() and text.isprintable() and
                    text[0].isalnum())
        value=literal(address+row)
        require(mapping['destination']==dict(header=address+'1',label=label,cell=address+row,value=value,
                                             sha256=sha256(value.encode('utf-8')).hexdigest()))
    if quantified:
        qty,unit=literal('C1'),literal('D1')
        require(qty in ('Quantity','Qty') and unit in ('Unit','Unit of Measure','UOM'))
        if cases:
            pack=literal('E1')
            require(pack in ('Each per Case','Units per Case','Pieces per Case'))
        def positive_integer(ref):
            cell=sheet[ref]
            node=cells[ref]
            require(cell.data_type=='n' and type(cell.value) is int and 0<cell.value<=999999999 and
                    cell.protection.locked is True and not cell.protection.hidden and
                    cell.number_format in ('General','0') and node.get('t')=='n' and
                    len(node)==1 and node[0].tag==NS+'v' and not node[0].attrib and
                    not len(node[0]) and node[0].text==str(cell.value))
        for i in range(2,sheet.max_row+1):
            positive_integer('C'+str(i))
            uom=literal('D'+str(i))
            each=uom in EACH_UNITS
            require(each or (cases and uom in CASE_UNITS))
            if cases:
                positive_integer('E'+str(i))
                if each:
                    require(sheet['E'+str(i)].value==1)
        if cases:
            require(type(mapping['eachPerCase']['value']) is int and
                    mapping['eachPerCase']==dict(header='E1',label=pack,cell='E'+row,value=sheet['E'+row].value))
        require(type(mapping['quantity']['value']) is int and
                mapping['quantity']==dict(header='C1',label=qty,cell='C'+row,value=sheet['C'+row].value) and
                mapping['unit']==dict(header='D1',label=unit,cell='D'+row,value=literal('D'+row)))
    for i in range(2,sheet.max_row+1):
        for col in targets:
            c=sheet[col+str(i)]
            require(c.value is None and c.protection.locked is False)
    headers={}
    for entry in fields:
        require(set(entry)=={'role','cell','label','header'})
        head=entry['header']
        require(head in [col+'1' for col in targets] and entry['cell']==head[0]+row)
        require(literal(head)==entry['label'] and entry['label'] in LABELS[entry['role']])
        headers[entry['cell']]=head
    require(len(headers)==2)
    return headers


def patch(data,mapping,entities):
    return _patch(data,[(mapping,entities)])


def _patch(data,lines):
    with ZipFile(BytesIO(data)) as src:
        names=src.namelist()
        require(len(set(names))==len(names) and set(names)<=PARTS)
        preflight(src)
        parts={name:src.read(name) for name in names}
    # Unsupported controls, signatures, macros and external relationships
    # hold the entire draft rather than being lost in a workbook round trip.
    for name,raw in parts.items():
        if name.endswith('.rels'):
            require(all(r.get('TargetMode','Internal')=='Internal' and
                        not re.search(r'[:\\]',r.get('Target','')) for r in fromstring(raw)))
    require(b'macroenabled' not in parts['[Content_Types].xml'].lower())
    require(not any(n.tag in (NS+'definedName',NS+'externalReference') for n in fromstring(parts['xl/workbook.xml']).iter()))
    raw=parts[SHEET]
    require(b'<!' not in raw and b'xmlns=' in raw and b'\x00' not in raw)
    root=fromstring(raw)
    require(root.tag==NS+'worksheet' and len(root.findall(NS+'sheetData'))==1)
    require(all(n.tag in {NS+k for k in ('sheetPr','dimension','sheetViews','sheetFormatPr',
                'cols','sheetData','pageMargins','pageSetup','printOptions','headerFooter')} for n in root))
    if any('description' in m for m,_ in lines):
        require(all('description' in m for m,_ in lines))
        quantified='quantity' in lines[0][0]
        cases='eachPerCase' in lines[0][0]
        destinations='destination' in lines[0][0]
        require(all(('quantity' in m)==quantified and ('eachPerCase' in m)==cases and
                    ('destination' in m)==destinations for m,_ in lines))
        # Check raw dimensions too. Overlapping ranges or duplicate rows
        # can be collapsed by the workbook reader.
        rows=root.find(NS+'sheetData')
        require(2<=len(rows)<=501)
        for i,r in enumerate(rows,1):
            require(r.get('r')==str(i) and len(r)==(6+cases+destinations if quantified else 4) and 0<float(r.get('ht','15'))<=409 and
                    ('ht' in r.attrib or r.get('customHeight','0') in ('0','false')) and
                    not set(r.attrib).intersection(('collapsed','outlineLevel','s','customFormat')))
        require(len(root.findall(NS+'cols'))<=1 and len(root.findall(NS+'sheetFormatPr'))<=1)
        for fmt in root.findall(NS+'sheetFormatPr'):
            require(float(fmt.get('defaultColWidth','8'))>0 and float(fmt.get('defaultRowHeight','15'))>0)
        right=0
        for col in root.findall(NS+'cols/'+NS+'col'):
            require(right<int(col.get('min'))<=int(col.get('max'))<=16384 and
                    0<float(col.get('width','8'))<=255 and ('width' in col.attrib or col.get('customWidth','0') in ('0','false')) and col.get('hidden','0') in ('0','false') and
                    not set(col.attrib).intersection(('collapsed','outlineLevel','style')))
            right=int(col.get('max'))
    cells={}
    for row in root.find(NS+'sheetData'):
        require(row.tag==NS+'row' and row.get('hidden','0') in ('0','false'))
        for c in row:
            ref=c.get('r','')
            require(c.tag==NS+'c' and ref not in cells and re.fullmatch('[A-Z]{1,3}[1-9][0-9]{0,5}',ref)
                    and re.search('[0-9]+$',ref)[0]==row.get('r'))
            cells[ref]=c
            if 'quantity' in lines[0][0]:
                require(c.find(NS+'f') is None)
            for formula in c.findall(NS+'f'):
                # Preserve only plain arithmetic, cell references and a few
                # familiar aggregate functions. Never execute workbook code.
                require(not formula.attrib and re.fullmatch(
                    r'(?:[0-9+*/(),.:$% -]|[A-Z]{1,3}\$?[1-9][0-9]*+|(?:SUM|LEN|ROUND|MIN|MAX)\()+',
                    formula.text or ''))
                require(not c.findtext(NS+'v'))
    with warnings.catch_warnings():
        warnings.simplefilter('error')
        book=openpyxl.load_workbook(BytesIO(data),keep_links=False)
    sheet=book.active
    require(book.sheetnames==[lines[0][0]['sheet']] and sheet.sheet_state=='visible' and
            not sheet.sheet_format.zeroHeight and not sheet.protection.sheet and
            not any(d.hidden or d.width==0 for d in sheet.column_dimensions.values()) and
            not any(d.hidden or d.height==0 for d in sheet.row_dimensions.values()) and
            not book.security.lockStructure and book.calculation.calcMode!='manual' and
            book.calculation.fullCalcOnLoad is True)
    targets={}
    for mapping,entities in lines:
        headers=table_labels(sheet,cells,mapping)
        require(len(lines)==1 or headers is not None)
        for entry in mapping['fields']:
            role,ref=entry['role'],entry['cell']
            require((headers is not None or set(entry)=={'role','cell','label'}) and ref in cells and ref not in targets)
            value=entities[role]
            require(role in LABELS and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 &.,()/#_-]{0,99}',value)
                    and value==value.strip() and not re.search(r'_x[0-9A-Fa-f]{4}_',value))
            cell=sheet[ref]
            require(cell.column>1 and cell.column<=16384 and cell.value is None and
                    cell.protection.locked is False and cell.number_format in ("General","@"))
            label=sheet[headers[ref]] if headers is not None else cell.offset(column=-1)
            require(label.data_type=='s' and label.value==entry['label'] and label.value in LABELS[role])
            node=cells[ref]
            require(len(node)==0 and not node.text and node.get('t')=='n')
            pattern=rb'<c r="'+ref.encode()+rb'" s="([1-9][0-9]{0,5})" t="n"(?:/>|></c>)'
            match,=re.finditer(pattern,raw)
            require(match[1].decode()==node.get('s'))
            replacement=b'<c r="'+ref.encode()+b'" s="'+match[1]+b'" t="inlineStr"><is><t>'+escape(value).encode()+b'</t></is></c>'
            raw=raw[:match.start()]+replacement+raw[match.end():]
            targets[ref]=value
    require(0<len(targets)<=100)
    parts[SHEET]=raw
    out=BytesIO()
    with ZipFile(out,'w',compression=ZIP_DEFLATED) as dest:
        for name,content in parts.items():
            dest.writestr(ZipInfo(name),content,compress_type=ZIP_DEFLATED)
    draft=out.getvalue()
    require(len(draft)<=12000000)
    check=openpyxl.load_workbook(BytesIO(draft),keep_links=False)
    for ref in cells:
        a,b=sheet[ref],check.active[ref]
        require(a._style==b._style and (b.data_type,b.value)==(
            ('s',targets[ref]) if ref in targets else (a.data_type,a.value)))
    return draft


def prepare(folder,store,request,now=None):
    report=dict(reviewRequired=True,release=False,blockers=[],filled=0)
    reason='refresh private evidence'
    try:
        batch=type(request) is list
        requests=request if batch else [request]
        require(not batch or 2<=len(requests)<=12)
        # Bind all lines to one unchanged private store. A versioned SKU
        # requires explicit line, clause, role and revision grants.
        if batch:
            require(stat.S_ISDIR(store.lstat().st_mode))
            selection=json.dumps(requests,sort_keys=True,allow_nan=False)
            baseline=revisions.observed(capabilities.read(store/'records.json'))
        lines=[]
        checks=[]
        dispositions=set()
        products={}
        seen=set()
        for item in requests:
            reason='refresh private evidence'
            proof=item['capabilities']
            if batch:
                require(set(item)=={'capabilities','mapping'} and 'skuRevision' in proof)
            review=revisions.observed(capabilities.check(folder,store,proof,now))
            require(not review['blockers'])
            # The per-line capability review checks uniqueness within
            # that line only. A disposition cannot authorize a second
            # binding elsewhere in the combined private workbook.
            if batch:
                for binding in proof['bindings']:
                    if 'adjudication' in binding:
                        decision=binding['adjudication']['hash']
                        require(decision not in dispositions)
                        dispositions.add(decision)
            q=proof['clauses']
            m=item['mapping']
            reason='review field mapping'
            keys={'event','revision','line','source','sha256','sheet','fields','verified','evidenceDigest'}
            quantified=keys|{'description','quantity','unit'}
            packed=quantified|{'eachPerCase'}
            require(set(m) in (keys,keys|{'description'},quantified,quantified|{'destination'},packed,packed|{'destination'}))
            require(m['verified'] is True and m['evidenceDigest']==review['digest'] and
                    all(m[k]==q[k] for k in ('event','revision','line')) and
                    isinstance(m['fields'],list) and 0<len(m['fields'])<=100)
            # Only approved values already bound to party proofs are eligible.
            supported={r['scope'] for r in q['clauses'] if r['status']=='supported'}
            for i,field in enumerate(m['fields']):
                if field.get('role') not in LABELS or field['role'] not in supported:
                    report['blockers'].append('manual field '+str(i+1))
            if report['blockers']:
                return report,None
            if batch:
                scope=(m['event'],m['revision'],m['source'],m['sha256'],m['sheet'],
                       q['path'],q['entities']['bidder'],q['entities']['partner'],q['response'],q['reviewedSources'])
                if not lines:
                    first=scope
                require(scope==first and m['line'] not in seen and len(m['fields'])==2)
                seen.add(m['line'])
                # Delivery rows may differ in quantity and description.
                # Never infer an alternate case size or unit for the
                # same manufacturer SKU from another line's grant.
                if 'unit' in m:
                    identity=tuple(q['entities'][k] for k in ('manufacturer','sku'))
                    key=tuple(' '.join(v.casefold().split()) for v in identity)
                    unit=m['unit']['value']
                    each=unit in EACH_UNITS
                    pack=m['eachPerCase']['value'] if 'eachPerCase' in m else 1
                    terms=(identity,proof['skuRevision'],each,pack)
                    require(products.setdefault(key,terms)==terms)
            checks.append((proof,review))
            lines.append((m,q['entities']))
        reason='verify controlling workbook'
        issuer=revisions.parse_metadata(revisions.observed(capabilities.read(folder/'issuer.json')))
        ref,=[r for r in issuer['references'] if r['id']==m['source']]
        h=ref['sha256']
        require(ref['kind'] in ('form','schedule') and ref['controlling'] is True and
                h==m['sha256']==q['reviewedSources'][m['source']]['sha256'] and
                q['reviewedSources'][m['source']]['sheets']==[m['sheet']])
        data=revisions.observed(capabilities.read(folder/(h+'.xlsx')))
        require(sha256(data).hexdigest()==h)
        reason='verify workbook layout and literal values'
        draft=revisions.observed(_patch(data,lines))
        reason='renew review after change'
        for proof,review in checks:
            require(revisions.observed(capabilities.check(folder,store,proof,now))==review)
        if batch:
            require(selection==json.dumps(requests,sort_keys=True,allow_nan=False) and
                    revisions.observed(capabilities.read(store/'records.json'))==baseline and
                    revisions.observed(capabilities.read(folder/(h+'.xlsx')))==data)
        mapping=[entry[0] for entry in lines] if batch else m
        report.update(filled=sum(len(entry[0]['fields']) for entry in lines),draftHash=sha256(draft).hexdigest(),
                      mappingHash=sha256(json.dumps(mapping,sort_keys=True,allow_nan=False).encode()).hexdigest())
        return report,draft
    except Exception:
        report['blockers'].append(reason)
        return report,None


def compare_staged(folder,store,request,receipt,staged,now=None):
    """Compare private bytes with an independently retained prepare report.

    Never open an untrusted staged workbook. Recompute from the current
    issuer and private proof store. A match permits human review only.
    The receipt is a consistency check, not proof of reviewer identity.
    """
    report=dict(reviewRequired=True,release=False,matched=False,blockers=[])
    reason='verify staged draft and receipt'
    try:
        require(type(staged) is bytes and 0<len(staged)<=12000000)
        require(type(receipt) is dict and receipt.get('reviewRequired') is True and
                receipt.get('release') is False and receipt.get('blockers')==[] and
                type(receipt.get('filled')) is int and 1<=receipt['filled']<=100 and
                set(receipt)=={'reviewRequired','release','blockers','filled','draftHash','mappingHash'})
        require(sha256(staged).hexdigest()==receipt['draftHash'])
        reason='renew field review'
        if type(request) is list:
            require(2<=len(request)<=12)
            maps=[r['mapping'] for r in request]
        else:
            maps=request['mapping']
        mapping=sha256(json.dumps(maps,sort_keys=True,allow_nan=False).encode()).hexdigest()
        require(mapping==receipt['mappingHash'])
        reason='recheck private sources'
        current,expected=prepare(folder,store,request,now)
        if current['blockers']:
            report['blockers']=current['blockers']
            return report
        reason='compare staged workbook'
        require(current==receipt and expected==staged)
        report.update(matched=True,filled=current['filled'])
    except Exception:
        report['blockers'].append(reason)
    return report
