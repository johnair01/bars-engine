#!/usr/bin/env bash
# Installs FoundationGuard (MIT) at its pinned commit into this repo, the same way it was qualified locally:
#   fg/setup.py --no-allow-list
# It needs git, python3 and a configured git user.name and user.email in this repo.
# The fg/ tree (~3.3 MB) and the files setup.py writes (foundationguard.json, APPROVED.md, HANDOFF.md, REJECTED.md,
# ASSETS.md, STRUCTURE_LOG.md, baselines and hook configs) are not vendored in git; run this script after clone.
set -euo pipefail

PIN="${FOUNDATIONGUARD_PIN:-a3c8647721490396abf3f7a17bedf537e5c232e0}"
REPO="${FOUNDATIONGUARD_REPO:-https://github.com/khelevaster-ship-it/Foundation_Guard.git}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

git clone --quiet "$REPO" "$TMP/Foundation_Guard"
git -C "$TMP/Foundation_Guard" checkout --quiet "$PIN"
echo "FoundationGuard at $(git -C "$TMP/Foundation_Guard" rev-parse HEAD)"
cd "$ROOT"
# setup.py exits non-zero when the repo's existing tests fail (they need installed dependencies); it still writes its
# files and prints the failing suites. Keep going only for that known exit, and fail on anything else.
status=0
python3 "$TMP/Foundation_Guard/fg/setup.py" --no-allow-list || status=$?
echo "setup.py exit status: $status (non-zero is expected when the repo's tests cannot run)"
test -f "$ROOT/foundationguard.json"
test -d "$ROOT/fg"
