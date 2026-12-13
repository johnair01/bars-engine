#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Root required for staging'; exit 1; }
revision="${1:?exact revision required}"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
id bars-exec >/dev/null
dest="/opt/bars-execution-$revision"
[[ ! -e "$dest" ]] || { echo 'Revision already staged'; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
base="https://raw.githubusercontent.com/johnair01/bars-engine/$revision/tools/foundry/box"
for file in execution_contract isolation_plan execution_evidence supervisor_state execution_adapter podman_backend broker_workspace broker_receipt broker_transport broker_journal broker_recovery broker_loop broker_startup recovery_quiescence registered_jobs host_inspect broker_service test_host_inspect test_registered_jobs test_execution_contract test_isolation_plan test_execution_evidence test_supervisor_state test_execution_adapter test_broker_workspace test_broker_loop test_broker_startup; do
  curl -fsSL "$base/$file.py" -o "$work/$file.py"
done
curl -fsSL "$base/registered-jobs.json" -o "$work/registered-jobs.json"
curl -fsSL "$base/bars-execution-broker.service" -o "$work/bars-execution-broker.service"
chmod 755 "$work"
chmod 644 "$work"/*
(cd "$work"; runuser -u bars-exec -- /usr/bin/python3 -B -m unittest discover -v)
install -d -m 755 "$dest"
install -m 644 "$work"/* "$dest/"
echo "BROKER_STAGE_PASS $dest"
echo 'Service not installed or enabled; credentials and recovery barrier pending.'
