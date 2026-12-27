#!/bin/sh
# Run in an empty directory with Emscripten 7.0.5 activated.
set -eu
cp "$(dirname "$0")/skip-optional" .
chmod +x skip-optional
curl -fLsS https://ftp.gnu.org/gnu/libredwg/libredwg-0.15.tar.gz -o source.tgz
echo '5e6ffef2d680079e25029a88058ca8a1ccae735924ce0bc576331107da740fe6  source.tgz' | shasum -a 256 -c -
tar xzf source.tgz
cd libredwg-0.15
PKG_CONFIG="$PWD/../skip-optional" CFLAGS="-O2 -Wno-error -Wno-incompatible-function-pointer-types" emconfigure ./configure --host=wasm32-unknown-emscripten --disable-bindings --disable-python --disable-docs --disable-shared --disable-json --enable-static
emmake make -C src -j4
emcc -O2 -Iinclude -Isrc programs/dxf2dwg.c src/.libs/libredwg.a -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 -sEXPORTED_RUNTIME_METHODS=FS,callMain -sMODULARIZE -sEXPORT_NAME=DxfConverter -sENVIRONMENT=worker -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -o ../dxf2dwg.js
