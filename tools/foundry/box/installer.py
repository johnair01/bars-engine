"""Stage a locally approved, exact Git commit. No ticket-controlled shell or URLs."""
import json, os, re, subprocess, tempfile
from datetime import datetime, timezone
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
