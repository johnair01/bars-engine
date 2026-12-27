#!/usr/bin/env bash
set -u
echo '=== BOX PROCESS HOST ==='
uname -sm
echo "CALLER=$(id -un)"
command -v podman || true
command -v newuidmap || true
command -v newgidmap || true
echo '=== CGROUP ==='
stat -fc %T /sys/fs/cgroup
echo '=== WORKER ACCOUNT ==='
id wb || true
if command -v podman >/dev/null && id wb >/dev/null 2>&1; then
  if [[ $(id -u) == 0 ]]; then
    runuser -u wb -- podman info --format 'rootless={{.Host.Security.Rootless}} cgroup={{.Host.CgroupVersion}} manager={{.Host.CgroupManager}}' || true
    runuser -u wb -- podman images --format '{{.Repository}} {{.Digest}}' || true
  elif [[ $(id -un) == wb ]]; then
    podman info --format 'rootless={{.Host.Security.Rootless}} cgroup={{.Host.CgroupVersion}} manager={{.Host.CgroupManager}}' || true
    podman images --format '{{.Repository}} {{.Digest}}' || true
  fi
fi
echo 'HOST_PROBE_COMPLETE'
