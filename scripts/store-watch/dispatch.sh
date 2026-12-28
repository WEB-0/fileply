#!/bin/bash
# A push with GITHUB_TOKEN doesn't trigger push workflows. Request the existing
# Pages workflow once, and recover on a later poll if this runner went away.
set -euo pipefail
test "$GITHUB_REPOSITORY" = WEB-0/fileply
test "$GITHUB_REF" = refs/heads/main
[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]]
test "$(git rev-parse HEAD)" = "$REVISION"
grep -Fxq "const storeProductId = '9P96N0CDM12D';" js/install.js
repo=repos/WEB-0/fileply
pages=$repo/actions/workflows/fileply-pages.yml
requested=false
for attempt in {1..100}; do
  test "$(gh api "$repo/git/ref/heads/main" --jq .object.sha)" = "$REVISION" || {
    echo 'main advanced. The next scheduled poll will use the new revision.'
    exit 1
  }
  runs=$(gh api "$pages/runs?branch=main&head_sha=$REVISION&per_page=10")
  jq -e '.workflow_runs | type == "array"' <<<"$runs" >/dev/null
  id=$(jq -r '.workflow_runs[0].id // empty' <<<"$runs")
  if [[ -n "$id" ]]; then
    [[ "$id" =~ ^[0-9]+$ ]]
    if [[ $(jq -r '.workflow_runs[0].status' <<<"$runs") != completed ]]; then
      echo "Waiting for Pages run $id"
      requested=true
      sleep 15
      continue
    fi
    if [[ $(jq -r '.workflow_runs[0].conclusion' <<<"$runs") == success ]]; then
      echo "Verified Pages run https://github.com/WEB-0/fileply/actions/runs/$id"
      echo "run_id=$id" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    if [[ "$requested" == true ]] || (( $(jq '.workflow_runs | length' <<<"$runs") >= 3 )); then
      echo "::error::Pages run $id failed. Check its logs before another release."
      exit 1
    fi
  fi
  if [[ "$requested" == false ]]; then
    gh api --method POST "$pages/dispatches" -f ref=main --silent
    requested=true
  fi
  sleep 15
done
echo 'Pages did not finish in time.'
exit 1
