"""Deterministic dispatch resolver for the Calrunian worker bootstrap (Communion 002A). Standard library only, no model.

A ticket carries a manifest of required artifacts. For each entry the resolver:
  1. reads it natively, under the receiver's own principal (Council MCP read_rows with the right collection);
  2. only if native is unavailable or null, and an independent entitlement check says "allow", materializes the exact
     bytes into the ticket packet through the authorized fallback (labelled "assisted", never "native");
  3. verifies sha256 and the byte budget on whatever it got; a denied or unknown entitlement, a stale digest, a missing
     or oversized artifact blocks (fail closed). Nothing here adds a store or a privilege: the callables are injected.

Receipts hold identity, status, source, reason, bytes, attempts, latency, principal and deployment. Never content, never
credentials. Idempotent on ticket id + manifest digest: a second dispatch returns the first receipt and does no reads.
"""
import hashlib, json, time

NATIVE, ASSISTED, BLOCKED = "native", "assisted", "blocked"
ALLOW, DENY = "allow", "deny"


class Transient(Exception):
    """A retryable failure (timeout, 5xx, rate limit)."""


class Unavailable(Exception):
    """The native door cannot serve this receiver (no such tool, no permission, wrong deployment). Not retried."""


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def manifest_digest(manifest):
    return sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode())


def native_ref(ref):
    """'records/<id>' -> (collection, id); anything else is a path and has no native collection."""
    coll, _, rid = ref.partition("/")
    return (coll, rid) if rid and coll in ("records", "rows", "questions", "resolved", "positions") else (None, ref)


def _try(fn, retries, sleep):
    """Call fn with bounded retries on Transient. Returns (value, attempts, error_code)."""
    attempts = 0
    while True:
        attempts += 1
        try:
            return fn(), attempts, None
        except Transient:
            if attempts > retries:
                return None, attempts, "transient-exhausted"
            sleep(min(2 ** (attempts - 1), 8))
        except Unavailable:
            return None, attempts, "native-unavailable"


def resolve_one(entry, principal, native, fallback, entitlement, retries, sleep, clock):
    t0 = clock()
    rec = {"ref": entry["ref"], "required": entry.get("required", True), "digest": entry["digest"],
           "status": BLOCKED, "source": None, "reason": None, "bytes": 0, "attempts": 0}
    budget = int(entry.get("maxBytes", 0))
    data = None

    def finish(reason=None):
        rec["reason"] = reason
        rec["latencyMs"] = round((clock() - t0) * 1000)
        return rec, (data if rec["status"] != BLOCKED else None)

    scope = entry.get("scope") or []
    if scope and principal not in scope and "*" not in scope:
        return finish("principal-outside-recipient-scope")
    if budget <= 0:
        return finish("no-byte-budget")

    got, n, err = _try(lambda: native(entry["ref"], principal), retries, sleep)
    rec["attempts"] = n
    if got is not None:
        rec["source"] = "native:" + entry["ref"]
    else:
        # Native gave null or was unavailable. Fallback needs an independent entitlement, which must say allow.
        reason_native = err or "native-null"
        ent, n2, _ = _try(lambda: entitlement(principal, entry["ref"]), retries, sleep)
        rec["attempts"] += n2
        if ent != ALLOW:
            return finish(f"{reason_native}; entitlement-{'denied' if ent == DENY else 'unknown'}")
        got, n3, err2 = _try(lambda: fallback(entry["ref"]), retries, sleep)
        rec["attempts"] += n3
        if got is None:
            return finish(f"{reason_native}; fallback-{err2 or 'missing'}")
        rec["source"] = "fallback:" + entry["ref"]
    if len(got) > budget:
        rec["bytes"] = len(got)
        return finish("oversized")
    if sha256(got) != entry["digest"]:
        rec["bytes"] = len(got)
        return finish("stale-digest")
    data = got
    rec["bytes"] = len(got)
    rec["status"] = NATIVE if rec["source"].startswith("native:") else ASSISTED
    return finish()


def resolve(ticket_id, manifest, principal, deployment, native, fallback, entitlement,
            retries=2, sleep=time.sleep, clock=time.monotonic, ledger=None):
    """Returns (receipt, packet). packet maps ref -> bytes for resolved entries only. ok is False if a required entry blocked."""
    md = manifest_digest(manifest)
    key = f"{ticket_id}:{md}"
    if ledger is not None and key in ledger:
        r, p = ledger[key]
        return dict(r, duplicate=True), p
    items, packet = [], {}
    for e in manifest:
        rec, data = resolve_one(e, principal, native, fallback, entitlement, retries, sleep, clock)
        items.append(rec)
        if data is not None:
            packet[e["ref"]] = data
    ok = all(i["status"] != BLOCKED for i in items if i["required"])
    receipt = {"idempotencyKey": key, "ticket": ticket_id, "manifestDigest": md, "principal": principal,
               "deployment": deployment, "ok": ok, "items": items,
               "totalAttempts": sum(i["attempts"] for i in items)}
    if ledger is not None:
        ledger[key] = (receipt, packet)
    return receipt, packet


def mcp_native(call_tool):
    """Adapt a Council MCP caller (tool, args) -> parsed JSON into the native reader. Fixes the original CF020B failure:
    read_rows defaults to collection `rows`, so a record read without collection=records answered null."""
    def read(ref, principal):
        coll, rid = native_ref(ref)
        if coll is None:
            raise Unavailable("path refs have no native collection")
        out = call_tool("read_rows", {"ids": [rid], "collection": coll})
        doc = ((out or {}).get("docs") or {}).get(rid)
        if doc is None:
            return None
        return (doc if isinstance(doc, str) else json.dumps(doc, sort_keys=True, separators=(",", ":"))).encode()
    return read
