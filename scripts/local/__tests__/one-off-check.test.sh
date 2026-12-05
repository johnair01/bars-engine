#!/usr/bin/env bash
set -euo pipefail
script="$(cd "$(dirname "$0")/.." && pwd)/one-off-check.sh"
test_root="$(mktemp -d "${TMPDIR:-/tmp}/one-off-test-XXXXXXXX")"
trap 'rm -rf -- "$test_root"' EXIT
mkdir -p "$test_root/repo/scripts/local" "$test_root/bin" "$test_root/tmp" "$test_root/receipts"
cp "$script" "$test_root/repo/scripts/local/one-off-check.sh"
cat > "$test_root/repo/scripts/local/dev.sh" <<'SCRIPT'
#!/usr/bin/env bash
# Ownership marker supported: "$STATE/db-created"
printf '%s\n' "export DATABASE_URL='postgresql://test@localhost:54329/bars_disposable_fixture?schema=public'"
SCRIPT
cat > "$test_root/repo/scripts/local/check.sh" <<'SCRIPT'
#!/usr/bin/env bash
mkdir -p .local-dev/check
printf 'fixture log\n' > .local-dev/check/result.log
printf '%s\n' bars_disposable_fixture > .local-dev/db-created
exit "${FAKE_EXIT:-0}"
SCRIPT
cat > "$test_root/bin/psql" <<'SCRIPT'
#!/usr/bin/env bash
case "$*" in
  *pg_database*) printf '%s\n' "${FAKE_EXISTS:-0}" ;;
  *pg_stat_activity*) printf '%s\n' "${FAKE_ACTIVE:-0}" ;;
  *'drop database'*) printf 'drop\n' >> "$FAKE_PSQL_LOG" ;;
  *) exit 2 ;;
esac
SCRIPT
chmod +x "$test_root/bin/psql"
git -C "$test_root/repo" init -q
git -C "$test_root/repo" -c user.name=Test -c user.email=test@example.invalid add scripts
git -C "$test_root/repo" -c user.name=Test -c user.email=test@example.invalid commit -qm fixture
export PATH="$test_root/bin:$PATH" TMPDIR="$test_root/tmp" BARS_ONE_OFF_RECEIPTS_DIR="$test_root/receipts" FAKE_PSQL_LOG="$test_root/psql.log"
cd "$test_root/repo"
bash scripts/local/one-off-check.sh > "$test_root/success.out"
[ "$(find "$test_root/tmp" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' ')" = 0 ]
[ "$(grep -c drop "$FAKE_PSQL_LOG")" = 1 ]
grep -q 'fixture log' "$test_root"/receipts/*/logs/check/result.log
FAKE_EXIT=7 bash scripts/local/one-off-check.sh > "$test_root/failure.out" && exit 1 || code=$?
[ "$code" = 7 ]
[ "$(find "$test_root/tmp" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' ')" = 0 ]
[ "$(grep -c drop "$FAKE_PSQL_LOG")" = 2 ]
FAKE_EXISTS=1 bash scripts/local/one-off-check.sh > "$test_root/existing.out" 2>&1 && exit 1 || code=$?
[ "$code" = 1 ]
[ "$(grep -c drop "$FAKE_PSQL_LOG")" = 2 ]
FAKE_ACTIVE=1 bash scripts/local/one-off-check.sh > "$test_root/busy.out" 2>&1 && exit 1 || code=$?
[ "$code" = 1 ]
[ "$(grep -c drop "$FAKE_PSQL_LOG")" = 2 ]
[ "$(find "$test_root/tmp" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' ')" = 1 ]
LOCAL_PG_URL='postgresql://localhost@remote.example:5432' bash scripts/local/one-off-check.sh > "$test_root/remote.out" 2>&1 && exit 1 || code=$?
[ "$code" = 1 ]
grep -q 'LOCAL_PG_URL must be local' "$test_root/remote.out"
echo 'One-off cleanup fixtures passed: success, failure, existing database, active connection, remote refusal.' 
