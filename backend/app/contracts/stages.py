"""Stage events: brief -> generate_preflight -> generated -> assembled -> verified -> author_approved."""
from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

from .provenance import AUTHOR_PRINCIPALS, ImageRef, Sha256

STRICT = ConfigDict(extra="forbid", frozen=True)
STAGES = ("brief", "generate_preflight", "generated", "assembled", "verified", "author_approved")


class _Event(BaseModel):
    model_config = STRICT
    contract_id: str = Field(min_length=1)
    contract_sha: Sha256
    inputs: tuple[ImageRef, ...] = ()


class Brief(_Event):
    stage: Literal["brief"] = "brief"


class GeneratePreflight(_Event):
    stage: Literal["generate_preflight"] = "generate_preflight"
    refs_retrieved: bool
    constraints_conflict_free: bool
    views_typed: bool

    @model_validator(mode="after")
    def _all_true(self) -> "GeneratePreflight":
        if not (self.refs_retrieved and self.constraints_conflict_free and self.views_typed):
            raise ValueError("preflight must pass all three checks before any spend")
        return self


class Generated(_Event):
    stage: Literal["generated"] = "generated"
    provider: str = Field(min_length=1)
    model: str = Field(min_length=1)
    seed: int
    output_sha256: Sha256


class Assembled(_Event):
    stage: Literal["assembled"] = "assembled"
    output_sha256: Sha256


class Verified(_Event):
    stage: Literal["verified"] = "verified"
    output_sha256: Sha256
    measured: dict[str, float] = {}
    passed: bool


class AuthorApproved(_Event):
    stage: Literal["author_approved"] = "author_approved"
    approved_by: str
    output_sha256: Sha256

    @model_validator(mode="after")
    def _author_only(self) -> "AuthorApproved":
        if self.approved_by not in AUTHOR_PRINCIPALS:
            raise ValueError("only an author principal produces author_approved")
        return self


StageEvent = Annotated[
    Union[Brief, GeneratePreflight, Generated, Assembled, Verified, AuthorApproved], Field(discriminator="stage")
]
EventAdapter: TypeAdapter[StageEvent] = TypeAdapter(StageEvent)


class StageLog(BaseModel):
    """An ordered run. A later stage cannot appear without the earlier receipt, and every event names the same contract sha."""

    model_config = STRICT
    events: tuple[StageEvent, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _transitions(self) -> "StageLog":
        for i, e in enumerate(self.events):
            if e.stage != STAGES[i]:
                have = ", ".join(x.stage for x in self.events[:i]) or "nothing"
                raise ValueError(f"stage {e.stage!r} at step {i} needs {STAGES[i]!r} first (have: {have})")
        first = self.events[0]
        for e in self.events:
            if (e.contract_id, e.contract_sha) != (first.contract_id, first.contract_sha):
                raise ValueError("events name different contract ids or shas")
        outs = {getattr(e, "output_sha256") for e in self.events if hasattr(e, "output_sha256")}
        if len(outs) > 1:
            raise ValueError("generated, assembled, verified and approved events name different outputs")
        v = next((e for e in self.events if isinstance(e, Verified)), None)
        if v is not None and not v.passed and any(isinstance(e, AuthorApproved) for e in self.events):
            raise ValueError("author_approved cannot follow a failed verification")
        return self
