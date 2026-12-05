"""Read-only adapter for instrument-use@1; integrity is not authenticity."""
import hashlib
import hmac
import json
from typing import Annotated, Literal
from pydantic import Field, JsonValue, StringConstraints, model_validator
from ontology_kernel import Contract, Digest, Commit, Count, Identity

class LegacyInstrumentReceipt(Contract):
    operation: Literal["instrument-use"]
    registry: Literal["foundry/instrument-use@1"]
    ticketId: Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,100}$")]
    commit: Commit
    undertaking: Literal["fertilization"]
    exitCode: Literal[0, 1]
    passed: Literal[0, 1]
    expected: Literal[1]
    verdict: Literal["pass", "fail"]
    modelTokens: Count
    evidence: dict[str, JsonValue]
    outputSha256: Digest

    @model_validator(mode="after")
    def consistent(self):
        e = self.evidence
        result = e.get("result")
        good = (e.get("verdict") == "pass"
                and isinstance(result, dict)
                and result.get("outcome") == "unsupported"
                and e.get("selected") == ["check_evidence"]
                and e.get("persistentWrite") is False
                and e.get("scope") == "synthetic_fixture_only")
        if (self.passed, self.exitCode, self.verdict) != (int(good), int(not good), "pass" if good else "fail"):
            raise ValueError("legacy verdict contradicts evidence")
        if type(e.get("modelTokens")) is not int or e["modelTokens"] != self.modelTokens:
            raise ValueError("token count mismatch")
        return self

def unique_pairs(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("duplicate JSON key")
        out[key] = value
    return out

def reject_constant(value):
    raise ValueError("nonfinite JSON constant")

def inherit(raw: bytes):
    if type(raw) is not bytes or not 0 < len(raw) <= 1048576:
        raise ValueError("invalid receipt size")
    obj = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_pairs, parse_constant=reject_constant)
    if not isinstance(obj, dict):
        raise ValueError("receipt must be object")
    for key in ("version", "exitCode", "passed", "expected"):
        if type(obj.get(key)) is not int:
            raise ValueError("noninteger legacy field: " + key)
    digest = obj.get("outputSha256")
    body = {k:v for k,v in obj.items() if k != "outputSha256"}
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    if not isinstance(digest, str) or not digest.isascii() or not hmac.compare_digest(hashlib.sha256(encoded).hexdigest(), digest):
        raise ValueError("legacy seal mismatch")
    validated = LegacyInstrumentReceipt.model_validate(obj)
    return {"originalBytesSha256": hashlib.sha256(raw).hexdigest(),
            "legacySeal": digest, "adapter": "instrument-use@1/read-only-v1",
            "interpretation": validated.model_dump(mode="json"),
            "authority": "none"}
