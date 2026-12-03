"""Verify evidence against trusted undertaking identity, not executor verdict alone."""
import hashlib
import hmac
import json
import re

def verify(receipt, ticket_id, commit):
    checks = {}
    if not isinstance(receipt, dict):
        return {"accepted": False, "checks": {"object": False}}
    evidence = receipt.get("evidence")
    evidence = evidence if isinstance(evidence, dict) else {}
    result = evidence.get("result")
    result = result if isinstance(result, dict) else {}
    fingerprint = receipt.get("outputSha256")
    try:
        body = {k:v for k,v in receipt.items() if k != "outputSha256"}
        digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()).hexdigest()
        checks["integrity"] = isinstance(fingerprint, str) and bool(re.fullmatch(r"[0-9a-f]{64}", fingerprint)) and hmac.compare_digest(digest, fingerprint)
    except (ValueError, TypeError, UnicodeError):
        checks["integrity"] = False
    checks["identity"] = (isinstance(ticket_id, str) and bool(re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", ticket_id))
        and isinstance(commit, str) and bool(re.fullmatch(r"[0-9a-f]{40}", commit))
        and receipt.get("ticketId") == ticket_id and receipt.get("commit") == commit)
    checks["operation"] = (receipt.get("version") == 1 and receipt.get("operation") == "instrument-use"
        and receipt.get("registry") == "foundry/instrument-use@1"
        and receipt.get("undertaking") == evidence.get("undertaking") == "fertilization"
        and evidence.get("operation") == "foundry/instrument-use@1")
    checks["scope"] = evidence.get("scope") == "synthetic_fixture_only" and evidence.get("persistentWrite") is False
    checks["evidence"] = (evidence.get("selected") == ["check_evidence"]
        and result.get("outcome") == "unsupported" and result.get("source") == "Apprentice 006"
        and result.get("creative_candidate") is True)
    tokens = receipt.get("modelTokens")
    checks["accounting"] = (type(tokens) is int and 0 < tokens <= 4216
        and type(evidence.get("modelTokens")) is int and tokens == evidence.get("modelTokens")
        and evidence.get("model") == "qwen2.5:7b")
    checks["reported_success"] = (receipt.get("verdict") == evidence.get("verdict") == "pass"
        and all(type(receipt.get(k)) is int and receipt[k] == v for k,v in
                {"exitCode":0,"passed":1,"expected":1}.items()))
    return {"accepted": all(checks.values()), "checks": checks}
