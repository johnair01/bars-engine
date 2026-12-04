#!/usr/bin/env bash
set -euo pipefail
# Run as an unprivileged provisioning user; root publication is separate.
[[ $(id -u) != 0 ]] || { echo 'Use unprivileged provisioning account'; exit 1; }
revision=${1:?exact revision required}
image=${2:?digest-pinned Node image required}
[[ "$revision" =~ ^[a-f0-9]{40}$ && "$image" =~ ^docker\.io/library/node@sha256:[a-f0-9]{64}$ ]] || exit 2
umask 077
stage=$(mktemp -d "$HOME/node-snapshot.XXXXXXXX")
git init -q "$stage/repo"
git -C "$stage/repo" fetch --depth=1 https://github.com/johnair01/bars-engine.git "$revision"
git -C "$stage/repo" checkout --detach "$revision"
test "$(git -C "$stage/repo" rev-parse HEAD)" = "$revision"
podman pull "$image"
podman run --rm --pull=never --userns=keep-id --cap-drop=ALL --security-opt=no-new-privileges --memory=2048m --memory-swap=2048m --cpus=1 --volume "$stage/repo:/workspace:rw" --workdir /workspace "$image" npm ci --ignore-scripts
podman run --rm --pull=never --network=none --userns=keep-id --cap-drop=ALL --security-opt=no-new-privileges --memory=2048m --memory-swap=2048m --cpus=1 --volume "$stage/repo:/workspace:rw" --workdir /workspace "$image" node node_modules/prisma/build/index.js generate
podman run --rm --pull=never --network=none --userns=keep-id --cap-drop=ALL --security-opt=no-new-privileges --memory=2048m --memory-swap=2048m --cpus=1 --env NODE_OPTIONS=--max-old-space-size=1536 --volume "$stage/repo:/workspace:ro" --workdir /workspace "$image" node node_modules/tsx/dist/cli.mjs --test src/lib/work/execution-access.test.ts
for scope in core mcp; do
  podman run --rm --pull=never --network=none --userns=keep-id --cap-drop=ALL --security-opt=no-new-privileges --memory=2048m --memory-swap=2048m --cpus=1 --env NODE_OPTIONS=--max-old-space-size=1536 --volume "$stage/repo:/workspace:ro" --workdir /workspace "$image" node tools/foundry/box/compiler-census.cjs "$scope"
done
mkdir "$stage/snapshot"
mv "$stage/repo/node_modules" "$stage/snapshot/"
python3 - "$stage" "$revision" "$image" <<'PY'
import hashlib,json,sys
from pathlib import Path
p=Path(sys.argv[1])
(p/'snapshot/manifest.json').write_text(json.dumps(dict(commit=sys.argv[2],image=sys.argv[3],lockSha256=hashlib.sha256((p/'repo/package-lock.json').read_bytes()).hexdigest())))
PY
printf 'SNAPSHOT_STAGED_NOT_QUALIFIED %s\n' "$stage/snapshot"
