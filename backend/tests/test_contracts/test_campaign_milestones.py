"""Author-ruled milestone custody and evidence transitions."""

import pytest
from pydantic import ValidationError

from app.contracts.campaign_milestones import (
    Fruit, Milestone, Refusal, admit, contribute, offer, propose, review,
)


CONDITION = "npc-fruit-at-workbench"


def pair():
    personal = Milestone(id="mine", campaign_id="personal", campaign_kind="personal",
                         condition_id=CONDITION, linked_milestone_id="ours")
    public = Milestone(id="ours", campaign_id="village", campaign_kind="public",
                       condition_id=CONDITION, linked_milestone_id="mine")
    return personal, public


def test_two_custodies_one_fruit_and_steward_refusal():
    personal, public = pair()
    propose(personal, ())
    propose(public, (personal,))
    with pytest.raises(Refusal, match="custody"):
        admit(personal, "steward")
    with pytest.raises(Refusal, match="custody"):
        admit(public, "player")
    personal, public = admit(personal, "player"), admit(public, "steward")

    with pytest.raises(Refusal, match="already"):
        propose(Milestone(id="duplicate", campaign_id="village", campaign_kind="public",
                          condition_id=CONDITION), (public,))
    public = contribute(public, "bar-001")
    assert contribute(public, "bar-001").contributions == ("bar-001",)

    with pytest.raises(Refusal, match="accepted fruit"):
        offer(public, Fruit(receipt_id="raw", source_bar_id="bar-001", accepted=False,
                            condition_ids=frozenset({CONDITION})), True)
    fruit = Fruit(receipt_id="fruit-001", source_bar_id="bar-001", accepted=True,
                  condition_ids=frozenset({CONDITION}))
    personal = offer(personal, fruit, True)
    public = offer(public, fruit, True)
    assert personal.state == "achieved"
    assert public.state == "pending_steward"
    assert personal.last_fruit_receipt_id == public.last_fruit_receipt_id

    with pytest.raises(Refusal, match="reason"):
        review(public, accept=False)
    public = review(public, accept=False, reason="Needs independent replay")
    assert (public.state, public.refusal_reason, public.last_fruit_receipt_id) == (
        "open", "Needs independent replay", "fruit-001",
    )
    revised = Fruit(receipt_id="fruit-002", source_bar_id="bar-001", accepted=True,
                    condition_ids=frozenset({CONDITION}))
    public = review(offer(public, revised, True), accept=True)
    assert public.state == "achieved" and public.last_fruit_receipt_id == "fruit-002"


def test_invalid_review_state_and_missing_evidence_fail_closed():
    personal, public = pair()
    with pytest.raises(Refusal, match="offered public"):
        review(admit(public, "steward"), accept=True)
    with pytest.raises(ValidationError):
        Milestone(id="false", campaign_id="village", campaign_kind="public",
                  condition_id=CONDITION, state="achieved")
    with pytest.raises(Refusal, match="condition check"):
        offer(admit(personal, "player"),
              Fruit(receipt_id="other", source_bar_id="bar-001", accepted=True,
                    condition_ids=frozenset({"unrelated"})), True)
