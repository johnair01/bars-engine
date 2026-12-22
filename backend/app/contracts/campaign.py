"""Campaign, adventure and milestone as typed documents.

Wendell, 2026-12-22: campaigns "have milestones", "are composed of adventures", "The adventures are strings of quests",
"A quest is an attempt to complete a milestone", "a campaign is a creation", "The external desire of the heroes two
journeys", "Finite and infinite campaigns I think resolves this. Jira's epic"
(records/campaign-definition-author-ruling-001). How the two kinds end is Claude's reading: a finite campaign has a
finish line other people can see, and an infinite one is played on and has none.
"""
from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from .provenance import STRICT

Domain = Literal["GATHERING_RESOURCES", "DIRECT_ACTION", "RAISE_AWARENESS", "SKILLFUL_ORGANIZING"]
CampaignKind = Literal["finite", "infinite"]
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

    @model_validator(mode="after")
    def _measure(self) -> "Milestone":
        if (self.metric is None) != (self.target is None):
            raise ValueError("a metric and its target come together")
        return self


class Adventure(BaseModel):
    """A string of quests, in order."""

    model_config = STRICT
    adventure_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    quests: tuple[str, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _once(self) -> "Adventure":
        if len(set(self.quests)) != len(self.quests):
            raise ValueError("an adventure lists a quest twice")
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
