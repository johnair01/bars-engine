"""Registered Box jobs. Node runs only as an exact registered argv; it never takes a caller's command."""
import hashlib
import json
import re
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

def deps_dir(root, workspace):
    """Root-owned prebuilt node_modules for this exact lockfile, or refuse. No install happens inside the fence."""
    path = Path(root).resolve(strict=True) / lock_sha256(workspace) / "node_modules"
    if not path.is_dir() or path.is_symlink() or path.resolve() != path:
        raise ValueError("no prebuilt dependencies for this lockfile")
    return path
