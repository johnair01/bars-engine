"""Typed runs of the Integrate practice and the Accelerate meta-move. No model calls.

A run carries the five basic moves in order, so asking for either one always asks for the same set.
Sources (council store records) are named on each type. Where a newer record supersedes one, update
the constant and VERSION together.

The mapping of each procedure's steps onto the five moves is a design choice made on 2026-12-24,
not a ruling.
"""
from __future__ import annotations

from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)
Outcome = Literal["success", "partial", "fail", "held"]


class Receipt(BaseModel):
    """Every move logs one, whatever happened (accelerate-practice-003)."""

    model_config = STRICT
    outcome: Outcome
    result: str = Field(min_length=1)
    refs: tuple[str, ...] = ()
    checked_by: str | None = None

    @model_validator(mode="after")
    def _success_shows_something(self) -> "Receipt":
        if self.outcome == "success" and not self.refs:
            raise ValueError("a success names what shows it (refs)")
        return self


class Capacity(BaseModel):
    """What a Grow Up grew. Without one, the build is work, not growth."""

    model_config = STRICT
    name: str = Field(min_length=1)
    line: str = Field(min_length=1, description="a line on the capacity tree, or 'unplaced'")
    who: str = Field(min_length=1)
    before: str = Field(min_length=1)
    now: str = Field(min_length=1)


class Grow(BaseModel):
    model_config = STRICT
    built: tuple[str, ...] = Field(min_length=1)
    receipt: Receipt
    capacity: Capacity | None = None

    @property
    def is_growth(self) -> bool:
        checker = self.receipt.checked_by
        return bool(self.capacity and checker and checker != self.capacity.who)


class Strand(BaseModel):
    model_config = STRICT
    ref: str = Field(min_length=1)
    revision: str = Field(min_length=1)
    purpose: str = Field(min_length=1)
    acceptance: str = Field(min_length=1)


class IntegrateWake(BaseModel):
    """Recover the center and each strand; name the drift or the unrealized shared value."""

    model_config = STRICT
    parent_quest: str = Field(min_length=1)
    milestone: str = Field(min_length=1)
    center: str = Field(min_length=1)
    strands: tuple[Strand, ...] = Field(min_length=2)
    drift_or_value: str = Field(min_length=1)
    receipt: Receipt

    @model_validator(mode="after")
    def _distinct(self) -> "IntegrateWake":
        if len({s.ref for s in self.strands}) != len(self.strands):
            raise ValueError("strands must be different creations")
        return self


class IntegrateOpen(BaseModel):
    """The relationship that would advance the center and every strand. If none, leave them apart."""

    model_config = STRICT
    relationship: str | None = None
    leave_separate_because: str | None = None
    receipt: Receipt

    @model_validator(mode="after")
    def _one_of(self) -> "IntegrateOpen":
        if bool(self.relationship) == bool(self.leave_separate_because):
            raise ValueError("name a relationship, or why they stay separate")
        return self


class IntegrateClean(BaseModel):
    """Preserve identity, provenance, permissions, consent and acceptance; name conflicts."""

    model_config = STRICT
    preserved: tuple[str, ...] = Field(min_length=1)
    conflicts: tuple[str, ...] = ()
    excluded: tuple[str, ...] = ()
    receipt: Receipt


class IntegrateShow(BaseModel):
    """Exercise the composed relationship and return to the parent milestone.

    order, goal and outside_goal come from integrate-ends-wake-up-rounds-ruling-001 ("come up with deft orders
    and align with campaign goals"). Putting them on the Show Up is a design choice, not part of the ruling.
    """

    model_config = STRICT
    level: Literal["composed", "enacted"]
    contribution: str = Field(min_length=1)
    stays_distinct: tuple[str, ...] = ()
    unresolved: tuple[str, ...] = ()
    order: tuple[str, ...] = Field(min_length=1, description="the work in order, each with why it sits there")
    goal: str = Field(min_length=1, description="the campaign goal the order was aligned to")
    outside_goal: tuple[str, ...] = Field(default=(), description="work that serves no active goal, named, not filed under the nearest one")
    next_action: str = Field(min_length=1)
    receipt: Receipt


class IntegrateRun(BaseModel):
    VERSION: ClassVar[int] = 2
    SOURCES: ClassVar[tuple[str, ...]] = (
        "rhizomia-sage-integrating-move-001",
        "rhizomia-integrating-practice-001",
        "accelerate-integrating-ancestor-milestones-ruling-001",
        "integrate-ends-wake-up-rounds-ruling-001",
    )

    model_config = STRICT
    wake_up: IntegrateWake
    open_up: IntegrateOpen
    clean_up: IntegrateClean | None = None
    grow_up: Grow | None = None
    show_up: IntegrateShow

    @model_validator(mode="after")
    def _order(self) -> "IntegrateRun":
        if self.open_up.relationship and self.clean_up is None:
            raise ValueError("composing needs a clean_up that says what is preserved")
        if self.open_up.leave_separate_because and self.grow_up:
            raise ValueError("strands left separate build nothing together")
        return self


class AccelerateWake(BaseModel):
    """Recover the parent milestone, ancestor milestones, the actual constraint and who holds it."""

    model_config = STRICT
    parent_milestone: str = Field(min_length=1)
    ancestor_milestones: tuple[str, ...] = Field(min_length=1)
    constraint: str = Field(min_length=1)
    evidence: tuple[str, ...] = Field(min_length=1)
    held_by: str | None = Field(default=None, description="whoever is already working it")
    receipt: Receipt


class AccelerateOpen(BaseModel):
    """Choose one move. Waiting is allowed when someone already holds the constraint."""

    model_config = STRICT
    decision: Literal["act", "hold"]
    move: str | None = None
    ticket: str | None = None
    resume_when: str | None = None
    receipt: Receipt

    @model_validator(mode="after")
    def _complete(self) -> "AccelerateOpen":
        if self.decision == "act" and not self.move:
            raise ValueError("acting names the move")
        if self.decision == "hold" and not self.resume_when:
            raise ValueError("holding names when to resume")
        return self


class AccelerateClean(BaseModel):
    """Before building: acceptance, specimen, instrument and where the receipt returns."""

    model_config = STRICT
    acceptance: str = Field(min_length=1)
    specimen: str = Field(min_length=1)
    instrument: str = Field(min_length=1)
    instrument_qualified: bool
    receipt_return: str = Field(min_length=1)
    resource_ceiling: str = Field(min_length=1)
    receipt: Receipt


class AccelerateShow(BaseModel):
    model_config = STRICT
    outcome: Outcome
    accepted: tuple[str, ...] = ()
    speedup_claim: str | None = None
    baseline: str | None = None
    continuation: str = Field(min_length=1, description="next move, or why there is none")
    receipt: Receipt

    @model_validator(mode="after")
    def _no_claim_without_baseline(self) -> "AccelerateShow":
        if self.speedup_claim and not self.baseline:
            raise ValueError("no speedup claim without a matched baseline")
        return self


class AccelerateRun(BaseModel):
    VERSION: ClassVar[int] = 1
    SOURCES: ClassVar[tuple[str, ...]] = (
        "accelerate-practice-003",
        "accelerate-integrating-ancestor-milestones-ruling-001",
        "campaign-milestone-accelerate-continuation-gate-001",
    )

    model_config = STRICT
    wake_up: AccelerateWake
    open_up: AccelerateOpen
    clean_up: AccelerateClean | None = None
    grow_up: Grow | None = None
    show_up: AccelerateShow

    @model_validator(mode="after")
    def _order(self) -> "AccelerateRun":
        if self.open_up.decision == "hold":
            if self.clean_up or self.grow_up or self.show_up.outcome != "held":
                raise ValueError("a hold builds nothing and ends held")
            return self
        if self.wake_up.held_by:
            raise ValueError("someone holds this constraint: hold, do not compete")
        if self.clean_up is None:
            raise ValueError("acting needs a clean_up with acceptance and instrument")
        if self.grow_up and not self.clean_up.instrument_qualified:
            raise ValueError("qualify the instrument before building")
        return self
