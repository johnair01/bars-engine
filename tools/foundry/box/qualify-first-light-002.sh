#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Root required for broker staging'; exit 1; }
revision=${1:?exact candidate revision}
image=${2:?digest-pinned Node image}
[[ "$revision" =~ ^[a-f0-9]{40}$ && "$image" =~ ^docker\.io/library/node@sha256:[a-f0-9]{64}$ ]]
export SYSTEMD_PAGER=cat
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
chmod 755 "$work"
base="https://raw.githubusercontent.com/johnair01/bars-engine/$revision/tools/foundry/box"
for file in stage-broker.sh provision-node-snapshot.sh; do
 curl -fsSL "$base/$file" -o "$work/$file"
 bash -n "$work/$file"
 chmod 755 "$work/$file"
done
bash "$work/stage-broker.sh" "$revision"
# Do not stop or alter the existing production broker.
# Use the ordinary development account, not the credential-bearing broker account.
id wb >/dev/null
(cd /home/wb; runuser -u wb -- bash "$work/provision-node-snapshot.sh" "$revision" "$image")
echo 'FIRST_LIGHT_002_STAGING_PASS'
echo 'Review staged output before privileged publication; production unchanged.'
