#!/bin/bash
# Install the archivist-001 worker on the Calrunian box, at one commit the operator approves.
#   sudo bash install_archivist.sh <40-hex commit> <existing Council env file used by foundry-worker.service>
# It clones from the routing-001 checkout's own origin, checks out the commit detached, runs the offline tests there,
# then installs a separate service and timer. It does not touch foundry-worker.*, the text worker or Ollama, prints no
# secret, and starts no model. Undo: systemctl disable --now foundry-archivist.timer.
set -euo pipefail
COMMIT="${1:?approved commit}"; COUNCIL_ENV="${2:?existing Council env file}"
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || { echo "commit must be 40 hex"; exit 2; }
[[ -r "$COUNCIL_ENV" ]] && grep -q '^COUNCIL_MENU_TOKEN=' "$COUNCIL_ENV" || { echo "env file has no COUNCIL_MENU_TOKEN line"; exit 2; }
DEST=/opt/foundry/archivist-001
ORIGIN="$(git -C /opt/foundry/routing-001 remote get-url origin)"
[[ -e "$DEST" ]] && { echo "$DEST exists; move it aside to reinstall"; exit 2; }
git clone --quiet --no-checkout "$ORIGIN" "$DEST"
git -C "$DEST" fetch --quiet origin "$COMMIT" || git -C "$DEST" fetch --quiet origin claude/bold-ritchie-llrve2
git -C "$DEST" -c core.hooksPath=/dev/null checkout --quiet --detach "$COMMIT"
[[ "$(git -C "$DEST" rev-parse HEAD)" == "$COMMIT" ]] || { echo "commit mismatch"; exit 2; }
( cd "$DEST" && /usr/bin/node --test tools/foundry/ops/__tests__/archivist.test.mjs >/dev/null \
  && /usr/bin/python3 -m unittest tools/foundry/box/test_archivist_worker.py 2>/dev/null ) || { echo "offline tests failed"; exit 1; }
find "$DEST/tools/foundry/box" -name __pycache__ -prune -exec rm -rf {} +
[[ -z "$(git -C "$DEST" status --porcelain --untracked-files=all)" ]] || { echo "tests left the checkout dirty"; exit 1; }
chown -R wb:wb "$DEST"
install -m 0755 "$DEST/tools/foundry/box/archivist_worker.py" /usr/local/libexec/foundry-archivist.py
install -d -m 0750 -o root -g wb /etc/foundry
printf 'FOUNDRY_ARCHIVIST_COMMIT=%s\nFOUNDRY_ARCHIVIST_MODEL=llama3.2:3b\nOLLAMA_URL=http://127.0.0.1:11434\n' "$COMMIT" > /etc/foundry/archivist.env
chmod 0640 /etc/foundry/archivist.env; chgrp wb /etc/foundry/archivist.env
sed "s|@COUNCIL_ENV@|$COUNCIL_ENV|" "$DEST/tools/foundry/box/systemd/foundry-archivist.service" > /etc/systemd/system/foundry-archivist.service
install -m 0644 "$DEST/tools/foundry/box/systemd/foundry-archivist.timer" /etc/systemd/system/foundry-archivist.timer
systemctl daemon-reload
systemctl enable --now foundry-archivist.timer
echo "installed archivist-001 at $COMMIT; timer: $(systemctl is-active foundry-archivist.timer)"
