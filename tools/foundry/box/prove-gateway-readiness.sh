#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Requires root for the inactive service preparation'; exit 1; }
revision=3e12232e3339ea7b3d90ff903207db7fb2d6e462
base="https://raw.githubusercontent.com/johnair01/bars-engine/$revision/tools/foundry/box"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
chmod 755 "$work"
curl -fsSL "$base/prove-gateway-server.sh" -o "$work/server.sh"
curl -fsSL "$base/prepare-broker-service.sh" -o "$work/broker.sh"
chmod 644 "$work"/*.sh
cd /home/bars-exec
runuser -u bars-exec -- env -i HOME=/home/bars-exec PATH=/usr/local/bin:/usr/bin:/bin bash "$work/server.sh" "$revision"
bash "$work/broker.sh"
echo GATEWAY_READINESS_COMPONENTS_PASS
