#!/bin/bash
# Needs Xcode command line tools and Python with dmgbuild 1.6.7.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p "${1:-desktop/build}"
dest=$(cd "${1:-desktop/build}" && pwd)
if [[ -f "$dest/Fileply.dmg" ]]; then echo "Choose a fresh output folder" >&2; exit 1; fi
work=$(mktemp -d "$dest/.fileply-dmg.XXXXXXXX")
desktop/finder/build.sh "$work"
desktop/finder/check.sh "$work/Fileply.app"
swift scripts/dmg-background.swift "$work"
python3 -m dmgbuild -s scripts/macos-dmg.py -D root="$work" Fileply "$dest/Fileply.dmg"
hdiutil verify "$dest/Fileply.dmg"
mkdir "$work/volume"
hdiutil attach -nobrowse -readonly -mountpoint "$work/volume" "$dest/Fileply.dmg"
trap 'hdiutil detach "$work/volume"' EXIT
[[ "$(readlink "$work/volume/Applications")" == /Applications ]]
diff -qr "$work/Fileply.app" "$work/volume/Fileply.app"
desktop/finder/check.sh "$work/volume/Fileply.app"
(cd "$dest" && shasum -a 256 Fileply.dmg > Fileply.dmg.sha256)
