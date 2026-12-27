#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
out=${1:-"$root/desktop/build"}
mkdir -p "$out"
work=$(mktemp -d "$out/.build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
app="$work/Fileply.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$work/Fileply.iconset"
cp Info.plist "$app/Contents/"
cp "$root/LICENSE" "$app/Contents/Resources/LICENSE"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$root/assets/icon-512.png" --out "$work/Fileply.iconset/icon_${size}x${size}.png" >/dev/null
  if [ "$size" -lt 512 ];then
    sips -z "$((size*2))" "$((size*2))" "$root/assets/icon-512.png" --out "$work/Fileply.iconset/icon_${size}x${size}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$work/Fileply.iconset" -o "$app/Contents/Resources/Fileply.icns"
swiftc -O -parse-as-library -target arm64-apple-macosx15.0 Native.swift Desktop.swift -o "$app/Contents/MacOS/Fileply"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
ditto -c -k --keepParent "$app" "$work/Fileply-macOS-arm64.zip"
mv "$work/Fileply-macOS-arm64.zip" "$out/Fileply-macOS-arm64.zip"
echo "$out/Fileply-macOS-arm64.zip"
