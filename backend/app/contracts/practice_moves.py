"""Typed runs of Integrate, Accelerate, Hero Block and the upstream adjustment. No model calls.

A run carries the five basic moves in order, so asking for either one always asks for the same set.
Sources (council store records) are named on each type. Where a newer record supersedes one, update
the constant and VERSION together.

The mapping of each procedure's steps onto the five moves is a design choice made on 2026-12-24
(Hero Block and the upstream adjustment: 2026-12-25), not a ruling.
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


HandoffState = Literal["accepted", "offered", "blocked", "returned"]
SupportKind = Literal["remove-dependency", "prepare-resources-or-fixtures", "protect-focus", "preserve-context",
                      "ready-downstream-integration"]


class HeroWake(BaseModel):
    """Recover the handoff and its parent milestone. Acceptance is recorded, never presumed."""

    model_config = STRICT
    parent_milestone: str = Field(min_length=1)
    handoff: str = Field(min_length=1, description="the ticket, steer or message that handed the work on")
    handoff_state: HandoffState
    recipient: str = Field(min_length=1)
    recipient_scope: str = Field(min_length=1, description="what they accepted, or 'unknown'")
    receipt: Receipt


class HeroOpen(BaseModel):
    """One bounded complementary action, or deliberate space. The choice names match src/lib/work/hero-block.ts."""

    model_config = STRICT
    choice: Literal["contribute-support", "make-deliberate-space"]
    action: str | None = None
    kind: SupportKind | None = None
    scope_check: str | None = Field(default=None, description="how it stays clear of the recipient's scope")
    space_because: str | None = None
    receipt: Receipt

    @model_validator(mode="after")
    def _one_of(self) -> "HeroOpen":
        support = (self.action, self.kind, self.scope_check)
        if self.choice == "contribute-support" and (not all(support) or self.space_because):
            raise ValueError("support names one action, its kind and the check against the recipient's scope")
        if self.choice == "make-deliberate-space" and (any(support) or not self.space_because):
            raise ValueError("deliberate space names why, and no action")
        return self


class HeroClean(BaseModel):
    """Written before acting: the benefit someone could observe, and what stays the recipient's."""

    model_config = STRICT
    expected_benefit: str = Field(min_length=1)
    stays_recipients: tuple[str, ...] = Field(min_length=1)
    receipt: Receipt


class HeroGrow(BaseModel):
    """Executed support. A proposal or an undelivered draft has no locator and does not count."""

    model_config = STRICT
    delivered_at: str = Field(min_length=1, description="where the recipient can reach it")
    receipt: Receipt


class HeroShow(BaseModel):
    """Support delivered and effect observed are two fields. An effect not yet observable is pending."""

    model_config = STRICT
    support_delivered: str = Field(min_length=1, description="what was delivered, or that space was made")
    observed_effect: Literal["pass", "fail", "unclear", "untested"]
    effect_evidence: tuple[str, ...] = ()
    pending_until: str | None = Field(default=None, description="what observation would settle the effect")
    remaining: tuple[str, ...] = ()
    released: Literal["integrated", "no-longer-useful", "withdrawn"] | None = None
    receipt: Receipt

    @model_validator(mode="after")
    def _effect_is_shown(self) -> "HeroShow":
        settled = self.observed_effect in ("pass", "fail")
        if settled and not self.effect_evidence:
            raise ValueError("pass or fail names the evidence")
        if settled and self.pending_until:
            raise ValueError("a pending effect is untested or unclear, never pass or fail")
        return self


class HeroBlockRun(BaseModel):
    VERSION: ClassVar[int] = 1
    SOURCES: ClassVar[tuple[str, ...]] = (
        "hero-block-practice-001",
        "farm-moves-6-hero-block-run-001",
        "hero-block-and-upstream-adjustment-callable-ruling-001",
        "weapon-bench-acceptance-001",
    )

    model_config = STRICT
    wake_up: HeroWake
    open_up: HeroOpen
    clean_up: HeroClean
    grow_up: HeroGrow | None = None
    show_up: HeroShow

    @model_validator(mode="after")
    def _order(self) -> "HeroBlockRun":
        if self.open_up.choice == "contribute-support" and self.grow_up is None:
            raise ValueError("an action taken names where it was delivered (grow_up)")
        if self.open_up.choice == "make-deliberate-space" and self.grow_up:
            raise ValueError("deliberate space delivers nothing")
        return self


class Signal(BaseModel):
    """One place the board, graph or a rule misled, or left to a hand what the graph could hold."""

    model_config = STRICT
    id: str = Field(min_length=1)
    signal: str = Field(min_length=1, description="the wrong signal")
    evidence: tuple[str, ...] = Field(min_length=1)
    misleads: str = Field(min_length=1, description="who it misleads")


class UpstreamWake(BaseModel):
    model_config = STRICT
    signals: tuple[Signal, ...] = Field(min_length=1)
    receipt: Receipt


class Ranked(BaseModel):
    model_config = STRICT
    id: str = Field(min_length=1)
    reason: str = Field(min_length=1, description="how many sessions it misleads and what it costs")


class UpstreamOpen(BaseModel):
    """The signals in rank order, worst first. The first is the pick."""

    model_config = STRICT
    ranking: tuple[Ranked, ...] = Field(min_length=1)
    receipt: Receipt


class Searched(BaseModel):
    """What the board already holds for a signal, looked up before anything is proposed."""

    model_config = STRICT
    id: str = Field(min_length=1)
    found: Literal["ticketed", "fixed", "new"]
    ref: str | None = Field(default=None, description="the ticket id, or the fix")
    words: tuple[str, ...] = Field(default=(), description="the words searched")

    @model_validator(mode="after")
    def _shown(self) -> "Searched":
        if self.found == "new" and not self.words:
            raise ValueError("'new' names the words searched")
        if self.found != "new" and not self.ref:
            raise ValueError("an existing ticket or fix is named (ref)")
        return self


class UpstreamClean(BaseModel):
    model_config = STRICT
    searches: tuple[Searched, ...] = Field(min_length=1)
    receipt: Receipt


HERE = ("fixed-here", "ticketed-here")


class Line(BaseModel):
    """One row of the report: the fix at source and where it stands."""

    model_config = STRICT
    id: str = Field(min_length=1)
    fix_at_source: str = Field(min_length=1, description="the rule module, tool, skill or contract to change")
    state: Literal["fixed-here", "ticketed-here", "already-ticketed", "already-fixed", "left"]
    locator: str | None = Field(default=None, description="pull request, record or ticket id")
    left_because: str | None = None

    @model_validator(mode="after")
    def _shown(self) -> "Line":
        if self.state == "left" and not self.left_because:
            raise ValueError("an item left names the reason")
        if self.state != "left" and not self.locator:
            raise ValueError("a fixed or ticketed item names its pull request, record or ticket")
        return self


class UpstreamShow(BaseModel):
    model_config = STRICT
    lines: tuple[Line, ...] = Field(min_length=1)
    nothing_new: str | None = Field(default=None, description="stated when every item was already ticketed or fixed")
    receipt: Receipt


class UpstreamAdjustmentRun(BaseModel):
    VERSION: ClassVar[int] = 1
    SOURCES: ClassVar[tuple[str, ...]] = ("hero-block-and-upstream-adjustment-callable-ruling-001",)

    model_config = STRICT
    wake_up: UpstreamWake
    open_up: UpstreamOpen
    clean_up: UpstreamClean
    grow_up: Grow | None = None
    show_up: UpstreamShow

    @model_validator(mode="after")
    def _order(self) -> "UpstreamAdjustmentRun":
        ids = [s.id for s in self.wake_up.signals]
        if len(set(ids)) != len(ids):
            raise ValueError("each signal has its own id")
        found = {s.id: s.found for s in self.clean_up.searches}
        for name, got in (("ranking", [r.id for r in self.open_up.ranking]), ("searches", list(found)),
                          ("lines", [line.id for line in self.show_up.lines])):
            if sorted(got) != sorted(ids):
                raise ValueError(f"{name} covers every signal once")
        for line in self.show_up.lines:
            if line.state.startswith("already-") and found[line.id] != line.state.removeprefix("already-"):
                raise ValueError("an 'already' state matches what the search found")
        acted = [line for line in self.show_up.lines if line.state in HERE]
        if len(acted) > 1:
            raise ValueError("one item is fixed or ticketed per call")
        if acted and self.grow_up is None:
            raise ValueError("the item acted on has a grow_up that says what was built or posted")
        if not acted and (self.grow_up or "new" in found.values() or not self.show_up.nothing_new):
            raise ValueError("act on one item, unless every item was already ticketed or fixed and the run says so")
        return self
