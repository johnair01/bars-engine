"""Campaign, adventure and milestone as typed documents.

Wendell, 2026-12-22: campaigns "have milestones", "are composed of adventures", "The adventures are strings of quests",
"A quest is an attempt to complete a milestone", "a campaign is a creation", "The external desire of the heroes two
journeys", "Finite and infinite campaigns I think resolves this. Jira's epic"
(records/campaign-definition-author-ruling-001). How the two kinds end is Claude's reading: a finite campaign has a
finish line other people can see, and an infinite one is played on and has none.

Milestones come from two places. From the creation: what has to be true before it exists ("Yes that works for me"). He
also wants "a set of truths that this can connect to", reached by asking the same question of "the counterfactual of the
beliefs" (Wendell, 2026-12-22, records/milestones-from-truths-001). From play: "One adventure can serve multiple milestones", "Baseball rules
apply for repeated hits. 3 strikes and a blocker exists and blockers are emergent milestones" (Wendell, 2026-12-22).

Each truth is asked both ways ("Let's ask both about the truth"), "milestones should all have AQAL applied as part of
their maturity", and "What where when gives milestones an address" (Wendell, 2026-12-22,
records/milestones-aqal-address-001). `Milestone.owes` lists what is still to fill in; a new milestone may owe all of it.

This file is what a campaign writes down. How one of its milestones moves from proposed to achieved, and who may move it,
is campaign_milestones.py, and `milestone_record` is the one way from here to there.
"""
from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from . import campaign_milestones
from .provenance import STRICT

Domain = Literal["GATHERING_RESOURCES", "DIRECT_ACTION", "RAISE_AWARENESS", "SKILLFUL_ORGANIZING"]
CampaignKind = Literal["finite", "infinite"]
Custody = Literal["personal", "public"]  # campaign_milestones.py; who accepts its milestones
MilestoneOrigin = Literal["creation", "blocker"]
STRIKES = 3
TruthId = Literal["good_enough", "worthy", "belong", "significant", "ready", "capable"]
# Each truth is the opposite of one self-sabotaging belief: (reservation id in bar-cultivation.json, the truth).
TRUTHS: dict[TruthId, tuple[str, str]] = {
    "good_enough": ("not_good_enough", "I'm good enough"),
    "worthy": ("not_worthy", "I'm worthy"),
    "belong": ("dont_belong", "I belong"),
    "significant": ("insignificant", "I'm significant"),
    "ready": ("not_ready", "I'm ready"),
    "capable": ("not_capable", "I'm capable"),
}
# The two questions asked of each truth. One finds what earns it, the other what shows it is already so.
TRUTH_QUESTIONS = {
    "earns": "What would have to be true for me to be able to say: {truth}?",
    "shows": "If this is already so, what would be true here: {truth}?",
}
Quadrant = Literal["UL", "UR", "LL", "LR"]
QUADRANTS: dict[Quadrant, str] = {  # world-grammar.md, question 1b
    "UL": "inside me",
    "UR": "in my body or what I do",
    "LL": "between me and other people",
    "LR": "in a system, money or a structure",
}
Altitude = Literal["magenta", "red", "amber", "orange", "green", "teal"]  # council/faces.yaml, six-faces-council
Environment = Literal["forest", "mountain", "plains", "cave", "lake", "ocean"]  # world-grammar.md, world-grammar-3
CampaignEnding = Literal["claimed", "released", "composted"]  # world-grammar.md, The four scales


class Actor(BaseModel):
    model_config = STRICT
    kind: Literal["player", "agent"]
    id: str = Field(min_length=1)


class Creation(BaseModel):
    """The external desire: what the campaign makes and, in a finite campaign, what anyone could see once it exists."""

    model_config = STRICT
    what: str = Field(min_length=1)
    finish_line: str | None = Field(default=None, min_length=1)


class Aqal(BaseModel):
    """One milestone read from the four quadrants. They are views of the same event, so a full reading has all four.

    `quadrant` and `altitude` name its building, "a category of work", and the campaign's creator decides them
    (records/spec-as-map-commons-anchor-ruling-005 and -007). Lines, states and types stay empty without evidence. The
    altitude is the type of work, never a person's level.
    """

    model_config = STRICT
    views: dict[Quadrant, str] = Field(default_factory=dict)
    quadrant: Quadrant | None = None
    altitude: Altitude | None = None
    lines: tuple[str, ...] = ()
    states: tuple[str, ...] = ()
    types: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _views(self) -> "Aqal":
        if any(not v.strip() for v in self.views.values()):
            raise ValueError("a quadrant that has not been read is left out, not left blank")
        return self


class Place(BaseModel):
    """Where a milestone happens. The environment follows a feeling, so only the player supplies it."""

    model_config = STRICT
    name: str = Field(min_length=1)
    environment: Environment | None = None


class CampaignVibeulon(BaseModel):
    """The campaign's own vibeulon: "Each campaign has the option of having its own aesthetic vibeulon" (Wendell,
    2026-12-30, board row commons-craft-earn-q-1). It changes how the vibeulon looks, never what earns one or how many."""

    model_config = STRICT
    name: str = Field(min_length=1)
    look: str | None = Field(default=None, min_length=1)  # a reference to its picture or asset


class Milestone(BaseModel):
    """What a quest attempts. A completed quest does not by itself meet its milestone, so `met` cites evidence."""

    model_config = STRICT
    milestone_id: str = Field(min_length=1)
    done_when: str = Field(min_length=1)
    metric: str | None = Field(default=None, min_length=1)
    target: float | None = Field(default=None, gt=0)
    deadline: date | None = None
    met: str | None = Field(default=None, min_length=1)
    accepted_by: str | None = Field(default=None, min_length=1)  # the steward who accepted the evidence in `met`
    origin: MilestoneOrigin = "creation"
    strikes: tuple[str, ...] = ()  # the attempts that made a blocker
    truths: tuple[TruthId, ...] = ()  # what it answers; never a record of which belief a player holds
    aqal: Aqal = Field(default_factory=Aqal)
    where: Place | None = None
    after: tuple[str, ...] = ()  # milestones that come first: a "when" that needs no date

    def owes(self) -> tuple[str, ...]:
        """What it still needs to be mature: the four quadrants, its building, and an address (done_when is the what)."""
        owed = [q for q in QUADRANTS if q not in self.aqal.views]
        owed += [f for f in ("quadrant", "altitude") if getattr(self.aqal, f) is None]
        if self.where is None:
            owed.append("where")
        if self.deadline is None and not self.after:
            owed.append("when")
        return tuple(owed)

    @model_validator(mode="after")
    def _source(self) -> "Milestone":
        if len(set(self.truths)) != len(self.truths):
            raise ValueError("a milestone lists a truth twice")
        if self.origin == "blocker" and len(set(self.strikes)) < STRIKES:
            raise ValueError(f"a blocker needs {STRIKES} strikes")
        if self.origin == "creation" and self.strikes:
            raise ValueError("only a milestone that came from a blocker lists strikes")
        return self

    @model_validator(mode="after")
    def _measure(self) -> "Milestone":
        if (self.metric is None) != (self.target is None):
            raise ValueError("a metric and its target come together")
        if self.accepted_by and not self.met:
            raise ValueError("a steward accepts evidence, so accepted_by needs met")
        return self


class Attempt(BaseModel):
    """One completed or open turn of a quest.

    A strike is a completed turn of committed play that neither produced a vibeulon nor achieved a milestone. Practice
    is "the batting cages" and never counts (records/living-binding-strike-outcome-author-ruling-001 and
    records/living-binding-committed-play-batting-cages-author-ruling-001).
    """

    model_config = STRICT
    attempt_id: str = Field(min_length=1)
    quest_id: str = Field(min_length=1)
    campaign_id: str = Field(min_length=1)
    committed: bool
    completed: bool
    vibeulon: str | None = Field(default=None, min_length=1)
    milestone_achieved: str | None = Field(default=None, min_length=1)
    stopped_by: str | None = Field(default=None, min_length=1)

    @property
    def strike(self) -> bool:
        return self.committed and self.completed and not self.vibeulon and not self.milestone_achieved


class Obstacle(BaseModel):
    """What stood in the way of a quest (world-grammar.md, question 3b), and what is true once it no longer does."""

    model_config = STRICT
    obstacle_id: str = Field(min_length=1)
    stands: str = Field(min_length=1)
    done_when: str = Field(min_length=1)
    aqal: Aqal = Field(default_factory=Aqal)  # "Obstacles exist in AQAL. Obstacles have a location."
    where: Place | None = None


class Adventure(BaseModel):
    """A string of quests, in order. It can serve several milestones."""

    model_config = STRICT
    adventure_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    quests: tuple[str, ...] = Field(min_length=1)
    milestones: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _once(self) -> "Adventure":
        if len(set(self.quests)) != len(self.quests):
            raise ValueError("an adventure lists a quest twice")
        if len(set(self.milestones)) != len(self.milestones):
            raise ValueError("an adventure lists a milestone twice")
        return self


class Campaign(BaseModel):
    model_config = STRICT
    campaign_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    owner: Actor
    kind: CampaignKind | None = None
    custody: Custody | None = None
    creation: Creation | None = None
    milestones: tuple[Milestone, ...] = ()
    adventures: tuple[Adventure, ...] = ()
    domain: Domain | None = None
    start: date | None = None
    end: date | None = None
    parent: str | None = None
    ending: CampaignEnding | None = None
    ending_evidence: str | None = Field(default=None, min_length=1)
    vibeulon: CampaignVibeulon | None = None  # none means its players earn the standard vibeulon

    def missing(self) -> tuple[str, ...]:
        """What the campaign still owes before it is one."""
        owed = [f for f in ("kind", "custody", "creation", "milestones", "adventures") if not getattr(self, f)]
        if self.kind == "finite" and self.creation and not self.creation.finish_line:
            owed.append("finish_line")
        return tuple(owed)

    def open_truths(self) -> tuple[TruthId, ...]:
        """The truths no milestone answers yet. An offer to ask about, never something the campaign owes."""
        answered = {t for m in self.milestones for t in m.truths}
        return tuple(t for t in TRUTHS if t not in answered)

    def late_milestones(self) -> tuple[str, ...]:
        """Milestones due after the campaign's own end date."""
        return tuple(m.milestone_id for m in self.milestones if self.end and m.deadline and m.deadline > self.end)

    def _order(self) -> None:
        """Every `after` names a milestone here, and no milestone waits on itself, directly or through others."""
        waits = {m.milestone_id: set(m.after) for m in self.milestones}
        if unknown := {a for w in waits.values() for a in w} - set(waits):
            raise ValueError(f"a milestone comes after one the campaign does not have: {', '.join(sorted(unknown))}")
        while waits:
            free = {m for m, w in waits.items() if not w & set(waits)}
            if not free:
                raise ValueError(f"milestones wait on each other: {', '.join(sorted(waits))}")
            waits = {m: w for m, w in waits.items() if m not in free}

    def _milestone_rules(self) -> None:
        """Rulings of 2026-12-27: a repeated condition contributes to the milestone that has it
        (duplicate-condition-contribution-author-ruling-001), and in a public campaign "the steward has to accept"
        (milestone-completion-author-ruling-001)."""
        said = [_condition(m.done_when) for m in self.milestones]
        if len(set(said)) != len(said):
            raise ValueError("two milestones name the same condition; contribute to the first")
        if self.custody == "public" and (waiting := [m.milestone_id for m in self.milestones if m.met and not m.accepted_by]):
            raise ValueError(f"a public campaign's milestone is met once a steward accepts it: {', '.join(waiting)}")

    @model_validator(mode="after")
    def _rules(self) -> "Campaign":
        if self.start and self.end and self.end < self.start:
            raise ValueError("a campaign ends after it starts")
        if self.owner.kind != "player":
            raise ValueError("a campaign's owner is a player")
        if self.parent == self.campaign_id:
            raise ValueError("a campaign cannot be its own parent")
        for what, ids in (("milestone", [m.milestone_id for m in self.milestones]),
                          ("adventure", [a.adventure_id for a in self.adventures])):
            if len(set(ids)) != len(ids):
                raise ValueError(f"a campaign lists a {what} twice")
        unknown = {m for a in self.adventures for m in a.milestones} - {m.milestone_id for m in self.milestones}
        if unknown:
            raise ValueError(f"an adventure serves a milestone the campaign does not have: {', '.join(sorted(unknown))}")
        self._order()
        self._milestone_rules()
        if (self.ending is None) != (self.ending_evidence is None):
            raise ValueError("an ending and its evidence come together")
        if self.kind == "infinite":
            if self.creation and self.creation.finish_line:
                raise ValueError("an infinite campaign has no finish line; a finite campaign inside it can")
            if self.ending == "claimed":
                raise ValueError("an infinite campaign is never claimed; it can be released or composted")
        if self.ending == "claimed" and self.missing():
            raise ValueError(f"cannot be claimed, missing: {', '.join(self.missing())}")
        return self


def _condition(done_when: str) -> str:
    return " ".join(done_when.lower().split()).rstrip(".")


def milestone_record(campaign: Campaign, milestone_id: str) -> campaign_milestones.Milestone:
    """The proposal that campaign_milestones.py admits, offers fruit to and reviews, for one milestone written here."""
    if campaign.custody is None:
        raise ValueError("custody decides who accepts a milestone, so the campaign needs it first")
    if milestone_id not in {m.milestone_id for m in campaign.milestones}:
        raise ValueError(f"the campaign has no milestone {milestone_id}")
    return campaign_milestones.Milestone(id=milestone_id, campaign_id=campaign.campaign_id, campaign_kind=campaign.custody,
                                         condition_id=milestone_id)


def strikes_by_obstacle(campaign_id: str, attempts: Iterable[Attempt]) -> dict[str, tuple[str, ...]]:
    """The strikes each obstacle has caused in one campaign. Two quests stopped by the same thing name the same id."""
    found: dict[str, dict[str, None]] = {}
    for a in attempts:
        if a.campaign_id == campaign_id and a.strike and a.stopped_by:
            found.setdefault(a.stopped_by, {})[a.attempt_id] = None
    return {k: tuple(v) for k, v in found.items()}


def with_emergent_milestones(campaign: Campaign, obstacles: Iterable[Obstacle], attempts: Iterable[Attempt]) -> Campaign:
    """The campaign with a milestone added for each obstacle that has three strikes. Running it again adds nothing.

    An obstacle whose condition a milestone already names adds none: the work contributes to that milestone. Each new
    milestone is a proposal until the player, or a public campaign's steward, accepts it (milestone_record, then admit).
    """
    struck = strikes_by_obstacle(campaign.campaign_id, attempts)
    grown = list(campaign.milestones)
    for o in obstacles:
        known = {m.milestone_id for m in grown} | {_condition(m.done_when) for m in grown}
        if len(struck.get(o.obstacle_id, ())) < STRIKES or known & {o.obstacle_id, _condition(o.done_when)}:
            continue
        grown.append(Milestone(milestone_id=o.obstacle_id, done_when=o.done_when, origin="blocker",
                               strikes=struck[o.obstacle_id], aqal=o.aqal, where=o.where))
    return Campaign.model_validate(campaign.model_dump() | {"milestones": [m.model_dump() for m in grown]})
