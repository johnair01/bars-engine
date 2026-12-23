#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run on Box as root'; exit 1; }
revision=12a0f3e16153dece06a9b366f8e7bf4f9f574a18
approved=36917aa4d8d9f77dcda69edc958eaf53dfe26383
home=/home/bars-exec
state="$home/.cache/bars-compiler-census"
cd "$home"
test "$(runuser -u bars-exec -- git -C "$state/repo" rev-parse HEAD)" = "$revision"
for name in access queue-db queue-routes broker census-fixtures core mcp; do
  echo "=== $name ==="
  cat "$state/$name.log"
done
echo '=== exact census ==='
cat "$state/queue-boundary.json"
echo '=== broker preflight ==='
test "$(cat /etc/bars-execution/approved-commits)" = "$approved"
test "$(stat -c '%u:%a' /etc/bars-execution/broker-token)" = '0:600'
test "$(stat -c '%u' /etc/systemd/system/bars-execution-broker.service)" = 0
systemd-analyze verify /etc/systemd/system/bars-execution-broker.service
systemctl show bars-execution-broker.service -p User -p Group -p ExecStart -p ActiveState
test "$(systemctl show bars-execution-broker.service -p User --value)" = bars-exec
test "$(systemctl show bars-execution-broker.service -p ActiveState --value)" = inactive
test -z "$(find "$home/gateway/journal" -mindepth 1 -maxdepth 1 -print -quit)"
runuser -u bars-exec -- git --git-dir="$home/gateway/mirror.git" cat-file -e "$approved^{commit}"
uid=$(id -u bars-exec)
runuser -u bars-exec -- env -i HOME="$home" PATH=/usr/bin:/bin XDG_RUNTIME_DIR="/run/user/$uid" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" podman image exists docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
echo FIRST_LIGHT_PREFLIGHT_PASS
echo 'Read-only preflight; no service start or configuration changes.'
