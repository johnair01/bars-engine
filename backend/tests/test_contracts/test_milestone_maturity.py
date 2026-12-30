"""A milestone matures as AQAL is applied and as its address (what, where, when) is filled in."""
import json

import pytest
from pydantic import ValidationError

from app.contracts import campaign as camp

BASE = {"campaign_id": "c", "title": "Example", "owner": {"kind": "player", "id": "wendell"}}
FULL = {
    "milestone_id": "m", "done_when": "an example is true", "where": {"name": "the Commons"}, "deadline": "2027-01-31",
    "aqal": {"views": {q: "an example" for q in camp.QUADRANTS}, "quadrant": "LR", "altitude": "orange"},
}


def milestone(**change):
    return camp.Milestone.model_validate_json(json.dumps(FULL | change))


def campaign(*waits):
    return camp.Campaign.model_validate(BASE | {"milestones": [
        {"milestone_id": m, "done_when": f"{m} is true", "after": after} for m, after in waits]})


def test_a_new_milestone_is_allowed_and_owes_everything():
    m = camp.Milestone(milestone_id="m", done_when="an example is true")
    assert m.owes() == ("UL", "UR", "LL", "LR", "quadrant", "altitude", "where", "when")


def test_a_full_reading_and_address_owes_nothing():
    assert milestone().owes() == ()
    assert milestone(deadline=None).owes() == ("when",)
    assert milestone(deadline=None, after=["earlier"]).owes() == ()


@pytest.mark.parametrize("aqal", [{"views": {"UL": " "}}, {"views": {"XX": "an example"}}, {"altitude": "gold"}])
def test_a_blank_or_unknown_reading_is_refused(aqal):
    with pytest.raises(ValidationError):
        camp.Aqal.model_validate(aqal)


def test_order_is_checked():
    assert campaign(("a", []), ("b", ["a"]), ("c", ["a", "b"]))
    for bad in ([("a", ["a"])], [("a", ["b"]), ("b", ["a"])], [("a", ["elsewhere"])]):
        with pytest.raises(ValidationError):
            campaign(*bad)


def test_a_blocker_keeps_where_its_obstacle_stood():
    obstacle = camp.Obstacle(obstacle_id="o", stands="an example", done_when="it no longer stands",
                             aqal=camp.Aqal(views={"LR": "a rule refuses it"}), where=camp.Place(name="the Commons"))
    tries = [camp.Attempt(attempt_id=str(i), quest_id="q", campaign_id="c", committed=True, completed=True, stopped_by="o")
             for i in range(camp.STRIKES)]
    found = camp.with_emergent_milestones(camp.Campaign.model_validate(BASE), [obstacle], tries).milestones[0]
    assert found.aqal == obstacle.aqal and found.where == obstacle.where


def test_each_truth_is_asked_both_ways():
    asked = {k: q.format(truth=t) for k, q in camp.TRUTH_QUESTIONS.items() for _, t in camp.TRUTHS.values()}
    assert set(asked) == {"earns", "shows"} and all("I'm capable" in q for q in asked.values())
