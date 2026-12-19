import json
import tempfile
import unittest
from pathlib import Path
from packet import render, extract

class Packets(unittest.TestCase):
    def test_render_and_cache(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            cfg=root/'sample.json'
            out=root/'sample.pdf'
            spec=dict(kind='rfq',title='Packaging',reviewed=True,
                sections=[dict(heading='Packing',lines=['Case of 1000','A & B <test>']*45)])
            cfg.write_text(json.dumps(spec))
            data=render(cfg,out)
            self.assertGreater(data['pages'],1)
            f=extract(out,root)
            self.assertEqual(json.loads(f.read_text())['sha256'],data['sha256'])
            self.assertEqual(extract(out,root),f)
            for title in ('ES-050','Internal margin','Quote $25','test@example.org'):
                cfg.write_text(json.dumps(dict(spec,title=title)))
                with self.assertRaises(ValueError):
                    render(cfg,root/'unsafe.pdf')
            cfg.write_text(json.dumps(dict(spec,reviewed=False)))
            with self.assertRaises(ValueError):
                render(cfg,root/'draft.pdf')

    def test_office_and_scan(self):
        import fitz
        from unittest.mock import patch
        from zipfile import ZipFile
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            doc=root/'input.docx'
            with ZipFile(doc,'w') as z:
                z.writestr('word/document.xml','<doc><tbl><p><t>13,500 cases</t></p></tbl></doc>')
                z.writestr('word/footer1.xml','<doc><p><t>Revision 2</t></p></doc>')
                z.writestr('word/media/photo.jpg','')
            word=json.loads(extract(doc,root).read_text())
            self.assertEqual(word['parts']['word/footer1.xml'],['Revision 2'])
            self.assertEqual(len(word['media']),1)
            scan=root/'scan.pdf'
            with fitz.open() as pdf:
                pdf.new_page()
                pdf.save(scan)
            with patch('packet.scan',side_effect=FileNotFoundError()):
                self.assertTrue(json.loads(extract(scan,root).read_text())['incomplete'])
            with patch('packet.scan',return_value='13,500 cases'):
                data=json.loads(extract(scan,root).read_text())
                self.assertTrue(data['visualReviewRequired'])
                self.assertEqual(data['pages'][0]['reviewLines'],['13,500 cases'])

if __name__=='__main__':
    unittest.main()
