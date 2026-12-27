"""Named activation of the synthetic digest instrument. Nonprivileged, no model, no new service.

Trust split: an approver key (held by the operator, never by the worker) signs an approval for
(operation, exact commit, expiry). A broker key signs receipts. State is a durable, atomically
written ledger keyed by approval nonce (idempotent replay). Argv is a constant; nothing in a
request, approval or ticket is ever expanded into a command.
"""
import hashlib, hmac, json, os, re, subprocess, sys, tempfile

OPERATION = "digest-synthetic"
INPUT = "bars-synthetic-digest-input-v1"
ARGV = ("python3", "-c", "import hashlib;print(hashlib.sha256(b'%s').hexdigest())" % INPUT)
EXPECTED = hashlib.sha256(INPUT.encode()).hexdigest()
SHA = re.compile(r"[0-9a-f]{40}")
NONCE = re.compile(r"[A-Za-z0-9_-]{16,64}")

def _mac(key, body):
    return hmac.new(key, json.dumps(body, sort_keys=True, separators=(",", ":")).encode(), hashlib.sha256).hexdigest()

def sign(key, body):
    return dict(body, mac=_mac(key, body))

def verify(key, signed):
    if not isinstance(signed, dict) or "mac" not in signed:
        return False
    body = {k: v for k, v in signed.items() if k != "mac"}
    return hmac.compare_digest(_mac(key, body), str(signed["mac"]))

def make_approval(approver_key, approver, commit, expires_at, nonce, operation=OPERATION):
    return sign(approver_key, {"operation": operation, "commit": commit, "approver": approver,
                               "expiresAt": expires_at, "nonce": nonce})

class Ledger:
    def __init__(self, path):
        self.path = path
    def load(self):
        try:
            with open(self.path) as f:
                return json.load(f)
        except FileNotFoundError:
            return {"activations": {}, "rolledBack": []}
    def save(self, state):
        d = os.path.dirname(os.path.abspath(self.path))
        fd, tmp = tempfile.mkstemp(dir=d, prefix=".pending-")
        with os.fdopen(fd, "w") as f:
            json.dump(state, f, sort_keys=True); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, self.path)

def _run():
    r = subprocess.run(list(ARGV), capture_output=True, text=True, timeout=10, env={"PATH": "/usr/bin:/bin"})
    return r.returncode, r.stdout.strip()

def activate(ledger, approver_key, broker_key, worker_id, operation, commit, approval, now, run=_run):
    """Return a signed receipt. Refusals raise ValueError before anything runs."""
    if operation != OPERATION:
        raise ValueError("operation not in registry")
    if not isinstance(commit, str) or not SHA.fullmatch(commit):
        raise ValueError("exact commit required")
    if not verify(approver_key, approval):
        raise ValueError("approval not authentic")
    if approval["operation"] != operation or approval["commit"] != commit:
        raise ValueError("approval does not cover this operation and revision")
    if approval["approver"] == worker_id:
        raise ValueError("approver must differ from worker")
    if not NONCE.fullmatch(str(approval["nonce"])):
        raise ValueError("invalid nonce")
    if not isinstance(approval["expiresAt"], int) or now >= approval["expiresAt"]:
        raise ValueError("approval expired")
    state = ledger.load()
    if commit in state["rolledBack"]:
        raise ValueError("revision rolled back")
    prior = state["activations"].get(approval["nonce"])
    if prior:  # idempotent: replay returns the stored receipt, never re-runs
        return dict(prior, replay=True)
    code, out = run()
    ok = code == 0 and out == EXPECTED
    body = {"operation": operation, "commit": commit, "argv": list(ARGV), "worker": worker_id,
            "approver": approval["approver"], "nonce": approval["nonce"], "executedAt": now,
            "exitCode": code, "outputSha256": hashlib.sha256(out.encode()).hexdigest(),
            "verdict": "pass" if ok else "fail", "scope": "synthetic_only", "live": False}
    receipt = sign(broker_key, body)
    if ok:
        state["activations"][approval["nonce"]] = receipt
        ledger.save(state)
    return receipt

def rollback(ledger, approver_key, approval, commit):
    if not verify(approver_key, approval) or approval["commit"] != commit or approval["operation"] != OPERATION:
        raise ValueError("rollback requires authentic matching approval")
    state = ledger.load()
    if commit not in state["rolledBack"]:
        state["rolledBack"].append(commit)
        ledger.save(state)
    return {"rolledBack": commit}

def verify_receipt(broker_key, receipt):
    return verify(broker_key, receipt)
