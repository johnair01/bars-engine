"""Who accepts a campaign's milestones (Wendell, 2026-12-27), and the vibeulon a campaign may have of its own (2026-12-30)."""
import pytest
from pydantic import ValidationError

from app.contracts import campaign as camp
from app.contracts import campaign_milestones as record

BASE = {"campaign_id": "c", "title": "Example", "owner": {"kind": "player", "id": "wendell"}}
GATE = {"milestone_id": "gate", "done_when": "The gate is open."}
MET = GATE | {"met": "receipt-1"}


def campaign(**change):
    return camp.Campaign.model_validate(BASE | change)


def test_a_campaign_without_its_own_vibeulon_pays_the_standard_one():
    assert campaign().vibeulon is None and "vibeulon" not in campaign().missing()


def test_a_campaigns_own_vibeulon_has_a_name_and_may_have_a_look():
    assert campaign(vibeulon={"name": "Example light"}).vibeulon.look is None
    own = campaign(vibeulon={"name": "Example light", "look": "picture:example"})
    assert camp.Campaign.model_validate_json(own.model_dump_json()) == own


@pytest.mark.parametrize("bad", [{}, {"name": ""}, {"name": "x", "look": ""}, {"name": "x", "amount": 3}])
def test_a_vibeulon_without_a_name_or_with_an_amount_is_refused(bad):
    with pytest.raises(ValidationError):
        campaign(vibeulon=bad)


def test_evidence_is_enough_in_a_personal_campaign_and_a_public_one_needs_its_steward():
    assert campaign(custody="personal", milestones=[MET]).milestones[0].met
    with pytest.raises(ValidationError, match="once a steward accepts it: gate"):
        campaign(custody="public", milestones=[MET])
    assert campaign(custody="public", milestones=[MET | {"accepted_by": "steward"}]).milestones[0].met
    with pytest.raises(ValidationError, match="accepted_by needs met"):
        campaign(milestones=[GATE | {"accepted_by": "steward"}])


def test_one_condition_is_one_milestone():
    with pytest.raises(ValidationError, match="same condition"):
        campaign(milestones=[GATE, {"milestone_id": "again", "done_when": "the gate  is open"}])


def test_a_blocker_that_names_a_known_condition_adds_no_milestone():
    base = campaign(milestones=[GATE])
    wall = camp.Obstacle(obstacle_id="wall", stands="a wall", done_when="the gate is open")
    hits = [camp.Attempt(attempt_id=f"a{n}", quest_id="q", campaign_id="c", committed=True, completed=True, stopped_by="wall")
            for n in range(3)]
    assert camp.with_emergent_milestones(base, [wall], hits) == base


@pytest.mark.parametrize("custody, actor, end", [("personal", "player", "achieved"), ("public", "steward", "pending_steward")])
def test_a_written_milestone_runs_through_the_milestone_record(custody, actor, end):
    proposed = camp.milestone_record(campaign(custody=custody, milestones=[GATE]), "gate")
    assert proposed.state == "proposed"
    fruit = record.Fruit(receipt_id="r", source_bar_id="b", accepted=True, condition_ids=frozenset({"gate"}))
    assert record.offer(record.admit(proposed, actor), fruit, True).state == end


def test_a_record_needs_custody_and_a_milestone_the_campaign_has():
    with pytest.raises(ValueError, match="custody"):
        camp.milestone_record(campaign(milestones=[GATE]), "gate")
    with pytest.raises(ValueError, match="no milestone other"):
        camp.milestone_record(campaign(custody="personal", milestones=[GATE]), "other")
