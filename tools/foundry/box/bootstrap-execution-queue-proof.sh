#!/usr/bin/env bash
# Self-contained Box queue proof. A root caller is immediately demoted before clone/install/test.
set -euo pipefail
umask 077
if [[ "$(id -u)" -eq 0 ]]; then
  command -v runuser >/dev/null || { echo 'runuser is required for root callers' >&2; exit 1; }
  id nobody >/dev/null || { echo 'A nobody account is required' >&2; exit 1; }
  # The root-only checkout may be inaccessible to nobody; pass script bytes via stdin.
  runuser -u nobody -- env -i PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" HOME=/tmp bash -s < "$0"
  exit $?
fi
REPO='https://github.com/johnair01/bars-engine.git'
BRANCH='agent/chatgpt/box-execution-gateway-001'
COMMIT='b615328d1467ef21947a9ce8d202ba01b943f1cc'
WORK="$(mktemp -d)"
cleanup() { rm -rf -- "$WORK"; }
trap cleanup EXIT
export HOME="$WORK/home"
export npm_config_cache="$WORK/npm-cache"
mkdir -p "$HOME" "$npm_config_cache"
echo "PROOF_USER=$(id -un)"
git clone --no-checkout --single-branch --branch "$BRANCH" "$REPO" "$WORK/bars-engine"
cd "$WORK/bars-engine"
git checkout --detach "$COMMIT"
test "$(git rev-parse HEAD)" = "$COMMIT"
echo "PROOF_COMMIT=$COMMIT"
npm ci --ignore-scripts --no-audit --no-fund
bash tools/foundry/box/prove-execution-queue.sh
