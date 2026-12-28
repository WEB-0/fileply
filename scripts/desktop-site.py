"""Build the standalone Windows web assets. No browser data or user files."""
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent.parent
DIRECTORIES = ('about', 'assets', 'css', 'js', 'stamp', 'vendor')
FILES = ('index.html', 'favicon.svg', 'manifest.webmanifest', 'sw.js',
         'LICENSE', 'THIRD_PARTY_NOTICES.md', 'CONVERTERS.md')

def build(destination):
    paths = [ROOT / name for name in FILES]
    for name in DIRECTORIES:
        for path in (ROOT / name).rglob('*'):
            if path.is_symlink():
                raise ValueError(f'Unexpected link {path}')
            if path.is_file() and not any(p.startswith('.') for p in path.relative_to(ROOT).parts):
                paths.append(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(destination, 'w') as archive:
        for path in sorted(paths):
            name = path.relative_to(ROOT).as_posix()
            if path.is_symlink() or not path.resolve().is_relative_to(ROOT):
                raise ValueError(f'Invalid input {name}')
            data = path.read_bytes()
            if name == 'index.html':
                # Like macOS, launch with system fonts even without a connection.
                data = b''.join(line for line in data.splitlines(keepends=True)
                                if not (b'<link ' in line and b'cdn.jsdelivr.net' in line))
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    print(f'{destination} ({len(paths)} resources)')

if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('python3 scripts/desktop-site.py OUTPUT.zip')
    build(Path(sys.argv[1]))
