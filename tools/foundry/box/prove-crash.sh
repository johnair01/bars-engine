#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run as root for transient service proof'; exit 1; }
uid=$(id -u bars-exec)
home=$(getent passwd bars-exec | cut -d: -f6)
image='docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'
name="bars-$(tr -d - </proc/sys/kernel/random/uuid)"
unit="box-crash-proof-${name#bars-}"
as_user() { runuser -u bars-exec -- env -i HOME="$home" USER=bars-exec LOGNAME=bars-exec PATH=/usr/bin:/bin XDG_RUNTIME_DIR="/run/user/$uid" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" "$@"; }
cd "$home"
[[ -z $(as_user podman ps -aq) ]] || { echo 'Dedicated runtime not empty'; exit 1; }
cleanup() { systemctl stop "$unit.service" || true; as_user podman rm -f --ignore "$name" || true; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
systemd-run --unit="$unit" --property=User=bars-exec --property=Group=bars-exec --property=KillMode=control-group --property=TimeoutStopSec=15 --property=Restart=no --property=WorkingDirectory="$home" --setenv=HOME="$home" --setenv=XDG_RUNTIME_DIR="/run/user/$uid" --setenv=DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" /usr/bin/podman run --log-driver=k8s-file --name "$name" --pull=never --network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges --userns=keep-id:uid=65532,gid=65532 --user=65532:65532 --pids-limit=64 --memory=512m --cpus=1 "$image" python3 -c 'import subprocess,time; p=subprocess.Popen(["python3","-c","import os,time; print(\"CHILD_READY\",os.getpid(),flush=True);time.sleep(120)"]); time.sleep(2); assert p.poll() is None; print("CHILD_STARTED",p.pid,flush=True);time.sleep(120)'
ready=0
for i in $(seq 1 30); do
  logs=$(as_user podman logs "$name" 2>&1) || { sleep 1; continue; }
  if grep -Eq '^CHILD_READY [0-9]+$' <<< "$logs" && grep -Eq '^CHILD_STARTED [0-9]+$' <<< "$logs"; then ready=1; break; fi
  sleep 1
done
printf '%s\n' "$logs"
[[ "$ready" == 1 ]] || { echo 'FAIL: workload readiness not observed'; journalctl -u "$unit.service" -n 30 --no-pager; exit 1; }
parent=$(as_user podman inspect --format '{{.State.Pid}}' "$name")
[[ "$parent" =~ ^[0-9]+$ && "$parent" -gt 1 ]]
children=$(cat "/proc/$parent/task/$parent/children")
read -r -a child_pids <<< "$children"
pids=("$parent" "${child_pids[@]}")
printf 'Host parent and children: %s\n' "${pids[*]}"
[[ ${#pids[@]} -ge 2 ]] || { echo 'FAIL: child not independently observed'; exit 1; }
for pid in "${pids[@]}"; do [[ -d /proc/$pid ]]; done
cg=$(systemctl show "$unit.service" -p ControlGroup --value)
[[ "$cg" == /system.slice/"$unit.service" ]]
systemctl kill --kill-whom=main --signal=SIGKILL "$unit.service"
systemctl stop "$unit.service"
[[ $(systemctl show "$unit.service" -p MainPID --value) == 0 ]]
[[ ! -e "/sys/fs/cgroup$cg/cgroup.events" ]] || grep -qx 'populated 0' "/sys/fs/cgroup$cg/cgroup.events"
as_user podman rm -f --ignore "$name"
set +e
as_user podman container exists "$name"
rc=$?
set -e
[[ $rc == 1 ]]
[[ -z $(as_user podman ps -aq) ]]
for pid in "${pids[@]}"; do
  [[ ! -e /proc/$pid ]] || { echo "Host PID still present: $pid"; exit 1; }
done
echo CRASH_DESCENDANT_PROOF_PASS
