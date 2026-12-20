"""Offline schedule candidates. Cell references are local to the supplied sheet.
Quantities are independent observations, never additive or guaranteed demand.
"""
from collections import Counter
from decimal import Decimal
from openpyxl.utils import column_index_from_string
import re


HEADINGS = {
    'item': 'item|item number|item id|line|line item|line number|line no|item no|sku',
    'description': 'description|item description|product description|commodity description',
    'uom': 'uom|u o m|unit of measure|unit measure|unit|units',
    'pack': 'pack|case pack|pack size|units per case|units per pack|qty per case|case size',
    'destination': 'destination|ship to|delivery location|district|location',
    'release': 'release|release id|release number|release date',
    'option': 'option|option year|optional',
    'quantity': 'quantity|qty|estimated quantity|estimated qty|est qty|qty requested',
    'annualEstimate': '(?:estimated |est )?(?:annual|yearly) (?:estimated |est )?(?:usage|qty|quantity)|estimated units sold annually',
    'termEstimate': '(?:estimated |est )?(?:contract |base )?term (?:estimated |est )?(?:usage|qty|quantity)',
    'releaseQuantity': 'release (?:qty|quantity)|(?:qty|quantity) per (?:order|release)',
    'minimum': 'minimum|moq|(?:minimum|min) (?:order |release )?(?:qty|quantity)|minimum order',
    'optionQuantity': '(?:option(?: year)?(?: [0-9]+)?|optional) (?:qty|quantity)',
}
MEASURES = {'quantity','annualEstimate','termEstimate','releaseQuantity','minimum','optionQuantity'}


def norm(cell):
    return re.sub('[^a-z0-9]+',' ',str(cell.value or '').lower()).strip()


def role(cell):
    if cell.data_type == 'f' or not isinstance(cell.value,str):
        return None
    title = norm(cell)
    return next((k for k,pattern in HEADINGS.items() if re.fullmatch(pattern,title)),None)


def numeric(raw):
    # Accept decimal quantities and US thousands grouping only. Never coerce
    # a range, boolean, date, formula, sign, unit suffix or placeholder to zero.
    s = str(raw).strip()
    if not re.fullmatch(r'(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?',s):
        return None
    number = Decimal(s.replace(',',''))
    if number > 999999999999999 or number.as_tuple().exponent < -8:
        return None
    if number == int(number):
        return int(number)
    return float(number) if Decimal(str(float(number))) == number else None


def schedule(sheet, sha):
    result = dict(sha256=sha,sheet=sheet.title,visualReviewRequired=True,
                  rows=[],headers=[],excluded=[],flags=[])
    hidden = [(d.min or column_index_from_string(k),d.max or column_index_from_string(k))
              for k,d in sheet.column_dimensions.items() if d.hidden]
    merged = list(sheet.merged_cells.ranges)
    if sheet.sheet_state != 'visible':
        result['flags'].append('hidden sheet')
    if merged:
        result['flags'].append('merged cells')
    if hidden or any(d.hidden for d in sheet.row_dimensions.values()):
        result['flags'].append('hidden cells')

    def evidence(cell, flags, measure=False):
        raw = cell.value
        if sheet.row_dimensions.get(cell.row) and sheet.row_dimensions[cell.row].hidden:
            flags.add('hidden row')
        if any(lo <= cell.column <= hi for lo,hi in hidden):
            flags.add('hidden column')
        if any(r.min_row <= cell.row <= r.max_row and r.min_col <= cell.column <= r.max_col for r in merged):
            flags.add('merged')
        value = raw
        if cell.data_type in ('f','e') or isinstance(raw,str) and raw.lstrip().startswith('='):
            flags.add('formula' if cell.data_type!='e' else 'cell error')
            value = None
        elif measure:
            value = numeric(raw)
            if cell.number_format == r'_(* #,##0_);_(* \(#,##0\);_(* "-"??_);_(@_)':
                flags.add('check rounded display')
            elif cell.number_format not in ('General','0','0.00','#,##0','#,##0.00','@'):
                flags.add('check quantity format')
                value = None
            if value is None:
                flags.add('verify quantity')
        return dict(cell=cell.coordinate,raw=raw,value=value,format=cell.number_format)

    columns = {}
    previous = None
    section = None
    for cells in sheet.iter_rows():
        n = cells[0].row
        populated = [c for c in cells if c.value is not None]
        if not populated:
            previous = None
            continue
        found = [(role(c),c) for c in populated if isinstance(c.value,str)]
        matches = [(k,c) for k,c in found if k]
        keys = Counter(k for k,c in matches)
        # A repeated district block has a product heading, stock number,
        # unit price label, then explicit REQUESTING and destination rows.
        district = (len(cells)>=5 and previous is not None and previous[0].value is not None
            and previous[1].value and cells[1].value and norm(cells[4])=='qty'
            and re.fullmatch(r'unit price \([a-z]+\)',str(cells[3].value),re.I))
        if district or (MEASURES.intersection(keys) and ('description' in keys or 'item' in keys)):
            base = set(result['flags'])
            section = None
            columns = {}
            if district:
                section = {'item':previous[0], 'description':previous[1], 'stock':cells[1], 'uom':cells[3]}
                columns = {'destination':cells[1], 'quantity':cells[4]}
                base.add('verify destination and unit basis')
            else:
                for key,c in matches:
                    if key=='optionQuantity' and keys[key]>1:
                        columns[key+'@'+c.coordinate]=c
                        base.add('verify option periods')
                    elif keys[key]>1:
                        base.add('ambiguous '+key)
                    else:
                        columns[key]=c
                if any(not k and re.search(r'\b(?:qty|quantity|option|minimum|release)\b',norm(c)) for k,c in found):
                    base.add('unmapped schedule heading')
            header = dict(row=n,fields={k:evidence(c,base) for k,c in columns.items()},
                          cells=[c.coordinate for c in populated],flags=sorted(base))
            result['headers'].append(header)
            previous = cells
            continue
        previous = cells
        if not columns:
            continue
        refs = {k:cells[c.column-1] for k,c in columns.items()}
        if section and n==header['row']+1:
            if norm(refs['quantity'])!='requesting':
                header['flags'].append('unknown section')
                columns = {}
            elif refs['destination'].value is not None:
                section['pack']=refs['destination']
            continue
        if any(re.fullmatch(r'(?:grand |estimated |sub ?)?total(?:s)?',norm(c)) for c in populated):
            result['excluded'].append(dict(row=n,reason='total',formulas=[c.coordinate for c in populated if c.data_type=='f']))
            if section:
                columns = {}
            continue
        if n==header['row']+1 and all(re.fullmatch(r'(?:C\d+|M|N\d+(?:\.\d+)?)',str(c.value)) for c in populated) and len(populated)>=5:
            result['excluded'].append(dict(row=n,reason='column format codes'))
            continue
        if not any(c.value is not None for c in refs.values()):
            continue
        flags = set(header['flags'])
        fields = {k:evidence(c,flags,k.split('@')[0] in MEASURES) for k,c in {**refs,**(section or {})}.items()}
        if section:
            unit = fields['uom']
            if unit['value'] is not None:
                unit['value']=unit['value'].split('(')[1][:-1]
            if 'pack' in fields:
                flags.add('check pack against price unit')
        if not any(fields.get(k,{}).get('value') is not None for k in ('item','description')):
            flags.add('missing identity')
        if not fields.get('uom',{}).get('value'):
            flags.add('missing unit')
        if not MEASURES.intersection(k.split('@')[0] for k in fields):
            flags.add('missing quantity mapping')
        if 'quantity' in fields:
            flags.add('unknown quantity period')
        formulas = [c.coordinate for c in populated if c.data_type=='f']
        if formulas:
            flags.add('formula')
        result['rows'].append(dict(row=n,header=header['row'],fields=fields,
                                   flags=sorted(flags),formulas=formulas))
        if len(result['rows'])>10000:
            raise ValueError('Review large schedule separately')
    # Preserve the number format of numeric identifiers. Excel can show
    # 1.1 and 1.10 for identical underlying values. Never merge on raw ID.
    item_cells = {}
    for row in result['rows']:
        item = row['fields'].get('item')
        if item and item['value'] is not None:
            item_cells.setdefault(str(item['value']),set()).add(item['cell'])
    for row in result['rows']:
        item = row['fields'].get('item')
        if item and len(item_cells.get(str(item['value']),()))>1:
            row['flags'].append('repeated item identifier')
    if not result['rows']:
        result['flags'].append('no recognized lines')
    return result


def preflight(archive):
    # openpyxl expands merged ranges before returning the workbook.
    from xml.etree.ElementTree import iterparse
    from openpyxl.utils import range_boundaries
    budget = 500000
    if len(archive.infolist())>4000 or sum(i.file_size for i in archive.infolist())>80_000_000:
        raise ValueError('Review large workbook separately')
    for entry in archive.infolist():
        name = entry.filename.lower()
        if name.endswith('vbaproject.bin'):
            raise ValueError('Review macros separately')
        if not name.endswith(('.xml','.rels')):
            continue
        if b'<!DOCTYPE' in archive.read(entry).replace(b'\0',b''):
            raise ValueError('Unexpected XML declaration')
        if not name.startswith('xl/worksheets/'):
            continue
        with archive.open(entry) as xml:
            for _,element in iterparse(xml):
                if element.tag.split('}')[-1]=='mergeCell':
                    left,top,right,bottom = range_boundaries(element.attrib['ref'])
                    budget -= (right-left+1)*(bottom-top+1)
                    if budget<0:
                        raise ValueError('Review large merged ranges separately')
                element.clear()
