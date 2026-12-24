#!/usr/bin/env bash
# Bundle the shared-farm rules for the isolated proof page: OUT=<dir> tools/proofs/shared-farm-001/build.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../../.." && pwd)"; out="${OUT:-$root/.local-dev/shared-farm-001}"
mkdir -p "$out"
npx --prefix "$root" esbuild "$here/entry.ts" --bundle --format=esm --tsconfig="$root/tsconfig.json" --outfile="$out/rules.js" --log-level=warning
cp "$here/index.html" "$here/page.js" "$out/"
echo "$out"
