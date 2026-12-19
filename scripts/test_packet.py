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

if __name__=='__main__':
    unittest.main()
