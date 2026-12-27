"""Read-only literal Office citations. Never evaluate fields, formulas or links.

For XLSX review.sheets lists every tab in order. Cite sheet and cell (A1).
For DOCX review.tables counts top-level tables in the document body. Cite
table, row and column (one-based). For horizontal spans, cite
the starting grid column, gridColumns and columnSpan even for unmerged
cells in that table. Require an explicit visual grid confirmation.
For vertical merges also cite rowSpan on every citation in that table.
Only cite the top left cell. Never infer continuation text or inherit a
clause into a subordinate line. Nested or ambiguous layouts stay manual.
"""
import io
import re
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile
from schedules import preflight


class OfficeCloseError(ValueError):
    """A failed resource exit invalidates the whole evidence review."""


class WorkbookCloseError(OfficeCloseError):
    """The workbook did not close cleanly after citation review."""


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
        try:
            book.close()
        except Exception:
            raise WorkbookCloseError('verify Office evidence') from None


def word_grid(table,w):
    """Only complete rectangular Word grids with reviewable merge origins."""
    grids=table.findall(w+'tblGrid')
    if len(grids)!=1 or not 1<=len(grids[0])<=256 or any(n.tag!=w+'gridCol' for n in grids[0]):
        return None
    width=len(grids[0])
    lines=table.findall(w+'tr')
    if len(lines)!=sum(1 for _ in table.iter(w+'tr')):
        return None
    cells={}
    spans=merges=0
    active={}
    origins=[]
    for j,line in enumerate(lines,1):
        col=1
        continuing={}
        for cell in line.findall(w+'tc'):
            props=cell.findall(w+'tcPr')
            if len(props)>1:
                return None
            span=1
            if props:
                fields=props[0].findall(w+'gridSpan')
                if fields:
                    value=fields[0].get(w+'val','')
                    if len(fields)!=1 or not re.fullmatch('[1-9][0-9]{0,2}',value):
                        return None
                    span=int(value)
                    spans+=1
            if col+span>width+1:
                return None
            flags=props[0].findall(w+'vMerge') if props else []
            if len(flags)>1:
                return None
            if flags:
                merges+=1
                marker=flags[0]
                value=marker.get(w+'val','continue')
                if (set(marker.attrib)-{w+'val'} or len(marker) or (marker.text or '').strip()
                        or value not in ('restart','continue')):
                    return None
                if value=='continue':
                    origin=active.get((col,span))
                    # The only permitted continuation is an empty paragraph.
                    # Reject hidden content and any change of grid boundaries.
                    body=[n for n in cell if n.tag!=w+'tcPr']
                    if (not origin or len(body)!=1 or body[0].tag!=w+'p' or len(body[0])
                            or ''.join(cell.itertext()).strip()):
                        return None
                    cells[origin][2]+=1
                    continuing[col,span]=origin
                    col+=span
                    continue
                origins.append((j,col))
                continuing[col,span]=(j,col)
            cells[j,col]=[cell,span,1]
            col+=span
        if col!=width+1:
            return None
        active=continuing
    if (any(cells[key][2]==1 for key in origins) or
            merges!=sum(1 for _ in table.iter(w+'vMerge')) or
            sum(v[2] for v in cells.values())!=sum(1 for _ in table.iter(w+'tc')) or
            spans!=sum(1 for _ in table.iter(w+'gridSpan'))):
        return None
    return width,cells,bool(merges)


def document(archive,review,rows):
    w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    root=fromstring(archive.read('word/document.xml'))
    body=root.find(w+'body')
    tables=body.findall(w+'tbl')
    if (root.tag!=w+'document' or type(review.get('tables')) is not int or
            len(tables)!=review['tables'] or len(tables)!=len(list(body.iter(w+'tbl')))):
        raise ValueError('check document inventory')
    unsafe={w+k for k in ('bidiVisual','tblGridChange','tcPrChange','trPrChange','tblPrChange','hMerge','gridBefore','gridAfter','ins','del','moveTo',
        'moveFrom','vanish','webHidden','specVanish','fldSimple','fldChar','instrText','sdt','drawing',
        'object','hyperlink','altChunk','txbxContent','sym','delText','cellDel','cellIns','cellMerge')}
    layouts={}
    for row in rows:
        i,j,k=(row.get(p) for p in ('table','row','column'))
        if not all(type(n) is int and n>=1 for n in (i,j,k)) or i>len(tables):
            continue
        table=tables[i-1]
        if i not in layouts:
            if any(node.tag in unsafe or node.tag.endswith('}AlternateContent') for node in table.iter()):
                layouts[i]=None
            elif any(n.tag in (w+'gridSpan',w+'vMerge') for n in table.iter()):
                layouts[i]=word_grid(table,w)
            else:
                layouts[i]=(0,table.findall(w+'tr'),False)
        if not layouts[i]:
            continue
        width,layout,vertical=layouts[i]
        if ('rowSpan' in row)!=vertical:
            continue
        if width:
            cell,span,height=layout.get((j,k),(None,None,None))
            if vertical and (type(row['rowSpan']) is not int or row['rowSpan']!=height):
                continue
            if (cell is None or row.get('gridConfirmed') is not True or
                    type(row.get('gridColumns')) is not int or row['gridColumns']!=width or
                    type(row.get('columnSpan')) is not int or row['columnSpan']!=span):
                continue
        else:
            if j>len(layout) or any(key in row for key in ('gridConfirmed','columnSpan','gridColumns')):
                continue
            cells=layout[j-1].findall(w+'tc')
            if k>len(cells):
                continue
            cell=cells[k-1]
        paragraphs=cell.findall(w+'p')
        yield row['id'],' '.join(''.join((n.text or '') if n.tag==w+'t' else ' '
            for n in p.iter() if n.tag in (w+'t',w+'br',w+'cr',w+'tab')) for p in paragraphs)


class _OfficeArchive(ZipFile):
    def __exit__(self,*args):
        try:
            return super().__exit__(*args)
        except Exception:
            raise OfficeCloseError('verify Office evidence') from None


def citations(data,extension,review,rows,checkpoint=None):
    with _OfficeArchive(io.BytesIO(data)) as archive:
        try:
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
        finally:
            # Observe a withdrawal on workbook close before archive exit
            # can restore it or replace the original exception.
            if checkpoint is not None:
                checkpoint()
