"""Portable Store packaging tests. Windows also builds and validates with MakeAppx."""
from pathlib import Path
import struct
import tempfile
import unittest
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from manifest import LOGOS, METADATA, NS, PAYLOAD, TEST_ID, manifest, verify


class StoreTests(unittest.TestCase):
    fields = ('1234.ExampleApp', 'CN=Example', 'Example & Co.', '파일플라이', '2.2.1.0')

    def test_manifest(self):
        root = ET.fromstring(manifest(*self.fields))
        identity = root.find('Identity', NS)
        self.assertEqual(identity.attrib, dict(Name=self.fields[0], Publisher=self.fields[1],
                                               Version=self.fields[4], ProcessorArchitecture='neutral'))
        self.assertEqual(root.findtext('Properties/PublisherDisplayName', namespaces=NS), self.fields[2])
        self.assertEqual(root.findtext('Properties/DisplayName', namespaces=NS), self.fields[3])
        self.assertEqual(root.find('Dependencies/TargetDeviceFamily', NS).get('Name'), 'Windows.Desktop')
        app, = root.find('Applications', NS)
        self.assertEqual(app.get('Executable'), 'Fileply.exe')
        self.assertEqual(app.get('{' + NS['uap10'] + '}RuntimeBehavior'), 'packagedClassicApp')
        self.assertEqual(app.get('{' + NS['uap10'] + '}TrustLevel'), 'mediumIL')
        visuals = app.find('uap:VisualElements', NS)
        self.assertEqual(visuals.get('DisplayName'), self.fields[3])
        icons = [root.findtext('Properties/Logo', namespaces=NS), visuals.get('Square150x150Logo'),
                 visuals.get('Square44x44Logo')]
        self.assertEqual({name.replace('\\', '/') for name in icons}, set(LOGOS))
        cap, = root.find('Capabilities', NS)
        self.assertEqual((cap.tag, cap.get('Name')), ('{' + NS['rescap'] + '}Capability', 'runFullTrust'))
        self.assertIsNone(root.find('.//Extensions', NS))

    def test_require_real_fields(self):
        values = list(self.fields)
        for index, value in enumerate(self.fields):
            modified = values.copy()
            modified[index] = ''
            with self.assertRaises(ValueError):
                manifest(*modified)
        for index, invalid in [(0, 'xx'), (0, 'a/b'), (0, 'a' * 51), (1, 'CN='), (1, 'Example'),
                               (2, 'a\nb'), (2, '   '), (3, 'x' * 257), (4, '2.2.1.1'), (4, '0.1.0.0'),
                               (4, '1.65536.0.0'), (4, '1.2.3')]:
            modified = values.copy()
            modified[index] = invalid
            with self.assertRaises(ValueError):
                manifest(*modified)

    def test_separate_test_identity(self):
        fixture = manifest('', '', '', '', '2.2.1.0', test=True)
        self.assertEqual(ET.fromstring(fixture).find('Identity', NS).get('Name'), TEST_ID[0])
        with self.assertRaises(ValueError):
            manifest(*self.fields, test=True)
        with self.assertRaises(ValueError):
            manifest(*TEST_ID, '2.2.1.0')

    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            stage, out, package = root / 'stage', root / 'out', root / 'test.msix'
            for directory in (stage, out):
                (directory / 'Assets').mkdir(parents=True)
                (directory / 'AppxManifest.xml').write_bytes(manifest(*self.fields))
                (directory / 'Fileply.exe').write_bytes(b'MZ fixture')
                for name, size in LOGOS.items():
                    (directory / name).write_bytes(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' + struct.pack('>II', size, size))
            with ZipFile(package, 'w') as archive:
                for name in METADATA:
                    archive.writestr(name, 'metadata')
                for name in PAYLOAD:
                    archive.write(stage / name, name)
            verify(package, stage, out)
            (out / 'Fileply.exe').write_bytes(b'MZ changed')
            with self.assertRaises(ValueError):
                verify(package, stage, out)
            (out / 'Fileply.exe').write_bytes(b'MZ fixture')
            with ZipFile(package, 'a') as archive:
                archive.writestr('unknown.txt', 'unexpected')
            with self.assertRaises(ValueError):
                verify(package, stage, out)


if __name__ == '__main__':
    unittest.main()
