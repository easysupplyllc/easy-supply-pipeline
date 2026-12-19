"""Private workspace utility. No remote calls, submissions or automatic approvals."""
import hashlib
import json
from pathlib import Path
import re
import sys
from xml.sax.saxutils import escape
from zipfile import ZipFile


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def extract(src, folder):
    import fitz
    if src.stat().st_size > 60_000_000:
        raise ValueError('Review large file separately')
    key = digest(src)
    folder.mkdir(parents=True, exist_ok=True)
    dst = folder / (key + '.v1.json')
    if dst.exists() and json.loads(dst.read_text())['sha256'] == key:
        return dst
    data = dict(sha256=key, visualReviewRequired=True)
    if src.suffix.lower() == '.pdf':
        with fitz.open(src) as doc:
            if doc.needs_pass or not doc.is_pdf or not len(doc):
                raise ValueError('Inaccessible PDF')
            data['pages'] = []
            for page in doc:
                text = page.get_text(sort=True)
                data['pages'].append(dict(page=page.number+1, text=text,
                    sparse=len(text.strip())<60, images=len(page.get_images()),
                    controls=[w.field_name for w in page.widgets()]))
    elif src.suffix.lower() == '.xlsx':
        import openpyxl
        with ZipFile(src) as archive:
            if sum(i.file_size for i in archive.infolist()) > 80_000_000:
                raise ValueError('Review large workbook separately')
        book = openpyxl.load_workbook(src, keep_links=False, data_only=False)
        data['sheets'] = []
        for sheet in book.worksheets:
            if sheet.max_row * sheet.max_column > 500000:
                raise ValueError('Check sheet bounds separately')
            data['sheets'].append(dict(name=sheet.title, state=sheet.sheet_state,
                cells={c.coordinate:c.value for row in sheet for c in row if c.value is not None},
                hiddenRows=[n for n,v in sheet.row_dimensions.items() if v.hidden],
                hiddenColumns=[n for n,v in sheet.column_dimensions.items() if v.hidden]))
        book.close()
    else:
        raise ValueError('Use original PDF or XLSX')
    dst.write_text(json.dumps(data, ensure_ascii=False, default=str))
    return dst


def render(src, dst):
    import fitz
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.colors import HexColor
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
    cfg = json.loads(src.read_text())
    if dst.exists() or dst.suffix.lower() != '.pdf' or cfg.get('reviewed') is not True:
        raise ValueError('Use a new PDF path and reviewed inputs')
    kind = cfg['kind']
    if kind not in ('rfq','brief') or not cfg['sections']:
        raise ValueError('Expected a single brief or neutral RFQ')
    title = cfg['title']
    lines = [title] + [s for section in cfg['sections'] for s in [section['heading'], *section['lines']]]
    if not all(isinstance(s,str) and s.strip() for s in lines):
        raise ValueError('Missing content')
    for line in lines:
        line.encode('cp1252')
    if kind == 'rfq' and re.search(r'@|https?:|\$|\b(?:margin|target price|profit|Easy Supply|ES-\d+)\b', ' '.join(lines),re.I):
        raise ValueError('Remove internal information from supplier copy')
    label = 'FACTORY RFQ' if kind == 'rfq' else 'EASY SUPPLY   /   DECISION BRIEF'
    def banner(canvas,doc):
        canvas.setFillColor(HexColor('#116453'))
        canvas.setFont('Helvetica-Bold',10)
        canvas.drawString(48,747,label)
        canvas.drawRightString(564,747,'DRAFT   /   '+str(doc.page))
        canvas.rect(48,734,516,2,fill=1,stroke=0)
    def block(s,size,bold=False):
        return Paragraph(escape(s).replace('\n','<br/>'),ParagraphStyle('text',
            fontName='Helvetica-Bold' if bold else 'Helvetica',fontSize=size,
            leading=size*1.33,spaceAfter=7,keepWithNext=bold,
            textColor=HexColor('#143039' if size!=13 else '#116453')))
    story = [block(title,21,True)]
    for section in cfg['sections']:
        if not section['lines'] or not isinstance(section['lines'],list):
            raise ValueError('Empty section')
        story.extend([Spacer(1,7),block(section['heading'],13,True)])
        story.extend(block(line,11) for line in section['lines'])
    doc = SimpleDocTemplate(str(dst),pagesize=(612,792),topMargin=70,bottomMargin=45,
        leftMargin=42,rightMargin=42,author='',title=title)
    doc.build(story,onFirstPage=banner,onLaterPages=banner)
    with fitz.open(dst) as pdf:
        return dict(pages=len(pdf),size=dst.stat().st_size,sha256=digest(dst),visualReviewRequired=True)


if __name__ == '__main__':
    mode, source, target = sys.argv[1:]
    print(json.dumps({'extract':extract,'render':render}[mode](Path(source),Path(target)), default=str))
