#!/usr/bin/env bash
set -euo pipefail
revision="${1:?exact gateway revision required}"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
base="https://raw.githubusercontent.com/johnair01/bars-engine/$revision/tools/foundry/box"
for file in execution_contract isolation_plan execution_evidence supervisor_state execution_adapter podman_backend broker_workspace broker_receipt broker_transport broker_journal broker_recovery broker_loop broker_startup recovery_quiescence test_execution_contract test_isolation_plan test_execution_evidence test_supervisor_state test_execution_adapter test_broker_workspace test_broker_loop test_broker_startup; do
  curl -fsSL "$base/$file.py" -o "$work/$file.py"
done
cd "$work"
python3 -B -m unittest discover -v
echo BROKER_UNIT_PROOF_PASS
