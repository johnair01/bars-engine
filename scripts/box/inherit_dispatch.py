"""Dispatcher-side inheritance for the box agent (the active boundary, scripts/box/dispatch.py). Standard library only.

The ticket is the binding: basis.manifest plus basis.manifestDigest, written by a council caller (POST/PATCH
/api/work/tickets, MCP post_ticket). Before the agent starts, the dispatcher, which alone holds the council token:
  1. re-derives the manifest digest and refuses a ticket whose basis.manifestDigest does not match (changed manifest);
  2. resolves every entry with dispatch_resolver.resolve under the dispatcher's own principal (native read, no fallback);
     entitlement is the dispatcher's own policy (ALLOWED_PREFIXES), never the manifest's say-so;
  3. writes the exact bytes to <job>/inherited/NN.bin and an index.json holding a one-job nonce, and files its sender
     receipt (inherited-receipt.json: identity, sources, digests, bytes, attempts; never content);
  4. keeps the expected answers to the nonce challenge in a root-only state dir the agent cannot read.
The agent proves consumption, not the dispatcher: for each entry it records challenge = sha256(nonce + bytes) in
out/receipt.json under "inherited". check() accepts the job only if every resolved entry's digest and challenge match.
A blocked required entry means the agent never starts (the ticket is released and held with the reason).
"""
import hashlib, json, os, secrets
import dispatch_resolver as dr

PRINCIPAL = "box: agent worker"
ALLOWED_PREFIXES = ("records/", "live/")   # entitlement: rows, answers and positions can hold private words, so they are not inherited here
REQUIRED_KEYS = ("ref", "digest", "profile", "maxBytes", "required", "scope")


def _h(b):
    return hashlib.sha256(b).hexdigest()


def challenge(nonce, data):
    return _h(nonce.encode() + data)


def entitlement(principal, ref):
    """Fallback entitlement is deny: this dispatcher reads natively under its own principal only."""
    return dr.DENY


def manifest_problem(manifest):
    if not isinstance(manifest, list) or not manifest:
        return "manifest-empty"
    for e in manifest:
        if not isinstance(e, dict) or any(k not in e for k in REQUIRED_KEYS):
            return "manifest-entry-incomplete"
        if not str(e["ref"]).startswith(ALLOWED_PREFIXES):
            return "entitlement-denied:" + str(e["ref"])[:80]
    return None


def prepare(ticket, job, call_tool, state_dir, principal=PRINCIPAL, deployment="box", ledger=None):
    """None when the ticket has no manifest. Otherwise {ok, receipt, section}. job and state_dir are pathlib.Path."""
    basis = ticket.get("basis") or {}
    manifest = basis.get("manifest")
    if manifest is None:
        return None
    tid = ticket["id"]
    why = manifest_problem(manifest)
    if why is None and basis.get("manifestDigest") != dr.manifest_digest(manifest):
        why = "manifest-digest-mismatch"
    if why:
        receipt = {"ticket": tid, "principal": principal, "deployment": deployment, "ok": False, "blocked": why,
                   "boundDigest": basis.get("manifestDigest"), "items": []}
        _write(job / "inherited-receipt.json", receipt)
        return {"ok": False, "receipt": receipt, "section": ""}
    receipt, packet = dr.resolve(tid, manifest, principal, deployment, dr.mcp_native(call_tool), lambda r: None,
                                 entitlement, ledger=ledger,
                                 recipients=tuple(x for x in (ticket.get("lane"),) if x))
    receipt["boundDigest"] = basis["manifestDigest"]
    nonce = secrets.token_hex(16)
    entries, expect = [], {}
    d = job / "inherited"
    for i, item in enumerate(receipt["items"]):
        data = packet.get(item["ref"])
        if data is None:
            continue
        d.mkdir(exist_ok=True)
        name = f"{i:02d}.bin"
        (d / name).write_bytes(data)
        entries.append({"file": f"inherited/{name}", "ref": item["ref"], "sha256": _h(data), "bytes": len(data),
                        "profile": item.get("profile")})
        expect[item["ref"]] = {"sha256": _h(data), "challenge": challenge(nonce, data), "required": item["required"]}
    required_refs = {e["ref"] for e in manifest if e["required"]}
    state_dir.mkdir(parents=True, exist_ok=True)
    _write(state_dir / f"{tid}.json", {"nonce": nonce, "expect": expect, "required": sorted(required_refs),
                                         "manifestDigest": receipt["manifestDigest"]})
    _write(d / "index.json" if entries else job / "inherited-index.json", {"nonce": nonce, "entries": entries})
    _write(job / "inherited-receipt.json", receipt)
    return {"ok": receipt["ok"], "receipt": receipt, "section": section(entries) if entries else ""}


def section(entries):
    lines = "\n".join(f"- {e['file']}  <-  {e['ref']}  ({e['bytes']} bytes, sha256 {e['sha256']})" for e in entries)
    return ("## Inherited artifacts (delivered by the dispatcher, exact bytes)\n"
            "These existing Council artifacts are the inheritance for this ticket. Read them before you build; do not\n"
            "rediscover or rewrite what they already hold.\n" + lines + "\n"
            "Consumption proof: inherited/index.json holds a nonce. For every file above, compute\n"
            "`cat <nonce-as-text-without-newline> <file> | sha256sum` (the nonce string first, then the file bytes) and put it in\n"
            "out/receipt.json as \"inherited\": [{\"ref\": \"...\", \"sha256\": \"<sha256 of the file>\", \"challenge\": \"<that hash>\"}].\n"
            "Use `printf %s \"$NONCE\" | cat - <file> | sha256sum`. A receipt without a matching challenge is refused.\n\n")


def check(job, tid, agent_receipt, state_dir):
    """Problems with the agent's inheritance receipt; [] when none was expected or every entry matches."""
    p = state_dir / f"{tid}.json"
    if not p.is_file():
        return []
    st = json.loads(p.read_text())
    got = {x.get("ref"): x for x in ((agent_receipt or {}).get("inherited") or []) if isinstance(x, dict)}
    problems = []
    for ref, want in st["expect"].items():
        g = got.get(ref)
        if g is None:
            problems.append(f"inherited artifact not consumed: {ref}")
        elif g.get("sha256") != want["sha256"] or g.get("challenge") != want["challenge"]:
            problems.append(f"inherited artifact receipt does not match: {ref}")
    return problems


def _write(path, obj):
    path.write_text(json.dumps(obj, indent=1, sort_keys=True))


def mcp_caller(post):
    """Adapt post(body)->(status, parsed) into the (tool, args)->parsed callable mcp_native wants. 5xx/429 retry, other failures do not."""
    def call(tool, args):
        s, out = post({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args}})
        if s is None or s >= 500 or s == 429:
            raise dr.Transient(str(s))
        if s != 200:
            raise dr.Unavailable(str(s))
        txt = "".join(c.get("text", "") for c in ((out or {}).get("result") or {}).get("content") or [])
        try:
            return json.loads(txt)
        except ValueError:
            raise dr.Unavailable("non-json answer")
    return call
