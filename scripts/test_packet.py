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

    def test_public_bid_links(self):
        from retrieve import discover
        root='https://ccsdpurchasing.ionwave.net/'
        page=root+'PublicDetail.aspx?bidID=366&SourceType=1'
        html='<span id="ctl00_mainContent_lblNumber">27-009 Addendum 1</span><a href="Extract.aspx?e=abc~123">Bid Invitation</a><a href="https://example.org/Extract.aspx?e=x">Other</a>'
        self.assertEqual(discover(page,'27-009',html),{root+'Extract.aspx?e=abc~123':'Bid Invitation'})
        with self.assertRaises(ValueError):
            discover(page,'27-008',html+' 27-008')

    def test_jaggaer_event_isolation(self):
        from retrieve import discover
        page='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=Example'
        root='https://solutions-selectsite-documents.s3.amazonaws.com/Sourcingevent/'
        def row(event,n):
            return f'<tr><span>Open</span><div id="SourcingPublicSite_LABEL_NUMBER_{n}">Number</div><div class="phx data-row-content">{event}</div><a href="{root}{n}-event.pdf">View as PDF</a></tr>'
        first=row('A1',1)
        self.assertEqual(list(discover(page,'A1',first+row('A12',2))),[root+'1-event.pdf'])
        for bad in [first+first,first.replace('Open','Closed'),first.replace(root,'https://example.org/'),row('A12',2)]:
            with self.assertRaises(ValueError):
                discover(page,'A1',bad)

    def test_pdf_secondary_read_on_native_warning(self):
        from unittest.mock import patch
        import fitz, subprocess
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            src=root/'example.pdf'
            with fitz.open() as pdf:
                pdf.new_page().insert_text((45,50),'eligibility and delivery '*4)
                pdf.save(src)
            second=subprocess.CompletedProcess([],0,stdout=b'Alternate reading\f',stderr=b'')
            with patch.object(fitz.TOOLS,'mupdf_warnings',return_value='missing object'),patch('packet.subprocess.run',return_value=second):
                data=json.loads(extract(src,root).read_text())
                self.assertEqual(data['checkStructure'],[1])
                self.assertTrue(data['visualReviewRequired'])
                self.assertIn('eligibility',data['pages'][0]['text'])
                self.assertEqual(data['pages'][0]['alternateText'],'Alternate reading')

    def test_jag_redirect(self):
        from retrieve import is_event_download, event_child
        public='https://bids01.jaggaer.com/apps/Router/PublicEventDownload?file=7&auth=example'
        self.assertTrue(is_event_download(public))
        for other in (public.replace('bids01.', 'other.'), public.replace('PublicEvent',''), public+'&url=x'):
            self.assertFalse(is_event_download(other))
        file='https://solutions-selectsite-documents.s3.amazonaws.com/Sourcingevent/27-123Price%20Sheet.xlsx?x=example'
        self.assertTrue(event_child(file,'27'))
        self.assertFalse(event_child(file,'2'))
        for other in (file.replace('https:', 'http:'),file.replace('.com/', '.com.example/'),
                      file.replace('xlsx','zip'), file.replace('Price','..%2FPrice')):
            self.assertFalse(event_child(other,'27'))

    def test_glyph_reading(self):
        from unittest.mock import Mock
        from packet import glyph_reading
        page=Mock()
        chars=[dict(c=c,bbox=(0,0,w,1)) for c,w in zip('11122',[8,8,0,8,0])]
        page.get_text.return_value=dict(blocks=[dict(lines=[dict(dir=(1.,0.),spans=[dict(chars=chars)])])])
        self.assertEqual(glyph_reading(page),('112',2))

if __name__=='__main__':
    unittest.main()
