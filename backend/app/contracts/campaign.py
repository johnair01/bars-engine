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
"""
from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from .provenance import STRICT

Domain = Literal["GATHERING_RESOURCES", "DIRECT_ACTION", "RAISE_AWARENESS", "SKILLFUL_ORGANIZING"]
CampaignKind = Literal["finite", "infinite"]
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


class Milestone(BaseModel):
    """What a quest attempts. A completed quest does not by itself meet its milestone, so `met` cites evidence."""

    model_config = STRICT
    milestone_id: str = Field(min_length=1)
    done_when: str = Field(min_length=1)
    metric: str | None = Field(default=None, min_length=1)
    target: float | None = Field(default=None, gt=0)
    deadline: date | None = None
    met: str | None = Field(default=None, min_length=1)
    origin: MilestoneOrigin = "creation"
    strikes: tuple[str, ...] = ()  # the attempts that made a blocker
    truths: tuple[TruthId, ...] = ()  # what it answers; never a record of which belief a player holds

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
    creation: Creation | None = None
    milestones: tuple[Milestone, ...] = ()
    adventures: tuple[Adventure, ...] = ()
    domain: Domain | None = None
    start: date | None = None
    end: date | None = None
    parent: str | None = None
    ending: CampaignEnding | None = None
    ending_evidence: str | None = Field(default=None, min_length=1)

    def missing(self) -> tuple[str, ...]:
        """What the campaign still owes before it is one."""
        owed = [f for f in ("kind", "creation", "milestones", "adventures") if not getattr(self, f)]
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


def strikes_by_obstacle(campaign_id: str, attempts: Iterable[Attempt]) -> dict[str, tuple[str, ...]]:
    """The strikes each obstacle has caused in one campaign. Two quests stopped by the same thing name the same id."""
    found: dict[str, dict[str, None]] = {}
    for a in attempts:
        if a.campaign_id == campaign_id and a.strike and a.stopped_by:
            found.setdefault(a.stopped_by, {})[a.attempt_id] = None
    return {k: tuple(v) for k, v in found.items()}


def with_emergent_milestones(campaign: Campaign, obstacles: Iterable[Obstacle], attempts: Iterable[Attempt]) -> Campaign:
    """The campaign with a milestone added for each obstacle that has three strikes. Running it again adds nothing."""
    struck = strikes_by_obstacle(campaign.campaign_id, attempts)
    have = {m.milestone_id for m in campaign.milestones}
    new = tuple(Milestone(milestone_id=o.obstacle_id, done_when=o.done_when, origin="blocker", strikes=struck[o.obstacle_id])
                for o in obstacles if o.obstacle_id not in have and len(struck.get(o.obstacle_id, ())) >= STRIKES)
    return Campaign.model_validate(campaign.model_dump() | {"milestones": [m.model_dump() for m in campaign.milestones + new]})
