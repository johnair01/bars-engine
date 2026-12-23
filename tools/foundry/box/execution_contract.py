"""Fail-closed request validation. Does not execute or authorize jobs."""
import re
import hashlib
import json

REPO = "johnair01/bars-engine"
FIELDS = {"repository", "commit", "profile", "argv", "cwd", "timeout", "idempotencyKey"}
RUNTIMES = {"python3", "node"}

def validate(raw):
    if not isinstance(raw, dict) or set(raw) != FIELDS:
        raise ValueError("invalid request fields")
    if raw["repository"] != REPO:
        raise ValueError("untrusted repository")
    if not isinstance(raw["commit"], str) or not re.fullmatch(r"[0-9a-f]{40}", raw["commit"]):
        raise ValueError("exact commit required")
    if raw["profile"] not in ("development", "host-inspect"):
        raise ValueError("unsupported profile")
    argv = raw["argv"]
    if not isinstance(argv, list) or not 1 <= len(argv) <= 64 or any(not isinstance(a, str) or not a or len(a) > 4096 or "\x00" in a for a in argv):
        raise ValueError("invalid argv")
    if raw["profile"] == "host-inspect":
        if argv != ["host-inspect-v1"]:
            raise ValueError("unknown host recipe")
    elif argv[0] not in RUNTIMES:
        raise ValueError("unsupported runtime")
    cwd = raw["cwd"]
    if not isinstance(cwd, str) or len(cwd) > 512 or (cwd != "." and any(not re.fullmatch(r"[A-Za-z0-9_.-]+", p) or p in (".", "..") for p in cwd.split("/"))):
        raise ValueError("invalid cwd")
    if type(raw["timeout"]) is not int or not 1 <= raw["timeout"] <= 300:
        raise ValueError("invalid timeout")
    if raw["profile"] == "host-inspect" and (cwd != "." or raw["timeout"] > 20):
        raise ValueError("invalid host inspection limits")
    key = raw["idempotencyKey"]
    if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", key):
        raise ValueError("invalid idempotency key")
    return json.loads(json.dumps(raw))

def fingerprint(raw):
    return hashlib.sha256(json.dumps(validate(raw), sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()).hexdigest()
