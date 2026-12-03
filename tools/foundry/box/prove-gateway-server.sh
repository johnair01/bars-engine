#!/usr/bin/env bash
set -euo pipefail
revision="${1:?exact revision required}"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
[[ $(id -u) != 0 ]] || { echo 'Run as unprivileged development user'; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git init -q "$work/repo"
cd "$work/repo"
git fetch --depth=1 https://github.com/johnair01/bars-engine.git "$revision"
git checkout --detach FETCH_HEAD
test "$(git rev-parse HEAD)" = "$revision"
npm ci --ignore-scripts
./node_modules/.bin/prisma generate
./node_modules/.bin/tsx --test src/lib/work/execution-access.test.ts
NODE_OPTIONS="--max-old-space-size=6144" ./node_modules/.bin/tsc --noEmit
echo GATEWAY_SERVER_PROOF_PASS
