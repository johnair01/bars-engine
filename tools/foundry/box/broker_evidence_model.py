"""Candidate read-only adapter; never used to authorize completion."""
import hashlib
import json
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from ontology_kernel import Digest, Commit, Count, Identity
from legacy_evidence import unique_pairs, reject_constant
from execution_evidence import seal_receipt

class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)

class Stream(Strict):
    text: str
    bytes: Count
    capturedBytes: Annotated[int, Field(ge=0, le=1048576)]
    truncated: bool
    sha256: Digest

    @model_validator(mode="after")
    def consistent(self):
        if self.capturedBytes > self.bytes or self.truncated != (self.bytes > self.capturedBytes):
            raise ValueError("stream counts contradict truncation")
        return self

class Streams(Strict):
    stdout: Stream
    stderr: Stream

class Recovery(Strict):
    reason: Literal["broker interrupted"]
    logsAvailable: Literal[False]

class BrokerEvidence(Strict):
    backend: Literal["podman"]
    outcome: Literal["succeeded","failed","timeout","cancelled","infrastructure_error"]
    exitCode: int | None
    cleanupConfirmed: Literal[True]
    streams: Streams | None
    recovery: Recovery | None = None
    jobId: Identity
    claimant: Identity
    attempt: Annotated[int, Field(ge=1)]
    commit: Commit
    requestFingerprint: Digest
    image: Annotated[str, StringConstraints(pattern=r"^[a-z0-9./:_-]+@sha256:[a-f0-9]{64}$")]
    supervisorReceiptSha256: Digest
    receiptSha256: Digest

    @model_validator(mode="after")
    def consistent(self):
        if self.recovery is not None:
            if self.outcome != "infrastructure_error" or self.streams is not None or self.exitCode is not None:
                raise ValueError("invalid recovery receipt")
        elif self.streams is None:
            raise ValueError("missing stream evidence")
        if self.outcome == "succeeded" and self.exitCode != 0:
            raise ValueError("success requires zero exit code")
        if self.outcome == "failed" and self.exitCode in (None,0):
            raise ValueError("failure requires nonzero exit code")
        return self

def inherit_broker(raw: bytes):
    if type(raw) is not bytes or not 0 < len(raw) <= 1048576:
        raise ValueError("invalid receipt size")
    obj = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_pairs, parse_constant=reject_constant)
    if not isinstance(obj, dict) or obj.get("cleanupConfirmed") is not True:
        raise ValueError("invalid cleanup evidence")
    if "recovery" in obj and (not isinstance(obj["recovery"],dict) or obj["recovery"].get("logsAvailable") is not False):
        raise ValueError("invalid recovery evidence")
    outer = {k:v for k,v in obj.items() if k != "receiptSha256"}
    if seal_receipt(outer)["receiptSha256"] != obj.get("receiptSha256"):
        raise ValueError("broker seal mismatch")
    binding = {"jobId","claimant","attempt","commit","requestFingerprint","image","supervisorReceiptSha256"}
    supervisor = {k:v for k,v in outer.items() if k not in binding}
    if seal_receipt(supervisor)["receiptSha256"] != obj.get("supervisorReceiptSha256"):
        raise ValueError("supervisor seal mismatch")
    validated = BrokerEvidence.model_validate(obj)
    return {"originalBytesSha256":hashlib.sha256(raw).hexdigest(),
            "legacySeal":obj["receiptSha256"],"adapter":"broker/read-only-v1",
            "interpretation":validated.model_dump(mode="json",exclude_unset=True),
            "authority":"none"}
