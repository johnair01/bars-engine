#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]]
revision=3e14867adf772e2e3bd9f64eaf5ce0f958713e0a
approved=36917aa4d8d9f77dcda69edc958eaf53dfe26383
source="/opt/bars-execution-$revision"
test -f "$source/broker_service.py"
uid=$(id -u bars-exec)
home=/home/bars-exec
state="$home/gateway"
if systemctl is-active --quiet bars-execution-broker.service; then
  echo 'Refusing to modify active broker'; exit 1
fi
install -d -m 700 -o bars-exec -g bars-exec "$state" "$state/journal" "$state/staging"
install -d -m 750 -o root -g bars-exec /etc/bars-execution
cd "$home"
as_exec() { runuser -u bars-exec -- env -i HOME="$home" PATH=/usr/bin:/bin GIT_TERMINAL_PROMPT=0 "$@"; }
if [[ ! -d "$state/mirror.git" ]]; then
  as_exec git init --bare "$state/mirror.git"
fi
as_exec git --git-dir="$state/mirror.git" fetch --no-tags --depth=1 https://github.com/johnair01/bars-engine.git "$approved"
test "$(as_exec git --git-dir="$state/mirror.git" rev-parse FETCH_HEAD)" = "$approved"
as_exec git --git-dir="$state/mirror.git" update-ref refs/heads/approved-proof "$approved"
printf '%s\n' "$approved" > /etc/bars-execution/approved-commits
chmod 644 /etc/bars-execution/approved-commits
printf 'XDG_RUNTIME_DIR=/run/user/%s\nDBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/%s/bus\n' "$uid" "$uid" > /etc/bars-execution/runtime.env
chmod 640 /etc/bars-execution/runtime.env
chown root:bars-exec /etc/bars-execution/runtime.env
sed "s|/opt/bars-execution/broker_service.py|$source/broker_service.py|" "$source/bars-execution-broker.service" > /etc/systemd/system/bars-execution-broker.service
systemd-analyze verify /etc/systemd/system/bars-execution-broker.service
systemctl daemon-reload
echo BROKER_SERVICE_PREPARED
echo 'Not started or enabled. Broker credential and server verification required.'
