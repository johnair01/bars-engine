"""Trusted dispatch boundary (Communion 005B). Standard library only, no model, no network, no service, no root change.
Repairs 005A (f90f0cff) on top of PR1247 (dispatch_resolver); nothing there is re-implemented or edited.

Findings from the 005A review and where each is fixed:
  whole-board 0644 snapshot        -> the snapshot is classified SNAPSHOT_CLASS ("filtered-copy-of-world-readable-snapshot"), never
                                      "native"; a receiver gets only a FILTERED bundle of exact bytes the grant source allowed.
  collection tag != entitlement    -> authority is a per-(principal, artifact) GrantSource verdict allow|deny|unknown; capability
                                      tags are never consulted for entitlement. The default source is NoGrantSource: always unknown.
  mtime != freshness               -> time and revision come from a CaptureAttestation (HMAC over snapshot sha256 + revision +
                                      capturedAt) made by the trusted producer; mtime is ignored. No/forged attestation => blocked.
  ledger lacks assignment scope    -> AssignmentLedger is keyed by assignment AND principal, blocker id includes the assignment.
  missing file silently resets     -> the ledger must be initialize()d explicitly; a missing/foreign/corrupt file fails closed.
  success not terminal             -> a reservation resolved with accepted evidence makes the blocker terminal "resolved".
  evidence hashes a bool           -> evidenceAfter is sha256 of the canonical receiver ACCEPTANCE receipt, which must name the
                                      bundleDigest, receiver, principal and ok=true; anything else records "failed".
  nested resolver retries separate -> resolver retries are forced to 0 on this path; the only retry budget is the ledger's two
                                      corrective attempts per assignment+blocker, shared by every caller.
  preflight ledger_root unused     -> prepare_dispatch() takes the ledger and consults it before producing anything.
Deny is terminal and never falls back to another source. Receipts hold digests, never content or credentials.
"""
import fcntl, hashlib, hmac, json, os, time
import dispatch_resolver as dr
from snapshot_preflight import sha256, exact_bytes, validate_manifest

ALLOW, DENY, UNKNOWN = "allow", "deny", "unknown"
SNAPSHOT_CLASS = "filtered-copy-of-world-readable-snapshot"
MAX_AGE_S = 600
MAX_CORRECTIVE = 2


def canon(o):
    return json.dumps(o, sort_keys=True, separators=(",", ":")).encode()


# ---- authority: per-artifact grants ------------------------------------------------------------------------------
class NoGrantSource:
    """No authoritative grant source exists on this box today. Everything is unknown => fail closed."""
    def decide(self, principal, ref, now):
        return UNKNOWN


class GrantTable:
    """FIXTURE grant source (tests only; not live authority). grants[(principal, ref)] = {verdict, expiresAt, revoked}."""
    def __init__(self): self.g = {}
    def set(self, principal, ref, verdict, expires_at):
        self.g[(principal, ref)] = {"verdict": verdict, "expiresAt": expires_at, "revoked": False}
    def revoke(self, principal, ref):
        if (principal, ref) in self.g: self.g[(principal, ref)]["revoked"] = True
    def decide(self, principal, ref, now):
        e = self.g.get((principal, ref))
        if not e or e["revoked"]: return UNKNOWN
        if now >= e["expiresAt"]: return UNKNOWN          # stale grant is not a grant
        return e["verdict"] if e["verdict"] in (ALLOW, DENY) else UNKNOWN


def _verdict(src, principal, ref, now):
    try:
        v = src.decide(principal, ref, now)
    except Exception:
        return UNKNOWN
    return v if v in (ALLOW, DENY) else UNKNOWN


# ---- trusted capture ---------------------------------------------------------------------------------------------
def attest(key, snapshot_raw, revision, captured_at):
    """Made by the trusted producer (the process that writes the snapshot) - NOT by this adapter."""
    if not isinstance(key, bytes) or len(key) < 32:
        raise ValueError("trusted capture key unavailable")
    body = {"snapshotSha256": sha256(snapshot_raw), "revision": revision, "capturedAt": captured_at}
    return dict(body, mac=hmac.new(key, canon(body), "sha256").hexdigest())


def verify_capture(att, snapshot_raw, key, now, max_age=MAX_AGE_S):
    """Returns (ok, reason). Never looks at file mtime."""
    if not isinstance(key, bytes) or len(key) < 32:
        return False, "trusted-capture-key-unavailable"
    try:
        body = {k: att[k] for k in ("snapshotSha256", "revision", "capturedAt")}
        mac_ok = hmac.compare_digest(att["mac"], hmac.new(key, canon(body), "sha256").hexdigest())
    except (KeyError, TypeError):
        return False, "no-trusted-capture"
    if not mac_ok: return False, "capture-attestation-invalid"
    if att["snapshotSha256"] != sha256(snapshot_raw): return False, "capture-does-not-match-bytes"
    age = now - att["capturedAt"]
    if age < 0 or age > max_age: return False, "snapshot-stale"
    return True, None


# ---- producer adapter ----------------------------------------------------------------------------------------------
class Producer:
    """Nonprivileged. Reads the snapshot bytes it is handed, asks the grant source per artifact, emits only allowed exact bytes."""
    def __init__(self, grants=None, key=b"", total_budget=1 << 20):
        self.grants, self.key, self.total_budget = grants or NoGrantSource(), key, total_budget
        self._cache = {}   # (principal, receiver, ref, captureRevision) -> bytes; never shared across principals

    def produce(self, snapshot_raw, attestation, manifest, principal, receiver, now):
        """Returns (receipt, bundle). bundle is {"manifest": {...}, "bytes": {ref: bytes}} only when receipt["ok"]."""
        rc = {"principal": principal, "receiver": receiver, "ok": False, "reason": None, "classification": SNAPSHOT_CLASS, "items": []}
        bad = validate_manifest(manifest)
        if bad: rc["reason"] = "manifest-invalid"; return rc, None
        ok, why = verify_capture(attestation, snapshot_raw, self.key, now)
        if not ok: rc["reason"] = why; return rc, None
        rev = attestation["revision"]
        docs = json.loads(snapshot_raw).get("docs") or {}
        out, entries, total, denied_required = {}, [], 0, False
        for e in manifest:
            ref, req = e["ref"], e.get("required", True)
            it = {"ref": ref, "required": req, "verdict": None, "status": "blocked", "reason": None, "bytes": 0}
            rc["items"].append(it)
            scope = e.get("scope") or []
            if scope and principal not in scope and "*" not in scope:
                it["reason"] = "principal-outside-recipient-scope"; continue
            v = _verdict(self.grants, principal, ref, now); it["verdict"] = v
            if v != ALLOW:                      # deny and unknown are both terminal here: no fallback source is ever tried
                it["reason"] = "grant-denied" if v == DENY else "grant-unknown"; continue
            coll, rid = dr.native_ref(ref)
            data = exact_bytes((docs.get(coll) or {}).get(rid), e["kind"]) if coll else None
            if data is None: it["reason"] = "missing"; continue
            it["bytes"] = len(data)
            if len(data) > e["maxBytes"]: it["reason"] = "oversized"; continue
            if sha256(data) != e["digest"]: it["reason"] = "stale-digest"; continue
            if total + len(data) > self.total_budget: it["reason"] = "total-budget-exceeded"; continue
            total += len(data)
            self._cache[(principal, receiver, ref, rev)] = data
            out[ref] = self._cache[(principal, receiver, ref, rev)]
            it["status"] = "filtered-snapshot"
            entries.append({"ref": ref, "sha256": e["digest"], "bytes": len(data)})
        rc["ok"] = all(i["status"] != "blocked" for i in rc["items"] if i["required"])
        if not rc["ok"]:
            rc["reason"] = "required-artifact-blocked"; return rc, None
        m = {"receiver": receiver, "principal": principal, "captureRevision": rev, "capturedAt": attestation["capturedAt"],
             "snapshotSha256": attestation["snapshotSha256"], "classification": SNAPSHOT_CLASS, "entries": entries, "totalBytes": total}
        m["bundleDigest"] = sha256(canon(m))
        rc["bundleDigest"] = m["bundleDigest"]
        return rc, {"manifest": m, "bytes": out}


def accept_bundle(bundle, receiver, principal, grants, now, max_age=MAX_AGE_S, max_total=1 << 20, *, expected_digest=None):
    """Verify against an expected digest from trusted dispatch state, never from the received bundle itself."""
    acc = {"receiver": receiver, "principal": principal, "bundleDigest": None, "ok": False, "reason": None, "acceptedAt": now}
    try:
        m = dict(bundle["manifest"]); claimed = m.pop("bundleDigest", None)
        acc["bundleDigest"] = claimed
        if claimed != sha256(canon(m)): acc["reason"] = "manifest-tampered"
        elif not expected_digest or claimed != expected_digest: acc["reason"] = "untrusted-bundle-digest"
        elif m["receiver"] != receiver or m["principal"] != principal: acc["reason"] = "bundle-bound-to-other-receiver"
        elif not 0 <= now - m["capturedAt"] <= max_age: acc["reason"] = "snapshot-stale"
        elif len(m["entries"]) != len({e["ref"] for e in m["entries"]}): acc["reason"] = "duplicate-bundle-reference"
        elif set(bundle["bytes"]) != {e["ref"] for e in m["entries"]}: acc["reason"] = "bundle-contents-differ-from-manifest"
        elif any(not isinstance(b, bytes) for b in bundle["bytes"].values()): acc["reason"] = "invalid-bundle-bytes"
        elif sum(map(len, bundle["bytes"].values())) > max_total: acc["reason"] = "total-budget-exceeded"
        elif m["totalBytes"] != sum(map(len, bundle["bytes"].values())): acc["reason"] = "total-byte-count-mismatch"
        else:
            for e in m["entries"]:
                b = bundle["bytes"][e["ref"]]
                if sha256(b) != e["sha256"] or len(b) != e["bytes"]: acc["reason"] = "bytes-differ:" + e["ref"]; break
                if _verdict(grants, principal, e["ref"], now) != ALLOW: acc["reason"] = "grant-no-longer-allows:" + e["ref"]; break
            else:
                acc["ok"] = True
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        acc["reason"] = "malformed-bundle"
    return acc


# ---- assignment/principal-bound ledger -------------------------------------------------------------------------------
class LedgerError(Exception):
    pass


def blocker_id(assignment, operation, artifact_ref, failure_class):
    return sha256(canon([assignment, operation, artifact_ref, failure_class]))[:24]


class AssignmentLedger:
    def __init__(self, root, assignment, principal):
        for s in (assignment, principal):
            if not s or "/" in s or s.startswith("."): raise LedgerError("bad-scope")
        self.assignment, self.principal = assignment, principal
        self.path = os.path.join(root, sha256(canon([assignment, principal]))[:20] + ".json")
        self.root = root

    @classmethod
    def initialize(cls, root, assignment, principal):
        """The only way a ledger comes into being. Refuses to re-initialize (would reset counts)."""
        L = cls(root, assignment, principal)
        os.makedirs(root, exist_ok=True)
        try:
            fd = os.open(L.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            raise LedgerError("already-initialized")
        with os.fdopen(fd, "w") as f:
            json.dump({"assignment": assignment, "principal": principal, "blockers": {}}, f); f.flush(); os.fsync(f.fileno())
        return L

    def _tx(self, fn):
        if not os.path.isfile(self.path): raise LedgerError("ledger-not-initialized")
        fd = os.open(self.path + ".lock", os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            try:
                with open(self.path) as f: d = json.load(f)
            except (ValueError, OSError):
                raise LedgerError("ledger-corrupt")
            if d.get("assignment") != self.assignment or d.get("principal") != self.principal or not isinstance(d.get("blockers"), dict):
                raise LedgerError("ledger-corrupt")
            r = fn(d)
            tmp = self.path + ".tmp%d" % os.getpid()
            with open(tmp, "w") as f: json.dump(d, f, sort_keys=True); f.flush(); os.fsync(f.fileno())
            os.replace(tmp, self.path)
            return r
        finally:
            os.close(fd)

    def reserve(self, bid, request_id, action):
        """Atomic, before acting. A repeat of the same request_id never spends a new attempt."""
        def f(d):
            b = d["blockers"].setdefault(bid, {"attempts": [], "terminal": None})
            if b["terminal"]: return {"granted": False, "ordinal": None, "reason": "terminal:" + b["terminal"]}
            for a in b["attempts"]:
                if a["requestId"] == request_id: return {"granted": False, "ordinal": a["ordinal"], "reason": "duplicate-request"}
            if len(b["attempts"]) >= MAX_CORRECTIVE:
                b["terminal"] = "budget-exhausted"; return {"granted": False, "ordinal": None, "reason": "terminal:budget-exhausted"}
            n = len(b["attempts"]) + 1
            b["attempts"].append({"ordinal": n, "requestId": request_id, "action": action, "outcome": "reserved", "evidenceAfter": None})
            return {"granted": True, "ordinal": n, "reason": None}
        return self._tx(f)

    def record(self, bid, ordinal, acceptance, expect_bundle_digest, receiver):
        """Success needs ACTUAL acceptance evidence for this receiver and bundle; evidence is its sha256. Success is terminal."""
        good = (isinstance(acceptance, dict) and acceptance.get("ok") is True and acceptance.get("bundleDigest") == expect_bundle_digest
                and acceptance.get("receiver") == receiver and acceptance.get("principal") == self.principal)
        def f(d):
            b = d["blockers"][bid]; a = b["attempts"][ordinal - 1]
            if a["outcome"] != "reserved": raise LedgerError("attempt-already-recorded")
            a["outcome"] = "resolved" if good else "failed"
            a["evidenceAfter"] = sha256(canon(acceptance)) if isinstance(acceptance, dict) else None
            if good: b["terminal"] = "resolved"
            elif len(b["attempts"]) >= MAX_CORRECTIVE: b["terminal"] = "budget-exhausted"
            return a["outcome"]
        return self._tx(f)

    def deny(self, bid, ordinal=None):
        """Terminal. A still-reserved attempt for this ordinal is released: authority failure spends no corrective attempt."""
        def f(d):
            b = d["blockers"].setdefault(bid, {"attempts": [], "terminal": None})
            if ordinal and b["attempts"] and b["attempts"][-1]["ordinal"] == ordinal and b["attempts"][-1]["outcome"] == "reserved":
                b["attempts"].pop()
            b["terminal"] = "denied"
        return self._tx(f)

    def state(self, bid):
        return self._tx(lambda d: json.loads(json.dumps(d["blockers"].get(bid, {"attempts": [], "terminal": None}))))


# ---- the gate ------------------------------------------------------------------------------------------------------
def prepare_dispatch(ledger, producer, snapshot_raw, attestation, manifest, receiver, operation, request_id, now):
    """Production of a bundle only enables acceptance; it never authorizes inference."""
    principal = ledger.principal
    bid = blocker_id(ledger.assignment, operation, ",".join(sorted(e["ref"] for e in manifest)), "dispatch-prerequisite")
    st = ledger.state(bid)
    if st["terminal"]:
        return {"infer": False, "reason": "terminal:" + st["terminal"], "bundle": None, "receipt": None, "blockerId": bid}
    r = ledger.reserve(bid, request_id, "produce+accept")
    if not r["granted"]:
        return {"infer": False, "reason": r["reason"], "bundle": None, "receipt": None, "blockerId": bid}
    rc, bundle = producer.produce(snapshot_raw, attestation, manifest, principal, receiver, now)
    if bundle is None:
        if any(i["verdict"] in (DENY, UNKNOWN) and i["required"] for i in rc["items"]):
            ledger.deny(bid, r["ordinal"])
        else:
            ledger.record(bid, r["ordinal"], {"ok": False, "reason": rc["reason"]}, None, receiver)
        return {"infer": False, "reason": rc["reason"], "bundle": None, "receipt": rc, "blockerId": bid, "ordinal": r["ordinal"]}
    return {"infer": False, "readyForAcceptance": True, "reason": None, "bundle": bundle, "receipt": rc, "blockerId": bid, "ordinal": r["ordinal"]}


def complete_dispatch(ledger, decision, received_bundle, receiver, grants, now):
    """Trusted caller supplies reserved decision, authenticated receiver, grant source and clock.
    Recheck received bytes against trusted dispatch state; never accept a caller-provided success receipt.
    This is an inheritance gate, not an execution grant or proof of receiver identity.
    """
    if decision.get("infer") is not False or decision.get("readyForAcceptance") is not True:
        return {"infer": False, "reason": "dispatch-not-prepared", "acceptance": None}
    acc = accept_bundle(received_bundle, receiver, ledger.principal, grants, now,
                        expected_digest=decision["receipt"]["bundleDigest"])
    outcome = ledger.record(decision["blockerId"], decision["ordinal"], acc,
                            decision["receipt"]["bundleDigest"], receiver)
    return {"infer": outcome == "resolved" and acc["ok"], "reason": acc["reason"], "acceptance": acc}
