#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]]
staged=/opt/bars-execution-3e14867adf772e2e3bd9f64eaf5ce0f958713e0a
test -d "$staged"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$staged"/*.py "$work/"
curl -fsSL https://raw.githubusercontent.com/johnair01/bars-engine/a67c4e6e67dc14df78e9b90558a96c019d6874e8/tools/foundry/box/prove-broker-replay.py -o "$work/prove-broker-replay.py"
chmod 755 "$work"
chmod 644 "$work"/*.py
(cd "$work"; runuser -u bars-exec -- /usr/bin/python3 -B prove-broker-replay.py)
curl -fsSL https://raw.githubusercontent.com/johnair01/bars-engine/b7c33e3d28772b44b2f65ea4c98c4be3de013e98/tools/foundry/box/prove-crash.sh -o "$work/prove-crash.sh"
bash "$work/prove-crash.sh"
echo BROKER_LIFECYCLE_COMPONENTS_PASS
echo 'Integrated active-job recovery and live queue remain unverified.'
