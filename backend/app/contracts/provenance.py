"""Provenance shared by every design contract: where a number or picture came from."""
from __future__ import annotations

import hashlib
import json
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True)

Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]

# Principals that may grant approval. A model lane never appears here (tier 4 of the inheritance gate).
AUTHOR_PRINCIPALS: frozenset[str] = frozenset({"wendell"})


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def sha256_of(model: BaseModel) -> str:
    return hashlib.sha256(canonical_json(model.model_dump(mode="json")).encode()).hexdigest()


class SourceRef(BaseModel):
    model_config = STRICT
    record_id: str = Field(min_length=1)
    sha256: Sha256 | None = None
    profile: str | None = None
    scope: tuple[str, ...] = ()


class ImageRef(BaseModel):
    model_config = STRICT
    picture_id: str = Field(min_length=1)
    sha256: Sha256 | None = None
    region: tuple[float, float, float, float] | None = None  # x0,y0,x1,y1 as fractions of the picture
    authority: Literal["approved", "exploratory", "rejected"] = "exploratory"
    approved_by: str | None = None
    scope: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _approval_needs_author(self) -> "ImageRef":
        if self.authority == "approved" and self.approved_by not in AUTHOR_PRINCIPALS:
            raise ValueError("authority 'approved' needs approved_by to be an author principal")
        if self.region is not None:
            x0, y0, x1, y1 = self.region
            if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
                raise ValueError("region must be fractions with x0<x1 and y0<y1 inside 0..1")
        return self


class ContractRef(BaseModel):
    model_config = STRICT
    contract_id: str = Field(min_length=1)
    version: int = Field(ge=1)
    sha256: Sha256 | None = None
