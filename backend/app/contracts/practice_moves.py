"""Typed runs of Integrate, Accelerate, Hero Block, the upstream adjustment, capacity intake and Implementation. No model calls.

A run carries the five basic moves in order, so asking for either one always asks for the same set.
Sources (council store records) are named on each type. Where a newer record supersedes one, update
the constant and VERSION together.

The mapping of each procedure's steps onto the five moves is a design choice made on 2026-12-24
(Hero Block and the upstream adjustment: 2026-12-25), not a ruling. What each move makes is a ruling
(basic-moves-outputs-ruling-001, 2026-12-26; the list is schemas/moves/move-outputs.json): a Grow Up makes a
capability and builds happen in Show Up. Runs written before it kept their builds on `grow_up`. They still read back,
unchanged, with `read_back(Model, data)`; a new run is refused that shape.
"""
from __future__ import annotations

from typing import Any, ClassVar, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)
Outcome = Literal["success", "partial", "fail", "held"]
Run = TypeVar("Run", bound=BaseModel)
READ_BACK = {"read_back": True}


def read_back(model: type[Run], data: Any) -> Run:
    """Read a run stored before 2026-12-26, whose builds sit on its Grow Up. For reading only: never for a new run."""
    return model.model_validate(data, context=READ_BACK)


def _reading_back(info: ValidationInfo) -> bool:
    return bool(info.context and info.context.get("read_back"))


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
    """What a Grow Up makes. It is qualified once someone other than the grower has checked it."""

    model_config = STRICT
    name: str = Field(min_length=1)
    line: str = Field(min_length=1, description="a line on the capacity tree, or 'unplaced'")
    who: str = Field(min_length=1)
    before: str = Field(min_length=1)
    now: str = Field(min_length=1)


class Grow(BaseModel):
    """A capability, fed to a face. `built` holds the builds of runs written before 2026-12-26 and takes no new ones."""

    model_config = STRICT
    capacity: Capacity | None = None
    receipt: Receipt
    built: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _a_capability(self, info: ValidationInfo) -> "Grow":
        if _reading_back(info):
            if not (self.capacity or self.built):
                raise ValueError("an old grow_up names what it built or grew")
            return self
        if self.built:
            raise ValueError("a build belongs to show_up (made); grow_up names a capacity")
        if self.capacity is None:
            raise ValueError("grow_up names the capacity it grew")
        return self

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
    made: tuple[str, ...] = Field(default=(), description="what was composed, and where it is")
    stays_distinct: tuple[str, ...] = ()
    unresolved: tuple[str, ...] = ()
    order: tuple[str, ...] = Field(min_length=1, description="the work in order, each with why it sits there")
    goal: str = Field(min_length=1, description="the campaign goal the order was aligned to")
    outside_goal: tuple[str, ...] = Field(default=(), description="work that serves no active goal, named, not filed under the nearest one")
    next_action: str = Field(min_length=1)
    receipt: Receipt


class IntegrateRun(BaseModel):
    VERSION: ClassVar[int] = 3
    SOURCES: ClassVar[tuple[str, ...]] = (
        "rhizomia-sage-integrating-move-001",
        "rhizomia-integrating-practice-001",
        "accelerate-integrating-ancestor-milestones-ruling-001",
        "integrate-ends-wake-up-rounds-ruling-001",
        "basic-moves-outputs-ruling-001",
    )

    model_config = STRICT
    wake_up: IntegrateWake
    open_up: IntegrateOpen
    clean_up: IntegrateClean | None = None
    grow_up: Grow | None = None
    show_up: IntegrateShow

    @model_validator(mode="after")
    def _order(self, info: ValidationInfo) -> "IntegrateRun":
        if self.open_up.relationship and self.clean_up is None:
            raise ValueError("composing needs a clean_up that says what is preserved")
        built = self.show_up.made or (self.grow_up.built if self.grow_up else ())
        if self.open_up.leave_separate_because and built:
            raise ValueError("strands left separate build nothing together")
        if self.open_up.relationship and not built and not _reading_back(info):
            raise ValueError("composing strands is a Show Up: show_up names what was composed (made)")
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
    made: tuple[str, ...] = Field(default=(), description="the slice built, and where it is")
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
    VERSION: ClassVar[int] = 2
    SOURCES: ClassVar[tuple[str, ...]] = (
        "accelerate-practice-003",
        "accelerate-integrating-ancestor-milestones-ruling-001",
        "campaign-milestone-accelerate-continuation-gate-001",
        "basic-moves-outputs-ruling-001",
    )

    model_config = STRICT
    wake_up: AccelerateWake
    open_up: AccelerateOpen
    clean_up: AccelerateClean | None = None
    grow_up: Grow | None = None
    show_up: AccelerateShow

    @model_validator(mode="after")
    def _order(self, info: ValidationInfo) -> "AccelerateRun":
        built = self.show_up.made or (self.grow_up.built if self.grow_up else ())
        if self.open_up.decision == "hold":
            if self.clean_up or self.grow_up or built or self.show_up.outcome != "held":
                raise ValueError("a hold builds nothing and ends held")
            return self
        if self.wake_up.held_by:
            raise ValueError("someone holds this constraint: hold, do not compete")
        if self.clean_up is None:
            raise ValueError("acting needs a clean_up with acceptance and instrument")
        if built and not self.clean_up.instrument_qualified:
            raise ValueError("qualify the instrument before building")
        if self.show_up.outcome == "success" and not built and not _reading_back(info):
            raise ValueError("a success names what it made (show_up.made)")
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
    """Support delivered, as runs before 2026-12-26 kept it. Delivery is now on the Show Up (`delivered_at`)."""

    model_config = STRICT
    delivered_at: str = Field(min_length=1, description="where the recipient can reach it")
    receipt: Receipt


class HeroShow(BaseModel):
    """Support delivered and effect observed are two fields. An effect not yet observable is pending."""

    model_config = STRICT
    support_delivered: str = Field(min_length=1, description="what was delivered, or that space was made")
    delivered_at: str | None = Field(default=None, min_length=1, description="where the recipient can reach it; a proposal or undelivered draft has none")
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
    VERSION: ClassVar[int] = 2
    SOURCES: ClassVar[tuple[str, ...]] = (
        "hero-block-practice-001",
        "farm-moves-6-hero-block-run-001",
        "hero-block-and-upstream-adjustment-callable-ruling-001",
        "weapon-bench-acceptance-001",
        "basic-moves-outputs-ruling-001",
    )

    model_config = STRICT
    wake_up: HeroWake
    open_up: HeroOpen
    clean_up: HeroClean
    grow_up: Grow | HeroGrow | None = None
    show_up: HeroShow

    @model_validator(mode="after")
    def _order(self, info: ValidationInfo) -> "HeroBlockRun":
        old = isinstance(self.grow_up, HeroGrow)
        if old and not _reading_back(info):
            raise ValueError("delivery is a Show Up: name it in show_up.delivered_at")
        delivered = self.show_up.delivered_at or (old and self.grow_up.delivered_at)
        if self.open_up.choice == "contribute-support" and not delivered:
            raise ValueError("an action taken names where it was delivered (show_up.delivered_at)")
        if self.open_up.choice == "make-deliberate-space" and delivered:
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
    state: Literal["fixed-here", "ticketed-here", "already-ticketed", "already-fixed"]
    locator: str = Field(min_length=1, description="pull request, record or ticket id")


class UpstreamShow(BaseModel):
    model_config = STRICT
    lines: tuple[Line, ...] = Field(min_length=1)
    nothing_new: str | None = Field(default=None, description="stated when every item was already ticketed or fixed")
    receipt: Receipt


class UpstreamAdjustmentRun(BaseModel):
    VERSION: ClassVar[int] = 2
    SOURCES: ClassVar[tuple[str, ...]] = ("hero-block-and-upstream-adjustment-callable-ruling-001", "basic-moves-outputs-ruling-001")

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
            if (found[line.id] == "new") != (line.state in HERE):
                raise ValueError("every new item is fixed or ticketed in this call; none is left for later")
        acted = [line for line in self.show_up.lines if line.state in HERE]
        # What was built or posted is each line's locator, on the Show Up. A Grow Up is there only when a capacity grew.
        if not acted and not self.show_up.nothing_new:
            raise ValueError("with nothing new, the run says so")
        return self


# ── Capacity intake: the Skill Librarian takes in a request for a capacity the tree lacks ──────────────────────────────
#
# One request, the five moves, one verdict. The verdict is worked out from what the moves found, in a fixed order, and the
# Show Up must name that verdict: a request with no case goes back, a build's excuse or a rank is declined, a copy folds
# into the node it copies, a tool or procedure goes to the library under a line, and only a checked capacity that copies
# nothing is admitted to the tree under 'unplaced'. Three matching cases go to the term pass instead, because a line only
# comes from there (capacity-lines-trunk-and-emergence-ruling-001).

TREE_LINES = ("emotional", "somatic", "interpretive", "epistemic", "relational", "integrity", "strategic", "creative",
              "narrative_agency", "helping", "stewardship", "authorship", "collective", "systemic_participation",
              "rest_refusal_release")
Verdict = Literal["return", "decline", "fold", "library", "admit", "term-pass"]
JUNK_TESTS = ("has-a-case", "checked-by-another", "not-a-build-excuse", "carries-no-rank", "not-a-tool-or-procedure")


class IntakeCase(BaseModel):
    """One time the capacity was missing or used: what happened, who did it, who checked it."""

    model_config = STRICT
    ref: str = Field(min_length=1, description="a record, move, ticket or file version that shows it")
    happened: str = Field(min_length=1)
    doer: str = Field(min_length=1)
    checked_by: str | None = None


class IntakeRequest(BaseModel):
    model_config = STRICT
    id: str = Field(min_length=1, description="the request's ticket or BAR")
    capacity: str = Field(min_length=1, description="the capacity, in the asker's words")
    asked_by: str = Field(min_length=1)
    cases: tuple[IntakeCase, ...] = ()


class IntakeWake(BaseModel):
    """The request taken whole, and the tree and library read at a named version."""

    model_config = STRICT
    request: IntakeRequest
    tree_sha: str = Field(min_length=8)
    library_read: tuple[str, ...] = Field(min_length=1, description="the library records or kits read")
    receipt: Receipt


class IntakeMatch(BaseModel):
    model_config = STRICT
    node: str = Field(min_length=1)
    where: Literal["line", "unplaced", "not-yet-placed", "library"]
    fit: Literal["same", "near", "none"]
    why: str = Field(min_length=1)


class IntakeOpen(BaseModel):
    """What the tree and the library already hold, searched before anything is proposed."""

    model_config = STRICT
    words: tuple[str, ...] = Field(min_length=1, description="the words searched")
    matches: tuple[IntakeMatch, ...] = ()
    receipt: Receipt


class JunkTest(BaseModel):
    model_config = STRICT
    test: Literal["has-a-case", "checked-by-another", "not-a-build-excuse", "carries-no-rank", "not-a-tool-or-procedure"]
    passed: bool
    evidence: str = Field(min_length=1)


class IntakeClean(BaseModel):
    """The five tests that keep junk off the tree, each run once."""

    model_config = STRICT
    tests: tuple[JunkTest, ...]
    receipt: Receipt

    @model_validator(mode="after")
    def _every_test_once(self) -> "IntakeClean":
        if sorted(t.test for t in self.tests) != sorted(JUNK_TESTS):
            raise ValueError("clean_up runs each of the five tests once: " + ", ".join(JUNK_TESTS))
        return self

    def passed(self, test: str) -> bool:
        return next(t.passed for t in self.tests if t.test == test)


class IntakeShow(BaseModel):
    model_config = STRICT
    verdict: Verdict
    into: str | None = Field(default=None, description="fold: the node it copies; library: the line it goes under")
    reason: str = Field(min_length=1, description="what the asker reads, in plain words")
    receipt: Receipt


class CapacityIntakeRun(BaseModel):
    VERSION: ClassVar[int] = 1
    SOURCES: ClassVar[tuple[str, ...]] = ("skill-library-librarian-request-game-contract-001",
                                          "capacity-tree-clean-up-001", "tool-shed-lines-grain-ruling-001",
                                          "capacity-lines-trunk-and-emergence-ruling-001",
                                          "grow-up-needs-skill-tree-ruling-001",
                                          "grow-up-needs-critical-mass-of-compost-ruling-001")

    model_config = STRICT
    wake_up: IntakeWake
    open_up: IntakeOpen
    clean_up: IntakeClean
    grow_up: Grow | None = None
    show_up: IntakeShow

    @property
    def verdict(self) -> Verdict:
        """The verdict the moves add up to, in the fixed order."""
        clean = self.clean_up
        if not clean.passed("has-a-case"):
            return "return"
        if not (clean.passed("not-a-build-excuse") and clean.passed("carries-no-rank")):
            return "decline"
        if any(m.fit == "same" for m in self.open_up.matches):
            return "fold"
        if not clean.passed("not-a-tool-or-procedure"):
            return "library"
        if not clean.passed("checked-by-another"):
            return "return"
        return "term-pass" if len(self.wake_up.request.cases) >= 3 else "admit"

    @model_validator(mode="after")
    def _verdict_follows(self) -> "CapacityIntakeRun":
        cases = self.wake_up.request.cases
        clean = self.clean_up
        if clean.passed("has-a-case") != bool(cases):
            raise ValueError("has-a-case passes exactly when the request carries a case")
        checked = any(c.checked_by and c.checked_by != c.doer for c in cases)
        if clean.passed("checked-by-another") != checked:
            raise ValueError("checked-by-another passes exactly when a case was checked by someone other than its doer")
        same = [m.node for m in self.open_up.matches if m.fit == "same"]
        if len(same) > 1:
            raise ValueError("a request copies one node at most; two 'same' matches are two requests")
        show = self.show_up
        if show.verdict != self.verdict:
            raise ValueError(f"show_up names '{show.verdict}' but the moves add up to '{self.verdict}'")
        if show.verdict == "fold" and show.into != same[0]:
            raise ValueError("a fold names the node it copies (into)")
        if show.verdict == "library" and show.into not in TREE_LINES:
            raise ValueError("a library verdict names the one line the practice goes under (into)")
        if show.verdict in ("return", "decline", "admit", "term-pass") and show.into:
            raise ValueError(f"'{show.verdict}' goes nowhere but the asker, the tree's unplaced list or the term pass")
        return self


# ── Implementation: bounded production inside a Show Up ──────────────────────────────────────────────────────────────
#
# Not a sixth move. src/lib/work/implementation-run.ts holds the same shape for the lane checkpoint, which also checks a
# run against what the server stored. Both sides pass backend/tests/test_contracts/fixtures/implementation_runs.json.

BasicMove = Literal["wakeUp", "openUp", "cleanUp", "growUp", "showUp"]


class ImplementationUsage(BaseModel):
    """Usage, in the units the budget declares. The worker reports it; nothing here meters it."""

    model_config = STRICT
    seconds: int = Field(ge=0, strict=True)
    compute_units: int = Field(ge=0, strict=True)
    cost_minor: int = Field(ge=0, strict=True)


class ImplementationBudget(ImplementationUsage):
    max_rounds: int = Field(gt=0, strict=True)
    compute_unit: str = Field(min_length=1)
    currency: str = Field(pattern=r"^[A-Z]{3}$")


class ImplementationTarget(BaseModel):
    """The surface production may change: a repository, and files or folders in it (a folder ends with /)."""

    model_config = STRICT
    repo: str = Field(min_length=1)
    paths: tuple[str, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _plain_paths(self) -> "ImplementationTarget":
        if not all(_plain(p) for p in self.paths):
            raise ValueError("a target path is relative to the repository and has no . or .. part")
        return self

    def holds(self, path: str) -> bool:
        return _plain(path) and any(path == p or path.startswith(p if p.endswith("/") else f"{p}/") for p in self.paths)


def _plain(path: str) -> bool:
    parts = path.removesuffix("/").split("/")
    return "\\" not in path and all(part not in ("", ".", "..") for part in parts)


class ImplementationAction(BaseModel):
    """A child basic move that was played, never one proposed. `receipt_id` is its log_move record."""

    model_config = STRICT
    move: BasicMove
    receipt_id: str = Field(min_length=1)
    receipt: Receipt

    @model_validator(mode="after")
    def _evidence(self) -> "ImplementationAction":
        if not self.receipt.refs:
            raise ValueError("each executed action needs evidence")
        return self


class ImplementationRound(BaseModel):
    """One production iteration: the artifact changed, on the target, by an aligned action. Not a message or a plan."""

    model_config = STRICT
    before: str = Field(min_length=1)
    after: str = Field(min_length=1)
    touched: tuple[str, ...] = Field(min_length=1)
    actions: tuple[ImplementationAction, ...] = Field(min_length=1)
    usage: ImplementationUsage

    @model_validator(mode="after")
    def _produced(self) -> "ImplementationRound":
        if self.before == self.after:
            raise ValueError("a round that left the artifact as it was is not a production round")
        if not any(a.move == "showUp" for a in self.actions):
            raise ValueError("production is a Show Up: the round has a showUp action")
        return self


class ImplementationRun(BaseModel):
    """Bounded, recursive production within a Show Up. It ends by returning to its parent, never by accepting itself."""

    VERSION: ClassVar[int] = 1
    SOURCES: ClassVar[tuple[str, ...]] = (
        "rhizomia-implementation-practice-002",
        "rhizomia-qualifying-practice-001",
        "implement-show-up-placement-ratchet-001",
        "implement-show-up-pydantic-candidate-001",
    )

    model_config = STRICT
    parent_move: Literal["showUp"]
    parent_ticket: str = Field(min_length=1)
    parent_target: str = Field(min_length=1, description="the parent quest or milestone")
    desired_creation: str = Field(min_length=1)
    acceptance: tuple[str, ...] = Field(min_length=1)
    residual: str = Field(min_length=1)
    trigger: Literal["creation-aligned-action", "implementation-request", "qualification-residual"]
    qualification_receipt: str | None = Field(default=None, min_length=1, description="the Qualifying receipt that returned the residual")
    authority: tuple[str, ...] = Field(min_length=1)
    target: ImplementationTarget
    inherited_capacity: tuple[str, ...] = ()
    initial_checkpoint: str = Field(min_length=1)
    budget: ImplementationBudget
    previous_run_receipt: str | None = Field(default=None, min_length=1)
    prior_rounds: tuple[ImplementationRound, ...] = ()
    rounds: tuple[ImplementationRound, ...] = ()
    exit: Literal["ready-for-qualification", "obstructed", "scope-changed", "budget-exhausted"]
    exit_detail: str = Field(min_length=1)
    exit_evidence: tuple[str, ...] = Field(min_length=1)
    next_round_estimate: ImplementationUsage | None = None

    @model_validator(mode="after")
    def _bounded_history(self) -> "ImplementationRun":
        if (self.trigger == "qualification-residual") != bool(self.qualification_receipt):
            raise ValueError("a qualification residual names its qualification_receipt, and nothing else does")
        if self.prior_rounds and not self.previous_run_receipt:
            raise ValueError("inherited rounds name the run they came from (previous_run_receipt)")
        history = self.prior_rounds + self.rounds
        if len(history) > self.budget.max_rounds:
            raise ValueError("production round budget exceeded")
        dimensions = ("seconds", "compute_units", "cost_minor")
        used = {key: sum(getattr(r.usage, key) for r in history) for key in dimensions}
        if any(used[key] > getattr(self.budget, key) for key in dimensions):
            raise ValueError("resource budget exceeded")
        checkpoint = self.initial_checkpoint
        receipts: set[str] = set()
        for done in history:
            if done.before != checkpoint:
                raise ValueError("checkpoint history is discontinuous")
            checkpoint = done.after
            if not all(self.target.holds(p) for p in done.touched):
                raise ValueError("a round touched a path outside the target")
            for action in done.actions:
                if action.receipt_id in receipts:
                    raise ValueError("executed action receipt repeated")
                receipts.add(action.receipt_id)
        if self.exit == "ready-for-qualification":
            if not self.rounds:
                raise ValueError("production readiness requires a new executed round")
            last = [a for a in self.rounds[-1].actions if a.move == "showUp"][-1]
            if last.receipt.outcome != "success":
                raise ValueError("production readiness requires the last showUp to have succeeded")
        if self.exit == "budget-exhausted":
            capped = len(history) == self.budget.max_rounds
            overrun = self.next_round_estimate is not None and any(
                used[key] + getattr(self.next_round_estimate, key) > getattr(self.budget, key) for key in dimensions
            )
            if not (capped or overrun):
                raise ValueError("budget exhaustion requires a reached cap or next-round overrun")
        return self
