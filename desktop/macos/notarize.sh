#!/bin/bash
# Opt-in distribution. The ordinary development build never contacts a notary.
set -euo pipefail
cd "$(dirname "$0")"
: "${FILEPLY_IDENTITY:?Set the full Developer ID Application certificate name}"
: "${FILEPLY_NOTARY_PROFILE:?Set the name of a notarytool keychain profile}"
case "$FILEPLY_IDENTITY" in 'Developer ID Application: '*) ;; *) echo 'Expected Developer ID Application' >&2; exit 2 ;; esac
security find-identity -v -p codesigning | grep -F -- "\"$FILEPLY_IDENTITY\"" >/dev/null || {
  echo 'No matching Developer ID Application identity' >&2; exit 2
}
out="$(cd .. && pwd)/build"
mkdir -p "$out"
work=$(mktemp -d "$out/.release.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
bash build.sh "$work"
ditto -x -k "$work/Fileply-macOS-universal.zip" "$work"
app="$work/Fileply.app"
codesign --force --sign "$FILEPLY_IDENTITY" --options runtime --timestamp "$app"
codesign --verify --deep --strict "$app"
ditto -c -k --keepParent "$app" "$work/signed.zip"
xcrun notarytool submit "$work/signed.zip" --keychain-profile "$FILEPLY_NOTARY_PROFILE" --wait --output-format plist > "$work/status.plist"
if [[ "$(plutil -extract status raw "$work/status.plist")" != Accepted ]]; then
  plutil -p "$work/status.plist" >&2
  exit 1
fi
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl --assess --type execute --verbose "$app"
ditto -c -k --keepParent "$app" "$work/notarized.zip"
mv "$work/notarized.zip" "$out/Fileply-macOS-notarized.zip"
