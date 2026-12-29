#!/bin/bash
# Build an isolated preview outside the installed desktop app. Never launch a scan.
set -euo pipefail
export COPYFILE_DISABLE=1
output=${1:-$(mktemp -d "/private/tmp/fileply-cleaner-preview.XXXXXXXX")}
mkdir -p "$output"
output=$(cd "$output" && pwd)
name="Fileply 저장 공간 정리 (로컬 테스트).app"
if [[ -e "$output/$name" ]]; then echo 'Choose a folder without an existing preview.' >&2; exit 1; fi
cd "$(dirname "$0")"
work=$(mktemp -d "/private/tmp/fileply-cleaner-build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
app="$work/$name"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$work/Fileply.iconset"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Fileply 저장 공간 정리 (로컬 테스트)</string>
<key>CFBundleIdentifier</key><string>kr.fileply.cleaner.localpreview</string>
<key>CFBundleExecutable</key><string>CleanupPreview</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>Fileply</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>15.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" ../../assets/icon-512.png --out "$work/Fileply.iconset/icon_${size}x${size}.png" >/dev/null
done
iconutil -c icns "$work/Fileply.iconset" -o "$app/Contents/Resources/Fileply.icns"
swiftc -module-cache-path "$work/modules" -O -parse-as-library -target "$(uname -m)-apple-macosx15.0" \
  StorageCleanup.swift DiskOverview.swift CleanupWindow.swift tests/CleanupPreview.swift \
  -o "$app/Contents/MacOS/CleanupPreview"
codesign --force --sign - --options runtime "$app"
codesign --verify --deep --strict "$app"
"$app/Contents/MacOS/CleanupPreview" --layout-check
mv -n "$app" "$output/"
echo "$output/$name"
