#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) != 0 ]] || { echo 'Run as unprivileged development user'; exit 1; }
revision=${1:?Supply exact candidate commit}
[[ "$revision" =~ ^[a-f0-9]{40}$ ]] || exit 2
umask 077
state="$HOME/.cache/bars-compiler-census"
mkdir -p "$state"
exec 9>"$state/lock"
flock -n 9
repo="$state/repo"
if [[ ! -d "$repo/.git" ]]; then
  git init -q "$repo"
fi
cd "$repo"
if git rev-parse --verify HEAD >/dev/null 2>&1; then
  git diff --quiet
  git diff --cached --quiet
fi
if ! git cat-file -e "$revision^{commit}" 2>/dev/null; then
  git fetch --depth=1 https://github.com/johnair01/bars-engine.git "$revision"
fi
git checkout --detach "$revision"
test "$(git rev-parse HEAD)" = "$revision"
key=$( { git ls-files -z -- package-lock.json package.json "packages/*/package.json" | xargs -0 sha256sum; node --version; npm --version; uname -m; } | sha256sum | cut -d' ' -f1)
if [[ ! -f "$state/dependency-key" || "$(cat "$state/dependency-key")" != "$key" || ! -x node_modules/.bin/tsc ]]; then
  rm -f "$state/dependency-key"
  npm ci --ignore-scripts
  printf '%s\n' "$key" > "$state/dependency-key"
else
  echo DEPENDENCY_CACHE_HIT
fi
./node_modules/.bin/prisma generate
./node_modules/.bin/tsx --test src/lib/work/execution-access.test.ts
ulimit -c 0
failed=0
for scope in core mcp root; do
  echo "=== CENSUS $scope ==="
  if timeout 180s env NODE_OPTIONS=--max-old-space-size=1536 node tools/foundry/box/compiler-census.cjs "$scope" > "$state/$scope.log" 2>&1; then
    echo "CENSUS_SCOPE_PASS $scope"
  else
    rc=$?
    echo "CENSUS_SCOPE_FAIL $scope exit=$rc"
    failed=1
  fi
  cat "$state/$scope.log"
done
echo "Evidence retained at $state"
[[ "$failed" == 0 ]] && echo SCOPED_CENSUS_PASS
exit "$failed"
