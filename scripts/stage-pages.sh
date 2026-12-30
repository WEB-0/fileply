#!/bin/bash
# Reconstruct the exact workspace from the deployed commit and verify the
# signature independently. Only static site content goes to GitHub Pages.
set -euo pipefail
cd "$(dirname "$0")/.."
signed=$1
dest=$2
revision=$3
test "$(cat CNAME)" = fileply.kr
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  test "$GITHUB_REPOSITORY" = WEB-0/fileply
  test "$GITHUB_REF" = refs/heads/main
  test "$GITHUB_SHA" = "$(git rev-parse HEAD)"
  test "$GITHUB_RUN_ID" = "$revision"
  test -z "$(git ls-files desktop-updates)"
  git diff --exit-code --quiet HEAD --
fi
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
  about app-updates/v1/mac.txt app-updates/v1/windows.txt assets css desktop/windows/webview2 \
  downloads/Fileply.exe downloads/Fileply.exe.sha256 downloads/Fileply.dmg downloads/Fileply.dmg.sha256 \
  favicon.svg hwp-editor index.html js manifest.webmanifest \
  robots.txt sitemap.xml stamp sw.js vendor | tar -xf - -C "$dest"
test -z "$(find "$dest" -type l -print -quit)"
(cd "$dest/downloads" && shasum -a 256 -c Fileply.exe.sha256 Fileply.dmg.sha256)
python3 scripts/app-release.py --root "$dest"
mkdir -p "$dest/desktop-updates/v1"
cp "$signed/manifest.txt" "$signed/site.bin" "$dest/desktop-updates/v1/"
