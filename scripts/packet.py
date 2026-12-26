"""Private workspace utility. No remote calls, submissions or automatic approvals."""
import hashlib
import json
from pathlib import Path
import re
import sys
import subprocess
from xml.sax.saxutils import escape
from zipfile import ZipFile


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def glyph_reading(page):
    """Keep genuine double digits. Drop only an identical zero-width echo."""
    import fitz
    raw = page.get_text('rawdict', flags=fitz.TEXTFLAGS_RAWDICT & ~fitz.TEXT_PRESERVE_IMAGES)
    lines = []
    echoes = 0
    for block in raw['blocks']:
        for line in block.get('lines', []):
            chars = []
            for span in line['spans']:
                for ch in span['chars']:
                    x0, _, x1, _ = ch['bbox']
                    if chars and ch['c'] == chars[-1] and abs(x1-x0) < .001 and line['dir'] == (1.,0.):
                        echoes += 1
                        continue
                    chars.append(ch['c'])
            lines.append(''.join(chars))
    return '\n'.join(lines), echoes


def scan(page):
    import subprocess
    import fitz
    zoom = min(2.5, 2600 / max(page.rect.width, page.rect.height, 1))
    image = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), colorspace=fitz.csGRAY)
    result = subprocess.run(['tesseract', 'stdin', 'stdout', '-l', 'eng'],
        input=image.tobytes('png'), capture_output=True, timeout=25, check=True)
    return result.stdout.decode('utf8', 'replace').strip()


def word(src):
    from xml.etree.ElementTree import fromstring
    with ZipFile(src) as z:
        if sum(i.file_size for i in z.infolist()) > 60000000 or any(
                n.lower().endswith('vbaproject.bin') for n in z.namelist()):
            raise ValueError('Review oversized or macro document separately')
        names = ['word/document.xml'] + [n for n in z.namelist()
            if re.fullmatch(r'word/((header|footer)\d+|comments|footnotes|endnotes)\.xml', n)]
        parts = {}
        for name in names:
            raw = z.read(name)
            if b"<!DOCTYPE" in raw.replace(bytes([0]), b""):
                raise ValueError("Unexpected XML declaration")
            root = fromstring(raw)
            fields = {'tab':'\t', 'br':'\n', 'cr':'\n'}
            lines = []
            for p in root.findall('.//{*}p'):
                line = ''.join((node.text or '') if tag == 't' else fields.get(tag, '')
                    for node in p.iter() for tag in [node.tag.split('}')[-1]])
                if line.strip():
                    lines.append(line)
            parts[name] = lines
        return dict(parts=parts, media=[n for n in z.namelist()
            if n.startswith(('word/media/', 'word/embeddings/'))])


def extract(src, folder):
    import fitz
    if src.stat().st_size > 60_000_000:
        raise ValueError('Review large file separately')
    key = digest(src)
    folder.mkdir(parents=True, exist_ok=True)
    dst = folder / (key + ('.xlsx.v5.json' if src.suffix.lower()=='.xlsx' else '.v4.json'))
    if dst.exists():
        cached = json.loads(dst.read_text())
        if cached['sha256'] == key and not cached.get('incomplete'):
            return dst
    data = dict(sha256=key, visualReviewRequired=True)
    if src.suffix.lower() == '.pdf':
        fitz.TOOLS.mupdf_warnings()  # Clear the previous document's diagnostics.
        with fitz.open(src) as doc:
            if doc.needs_pass or not doc.is_pdf or not len(doc):
                raise ValueError('Inaccessible PDF')
            data['pages'] = []
            attempts = 0
            for page in doc:
                text = page.get_text(sort=True)
                row = dict(page=page.number+1, text=text, sparse=len(text.strip())<60,
                    images=len(page.get_images()), controls=[w.field_name for w in page.widgets()])
                if re.search(r'(\d)\1',text):
                    reading, echoes = glyph_reading(page)
                    if echoes:
                        row.update(glyphText=reading, zeroWidthEchoes=echoes)
                        data.setdefault('checkStructure', []).append(page.number+1)
                if row['sparse']:
                    row['ocr'] = 'page limit'
                    if attempts < 24:
                        attempts += 1
                        try:
                            row['ocrText'] = scan(page)
                            row['ocr'] = 'verify' if row['ocrText'] else 'empty'
                        except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as exc:
                            row['ocr'] = type(exc).__name__
                    if row['ocr'] != 'verify':
                        data['incomplete'] = True
                row['reviewLines'] = [s.strip()[:250] for s in
                    (text+'\n'+row.get('ocrText','')).splitlines() if re.search(
                    r'\b(?:exact model|references?|samples?|mandatory|bid bond|domestic|minimum|quantit\w+|cases?|cartons?|delivery|estimated|[1-9]\d{0,2}(?:,\d{3})+)\b',s,re.I)]
                if fitz.TOOLS.mupdf_warnings().strip() and 'glyphText' not in row:
                    data.setdefault('checkStructure', []).append(page.number+1)
                data['pages'].append(row)
            if doc.is_repaired or data.get('checkStructure'):
                # A native reader can return partial text without raising. Preserve
                # both readings for review, never silently replace or certify one.
                data['checkStructure'] = data.get('checkStructure') or ['document']
                try:
                    second = subprocess.run(['pdftotext', '-layout', str(src.resolve()), '-'],
                        timeout=30, capture_output=True, check=True)
                    pages = second.stdout.decode('utf8','replace').split('\f')
                    if pages and not pages[-1].strip():
                        pages.pop()
                    if len(pages)!=len(doc) or second.stderr.strip():
                        raise ValueError('Verify PDF manually')
                    for row,other in zip(data['pages'], pages):
                        row['alternateText'] = other
                    data['secondReader'] = 'compare'
                except (OSError, ValueError, subprocess.SubprocessError) as exc:
                    data['secondReader'] = type(exc).__name__
                    data['incomplete'] = True
    elif src.suffix.lower() == '.txt':
        from texas_esbd import notice
        data['parts']={'notice':notice(src.read_bytes()).splitlines()}
    elif src.suffix.lower() == '.docx':
        data.update(word(src))
    elif src.suffix.lower() == '.xlsx':
        import openpyxl
        from schedules import schedule, preflight
        with ZipFile(src) as archive:
            preflight(archive)
        book = openpyxl.load_workbook(src, keep_links=False, data_only=False)
        data['sheets'] = []
        budget = 500000
        for sheet in book.worksheets:
            budget -= sheet.max_row * sheet.max_column
            if budget < 0 or len(sheet.merged_cells.ranges)>2000:
                raise ValueError('Check sheet bounds separately')
            data['sheets'].append(dict(name=sheet.title, state=sheet.sheet_state,
                schedule=schedule(sheet,key), mergedRanges=sorted(map(str,sheet.merged_cells.ranges)),
                cells={c.coordinate:c.value for row in sheet for c in row if c.value is not None},
                hiddenRows=[n for n,v in sheet.row_dimensions.items() if v.hidden],
                hiddenColumns=[n for n,v in sheet.column_dimensions.items() if v.hidden]))
        book.close()
    else:
        raise ValueError('Use original PDF, DOCX or XLSX')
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
