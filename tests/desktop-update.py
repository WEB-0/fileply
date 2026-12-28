"""Test what a GitHub web edit can put into the signed workspace."""
from pathlib import Path
import base64
import runpy
import subprocess
import tempfile
import unittest

protocol = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts' / 'desktop-update.py'))
pack = protocol['pack']
required = protocol['REQUIRED']
native = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts' / 'app-release.py'))


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        for name in required:
            self.write(name, name.encode())
        self.write('assets/desktop-settings.json', b'{"shortcut":"slash"}')

    def test_shortcut_presets(self):
        before = pack(self.root, required)
        self.write('assets/desktop-settings.json', b'{"shortcut":"shift-slash"}')
        self.assertNotEqual(before, pack(self.root, required))
        for invalid in (b'{"shortcut":"enter"}', b'{"shortcut":"slash","command":"other"}', b'{}'):
            self.write('assets/desktop-settings.json', invalid)
            with self.assertRaises(ValueError):
                pack(self.root, required)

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
            with self.subTest(name=name):
                if name == 'assets/linked.png':
                    try:
                        (self.root / name).symlink_to(self.root / 'index.html')
                    except OSError as error:
                        if getattr(error, 'winerror', None) != 1314:
                            raise
                        # Standard Windows users can create a directory junction
                        # without the privilege required for a file symlink.
                        from _winapi import CreateJunction
                        self.write('fixture/linked.png', b'test')
                        CreateJunction(str(self.root / 'fixture'), str(self.root / 'assets/linked'))
                        name = 'assets/linked/linked.png'
                        self.assertTrue((self.root / name).is_file())
                with self.assertRaises(ValueError):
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


class AppTests(unittest.TestCase):
    def test_release_limits(self):
        for build in (-1, 0, 219, 2**31):
            with self.assertRaises(ValueError):
                native['header']('mac', build, b'Fileply')
        with self.assertRaises(ValueError):
            native['header']('mac', 220, b'')

    def test_platform_and_signature_binding(self):
        # Create a disposable key. CI never needs access to the release key.
        with tempfile.TemporaryDirectory() as temp:
            private = Path(temp) / 'fixture.key'
            public = Path(temp) / 'fixture.pem'
            subprocess.run(['openssl', 'genrsa', '-out', str(private), '3072'],
                           stderr=subprocess.DEVNULL, check=True)
            subprocess.run(['openssl', 'rsa', '-in', str(private), '-pubout', '-out', str(public)],
                           stderr=subprocess.DEVNULL, check=True)
            data = b'fixture'
            signed = native['header']('windows', 221, data)
            signature = subprocess.check_output(['openssl','dgst','-sha256','-sign',str(private)],
                                                input=signed)
            receipt = signed + base64.b64encode(signature) + b'\n'
            verify = native['verify']
            self.assertEqual(verify(receipt, 'windows', data, public), 221)
            for blob, platform, payload, key in [
                (receipt, 'mac', data, public), (receipt, 'windows', b'changed', public),
                (receipt[:-1], 'windows', data, public), (receipt + b'\n', 'windows', data, public),
                (receipt.replace(b'\n221\n', b'\n222\n'), 'windows', data, public),
                (receipt, 'windows', data, native['PUBLIC_KEY']),
            ]:
                with self.assertRaises((ValueError, subprocess.CalledProcessError)):
                    verify(blob, platform, payload, key)


if __name__ == '__main__':
    unittest.main()
