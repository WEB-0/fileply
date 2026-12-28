#!/bin/bash
set -euo pipefail
if [[ -n ${1:-} ]]; then app=$(cd "$1" && pwd); fi
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
tmp=$(mktemp -d "/private/tmp/fileply-mac-check.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
if [[ -z ${app:-} ]]; then
  ./build.sh "$tmp"
  app="$tmp/Fileply.app"
fi
bin="$app/Contents/MacOS/Fileply"
codesign --verify --deep --strict "$app"
archs=$(lipo -archs "$bin")
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = kr.fileply.desktop
test -f "$app/Contents/Resources/site/index.html"
test -z "$(find "$app/Contents/Resources/site" \( -name '.*' -o -type l \) -print)"
"$bin" --self-test
mkdir "$tmp/one" "$tmp/two"
cp "$root/assets/icon-192.png" "$tmp/one/그림 (1) & 2.png"
cp "$root/assets/icon-512.png" "$tmp/two/그림 (1) & 2.png"
cp "$root/assets/icon-192.png" "$tmp/유니코드 '한글' #.png"
"$bin" --verify "$tmp/유니코드 '한글' #.png"
"$bin" --verify "$tmp/two/그림 (1) & 2.png" "$tmp/one/그림 (1) & 2.png"
if "$bin" --verify "$tmp/one" "$tmp/유니코드 '한글' #.png"; then
  echo "Expected directory rejection" >&2
  exit 1
else
  test "$?" = 2
fi
echo "Fileply for Mac checks passed."
