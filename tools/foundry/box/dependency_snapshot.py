"""Resolve an administrator-provisioned dependency snapshot; never install packages."""
import json
import os
import stat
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
    for directory, dirs, files in os.walk(snapshot, followlinks=False):
        for p in [Path(directory), *(Path(directory)/n for n in dirs+files)]:
            st=p.lstat()
            if st.st_uid != 0 or (not p.is_symlink() and st.st_mode & 0o022):
                raise ValueError('dependency snapshot must be root-owned and non-writable')
            if p.is_symlink() and not p.resolve(strict=True).is_relative_to(snapshot):
                raise ValueError('dependency symlink escapes snapshot')
            if not (stat.S_ISREG(st.st_mode) or stat.S_ISDIR(st.st_mode) or stat.S_ISLNK(st.st_mode)):
                raise ValueError('unsupported dependency entry')
    for p in [root, *root.parents]:
        st=p.stat()
        if st.st_uid != 0 or st.st_mode & 0o022:
            raise ValueError('untrusted snapshot ancestor')
    return modules
