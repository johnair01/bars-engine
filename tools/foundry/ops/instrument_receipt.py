"""Ticket-bound synthetic operation; trusted worker supplies identifiers."""
import hashlib
import json
import re
from instrument_adapter import select

def seal(receipt):
    body = {k:v for k,v in receipt.items() if k != "outputSha256"}
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return dict(body, outputSha256=hashlib.sha256(encoded.encode()).hexdigest())

def execute(ticket_id, commit, undertaking, runner=select):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", ticket_id):
        raise ValueError("invalid ticket id")
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("invalid commit")
    # First autonomous proof is evidence checking only.
    if undertaking != "fertilization":
        raise ValueError("undertaking not approved for bridge")
    result = runner(undertaking)
    good = (result["verdict"] == "pass"
            and result["result"]["outcome"] == "unsupported"
            and result["selected"] == ["check_evidence"]
            and result["persistentWrite"] is False
            and result["scope"] == "synthetic_fixture_only")
    return seal({
        "version": 1, "operation": "instrument-use",
        "registry": "foundry/instrument-use@1",
        "ticketId": ticket_id, "commit": commit,
        "undertaking": undertaking, "exitCode": 0 if good else 1,
        "passed": int(good), "expected": 1,
        "verdict": "pass" if good else "fail",
        "modelTokens": result["modelTokens"],
        "evidence": result,
    })
