#!/bin/bash
# Run on macOS, with SSH host alias 'box' configured.
set -euo pipefail
REMOTE="box"
REMOTE_FILE="/root/surveyor002a.html"
EXPECTED="b347f4761303a670fe93b6e15865a8402c3d3731f424c3f799de7aeb7e18c937"
DEST_DIR="${HOME}/Downloads/Foundry-Surveyor"
DEST="${DEST_DIR}/surveyor002a.html"
mkdir -p "$DEST_DIR"
echo "Checking that the original verified viewer exists on Box..."
ssh -o BatchMode=yes -o ConnectTimeout=12 "$REMOTE" "test -r '$REMOTE_FILE' && sha256sum '$REMOTE_FILE'" | grep -F "$EXPECTED" >/dev/null || {
  echo >&2 "Box viewer missing, inaccessible, or fingerprint differs. Refusing to open unverified data."
  exit 1
}
echo "Transferring privately from Box..."
TEMP="$(mktemp "${DEST_DIR}/.surveyor002a.XXXXXXXX")"
trap 'rm -f "$TEMP"' EXIT
scp -q "$REMOTE:$REMOTE_FILE" "$TEMP"
echo "$EXPECTED  $TEMP" | shasum -a 256 -c -s -
mv -f "$TEMP" "$DEST"
trap - EXIT
echo "Verified: $DEST"
open "$DEST"
echo "Opened verified Surveyor 002A viewer."
