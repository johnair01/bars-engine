"""Stage a locally approved, exact Git commit. No ticket-controlled shell or URLs."""
import json, os, re, subprocess, tempfile
from datetime import datetime, timezone
import stat
from pathlib import Path

OPERATIONS = {
    "inventory-001": ("tools/foundry/ops/inventory.mjs", "tools/foundry/ops/__tests__/inventory.test.mjs"),
    "instrument-use": ("tools/foundry/ops/instrument_receipt.py", "tools/foundry/ops/test_instrument_receipt.py"),
}
ENV = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_TERMINAL_PROMPT": "0"}
def validate(name, commit, approvals):
    if name not in OPERATIONS or not isinstance(commit, str) or not re.fullmatch(r"[0-9a-f]{40}", commit) or approvals.get(name) != commit:
        raise ValueError("operation or commit not locally approved")
    return OPERATIONS[name]

def stage(name, commit, approvals, mirror, root, run=subprocess.run):
    entry, test = validate(name, commit, approvals)
    root = Path(root).resolve()
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="stage-", dir=root) as tmp:
        checkout = Path(tmp)/"checkout"
        def cmd(args, cwd=None):
            return run(args, cwd=cwd, env=ENV, check=True, capture_output=True, text=True, timeout=60)
        cmd(["/usr/bin/git", "clone", "--no-local", "--no-checkout", str(Path(mirror).resolve()), str(checkout)])
        cmd(["/usr/bin/git", "-c", "core.hooksPath=/dev/null", "checkout", "--detach", commit], checkout)
        if cmd(["/usr/bin/git", "rev-parse", "HEAD"], checkout).stdout.strip() != commit:
            raise ValueError("commit mismatch")
        for rel in (entry, test):
            p = checkout/rel
            if not p.is_file() or p.resolve() != p:
                raise ValueError("unsafe entry")
        if cmd(["/usr/bin/git", "status", "--porcelain", "--untracked-files=all"], checkout).stdout:
            raise ValueError("dirty checkout")
        if name == "instrument-use":
            ops = checkout/"tools/foundry/ops"
            for filename in ("instrument_use.py", "instrument_adapter.py", "test_instrument_use.py", "test_instrument_adapter.py"):
                p = ops/filename
                if not p.is_file() or p.resolve() != p:
                    raise ValueError("unsafe dependency")
            cmd(["/usr/bin/python3", "-B", "-m", "unittest", "-v",
                 "test_instrument_use", "test_instrument_adapter", "test_instrument_receipt"], ops)
        else:
            cmd(["/usr/bin/node", "--test", test], checkout)
        if cmd(["/usr/bin/git", "status", "--porcelain", "--untracked-files=all"], checkout).stdout:
            raise ValueError("tests changed checkout")
        target = root/(name+"-"+commit)
        if target.exists():
            raise FileExistsError("version already staged")
        checkout.rename(target)
        return {"operation": name, "commit": commit, "stage": "tested", "activated": False}

# Permission is supplied by a trusted local administrator, never by the request.
# Pure enforcement boundary: no root action, no credential issuance, no self-grant.
def activation_permission(request, policy, release, now):
    """Return the exact approved operation or refuse; adapters must authenticate inputs."""
    if not isinstance(request, dict) or set(request) != {"principal", "target", "operation", "revision"}:
        raise ValueError("invalid activation request")
    if not isinstance(policy, dict) or set(policy) != {"principal", "target", "operations", "expires", "revoked"}:
        raise ValueError("invalid permission")
    if not isinstance(release, dict) or set(release) != {"revision", "target", "operation", "reviewer", "qualified"}:
        raise ValueError("invalid release evidence")
    if any(not isinstance(request[k], str) or not request[k] for k in request):
        raise ValueError("invalid request fields")
    if not re.fullmatch(r"[a-f0-9]{40}", request["revision"]):
        raise ValueError("exact revision required")
    if request["operation"] not in ("stage-broker", "activate-broker", "rollback-broker"):
        raise ValueError("unsupported operation")
    if policy["revoked"] is not False or not isinstance(policy["operations"], list) or request["operation"] not in policy["operations"]:
        raise PermissionError("operation not permitted")
    if any(policy[k] != request[k] for k in ("principal", "target")):
        raise PermissionError("permission binding mismatch")
    if not isinstance(now, datetime) or now.tzinfo is None:
        raise ValueError("trusted aware clock required")
    expires = datetime.fromisoformat(policy["expires"])
    if expires.tzinfo is None or now >= expires:
        raise PermissionError("permission expired")
    if any(release[k] != request[k] for k in ("revision", "target", "operation")):
        raise PermissionError("release binding mismatch")
    if release["qualified"] is not True or not isinstance(release["reviewer"], str) or not release["reviewer"] or release["reviewer"] == request["principal"]:
        raise PermissionError("independent release approval required")
    return dict(request)

# Administrator-owned local inputs; the broker must never write these files.
def _trusted_json(directory, name, owner=0):
    """Read a bounded regular file from an independently controlled directory."""
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,128}", name) or name in (".", ".."):
        raise ValueError("invalid authority file")
    directory = Path(directory)
    if not directory.is_absolute():
        raise PermissionError("absolute authority directory required")
    for parent in reversed(directory.parents):
        st = parent.lstat()
        if not stat.S_ISDIR(st.st_mode) or st.st_uid != owner or st.st_mode & 0o022:
            raise PermissionError("untrusted authority ancestor")
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        st = os.fstat(fd)
        if st.st_uid != owner or st.st_mode & 0o022:
            raise PermissionError("untrusted authority directory")
        f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        with os.fdopen(f, "rb") as stream:
            st = os.fstat(stream.fileno())
            if not stat.S_ISREG(st.st_mode) or st.st_uid != owner or st.st_mode & 0o022 or st.st_nlink != 1:
                raise PermissionError("untrusted authority file")
            raw = stream.read(65537)
        if len(raw) > 65536:
            raise ValueError("authority file too large")
        def unique(pairs):
            result = {}
            for key, value in pairs:
                if key in result:
                    raise ValueError("duplicate authority key")
                result[key] = value
            return result
        return json.loads(raw, object_pairs_hook=unique)
    finally:
        os.close(fd)

AUTHORITY_DIR = Path("/etc/bars-execution/activation")

def authorized_lifecycle_request(*, principal, target, operation, revision):
    """Trusted host adapter entry; principal and target come from authenticated transport.
    No caller-selected file path, clock, policy, reviewer, or callback.
    Returns validated intent only, never mutates the host.
    """
    if not isinstance(revision, str) or not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("exact revision required")
    if operation not in ("stage-broker", "activate-broker", "rollback-broker"):
        raise ValueError("unsupported operation")
    request = dict(principal=principal, target=target, operation=operation, revision=revision)
    policy = _trusted_json(AUTHORITY_DIR, "permission.json")
    release = _trusted_json(AUTHORITY_DIR, operation + "-" + revision + ".json")
    return activation_permission(request, policy, release, datetime.now(timezone.utc))

def stage_authorized_broker(*, principal, target, revision, installed_stage_script):
    """Integrate with existing fixed staging instrument. Host administrator only.
    installed_stage_script is a trusted adapter dependency, never a request argument.
    """
    if os.geteuid() != 0:
        raise PermissionError("authorized host operator required")
    request = authorized_lifecycle_request(principal=principal, target=target,
        operation="stage-broker", revision=revision)
    script = Path(installed_stage_script)
    if script != Path("/usr/local/lib/bars-execution/stage-broker.sh"):
        raise PermissionError("fixed installed staging script required")
    for parent in reversed(script.parents):
        st = parent.lstat()
        if not stat.S_ISDIR(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o022:
            raise PermissionError("untrusted staging path")
    st = script.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o022:
        raise PermissionError("untrusted staging script")
    # Existing script stages exact revision and runs tests as bars-exec, not root.
    # No shell string, alternate path, or request-supplied environment.
    result = subprocess.run(["/bin/bash", str(script), request["revision"]],
        env={"PATH":"/usr/bin:/bin", "LANG":"C", "HOME":"/root"},
        cwd="/", stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, check=True, timeout=300)
    expected = "BROKER_STAGE_PASS /opt/bars-execution-" + revision
    if expected not in result.stdout.decode("utf-8", errors="replace").splitlines():
        raise RuntimeError("staging confirmation missing")
    return dict(request, staged=True, activated=False)
