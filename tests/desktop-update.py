"""Test what a GitHub web edit can put into the signed workspace."""
from pathlib import Path
import runpy
import tempfile
import unittest

protocol = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts' / 'desktop-update.py'))
pack = protocol['pack']
required = protocol['REQUIRED']


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        for name in required:
            self.write(name, name.encode())

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(content)

    def test_edit(self):
        before = pack(self.root, required)
        self.write('js/app.js', b'function newTool() {}')
        edited = pack(self.root, required)
        self.assertNotEqual(before, edited)
        self.assertIn(b'function newTool() {}', edited)
        self.assertEqual(edited, pack(self.root, sorted(required, reverse=True)))

    def test_excluded(self):
        self.assertEqual(pack(self.root, required), pack(self.root, required | {
            '.git/config', '.github/workflows/fileply-pages.yml', 'downloads/Fileply.exe',
            'desktop-updates/v1/site.bin', 'desktop/finder/App.swift', 'vendor/dxf2dwg/BUILD.sh',
        }))

    def test_incomplete_or_unsafe(self):
        for name in ['js/../index.html', 'assets/helper.exe', 'js/script.ps1', 'css/CON.css',
                     'js/App.js', 'assets/.env', 'js/invalid name.js', 'assets/linked.png']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                if name == 'assets/linked.png':
                    (self.root / 'assets').mkdir()
                    (self.root / name).symlink_to(self.root / 'index.html')
                pack(self.root, required | {name})
        with self.assertRaises(ValueError):
            pack(self.root, required - {'js/launch-files.js'})

    def test_header(self):
        payload = pack(self.root, required)
        for invalid in (0, protocol['FLOOR'] - 1, 2**63):
            with self.assertRaises(ValueError):
                protocol['header'](payload, invalid)
        self.assertTrue(protocol['header'](payload, 52219153160).startswith(
            b'Fileply-Web-v1\n52219153160\n'))


if __name__ == '__main__':
    unittest.main()
