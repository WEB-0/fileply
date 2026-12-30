#!/bin/bash
# Rebuild the bundled rhwp editor from its tagged source and published engine.
# Needs git, Node.js 24, npm and about 1 GB of temporary space.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
version=0.9.3
commit=d29161a12171a8dab4982089752b25414fd2bd4f
engine=f4540b6d5de9fbcf47174ff0ff80dd104e671848c1f71ed32dd2a10c3d22f003
work=${1:-$(mktemp -d)}
mkdir -p "$work" && cd "$work"

git clone --quiet --depth 1 --branch "v$version" --filter=blob:none --sparse https://github.com/edwardkim/rhwp src
git -C src sparse-checkout set --no-cone /LICENSE '/THIRD_PARTY*.md' /rhwp-studio/ /rhwp-shared/ /npm/ /assets/ /vendor/npm/ /src/renderer/square_gradient.sksl
test "$(git -C src rev-parse HEAD)" = "$commit"

mkdir -p core sdk
npm pack --silent "@rhwp/core@$version" "@rhwp/editor@$version" >/dev/null
tar xzf "rhwp-core-$version.tgz" -C core --strip-components=1
tar xzf "rhwp-editor-$version.tgz" -C sdk --strip-components=1
echo "$engine  core/rhwp_bg.wasm" | sha256sum -c --quiet
cp -r core src/pkg

# The 30 MB engine is byte-identical to the npm package, so load that copy and
# verify it instead of storing another one here. See js/core/libs.js.
python3 - "$version" "$engine" <<'PY'
import base64, pathlib, sys
file = pathlib.Path('src/pkg/rhwp.js')
text, old = file.read_text(), "new URL('rhwp_bg.wasm', import.meta.url)"
digest = base64.b64encode(bytes.fromhex(sys.argv[2])).decode()
assert text.count(old) == 1
file.write_text(text.replace(old, f"new Request('https://cdn.jsdelivr.net/npm/@rhwp/core@{sys.argv[1]}/rhwp_bg.wasm', {{ integrity: 'sha256-{digest}' }})"))
PY
git -C src apply "$here/fileply.patch"
npm ci --silent --no-audit --no-fund --prefix src/rhwp-studio

# A separate public folder also turns off rhwp's service worker and CDN fonts.
mkdir public
cp -rL src/rhwp-studio/public/{fonts,icons,images,favicon.ico,locale-init.js,theme-init.js} public/
# Two decorative fonts need 4 MB of license PDFs. Text using them falls back.
rm public/fonts/Cafe24* public/fonts/licenses/Cafe24*
mkdir public/licenses
cp src/LICENSE public/licenses/rhwp-LICENSE.txt
cp src/THIRD_PARTY_LICENSES.md public/licenses/
(cd src/rhwp-studio && RHWP_DESKTOP_PUBLIC_DIR="$work/public" RHWP_WITHOUT_AI=1 RHWP_WITHOUT_HWPCTRL=1 \
  node node_modules/vite/bin/vite.js build --base ./ --outDir "$work/dist" --emptyOutDir)

# Fileply always uses the Canvas2D renderer.
rm -f dist/assets/canvaskit-*.wasm dist/assets/canvaskit-renderer-*.js
if find dist -name '*.wasm' | grep -q .; then echo 'Unexpected engine copy' >&2; exit 1; fi

find "$here" -mindepth 1 -maxdepth 1 ! -name BUILD.sh ! -name README.md ! -name fileply.patch ! -name blank.hwpx -exec rm -rf {} +
cp -r dist/. "$here/"
mkdir "$here/sdk"
cp sdk/{index,transport,document-agent-contract,password-save-contract}.js "$here/sdk/"
cp sdk/LICENSE "$here/sdk/LICENSE"
du -sh "$here"
