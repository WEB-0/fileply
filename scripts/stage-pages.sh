#!/bin/bash
# Reconstruct the exact workspace from the deployed commit and verify the
# signature independently. Only static site content goes to GitHub Pages.
set -euo pipefail
cd "$(dirname "$0")/.."
signed=$1
dest=$2
revision=$3
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
python3 scripts/desktop-update.py "$scratch" --sequence "$revision"
cmp "$signed/site.bin" "$scratch/site.bin"
python3 - "$signed" "$scratch" "$revision" <<'PY'
from pathlib import Path
import base64, hashlib, sys
folder, scratch = map(Path, sys.argv[1:3])
payload = (folder / 'site.bin').read_bytes()
header = f'Fileply-Web-v1\n{int(sys.argv[3])}\n{len(payload)}\n{hashlib.sha256(payload).hexdigest()}\n'.encode('ascii')
manifest = (folder / 'manifest.txt').read_bytes()
signature = base64.b64decode(manifest[len(header):-1], validate=True)
if len(signature) != 384 or manifest != header + base64.b64encode(signature) + b'\n':
    raise ValueError('Unexpected signing receipt')
(scratch / 'header').write_bytes(header)
(scratch / 'signature').write_bytes(signature)
PY
openssl dgst -sha256 -verify desktop/updates/public.pem -signature "$scratch/signature" "$scratch/header"
mkdir "$dest"
git archive HEAD -- 404.html CNAME LICENSE THIRD_PARTY_NOTICES.md CONVERTERS.md \
  about assets css desktop/windows/webview2 downloads favicon.svg index.html js manifest.webmanifest \
  robots.txt sitemap.xml stamp sw.js vendor | tar -xf - -C "$dest"
test -z "$(find "$dest" -type l -print -quit)"
mkdir -p "$dest/desktop-updates/v1"
cp "$signed/manifest.txt" "$signed/site.bin" "$dest/desktop-updates/v1/"
