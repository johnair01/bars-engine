"""Resolve an administrator-provisioned dependency snapshot; never install packages."""
import json
import re
import hashlib
from pathlib import Path

def resolve_snapshot(root, workspace, commit, image):
    if not re.fullmatch(r'[a-f0-9]{40}', commit):
        raise ValueError('invalid revision')
    root = Path(root).resolve(strict=True)
    snapshot = root / commit
    if snapshot.resolve(strict=True) != snapshot:
        raise ValueError('snapshot path must be canonical')
    manifest = snapshot / 'manifest.json'
    if manifest.is_symlink() or manifest.stat().st_size > 65536:
        raise ValueError('invalid dependency manifest')
    data = json.loads(manifest.read_text())
    lock = Path(workspace) / 'package-lock.json'
    expected = dict(commit=commit, image=image, lockSha256=hashlib.sha256(lock.read_bytes()).hexdigest())
    if any(data.get(k) != v for k,v in expected.items()):
        raise ValueError('dependency snapshot provenance mismatch')
    modules = snapshot / 'node_modules'
    if not modules.is_dir() or modules.resolve(strict=True) != modules:
        raise ValueError('dependency snapshot missing')
    # Provisioning must make the entire snapshot immutable to the broker account.
    return modules
