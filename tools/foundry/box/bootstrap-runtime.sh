#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Run as root'; exit 1; }
command -v apt-get >/dev/null || { echo 'Unsupported package manager'; exit 1; }
[[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]] || exit 1
account=bars-exec
if id "$account" >/dev/null 2>&1; then
  [[ $(id -Gn "$account") == "$account" && $(getent passwd "$account" | cut -d: -f6) == "/home/$account" && $(getent passwd "$account" | cut -d: -f7) == /usr/sbin/nologin ]] || { echo 'Existing account does not match bootstrap policy'; exit 1; }
  echo 'Resuming dedicated account bootstrap'
fi
echo '=== INSTALL PLAN ==='
apt-get -s install --no-install-recommends podman uidmap slirp4netns fuse-overlayfs dbus-user-session
apt-get install -y --no-install-recommends podman uidmap slirp4netns fuse-overlayfs dbus-user-session
id "$account" >/dev/null 2>&1 || useradd --create-home --user-group --shell /usr/sbin/nologin "$account"
chmod 0700 "/home/$account"
id "$account"
[[ $(id -Gn "$account") == "$account" ]] || exit 1
for f in /etc/subuid /etc/subgid; do
  awk -F: -v u="$account" '$1==u && $3>=65536 {ok=1} END{exit !ok}' "$f" || { echo "Missing subordinate mapping: $f"; exit 1; }
done
uid=$(id -u "$account")
loginctl enable-linger "$account"
systemctl start "user@$uid.service"
cd "/home/$account"
run() { runuser -u "$account" -- env -i HOME="/home/$account" USER="$account" LOGNAME="$account" PATH=/usr/bin:/bin XDG_RUNTIME_DIR="/run/user/$uid" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$uid/bus" "$@"; }
run podman info --format json | python3 -c '
import json,sys
h=json.load(sys.stdin)["host"]
rootless=h.get("security",{}).get("rootless")
version=h.get("cgroupVersion")
manager=h.get("cgroupManager")
print(f"rootless={rootless} cgroup={version} manager={manager}")
if rootless is not True or version not in ("v2","2",2) or manager!="systemd":
    sys.exit("Runtime isolation prerequisites failed")
'
# Registry retrieval is authorized for bootstrap only; jobs remain offline.
run podman pull docker.io/library/python:3.12-slim
image=$(run podman image inspect docker.io/library/python:3.12-slim --format '{{index .RepoDigests 0}}')
[[ "$image" =~ ^[a-zA-Z0-9./:_-]+@sha256:[0-9a-f]{64}$ ]] || exit 1
echo "CANDIDATE_IMAGE=$image"
run podman run --rm --pull=never --network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges --userns=keep-id --user=65532:65532 --pids-limit=64 --memory=512m --memory-swap=512m --cpus=1 --entrypoint=/usr/local/bin/python3 "$image" -c 'import os; assert os.getuid()==65532; print("ROOTLESS_SMOKE_PASS")'
echo 'RUNTIME_BOOTSTRAP_PASS'
echo 'Rollback: inspect and stop bars-exec containers, disable linger, stop its user service, then remove only the dedicated account and home if no jobs exist. Do not remove shared packages automatically.'
