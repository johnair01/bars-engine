#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -u) != 0 ]] || { echo 'Run as unprivileged user'; exit 1; }
cd "$(git rev-parse --show-toplevel)"
[[ -z $(git status --porcelain) ]] || { echo 'Clean checkout required'; exit 1; }
echo "COMMIT=$(git rev-parse HEAD)"
PG_BIN="$(pg_config --bindir)"
for bin in initdb pg_ctl createdb psql; do test -x "$PG_BIN/$bin"; done
test -x node_modules/.bin/prisma
test -x node_modules/.bin/tsx
tmp="$(mktemp -d)"
cleanup() {
  "$PG_BIN/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"
password="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
printf '%s\n' "$password" > "$tmp/password"
"$PG_BIN/initdb" -D "$tmp/data" -U boxproof --auth=scram-sha-256 --pwfile="$tmp/password" > "$tmp/init.log"
"$PG_BIN/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-h 127.0.0.1 -p $port -k $tmp" -w start
export PGPASSWORD="$password"
"$PG_BIN/createdb" -h 127.0.0.1 -p "$port" -U boxproof bars_execution_test
export BOX_TEST_DATABASE_URL="postgresql://boxproof:$password@127.0.0.1:$port/bars_execution_test"
export DATABASE_URL="$BOX_TEST_DATABASE_URL"
# Minimal schema mirrors the existing WorkTicket model; no application migrations or seeds.
"$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$port" -U boxproof -d bars_execution_test <<'SQL'
CREATE TABLE work_tickets (
 id text PRIMARY KEY, source_key text UNIQUE NOT NULL, title text NOT NULL,
 brief text NOT NULL, basis jsonb NOT NULL, lanes text[] NOT NULL, lane text NOT NULL,
 state text NOT NULL DEFAULT 'ready', claimed_by text, lease_until timestamp(3),
 attempts integer NOT NULL DEFAULT 0, result text,
 created_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at timestamp(3) NOT NULL, done_at timestamp(3)
);
CREATE INDEX ON work_tickets(lane,state,created_at);
SQL
node_modules/.bin/prisma generate
node_modules/.bin/tsx --test src/lib/work/execution-jobs.integration.test.ts
echo 'QUEUE_PROOF_PASS'
