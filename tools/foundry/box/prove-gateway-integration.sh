#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) != 0 ]] || { echo 'Run as unprivileged development user'; exit 1; }
revision=21709013a06504c7ede2d7ad81aca85d2b3b75cd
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

ulimit -c 0
failed=0
run_check() {
  local name="$1"; shift
  if timeout 300s "$@" > "$state/$name.log" 2>&1; then
    echo "PASS $name"
  else
    echo "FAIL $name"
    failed=1
  fi
  cat "$state/$name.log"
}
run_check access ./node_modules/.bin/tsx --test src/lib/work/execution-access.test.ts
run_check queue-db bash tools/foundry/box/prove-execution-queue.sh
run_check queue-routes ./node_modules/.bin/vitest run src/lib/work/__tests__ src/app/api/work/claim/__tests__/route.test.ts src/app/api/work/tickets/__tests__/route.test.ts 'src/app/api/work/[id]/[move]/__tests__/route.test.ts' src/lib/close/__tests__/store-chat.test.ts src/lib/board/__tests__/look-group.test.ts src/app/api/mcp/__tests__/reads.test.ts
run_check broker python3 -B -m unittest discover -s tools/foundry/box -p 'test_*.py'
audit=$(mktemp -d)
trap 'rm -rf -- "$audit"' EXIT
for file in queue_boundary_census.py test_queue_boundary_census.py; do
  curl -fsSL "https://raw.githubusercontent.com/johnair01/bars-engine/9b208c8189c1fdaf68e1079715c36cd7084cf314/tools/foundry/box/$file" -o "$audit/$file"
done
run_check census-fixtures env PYTHONPATH="$audit" python3 -B -m unittest discover -s "$audit" -p 'test_*.py'
if python3 -B "$audit/queue_boundary_census.py" --root "$repo" > "$state/queue-boundary.json"; then
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print("CENSUS_FILES",len(d["entries"]),"PENDING_REVIEW",len(d["pending"]))' "$state/queue-boundary.json"
else
  failed=1
fi
echo "Census inventory only; full classification and HTTP boundary review remain required."
for scope in core mcp; do
  echo "=== CENSUS $scope ==="
  if timeout 180s env NODE_OPTIONS=--max-old-space-size=2048 node tools/foundry/box/compiler-census.cjs "$scope" > "$state/$scope.log" 2>&1; then
    echo "CENSUS_SCOPE_PASS $scope"
  else
    rc=$?
    echo "CENSUS_SCOPE_FAIL $scope exit=$rc"
    failed=1
  fi
  cat "$state/$scope.log"
done
echo "Evidence retained at $state"
[[ "$failed" == 0 ]] && echo GATEWAY_INTEGRATION_BATCH_PASS
exit "$failed"
