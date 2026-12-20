"""Read-only literal Office citations. Never evaluate fields, formulas or links.

For XLSX review.sheets lists every tab in order. Cite sheet and cell (A1).
For DOCX review.tables counts top-level tables in the document body. Cite
table, row and column (one-based). Complex layouts require separate review.
"""
import io
import re
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile
from schedules import preflight


def workbook(data,review,rows):
    import openpyxl
    from openpyxl.utils import column_index_from_string
    book=openpyxl.load_workbook(io.BytesIO(data),data_only=False,keep_links=False)
    try:
        if (not book.worksheets or book.sheetnames!=review.get('sheets') or
                len(book.sheetnames)!=len(book.worksheets) or len(book.worksheets)>100 or
                sum(s.max_row*s.max_column for s in book.worksheets)>500000):
            raise ValueError('check workbook inventory')
        for row in rows:
            sheet,cell=row.get('sheet'),row.get('cell')
            if (sheet not in book.sheetnames or not isinstance(cell,str) or
                    not re.fullmatch('[A-Z]{1,3}[1-9][0-9]{0,6}',cell)):
                continue
            s=book[sheet]
            if s.sheet_state!='visible' or s.sheet_format.zeroHeight or len(s.merged_cells.ranges)>2000:
                continue
            x=s[cell]
            if (x.data_type!='s' or not isinstance(x.value,str) or x.value.lstrip().startswith('=') or
                    x.number_format not in ('General','@') or x.hyperlink or cell in s.merged_cells or
                    x.row>1048576 or x.column>16384 or
                    getattr(s.row_dimensions.get(x.row),'hidden',False) or
                    any(d.hidden and (d.min or column_index_from_string(k))<=x.column<=
                        (d.max or column_index_from_string(k)) for k,d in s.column_dimensions.items())):
                continue
            yield row['id'],x.value
    finally:
        book.close()


def document(archive,review,rows):
    w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    root=fromstring(archive.read('word/document.xml'))
    body=root.find(w+'body')
    tables=body.findall(w+'tbl')
    if (root.tag!=w+'document' or type(review.get('tables')) is not int or
            len(tables)!=review['tables'] or len(tables)!=len(list(body.iter(w+'tbl')))):
        raise ValueError('check document inventory')
    unsafe={w+k for k in ('gridSpan','vMerge','hMerge','gridBefore','gridAfter','ins','del','moveTo',
        'moveFrom','vanish','webHidden','specVanish','fldSimple','fldChar','instrText','sdt','drawing',
        'object','hyperlink','altChunk','txbxContent','sym','delText','cellDel','cellIns','cellMerge')}
    for row in rows:
        i,j,k=(row.get(p) for p in ('table','row','column'))
        if not all(type(n) is int and n>=1 for n in (i,j,k)) or i>len(tables):
            continue
        table=tables[i-1]
        if any(node.tag in unsafe or node.tag.endswith('}AlternateContent') for node in table.iter()):
            continue
        lines=table.findall(w+'tr')
        if j>len(lines):
            continue
        cells=lines[j-1].findall(w+'tc')
        if k>len(cells):
            continue
        paragraphs=cells[k-1].findall(w+'p')
        yield row['id'],' '.join(''.join((n.text or '') if n.tag==w+'t' else ' '
            for n in p.iter() if n.tag in (w+'t',w+'br',w+'cr',w+'tab')) for p in paragraphs)


def citations(data,extension,review,rows):
    with ZipFile(io.BytesIO(data)) as archive:
        preflight(archive)
        names=archive.namelist()
        if (len(names)!=len(set(n.casefold() for n in names)) or '[Content_Types].xml' not in names or
                ('word/document.xml' in names)==('xl/workbook.xml' in names)):
            raise ValueError('ambiguous package')
        if extension=='.xlsx' and 'xl/workbook.xml' in names:
            return dict(workbook(data,review,rows))
        if extension=='.docx' and 'word/document.xml' in names:
            return dict(document(archive,review,rows))
        raise ValueError('unknown format')
