"""Verify the Store installation page and signed desktop workspace on fileply.kr."""
import base64
from http.client import HTTPException
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import time
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(path, limit):
    # No credentials, cookies, proxy settings or cross-origin redirects.
    opener = build_opener(ProxyHandler({}), NoRedirect)
    deadline = time.monotonic() + 45
    data = bytearray()
    try:
        with opener.open('https://fileply.kr/' + path, timeout=12) as response:
            if response.status != 200:
                raise ValueError(f'Unexpected status for {path}')
            while chunk := response.read1(min(65536, limit + 1 - len(data))):
                data.extend(chunk)
                if len(data) > limit or time.monotonic() > deadline:
                    raise ValueError(f'Response exceeded limits for {path}')
    except (HTTPException, OSError) as error:
        raise ValueError(f'Cannot fetch {path} ({type(error).__name__})') from error
    return bytes(data)


def verify_workspace(tmp):
    manifest = fetch('desktop-updates/v1/manifest.txt', 1024)
    lines = manifest.splitlines()
    if len(lines) != 5 or not re.fullmatch(rb'[1-9][0-9]{0,18}', lines[1]):
        raise ValueError('Invalid desktop manifest')
    revision = lines[1].decode('ascii')
    if revision != os.environ.get('FILEPLY_EXPECTED_RUN_ID', revision):
        raise ValueError('Live desktop manifest belongs to a different Pages run')

    # Rebuild from tracked files with the same packer used in the Pages job.
    packer = runpy.run_path('scripts/desktop-update.py')
    packer['publish'](tmp, None, int(revision))
    payload = (tmp / 'site.bin').read_bytes()
    header = packer['header'](payload, int(revision))
    signature = base64.b64decode(lines[4], validate=True)
    if len(signature) != 384 or manifest != header + base64.b64encode(signature) + b'\n':
        raise ValueError('Live desktop manifest does not match this checkout')
    (tmp / 'signature').write_bytes(signature)
    subprocess.run(['openssl', 'dgst', '-sha256', '-verify', 'desktop/updates/public.pem',
                    '-signature', str(tmp / 'signature')], input=header, check=True, timeout=10)
    if fetch(f'desktop-updates/v1/site.bin?v={revision}', len(payload)) != payload:
        raise ValueError('Live desktop workspace does not match this checkout')


def main():
    index = Path('index.html').read_bytes()
    install = Path('js/install.js').read_bytes()
    versions = re.findall(rb'"\./js/install\.js": "\./js/install\.js\?v=([1-9][0-9]*)"', index)
    if len(versions) != 1 or b"const storeProductId = '9P96N0CDM12D';" not in install.splitlines():
        raise ValueError('Expected a checkout with the Fileply Store link enabled')
    if fetch('?lang=ko&install=windows', len(index)) != index:
        raise ValueError('Live installation page does not match this checkout')
    if fetch('js/install.js?v=' + versions[0].decode('ascii'), len(install)) != install:
        raise ValueError('Live install.js does not match this checkout')
    with tempfile.TemporaryDirectory() as tmp:
        verify_workspace(Path(tmp))
    print('Verified the live Fileply Store link and signed desktop workspace.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f'Live verification failed: {error}')
