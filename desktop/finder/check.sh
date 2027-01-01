#!/bin/bash
set -euo pipefail
if [[ -n ${1:-} ]]; then app=$(cd "$1" && pwd); fi
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
tmp=$(mktemp -d "/private/tmp/fileply-mac-check.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
swiftc -module-cache-path "$tmp/module-cache" -parse-as-library \
  StorageCleanup.swift DiskOverview.swift tests/StorageCleanupChecks.swift -o "$tmp/check-storage"
"$tmp/check-storage" "$tmp/fixture-home"
if [[ -z ${app:-} ]]; then
  ./build.sh "$tmp"
  app="$tmp/Fileply.app"
fi
bin="$app/Contents/MacOS/Fileply"
codesign --verify --deep --strict "$app"
archs=$(lipo -archs "$bin")
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = kr.fileply.desktop
cmp "$root/desktop/updates/public.der" "$app/Contents/Resources/public.der"
cmp "$root/desktop/updates/native.der" "$app/Contents/Resources/native.der"
test -f "$app/Contents/Resources/site/index.html"
test -z "$(find "$app/Contents/Resources/site" \( -name '.*' -o -type l \) -print)"
"$bin" --self-test
mkdir "$tmp/one" "$tmp/two"
cp "$root/assets/icon-192.png" "$tmp/one/그림 (1) & 2.png"
cp "$root/assets/icon-512.png" "$tmp/two/그림 (1) & 2.png"
cp "$root/assets/icon-192.png" "$tmp/유니코드 '한글' #.png"
"$bin" --verify "$tmp/유니코드 '한글' #.png"
"$bin" --verify "$tmp/two/그림 (1) & 2.png" "$tmp/one/그림 (1) & 2.png"
update=${FILEPLY_TEST_UPDATE:-"$root/desktop-updates/v1"}
if [[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/main ]]; then
  test -s "$update/site.bin"
  test "$(sed -n '2p' "$update/manifest.txt")" = "$GITHUB_RUN_ID"
fi
if [[ -n ${FILEPLY_TEST_UPDATE:-} || -f "$update/manifest.txt" || -n ${FILEPLY_TEST_PREVIOUS:-} ]]; then
  "$bin" --verify-update "$update" "$tmp/two/그림 (1) & 2.png" "$tmp/one/그림 (1) & 2.png"
  if [[ -n ${FILEPLY_TEST_PREVIOUS:-} ]]; then
    "$bin" --verify-update-rollback "$update" "$FILEPLY_TEST_PREVIOUS"
  fi
fi
if "$bin" --verify "$tmp/one" "$tmp/유니코드 '한글' #.png"; then
  echo "Expected directory rejection" >&2
  exit 1
else
  test "$?" = 2
fi
if [[ ${GITHUB_ACTIONS:-} == true || -n ${FILEPLY_TEST_APP_MANIFEST:-} ]]; then
  receipt=${FILEPLY_TEST_APP_MANIFEST:-"$root/app-updates/v1/mac.txt"}
  image=${FILEPLY_TEST_DMG:-"$root/downloads/Fileply.dmg"}
  if [[ -f "$receipt" || -n ${FILEPLY_TEST_APP_MANIFEST:-} || ${GITHUB_REF:-} == refs/heads/main ]]; then
    "$bin" --verify-app-update "$receipt" "$image"
  fi
fi
# A branch has no signed workspace, so the published app shows the pages of an earlier release.
# Open the files once more in an app that is built with the pages of this checkout.
if [[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} != refs/heads/main && -n ${1:-} ]]; then
  ./build.sh "$tmp/branch"
  branch="$tmp/branch/Fileply.app/Contents/MacOS/Fileply"
  "$branch" --self-test
  "$branch" --verify "$tmp/유니코드 '한글' #.png"
  "$branch" --verify "$tmp/two/그림 (1) & 2.png" "$tmp/one/그림 (1) & 2.png"
  echo "The app with the pages of this branch passed."
fi
echo "Fileply for Mac checks passed."
