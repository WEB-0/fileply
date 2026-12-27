#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
swiftc -parse-as-library -target "$(uname -m)-apple-macosx15.0" Native.swift FolderWatch.swift Checks.swift -o "$tmp/check"
"$tmp/check" ../../assets/icon-512.png
