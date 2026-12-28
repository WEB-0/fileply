#!/bin/bash
set -euo pipefail
export COPYFILE_DISABLE=1
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
out=${1:-"$root/desktop/build/finder"}
mkdir -p "$out"
if [[ -e "$out/Fileply.app" ]]; then
  echo 'Choose an empty output folder for Fileply.app.' >&2
  exit 1
fi
work=$(mktemp -d "$out/.fileply-build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
app="$work/Fileply.app"
res="$app/Contents/Resources"
mkdir -p "$app/Contents/MacOS" "$res/site" "$work/Fileply.iconset"
plutil -lint Info.plist Entitlements.plist
cp Info.plist "$app/Contents/"
cp "$root/desktop/updates/public.der" "$res/public.der"
cp "$root/desktop/updates/native.der" "$res/native.der"
cp "$root"/{LICENSE,THIRD_PARTY_NOTICES.md} "$res/"
for path in js assets css stamp about vendor manifest.webmanifest favicon.svg; do
  rsync -r --exclude='.*' "$root/$path" "$res/site/"
done
# Remove the optional web font download from the launch screen.
sed -e '/<link .*cdn.jsdelivr.net/d' "$root/index.html" > "$res/site/index.html"
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    px=$((size * scale))
    [[ "$px" -le 512 ]] || continue
    suffix=''; if [[ "$scale" = 2 ]]; then suffix='@2x'; fi
    sips -z "$px" "$px" "$root/assets/icon-512.png" --out "$work/Fileply.iconset/icon_${size}x${size}${suffix}.png" >/dev/null
  done
done
iconutil -c icns "$work/Fileply.iconset" -o "$res/Fileply.icns"
for arch in arm64 x86_64; do
  swiftc -module-cache-path "$work/module-cache" -O -parse-as-library -target "$arch-apple-macosx15.0" *.swift -o "$work/$arch"
done
lipo -create "$work/arm64" "$work/x86_64" -output "$app/Contents/MacOS/Fileply"
archs=$(lipo -archs "$app/Contents/MacOS/Fileply")
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]
codesign --force --sign - --options runtime --entitlements Entitlements.plist "$app"
codesign --verify --deep --strict "$app"
mv "$app" "$out/"
echo "$out/Fileply.app"
