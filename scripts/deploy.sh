#!/bin/bash
# GitHub signs and publishes the exact commit pushed to main.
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
npm run check
npm test
(cd downloads && shasum -a 256 -c Fileply.exe.sha256 Fileply.dmg.sha256)
python3 scripts/app-release.py
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
python3 scripts/desktop-update.py "$tmp"
test "$source_commit" = "$(git rev-parse HEAD)"
test -z "$(git status --porcelain)"
git push origin "$source_commit:refs/heads/main"
echo 'Track publication at https://github.com/WEB-0/fileply/actions/workflows/fileply-pages.yml'
