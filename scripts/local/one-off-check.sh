#!/usr/bin/env bash
# Run committed source in a disposable checkout. Keep receipts, remove only this run's files and database.
# Council: context-foundry-021-build-cleanup.
set -euo pipefail
SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && git rev-parse --show-toplevel)"
REVISION="$(git -C "$SOURCE" rev-parse --verify "${1:-HEAD}^{commit}")"
RECEIPT_ROOT="${BARS_ONE_OFF_RECEIPTS_DIR:-$HOME/.cache/bars-engine/one-off-checks}"
mkdir -p "$RECEIPT_ROOT"
RECEIPT="$(mktemp -d "$RECEIPT_ROOT/check-XXXXXXXX")"
TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/bars-one-off-XXXXXXXX")"
CHECKOUT="$TMP_ROOT/checkout"
DB_SERVER=''
DB_NAME=''
DB_OWNED=0
CLEANUP_FAILED=0
printf '%s\n' "$REVISION" > "$RECEIPT/commit.txt"
printf 'Committed revision: %s\nReceipt: %s\n' "$REVISION" "$RECEIPT"

cleanup() {
  local original=$? active=''
  trap - EXIT INT TERM
  if [ -d "$CHECKOUT/.local-dev" ]; then
    # Keep diagnostic logs, never credentials, downloaded packages, or the database URL.
    if ! find "$CHECKOUT/.local-dev" -type f -name '*.log' -print0 > "$TMP_ROOT/log-list"; then
      echo "Could not list logs; keeping $TMP_ROOT" >&2
      CLEANUP_FAILED=1
    fi
    while IFS= read -r -d '' log; do
      local relative="${log#"$CHECKOUT/.local-dev/"}"
      if ! mkdir -p "$RECEIPT/logs/$(dirname "$relative")" || ! cp "$log" "$RECEIPT/logs/$relative"; then
        echo "Could not preserve $relative; keeping $TMP_ROOT" >&2
        CLEANUP_FAILED=1
      fi
    done < "$TMP_ROOT/log-list"
  fi

  if [ "$DB_OWNED" = 1 ] && [ "$(cat "$CHECKOUT/.local-dev/db-created" 2>/dev/null || true)" != "$DB_NAME" ]; then
    # No proof this run created it: never drop it, even if it appeared after our initial check.
    local exists_now
    exists_now="$(psql "$DB_SERVER/postgres" -Atqc "select count(*) from pg_database where datname = '$DB_NAME'" 2>/dev/null)" || exists_now=unknown
    if [ "$exists_now" != 0 ]; then
      echo "Cannot establish ownership of database $DB_NAME; left intact." >&2
      CLEANUP_FAILED=1
    fi
    DB_OWNED=0
  fi
  if [ "$DB_OWNED" = 1 ]; then
    active="$(psql "$DB_SERVER/postgres" -Atqc "select count(*) from pg_stat_activity where datname = '$DB_NAME'" 2>/dev/null)" || active=unknown
    if [ "$active" = 0 ]; then
      psql "$DB_SERVER/postgres" -v ON_ERROR_STOP=1 -qc "drop database if exists \"$DB_NAME\"" || CLEANUP_FAILED=1
    else
      echo "Database $DB_NAME has active connections or cannot be checked; left intact." >&2
      CLEANUP_FAILED=1
    fi
  fi
  if [ "$CLEANUP_FAILED" = 0 ]; then
    rm -rf -- "$TMP_ROOT" || CLEANUP_FAILED=1
  fi
  if [ "$CLEANUP_FAILED" = 0 ]; then
    echo "Temporary checkout and its database cleaned; receipt: $RECEIPT"
  else
    echo "Cleanup incomplete; inspect $TMP_ROOT and $RECEIPT" >&2
    [ "$original" -eq 0 ] && original=1
  fi
  exit "$original"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

git clone --quiet --shared --no-checkout "$SOURCE" "$CHECKOUT"
git -C "$CHECKOUT" checkout --quiet --detach "$REVISION"
# Older revisions without the ownership marker cannot be cleaned safely by this wrapper.
if ! grep -Fq '"$STATE/db-created"' "$CHECKOUT/scripts/local/dev.sh"; then
  echo 'This revision does not support safe one-off database cleanup.' >&2
  exit 1
fi
if [ -n "${LOCAL_PG_URL:-}" ]; then
  python3 -c 'import sys,urllib.parse; sys.exit(0 if urllib.parse.urlsplit(sys.argv[1]).hostname in ("localhost", "127.0.0.1", "::1") else 1)' "$LOCAL_PG_URL" || { echo 'LOCAL_PG_URL must be local.' >&2; exit 1; }
fi
# Ask the local helper which local server and per-checkout database it will use, before it creates the database.
# Its output includes a connection string, so keep it inside the private temporary directory.
(cd "$CHECKOUT" && bash scripts/local/dev.sh env) > "$TMP_ROOT/environment"
# Parse just DATABASE_URL as data; never execute the helper's generated shell output.
DATABASE_URL="$(python3 - "$TMP_ROOT/environment" <<'PYCODE'
import shlex, sys
for line in open(sys.argv[1], encoding="utf-8"):
    if line.startswith("export DATABASE_URL="):
        words = shlex.split(line)
        if len(words) == 2 and words[0] == "export" and words[1].startswith("DATABASE_URL="):
            print(words[1].split("=", 1)[1])
            break
else:
    raise SystemExit("Local database URL unavailable")
PYCODE
)"
DB_URL="${DATABASE_URL%%\?*}"
DB_NAME="${DB_URL##*/}"
DB_SERVER="${DB_URL%/*}"
case "$DB_NAME" in ''|*[!a-z0-9_]*) echo 'Invalid temporary database name.' >&2; exit 1 ;; esac
python3 -c 'import sys,urllib.parse; sys.exit(0 if urllib.parse.urlsplit(sys.argv[1]).hostname in ("localhost", "127.0.0.1", "::1") else 1)' "$DB_SERVER" || { echo 'Database server must be local.' >&2; exit 1; }
exists="$(psql "$DB_SERVER/postgres" -Atqc "select count(*) from pg_database where datname = '$DB_NAME'")"
if [ "$exists" != 0 ]; then
  echo "Database $DB_NAME already exists; refusing to use or delete it." >&2
  exit 1
fi
DB_OWNED=1
set +e
(cd "$CHECKOUT" && FORCE_CHECK=1 COUNCIL_MENU_TOKEN= bash scripts/local/check.sh --build) 2>&1 | tee "$RECEIPT/run.log"
statuses=("${PIPESTATUS[@]}")
result=${statuses[0]}
if [ "${statuses[1]}" -ne 0 ]; then
  echo "Could not save the run log; keeping $TMP_ROOT" >&2
  CLEANUP_FAILED=1
  [ "$result" -ne 0 ] || result=1
fi
set -e
printf '%s\n' "$result" > "$RECEIPT/exit-code.txt"
exit "$result"
