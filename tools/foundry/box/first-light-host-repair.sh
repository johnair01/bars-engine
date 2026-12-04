#!/usr/bin/env bash
set -u
export SYSTEMD_PAGER=cat SYSTEMD_COLORS=0
[[ $(id -u) == 0 ]] || exit 1
failed=0
check() { local label="$1"; shift; if "$@"; then echo "PASS $label"; else echo "FAIL $label"; failed=1; fi; }
check approvals grep -Fxq 36917aa4d8d9f77dcda69edc958eaf53dfe26383 /etc/bars-execution/approved-commits
python3 - <<'PY'
import os, stat, hashlib
p='/etc/bars-execution/broker-token'
s=os.lstat(p)
if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1:
    raise SystemExit('Unsafe credential file')
with open(p,'rb') as f:
    token=f.read().strip()
if hashlib.sha256(token).hexdigest() != '7a3fb474f10facbd2dda2bdd052b4eef3fe88e5a7f06f23ab8549ae7103a5140':
    raise SystemExit('Credential digest mismatch; refusing repair')
os.chown(p,0,0)
os.chmod(p,0o600)
print('Credential digest verified; permissions normalized')
PY
if [[ $? != 0 ]]; then exit 1; fi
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
