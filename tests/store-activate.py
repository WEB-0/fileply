"""Exercise the release CLI only in disposable copies, without network access."""
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = 'scripts/store-activate.py'
DOCS = ('README.md', 'README.en.md', 'desktop/windows/README.md')
FILES = ('js/install.js', 'index.html', *DOCS)
ID = '9P96N0CDM12D'


class StoreActivation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in (SCRIPT, *FILES):
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)

    def snapshot(self):
        return {f: (self.root / f).read_bytes() for f in FILES}

    def run_cli(self, *arguments, success=False):
        before = self.snapshot()
        result = subprocess.run([sys.executable, '-B', SCRIPT, *arguments], cwd=self.root,
                                capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)
        if not success:
            self.assertEqual(before, self.snapshot())

    def test_release_once(self):
        before = self.snapshot()
        if f"const storeProductId = '{ID}';".encode() in before['js/install.js']:
            self.run_cli()  # Already published checkouts must refuse a second bump.
            return
        self.run_cli(success=True)
        after = self.snapshot()
        self.assertEqual(after['js/install.js'], before['js/install.js'].replace(
            b"const storeProductId = '';", f"const storeProductId = '{ID}';".encode()))
        self.assertEqual(after['index.html'], re.sub(
            rb'install\.js\?v=([0-9]+)', lambda m: b'install.js?v=%d' % (int(m[1]) + 1), before['index.html']))
        for name in DOCS:
            self.assertEqual(after[name].count(f'https://apps.microsoft.com/detail/{ID}'.encode()), 1)
            self.assertNotRegex(after[name].decode(), r'Store 배포 준비|Store 배포를 준비|Store release is in preparation')
        self.run_cli()

    def test_reject_unexpected_arguments_or_content_without_writes(self):
        self.run_cli('--help')
        for name in FILES:
            with self.subTest(name=name):
                target = self.root / name
                original = target.read_bytes()
                for changed in (b'unexpected content', original * 2):
                    target.write_bytes(changed)
                    self.run_cli()
                target.write_bytes(original)

    def test_do_not_replace_a_different_id_or_edit_a_comment(self):
        target = self.root / 'js/install.js'
        target.write_text("const storeProductId = '9TEST0000001';\n// const storeProductId = '';\n")
        self.run_cli()


if __name__ == '__main__':
    unittest.main()
