"""Snapshot preflight and receiver qualification (Communion 005A). Standard library only, no model, no network, no new service.

Composes with dispatch_resolver (PR1247 6e9376f7); nothing there is re-implemented. It adds, in front of inference:
  1. snapshot freshness   - the producer (/opt/box-agent/bin/dispatch.py refresh_snapshot) refreshes board-live.json at most
                            every 600 s and writes it world-readable with NO per-principal scoping. So the file is never an
                            entitlement; entitlement is decided here from the manifest scope and the receiver's grants.
  2. typed manifest       - entry {ref "<collection>/<id>", kind "body"|"content", digest sha256 of the exact bytes,
                            requires [capability tags], scope, required, maxBytes}.
     Byte semantics: kind "body" = the doc's "body" string, UTF-8 encoded, no re-serialisation, no newline normalisation.
                     kind "content" = the doc's "text" or "body" string likewise. A doc with no such string is missing, never
                     JSON-dumped (PR1247's mcp_native dumps JSON for non-strings, which would hash differently).
  3. capability match     - (Buildkite queue/agent-tag matching) every tag an entry requires must be in the receiver's
                            capability set, else blocked before any read or inference.
  4. operation-local retry ledger - (Temporal per-activity retry policy) a durable, principal-scoped ledger allows at most TWO
                            remediation attempts per blocker id (003A/003B); the initial execution is not counted. Reservation
                            is atomic (flock), survives restart and duplicate dispatch, a renamed blocker cannot reset it
                            (id = hash of operation+artifact+failureClass), explicit denial is terminal and spends nothing,
                            a missing or corrupt ledger fails closed.
  5. resolved dependency digests - (SLSA provenance resolvedDependencies) the receipt lists every artifact's ref and sha256
                            plus the snapshot's own sha256 and age, so a receiver can verify what was actually resolved.
Receipts never hold content or credentials.
"""
import fcntl, hashlib, json, os, time
import dispatch_resolver as dr

MAX_AGE_S = 600  # the producer's refresh interval
MAX_REMEDIATIONS = 2
TERMINAL = {"denied", "missing-authority", "unsafe", "budget-exhausted", "no-evidenced-correction"}


def sha256(b):
    return hashlib.sha256(b).hexdigest()


# ---- 1. freshness -----------------------------------------------------------------------------------------------
def snapshot_state(raw, mtime, now, max_age=MAX_AGE_S):
    """raw: snapshot bytes. Returns {ok, reason, sha256, ageS}. Stale, unparseable or shapeless snapshots fail closed."""
    st = {"sha256": sha256(raw), "ageS": round(now - mtime, 1), "ok": False, "reason": None}
    try:
        docs = json.loads(raw).get("docs")
    except (ValueError, AttributeError):
        st["reason"] = "snapshot-unparseable"; return st
    if not isinstance(docs, dict):
        st["reason"] = "snapshot-no-docs"
    elif st["ageS"] < 0 or st["ageS"] > max_age:
        st["reason"] = "snapshot-stale"
    else:
        st["ok"] = True
    return st


# ---- 2. typed manifest + exact bytes --------------------------------------------------------------------------------
KINDS = ("body", "content")


def validate_manifest(manifest):
    """Returns a list of (index, problem). Empty means well typed."""
    bad = []
    for i, e in enumerate(manifest):
        if not isinstance(e, dict): bad.append((i, "not-an-object")); continue
        if e.get("kind") not in KINDS: bad.append((i, "bad-kind"))
        if "/" not in str(e.get("ref", "")): bad.append((i, "bad-ref"))
        d = e.get("digest")
        if not (isinstance(d, str) and len(d) == 64 and all(c in "0123456789abcdef" for c in d)): bad.append((i, "bad-digest"))
        if not isinstance(e.get("maxBytes"), int) or e["maxBytes"] <= 0: bad.append((i, "no-byte-budget"))
        if not isinstance(e.get("requires", []), list): bad.append((i, "bad-requires"))
    return bad


def exact_bytes(doc, kind):
    keys = ("body",) if kind == "body" else ("text", "body")
    if isinstance(doc, dict):
        for k in keys:
            if isinstance(doc.get(k), str):
                return doc[k].encode("utf-8")
    return None


def snapshot_native(raw_snapshot, kinds):
    """A dispatch_resolver `native` callable reading the snapshot. kinds maps ref -> kind. Null when absent."""
    docs = json.loads(raw_snapshot)["docs"]
    def read(ref, principal):
        coll, rid = dr.native_ref(ref)
        if coll is None:
            raise dr.Unavailable("path refs have no snapshot collection")
        return exact_bytes((docs.get(coll) or {}).get(rid), kinds.get(ref, "body"))
    return read


# ---- 3. capability preflight ------------------------------------------------------------------------------------
def capability_preflight(manifest, principal, capabilities):
    """Deterministic, runs before any read or inference. capabilities: set of tags the receiver holds, e.g.
    {"read:records", "read:rows", "spec-kit"}. Returns {ok, blocked: [{ref, missing, reason}]}.
    An entry is blocked when its recipient scope excludes the principal or it requires a tag the receiver lacks."""
    out = []
    for e in manifest:
        scope = e.get("scope") or []
        if scope and principal not in scope and "*" not in scope:
            out.append({"ref": e["ref"], "missing": [], "reason": "principal-outside-recipient-scope", "required": e.get("required", True)})
            continue
        coll, _ = dr.native_ref(e["ref"])
        need = set(e.get("requires", [])) | ({"read:" + coll} if coll else set())
        miss = sorted(need - set(capabilities))
        if miss:
            out.append({"ref": e["ref"], "missing": miss, "reason": "capability-missing", "required": e.get("required", True)})
    return {"ok": not any(b["required"] for b in out), "blocked": out}


def entitlement_from_grants(manifest, capabilities):
    """Independent entitlement for the fallback: allow only when the manifest names the ref and the receiver holds the read tag.
    Anything else is 'unknown', which dispatch_resolver treats as blocked."""
    known = {e["ref"] for e in manifest}
    def ent(principal, ref):
        coll, _ = dr.native_ref(ref)
        if ref in known and coll and ("read:" + coll) in capabilities:
            return dr.ALLOW
        return None
    return ent


# ---- 4. durable two-attempt ledger ---------------------------------------------------------------------------------
def blocker_id(operation, artifact_ref, failure_class):
    return sha256(json.dumps([operation, artifact_ref, failure_class]).encode())[:24]


class LedgerError(Exception):
    pass


class Ledger:
    """One JSON file per principal under `root`. All mutation is under an exclusive flock, written to a temp file, fsynced,
    then renamed: concurrent reservers serialise and a crash leaves either the old or the new state, never a partial one."""
    def __init__(self, root, principal):
        if not principal or "/" in principal or principal.startswith("."):
            raise LedgerError("bad-principal")
        self.root, self.principal = root, principal
        self.path = os.path.join(root, sha256(principal.encode())[:16] + ".json")

    def _locked(self, fn):
        if not os.path.isdir(self.root):
            raise LedgerError("ledger-missing")  # fail closed: never create the store implicitly
        fd = os.open(self.path + ".lock", os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            try:
                with open(self.path) as f: data = json.load(f)
                if data.get("principal") != self.principal or not isinstance(data.get("blockers"), dict):
                    raise LedgerError("ledger-corrupt")
            except FileNotFoundError:
                data = {"principal": self.principal, "blockers": {}}
            except ValueError:
                raise LedgerError("ledger-corrupt")
            res = fn(data)
            tmp = self.path + ".tmp%d" % os.getpid()
            with open(tmp, "w") as f:
                json.dump(data, f, sort_keys=True); f.flush(); os.fsync(f.fileno())
            os.replace(tmp, self.path)
            return res
        finally:
            os.close(fd)

    def reserve(self, bid, action, evidence_digest):
        """Atomically reserve remediation attempt 1 or 2 BEFORE acting. Returns {granted, ordinal, reason}."""
        def f(d):
            b = d["blockers"].setdefault(bid, {"attempts": [], "terminal": None})
            if b["terminal"]:
                return {"granted": False, "ordinal": None, "reason": "terminal:" + b["terminal"]}
            if len(b["attempts"]) >= MAX_REMEDIATIONS:
                b["terminal"] = "budget-exhausted"
                return {"granted": False, "ordinal": None, "reason": "terminal:budget-exhausted"}
            n = len(b["attempts"]) + 1
            b["attempts"].append({"ordinal": n, "action": action, "evidenceBefore": evidence_digest, "outcome": "reserved"})
            return {"granted": True, "ordinal": n, "reason": None}
        return self._locked(f)

    def record(self, bid, ordinal, outcome, evidence_after=None):
        def f(d):
            a = d["blockers"][bid]["attempts"][ordinal - 1]
            a["outcome"], a["evidenceAfter"] = outcome, evidence_after
        return self._locked(f)

    def deny(self, bid, cls):
        """Explicit denial / missing authority / unsafe: terminal, no attempt is spent and none will be granted."""
        if cls not in TERMINAL: raise LedgerError("not-a-terminal-class")
        def f(d):
            d["blockers"].setdefault(bid, {"attempts": [], "terminal": None})["terminal"] = cls
        return self._locked(f)

    def state(self, bid):
        return self._locked(lambda d: json.loads(json.dumps(d["blockers"].get(bid, {"attempts": [], "terminal": None}))))


def remediate(ledger, operation, artifact_ref, failure_class, evidence_digest, action, attempt_fn, denied=False):
    """Run the initial failure's bounded remediation. attempt_fn(ordinal) -> True when it fixed the blocker. Returns a Decision
    {decision: resolved|continue|escalate, reason, attempts}. Denial runs nothing."""
    bid = blocker_id(operation, artifact_ref, failure_class)
    if denied:
        ledger.deny(bid, "denied")
        return {"blockerId": bid, "decision": "escalate", "reason": "denied", "attempts": 0}
    r = ledger.reserve(bid, action, evidence_digest)
    if not r["granted"]:
        return {"blockerId": bid, "decision": "escalate", "reason": r["reason"], "attempts": len(ledger.state(bid)["attempts"])}
    ok = attempt_fn(r["ordinal"])
    ledger.record(bid, r["ordinal"], "resolved" if ok else "failed", sha256(("%s:%s" % (bid, ok)).encode()))
    if ok:
        return {"blockerId": bid, "decision": "resolved", "reason": None, "attempts": r["ordinal"]}
    return {"blockerId": bid, "decision": "continue" if r["ordinal"] < MAX_REMEDIATIONS else "escalate",
            "reason": "attempt-failed" if r["ordinal"] < MAX_REMEDIATIONS else "budget-exhausted", "attempts": r["ordinal"]}


# ---- 5. the preflight -----------------------------------------------------------------------------------------------
def preflight(ticket_id, manifest, principal, deployment, capabilities, snapshot_raw, snapshot_mtime,
              now=None, ledger_root=None, **resolver_kw):
    """Everything that must hold BEFORE inference. Returns (receipt, packet). receipt["ok"] False means do not infer.
    Order: manifest typing -> snapshot freshness -> capability match -> exact-byte resolution via dispatch_resolver.resolve.
    No step reads content for an entry that an earlier step blocked."""
    now = time.time() if now is None else now
    rc = {"ticket": ticket_id, "principal": principal, "deployment": deployment, "ok": False, "stage": None, "reason": None,
          "resolvedDependencies": []}
    bad = validate_manifest(manifest)
    if bad:
        rc.update(stage="manifest", reason="manifest-invalid:" + ",".join("%d=%s" % b for b in bad)); return rc, {}
    snap = snapshot_state(snapshot_raw, snapshot_mtime, now)
    rc["snapshot"] = {k: snap[k] for k in ("sha256", "ageS")}
    if not snap["ok"]:
        rc.update(stage="freshness", reason=snap["reason"]); return rc, {}
    cap = capability_preflight(manifest, principal, capabilities)
    if not cap["ok"]:
        rc.update(stage="capability", reason="capability-blocked", blocked=cap["blocked"]); return rc, {}
    skip = {b["ref"] for b in cap["blocked"]}  # optional entries that failed capability are dropped, not read
    live = [e for e in manifest if e["ref"] not in skip]
    kinds = {e["ref"]: e["kind"] for e in live}
    res, packet = dr.resolve(ticket_id, live, principal, deployment, snapshot_native(snapshot_raw, kinds),
                             fallback=lambda ref: None, entitlement=entitlement_from_grants(live, capabilities),
                             **resolver_kw)
    rc.update(stage="resolve", ok=res["ok"], reason=None if res["ok"] else "required-artifact-blocked",
              manifestDigest=res["manifestDigest"], items=res["items"], skipped=sorted(skip),
              resolvedDependencies=[{"ref": i["ref"], "sha256": i["digest"], "bytes": i["bytes"], "status": i["status"]}
                                    for i in res["items"] if i["status"] != dr.BLOCKED])
    return rc, packet
