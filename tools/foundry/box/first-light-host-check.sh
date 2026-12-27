#!/usr/bin/env bash
set -u
[[ $(id -u) == 0 ]] || exit 1
failed=0
check() { local label="$1"; shift; if "$@"; then echo "PASS $label"; else echo "FAIL $label"; failed=1; fi; }
check approvals grep -Fxq 36917aa4d8d9f77dcda69edc958eaf53dfe26383 /etc/bars-execution/approved-commits
check credential bash -c 'test "$(stat -c "%u:%a" /etc/bars-execution/broker-token)" = 0:600'
check unit-owner bash -c 'test "$(stat -c "%u" /etc/systemd/system/bars-execution-broker.service)" = 0'
check unit systemd-analyze verify /etc/systemd/system/bars-execution-broker.service
systemctl show bars-execution-broker.service -p User -p Group -p ExecStart -p ActiveState
check user bash -c 'test "$(systemctl show bars-execution-broker.service -p User --value)" = bars-exec'
check inactive bash -c 'test "$(systemctl show bars-execution-broker.service -p ActiveState --value)" = inactive'
check journal bash -c 'test -d /home/bars-exec/gateway/journal && test -z "$(find /home/bars-exec/gateway/journal -mindepth 1 -maxdepth 1 -print -quit)"'
check mirror runuser -u bars-exec -- git --git-dir=/home/bars-exec/gateway/mirror.git cat-file -e '36917aa4d8d9f77dcda69edc958eaf53dfe26383^{commit}'
uid=$(id -u bars-exec)
check image runuser -u bars-exec -- env -i HOME=/home/bars-exec PATH=/usr/bin:/bin XDG_RUNTIME_DIR="/run/user/$uid" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" podman image exists docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
[[ "$failed" == 0 ]] && echo FIRST_LIGHT_HOST_PASS
exit "$failed"
