"""Registered Box jobs. Node runs only as an exact registered argv; it never takes a caller's command."""
import hashlib
import json
import os
import re
import stat
from pathlib import Path

_FILE = Path(__file__).with_name("registered-jobs.json")
_NAME = re.compile(r"[a-z0-9-]{1,64}")

def load(path=_FILE):
    data = json.loads(Path(path).read_text())
    jobs = data["jobs"]
    for name, job in jobs.items():
        if not _NAME.fullmatch(name) or job["runtime"] != "node" or job["argv"][0] != "node":
            raise ValueError("invalid registered job: " + name)
        if not isinstance(job["maxTimeout"], int) or not 1 <= job["maxTimeout"] <= 300:
            raise ValueError("invalid registered timeout: " + name)
    return jobs

def match(request, jobs=None):
    """Name of the registered job this validated request equals, else None. Timeout may be lower, never higher."""
    for name, job in (load() if jobs is None else jobs).items():
        if request["argv"] == job["argv"] and request["cwd"] == job["cwd"] and request["timeout"] <= job["maxTimeout"]:
            return name
    return None

def authorize(request, jobs=None):
    """Return 'python3' or the registered node job name; raise for any other runtime request."""
    if request["argv"][0] == "python3":
        return "python3"
    name = match(request, jobs)
    if name is None:
        raise ValueError("runtime not approved")
    return name

def lock_sha256(workspace):
    """Hash of package-lock.json in a prepared workspace; names the prebuilt dependency directory."""
    lock = Path(workspace) / "package-lock.json"
    if not lock.is_file() or lock.is_symlink():
        raise ValueError("package-lock.json required")
    return hashlib.sha256(lock.read_bytes()).hexdigest()

def tree_digest(directory):
    """SHA-256 over every relative path, file mode class and file content under directory. Symlinks and special files refuse."""
    h = hashlib.sha256()
    root = Path(directory)
    for path in sorted(root.rglob("*"), key=lambda p: p.relative_to(root).as_posix()):
        mode = path.lstat().st_mode
        rel = path.relative_to(root).as_posix().encode()
        if stat.S_ISLNK(mode) or not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
            raise ValueError("unsupported entry in dependencies: " + rel.decode())
        h.update(b"D" if stat.S_ISDIR(mode) else b"F")
        h.update(len(rel).to_bytes(4, "big") + rel)
        if stat.S_ISREG(mode):
            h.update(hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()

def deps_dir(root, workspace, owner_uid=0):
    """Prebuilt node_modules for this exact lockfile, or refuse. The directory is owned by owner_uid, not group or world writable,
    and its content digest equals the one sealed beside it in node_modules.sha256. No install happens inside the fence."""
    base = Path(root).resolve(strict=True) / lock_sha256(workspace)
    path = base / "node_modules"
    if not path.is_dir() or path.is_symlink() or path.resolve() != path:
        raise ValueError("no prebuilt dependencies for this lockfile")
    for item in [path, *path.rglob("*")]:
        meta = item.lstat()
        if meta.st_uid != owner_uid or meta.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
            raise ValueError("dependencies not sealed read-only by the provisioning owner")
    seal = base / "node_modules.sha256"
    if not seal.is_file() or seal.is_symlink() or seal.read_text().strip() != tree_digest(path):
        raise ValueError("dependency digest mismatch")
    return path
