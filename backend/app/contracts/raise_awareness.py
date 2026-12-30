"""Raise Awareness quests as typed documents. campaign.py holds the campaign they serve. Draft 2, not ruled.

Every field that carries a game term names its registry entry in TERMS, so a word with no definition cannot enter the
contract unnoticed. Sources: records/mtgoa-whole-book-rulings-001 (a quest is a practice run with a capture at the
end), records/raise-awareness-typed-intake-quality-gates-001 (missing audience, awareness change or action returns to
intake), ontology/v0.1/source/design-ontology-v0.1.yaml (quest dispositions).
Which channels an agent may use is Claude's proposal and waits for Wendell.
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from .campaign import Actor
from .provenance import STRICT, Sha256

Disposition = Literal["completed", "incomplete", "failed", "expired", "declined", "abandoned", "superseded",
                      "composted", "disputed", "unassessed"]
ChannelKind = Literal["draft", "own_page", "public_post", "direct_message"]
PersonUse = Literal["named", "quoted", "pictured", "tagged"]
CARD = r"^(WAKE|OPEN|CLEAN|GROW|SHOW)-RA-(SHAMAN|CHALLENGER|REGENT|ARCHITECT|DIPLOMAT|SAGE)$"

# What can be undone once the text is there.
RECALL: dict[str, str] = {
    "draft": "undo: nobody outside the campaign has seen it",
    "own_page": "restore the old version; visitors may have read it",
    "public_post": "take it down; people may have read it",
    "direct_message": "cannot be recalled",
}
AGENT_CHANNELS: frozenset[str] = frozenset({"draft", "own_page"})
# SHOW-RA-SHAMAN forbids "Broadcasting everywhere"; its remediation is "Name the one audience and channel".
NO_AUDIENCE = frozenset({"everyone", "everybody", "anyone", "people", "the public", "the world", "all"})

# field -> id in council/terms.yaml
TERMS: dict[str, str] = {
    "Campaign": "campaign", "Campaign.kind": "campaign_kind", "Campaign.custody": "campaign_custody", "Campaign.vibeulon": "campaign_vibeulon", "Campaign.creation": "creation",
    "Campaign.milestones": "milestone", "Campaign.adventures": "adventure", "Campaign.domain": "allyship_domain", "Campaign.ending": "campaign_ending",
    "Quest": "quest", "Quest.milestone_id": "milestone", "Quest.card": "move_card", "Quest.aspect": "aspect", "Quest.target": "allyship_target", "Quest.practice": "practice",
    "Quest.capture": "capture", "Quest.source": "source_work", "Quest.audience": "audience",
    "Quest.change": "awareness_change", "Quest.invitation": "invitation", "Quest.channel": "delivery_channel",
    "Quest.publication": "publication", "Quest.disposition": "quest_disposition", "Actor.player": "player",
    "Actor.agent": "agent",
}


class SourceWork(BaseModel):
    """The piece of work the quest tells people about."""

    model_config = STRICT
    kind: Literal["bar", "record", "artifact", "event"]
    ref: str = Field(min_length=1)
    what: str = Field(min_length=1)
    sharing_agreed_by: str = Field(min_length=1)


class Audience(BaseModel):
    model_config = STRICT
    who: str = Field(min_length=1)
    basis: Literal["evidence", "hypothesis"]
    evidence: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _check(self) -> "Audience":
        if self.who.strip().lower().rstrip(".") in NO_AUDIENCE:
            raise ValueError(f"{self.who!r} names no audience")
        if (self.basis == "evidence") != bool(self.evidence):
            raise ValueError("an evidence-based audience cites its evidence; a hypothesis cites none")
        return self


class AwarenessChange(BaseModel):
    """What the audience knows before, and what it can see after."""

    model_config = STRICT
    before: str = Field(min_length=1)
    after: str = Field(min_length=1)

    @model_validator(mode="after")
    def _differs(self) -> "AwarenessChange":
        if self.before.strip().lower() == self.after.strip().lower():
            raise ValueError("before and after are the same, so nothing changes")
        return self


class Channel(BaseModel):
    model_config = STRICT
    kind: ChannelKind
    name: str = Field(min_length=1)

    @property
    def recall(self) -> str:
        return RECALL[self.kind]


class Person(BaseModel):
    """Someone other than the player who appears in the text."""

    model_config = STRICT
    ref: str = Field(min_length=1)
    uses: tuple[PersonUse, ...] = Field(min_length=1)
    agreed: tuple[PersonUse, ...] = ()
    agreement_ref: str | None = None

    @model_validator(mode="after")
    def _consent(self) -> "Person":
        lacking = sorted(set(self.uses) - set(self.agreed))
        if lacking:
            raise ValueError(f"{self.ref} has not agreed to be {', '.join(lacking)}")
        if not self.agreement_ref:
            raise ValueError("an agreement cites where it was given")
        return self


class Publication(BaseModel):
    """Proof that the approved text went where the quest said."""

    model_config = STRICT
    text_sha256: Sha256
    approved_sha256: Sha256
    approved_by: Actor
    published_by: Actor
    channel: Channel
    at: datetime
    proof: str = Field(min_length=1)  # a link, or the player's report

    @model_validator(mode="after")
    def _authority(self) -> "Publication":
        if self.approved_by.kind != "player":
            raise ValueError("a player approves the text")
        if self.text_sha256 != self.approved_sha256:
            raise ValueError("the published text is not the approved text")
        if self.published_by.kind == "agent" and self.channel.kind not in AGENT_CHANNELS:
            raise ValueError(f"an agent may not publish to a {self.channel.kind}")
        return self


class Capture(BaseModel):
    """What the player kept from running the practice."""

    model_config = STRICT
    ref: str = Field(min_length=1)
    by: Actor


class CardCheck(BaseModel):
    """One forbidden move printed on the card, and whether the quest avoided it."""

    model_config = STRICT
    forbidden_move: str = Field(min_length=1)
    avoided: bool
    note: str = Field(min_length=1)


class Quest(BaseModel):
    model_config = STRICT
    quest_id: str = Field(min_length=1)
    campaign_id: str = Field(min_length=1)
    milestone_id: str | None = Field(default=None, min_length=1)  # the milestone this quest attempts
    title: str = Field(min_length=1)
    card: str = Field(pattern=CARD)
    aspect: Literal["inner", "outer"]
    target: Literal["individual", "collective", "system"] | None = None  # AllyshipTarget in quest-grammar/types.ts
    practice: str = Field(min_length=1)
    source: SourceWork | None = None
    audience: Audience | None = None
    change: AwarenessChange | None = None
    invitation: str | None = Field(default=None, min_length=1)
    channel: Channel | None = None
    people: tuple[Person, ...] = ()
    checks: tuple[CardCheck, ...] = ()
    publication: Publication | None = None
    capture: Capture | None = None
    outcomes: dict[str, int] = Field(default_factory=dict)  # likes, replies, bookings: recorded, never a test
    disposition: Disposition = "unassessed"

    def missing(self) -> tuple[str, ...]:
        """What intake still owes. An inner quest reaches nobody, so it owes only the milestone it attempts."""
        outer = ("source", "audience", "change", "invitation", "channel") if self.aspect == "outer" else ()
        return tuple(f for f in ("milestone_id", *outer) if getattr(self, f) is None)

    def card_gaps(self, forbidden_moves: tuple[str, ...]) -> tuple[str, ...]:
        """The card's forbidden moves that nobody checked, or that the quest made."""
        avoided = {c.forbidden_move for c in self.checks if c.avoided}
        return tuple(m for m in forbidden_moves if m not in avoided)

    @model_validator(mode="after")
    def _rules(self) -> "Quest":
        if (self.aspect == "outer") != (self.target is not None):
            raise ValueError("an outer quest names its target; an inner quest has none")
        if self.publication:
            if self.aspect == "inner":
                raise ValueError("an inner quest publishes nothing")
            if self.missing():
                raise ValueError(f"back to intake, missing: {', '.join(self.missing())}")
            if self.publication.channel != self.channel:
                raise ValueError("published somewhere the quest did not name")
        if self.disposition == "completed":
            if self.milestone_id is None:
                raise ValueError("a quest attempts a milestone, and this one names none")
            if self.capture is None:
                raise ValueError("a quest completes with a capture")
            if self.aspect == "outer" and self.publication is None:
                raise ValueError("an outer quest completes after its publication")
        return self
