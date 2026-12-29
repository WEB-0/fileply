"""Create a read-only Fileply test disc, excluding the OS and host environment."""
import hashlib
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED


def pack(kit, image):
    files = ('Fileply.exe', 'node/node.exe', 'python/python.exe',
             'source/tests/windows-preview.cjs', 'source/node_modules/playwright-core/cli.js')
    if not all((kit / name).is_file() for name in files):
        raise ValueError('Missing preview or test dependencies')
    with TemporaryDirectory() as directory:
        root = Path(directory)
        package = root / 'Fileply.zip'
        with ZipFile(package, 'w', ZIP_DEFLATED, compresslevel=2) as archive:
            for path in sorted(kit.rglob('*')):
                if path.is_symlink():
                    raise ValueError('Unexpected link in Fileply test files')
                if path.is_file():
                    archive.write(path, path.relative_to(kit).as_posix())
            archive.write(Path(__file__).with_name('guest.ps1'), 'guest.ps1')
        with ZipFile(package) as archive:
            if archive.testzip() is not None:
                raise ValueError('Corrupt VM test package')
            print(f'Checked {len(archive.namelist())} files on the test volume')
        with package.open('rb') as stream:
            digest = hashlib.file_digest(stream, 'sha256').hexdigest()
        (root / 'Fileply.sha256').write_text(digest, encoding='ascii')
        subprocess.run(['xorriso', '-as', 'mkisofs', '-quiet', '-J', '-R',
                        '-V', 'FILEPLY', '-o', image, root], check=True)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 media.py STAGED_KIT OUTPUT_ISO')
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
