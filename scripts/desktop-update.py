"""Package the same static web workspace for the Mac and Windows apps.

Only tracked public runtime assets can enter the signed payload. Key material
must stay outside this repository. No installed application binary is updated.
"""
import argparse
import base64
import hashlib
from pathlib import Path
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
MAGIC = b'Fileply-Web-v1\n'
ROOT_FILES = {'index.html', 'sw.js', 'manifest.webmanifest', 'favicon.svg'}
DIRECTORIES = {'assets', 'js', 'css', 'stamp', 'vendor', 'about'}
WEB_ONLY = {'vendor/dxf2dwg/' + name for name in ('BUILD.sh', 'COPYING', 'README.md', 'skip-optional')}
TYPES = {'.js','.css','.png','.webp','.svg','.woff2','.wasm','.html','.txt','.json','.mjs','.woff','.ttf'}
REQUIRED = {'index.html', 'js/app.js', 'js/launch-files.js', 'css/app.css', 'assets/desktop-settings.json'}
DEVICE = re.compile(r'CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]', re.I)
FLOOR = 1798427405

def allowed(name):
    parts = name.split('/')
    if len(name) > 180 or any(
        not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', part) or part.endswith('.')
        or DEVICE.fullmatch(part.split('.')[0]) for part in parts
    ):
        return False
    return name in ROOT_FILES or (len(parts) > 1 and parts[0] in DIRECTORIES and Path(name).suffix in TYPES)

def pack(root, paths):
    payload = bytearray(MAGIC)
    seen, portable = set(), set()
    for name in sorted(paths):
        if name in WEB_ONLY:
            continue
        if not allowed(name):
            if name.partition('/')[0] in DIRECTORIES:
                raise ValueError('Unsupported desktop resource: ' + name)
            continue
        path = root / name
        if path.resolve() != path or not path.is_file() or name.lower() in portable:
            raise ValueError('Ambiguous asset: ' + name)
        raw = path.read_bytes()
        if name == 'assets/desktop-settings.json':
            if raw.strip() not in (b'{"shortcut":"slash"}', b'{"shortcut":"shift-slash"}'):
                raise ValueError('Unsupported desktop shortcut preset')
        if name == 'index.html':
            raw = b''.join(line for line in raw.splitlines(keepends=True)
                           if not (b'<link ' in line and b'cdn.jsdelivr.net' in line))
        if not 0 < len(raw) <= 16777216:
            raise ValueError('Invalid asset length: ' + name)
        seen.add(name)
        portable.add(name.lower())
        payload.extend(f'{name} {len(raw)}\n'.encode('ascii'))
        payload.extend(raw)
        if len(payload) > 33554432 or len(seen) > 2048:
            raise ValueError('Desktop workspace exceeds v1 limits')
    if not REQUIRED <= seen:
        raise ValueError('Incomplete desktop site')
    return payload

def header(payload, sequence):
    if not FLOOR <= sequence < 2**63:
        raise ValueError('Invalid release version')
    digest = hashlib.sha256(payload).hexdigest()
    return MAGIC + f'{sequence}\n{len(payload)}\n{digest}\n'.encode('ascii')

def publish(dest, key, sequence):
    paths = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\0')
    payload = pack(ROOT, paths)
    message = header(payload,sequence)
    dest.mkdir(parents=True,exist_ok=True)
    if key:
        if key.resolve().is_relative_to(ROOT):
            raise ValueError('Keep signing key outside the repository')
        signature = subprocess.check_output(['openssl','dgst','-sha256','-sign',str(key)],input=message)
        import tempfile
        with tempfile.TemporaryDirectory() as scratch:
            file = Path(scratch)/'signature'
            file.write_bytes(signature)
            subprocess.run(['openssl','dgst','-sha256','-verify',str(ROOT/'desktop/updates/public.pem'),
                            '-signature',str(file)],input=message,check=True)
        (dest/'site.bin').write_bytes(payload)
        (dest/'manifest.txt').write_bytes(message + base64.b64encode(signature) + b'\n')
    else:
        (dest/'site.bin').write_bytes(payload)
    print(f'Fileply web workspace {sequence}, {len(payload)} bytes, SHA256 {hashlib.sha256(payload).hexdigest()}')

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('dest',type=Path)
    cli.add_argument('--sign',type=Path,help='path to local release key, never needed in CI builds')
    cli.add_argument('--sequence',type=int,default=int(time.time()))
    args=cli.parse_args()
    publish(args.dest, args.sign, args.sequence)
