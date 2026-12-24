#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run as root'; exit 1; }
dir=/etc/bars-execution
test -d "$dir"
test ! -L "$dir"
if systemctl is-active --quiet bars-execution-broker.service; then
  echo 'Refusing credential changes while broker active'; exit 1
fi
umask 077
python3 - "$dir" <<'PY'
import os, sys, secrets, hashlib, stat
from pathlib import Path
p=Path(sys.argv[1])/'broker-token'
try:
    fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
except FileExistsError:
    pass
else:
    with os.fdopen(fd,'w') as f:
        f.write(secrets.token_hex(32)+'\n')
        f.flush()
        os.fsync(f.fileno())
fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
with os.fdopen(fd,'r') as f:
    s=os.fstat(f.fileno())
    if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o600:
        raise SystemExit('Unsafe credential permissions')
    token=f.read(128).strip()
if len(token)!=64 or any(c not in '0123456789abcdef' for c in token):
    raise SystemExit('Invalid existing credential')
print('BOX_EXECUTION_BROKER_SHA256='+hashlib.sha256(token.encode()).hexdigest())
print('BROKER_CREDENTIAL_PREPARED')
PY
echo 'Broker not started or enabled.'
