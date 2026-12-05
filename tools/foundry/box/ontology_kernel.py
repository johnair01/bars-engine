"""Candidate semantic boundary models; validation never grants authority."""
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator, field_validator

Digest = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Commit = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{40}$")]
Identity = Annotated[str, StringConstraints(min_length=1, max_length=256)]
Count = Annotated[int, Field(ge=0)]

class Contract(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True, allow_inf_nan=False)
    version: Literal[1] = 1

    @field_validator("version", mode="before")
    @classmethod
    def exact_version(cls, value):
        if type(value) is not int or value != 1:
            raise ValueError("version must be integer 1")
        return value

class ArtifactRef(Contract):
    sha256: Digest
    bytes: Count
    mediaType: Literal["application/json", "text/plain", "text/html", "image/png", "text/javascript", "text/x-python"]
    sourceId: Identity

class InstrumentRef(Contract):
    registry: Identity
    commit: Commit
    bundleSha256: Digest

class AssertionResult(Contract):
    id: Identity
    passed: bool
    evidence: tuple[Digest, ...] = ()

class QualificationReceipt(Contract):
    experimentId: Identity
    executionReceiptSha256: Digest
    assertions: tuple[AssertionResult, ...] = Field(min_length=1)
    verdict: Literal["pass", "fail"]
    modelTokens: Count

    @model_validator(mode="after")
    def consistent(self):
        if len({a.id for a in self.assertions}) != len(self.assertions):
            raise ValueError("duplicate assertion identity")
        if (self.verdict == "pass") != all(a.passed for a in self.assertions):
            raise ValueError("verdict contradicts assertions")
        return self

class Finding(Contract):
    qualificationReceiptSha256: Digest
    conclusion: Annotated[str, StringConstraints(min_length=1, max_length=8192)]
    disposition: Literal["supported", "unsupported", "inconclusive"]
    evidence: tuple[Digest, ...] = Field(min_length=1)
    unknowns: tuple[str, ...] = ()
