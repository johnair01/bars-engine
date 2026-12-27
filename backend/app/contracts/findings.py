"""Finding mirrors `Missing` in src/lib/work/inheritance-gate.ts, plus a fifth tier: conformance."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    requirement: str = Field(min_length=1)
    tier: Literal["source", "binding", "runtime", "produced", "conformance"]
    reason: str = Field(min_length=1)
    fix: str = Field(min_length=1)
