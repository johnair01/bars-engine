"""Executable qualification specimen for Calrunia's BAR-to-milestone contract.

Author rulings: Council record milestone-ouroboros-contract-candidate-001.
Pure transition contract; persistence and source evidence verification are separate gates.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Refusal(ValueError):
    pass


class Fruit(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    receipt_id: str = Field(min_length=1)
    source_bar_id: str = Field(min_length=1)
    accepted: bool
    condition_ids: frozenset[str]


class Milestone(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    id: str = Field(min_length=1)
    campaign_id: str = Field(min_length=1)
    campaign_kind: Literal["personal", "public"]
    condition_id: str = Field(min_length=1)
    state: Literal["proposed", "open", "pending_steward", "achieved"] = "proposed"
    linked_milestone_id: str | None = None
    contributions: tuple[str, ...] = ()
    last_fruit_receipt_id: str | None = None
    refusal_reason: str | None = None

    @model_validator(mode="after")
    def state_invariants(self) -> Milestone:
        if self.state == "pending_steward" and (
            self.campaign_kind != "public" or not self.last_fruit_receipt_id
        ):
            raise ValueError("steward review requires public campaign and fruit")
        if self.refusal_reason and (self.state != "open" or not self.last_fruit_receipt_id):
            raise ValueError("refusal retains open state and last fruit")
        if self.state == "achieved" and not self.last_fruit_receipt_id:
            raise ValueError("achievement requires evidence")
        return self


def propose(milestone: Milestone, existing: tuple[Milestone, ...]) -> Milestone:
    if any(
        m.campaign_id == milestone.campaign_id
        and m.condition_id == milestone.condition_id
        for m in existing
    ):
        raise Refusal("condition already has a milestone in this campaign; contribute there")
    return milestone


def admit(milestone: Milestone, actor: Literal["player", "steward"]) -> Milestone:
    if milestone.state != "proposed":
        raise Refusal("only a proposal can be admitted")
    if actor != ("player" if milestone.campaign_kind == "personal" else "steward"):
        raise Refusal("campaign custody determines admission authority")
    return milestone.model_copy(update={"state": "open"})


def contribute(milestone: Milestone, bar_id: str) -> Milestone:
    if milestone.state not in ("open", "pending_steward"):
        raise Refusal("contribution requires an admitted, unfinished milestone")
    if not bar_id:
        raise Refusal("BAR identity is required")
    if bar_id in milestone.contributions:
        return milestone
    return milestone.model_copy(update={"contributions": (*milestone.contributions, bar_id)})


def offer(milestone: Milestone, fruit: Fruit, condition_passes: bool) -> Milestone:
    if milestone.state != "open":
        raise Refusal("offer requires an open milestone")
    if not fruit.accepted:
        raise Refusal("an insight or candidate is not accepted fruit")
    if milestone.condition_id not in fruit.condition_ids or not condition_passes:
        raise Refusal("fruit does not pass this milestone's condition check")
    next_state = "achieved" if milestone.campaign_kind == "personal" else "pending_steward"
    return milestone.model_copy(update={
        "state": next_state,
        "last_fruit_receipt_id": fruit.receipt_id,
        "refusal_reason": None,
    })


def review(milestone: Milestone, *, accept: bool, reason: str | None = None) -> Milestone:
    if milestone.state != "pending_steward":
        raise Refusal("only an offered public milestone can be reviewed")
    if accept:
        return milestone.model_copy(update={"state": "achieved"})
    if not reason or not reason.strip():
        raise Refusal("steward refusal requires a reason")
    return milestone.model_copy(update={"state": "open", "refusal_reason": reason.strip()})

