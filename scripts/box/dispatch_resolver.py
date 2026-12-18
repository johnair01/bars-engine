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


PROFILE_RECORD, PROFILE_BODY, PROFILE_LIVE = "record-json-v1", "body-utf8-v1", "live-text-v1"


def native_ref(ref):
    """'records/<id>' -> (collection, id); 'live/<game>/<file>' -> ('live', path); anything else is a path with no native collection."""
    coll, _, rid = ref.partition("/")
    return (coll, rid) if rid and coll in ("records", "rows", "questions", "resolved", "positions", "live") else (None, ref)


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


def in_scope(scope, principal, recipients=()):
    """A manifest scope names receivers (lanes such as "claude") or a worker principal. The box worker presents a worker
    string ("box: agent worker") while the ticket it holds sits in a lane, so the lane counts as a recipient name."""
    if not scope or "*" in scope:
        return True
    return principal in scope or any(r in scope for r in recipients)


def resolve_one(entry, principal, native, fallback, entitlement, retries, sleep, clock, recipients=()):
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
    if not in_scope(scope, principal, recipients):
        return finish("principal-outside-recipient-scope")
    if budget <= 0:
        return finish("no-byte-budget")

    # A reader marked `profiled` takes the entry's byte profile (record-json-v1 whole doc, body-utf8-v1 body only); an
    # older two-argument reader is whole-record only. A digest is never compared across profiles.
    profile = entry.get("profile", PROFILE_RECORD)
    rec["profile"] = profile
    if profile not in (PROFILE_RECORD, PROFILE_BODY, PROFILE_LIVE):
        return finish("unknown-digest-profile")
    if getattr(native, "profiled", False):
        read = lambda: native(entry["ref"], principal, profile)
    elif profile == PROFILE_RECORD and not entry["ref"].startswith("live/"):
        read = lambda: native(entry["ref"], principal)
    else:
        return finish("native-reader-lacks-profile")
    got, n, err = _try(read, retries, sleep)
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
            retries=2, sleep=time.sleep, clock=time.monotonic, ledger=None, recipients=()):
    """Returns (receipt, packet). packet maps ref -> bytes for resolved entries only. ok is False if a required entry blocked."""
    md = manifest_digest(manifest)
    # The replay key binds ticket, manifest, recipient and deployment, and a replay re-checks recipient scope: one
    # principal's cached bytes are never handed to another (strand-braiding-005 shared-ledger finding).
    key = f"{ticket_id}:{md}:{principal}@{deployment}"
    if ledger is not None and key in ledger:
        out_of_scope = [e["ref"] for e in manifest
                        if not in_scope(e.get("scope") or [], principal, recipients)]
        if not out_of_scope:
            r, p = ledger[key]
            return dict(r, duplicate=True), p
    items, packet = [], {}
    for e in manifest:
        rec, data = resolve_one(e, principal, native, fallback, entitlement, retries, sleep, clock, recipients)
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
    def read(ref, principal, profile=PROFILE_RECORD):
        coll, rid = native_ref(ref)
        if coll is None:
            raise Unavailable("path refs have no native collection")
        if (coll == "live") != (profile == PROFILE_LIVE):
            raise Unavailable("live refs take profile live-text-v1, and only they do")
        if coll == "live":
            out = call_tool("read_live_file", {"path": rid})
            text = (out or {}).get("text")
            return text.encode("utf-8") if isinstance(text, str) else None
        out = call_tool("read_rows", {"ids": [rid], "collection": coll})
        doc = ((out or {}).get("docs") or {}).get(rid)
        if doc is None:
            return None
        if profile == PROFILE_BODY:
            body = doc.get("body") if isinstance(doc, dict) else doc
            return body.encode("utf-8") if isinstance(body, str) else None
        return (doc if isinstance(doc, str) else json.dumps(doc, sort_keys=True, separators=(",", ":"))).encode()
    read.profiled = True
    return read
