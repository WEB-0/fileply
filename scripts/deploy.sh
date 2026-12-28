#!/bin/bash
# Publish an already-reviewed site and its matching signed desktop workspace.
# The release key stays on the publisher's Mac, outside the working tree.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(git branch --show-current) != main || -n $(git status --porcelain) ]]; then
  echo 'Commit the reviewed changes on a clean main branch first.' >&2
  exit 1
fi
git fetch origin main
git merge-base --is-ancestor origin/main HEAD || {
  echo 'Review and integrate new upstream changes before deploying.' >&2
  exit 1
}
source_commit=$(git rev-parse HEAD)
key="${FILEPLY_SIGNING_KEY:-$HOME/Library/Application Support/Fileply Release/updates-v1.pem}"
out=desktop-updates/v1
if [[ $(uname) = Darwin ]]; then
  tmp=$(mktemp -d /private/tmp/fileply-release.XXXXXXXX)
else
  tmp=$(mktemp -d)
fi
trap 'rm -rf "$tmp"' EXIT
npm run check
npm test
(cd downloads && shasum -a 256 -c Fileply.exe.sha256 Fileply.dmg.sha256)
python3 scripts/desktop-update.py "$tmp/unsigned"
last=$(sed -n '2p' "$out/manifest.txt")
[[ "$last" =~ ^[1-9][0-9]{8,16}$ ]]
signed="$out"
revision=$last
# A revert may have restored an older, valid pair. Never publish a version
# below the current production watermark or reuse it for different bytes.
live=0
if git cat-file -e "origin/main:$out/manifest.txt" 2>/dev/null; then
  live=$(git show "origin/main:$out/manifest.txt" | sed -n '2p')
  [[ "$live" =~ ^[1-9][0-9]{8,16}$ ]]
fi
if ! cmp -s "$tmp/unsigned/site.bin" "$out/site.bin" ||
   ((last < live)) ||
   { ((last == live)) && ! git diff --quiet origin/main HEAD -- "$out"; }; then
  revision=$(date +%s)
  if ((revision <= last)); then revision=$((last+1)); fi
  if ((revision <= live)); then revision=$((live+1)); fi
  signed="$tmp/signed"
  python3 scripts/desktop-update.py "$signed" --sign "$key" --sequence "$revision"
fi
bash scripts/stage-pages.sh "$signed" "$tmp/site" "$revision"
if [[ $(uname) = Darwin ]]; then
  mkdir "$tmp/disk"
  hdiutil attach -readonly -nobrowse -mountpoint "$tmp/disk" downloads/Fileply.dmg
  trap 'hdiutil detach "$tmp/disk" && rm -rf "$tmp"' EXIT
  FILEPLY_TEST_UPDATE="$tmp/site/desktop-updates/v1" desktop/finder/check.sh "$tmp/disk/Fileply.app"
  hdiutil detach "$tmp/disk"
  trap 'rm -rf "$tmp"' EXIT
fi
test "$source_commit" = "$(git rev-parse HEAD)"
test -z "$(git status --porcelain)"
if [[ "$signed" != "$out" ]]; then
  cp "$signed/site.bin" "$signed/manifest.txt" "$out/"
  git add -- "$out/site.bin" "$out/manifest.txt"
  git commit -m "Sign Fileply workspace r$revision" -- "$out/site.bin" "$out/manifest.txt"
fi
git push origin HEAD:refs/heads/main
