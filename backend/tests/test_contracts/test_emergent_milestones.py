"""Quests become milestones by baseball rules: three strikes on one obstacle make a blocker, and a blocker is a milestone."""
import pytest
from pydantic import ValidationError

from app.contracts import campaign as camp

# Example campaign and obstacle, to exercise the rule.
BASE = camp.Campaign.model_validate({"campaign_id": "c", "title": "Example", "owner": {"kind": "player", "id": "wendell"},
                                     "milestones": [{"milestone_id": "planned", "done_when": "an example is true"}]})
WALL = camp.Obstacle(obstacle_id="wall", stands="a wall is in the way", done_when="the way is open")


def miss(n, **change):
    return camp.Attempt.model_validate({"attempt_id": f"a{n}", "quest_id": f"q{n}", "campaign_id": "c", "committed": True,
                                        "completed": True, "stopped_by": "wall"} | change)


def ids(attempts):
    return [m.milestone_id for m in camp.with_emergent_milestones(BASE, [WALL], attempts).milestones]


def test_three_strikes_make_a_milestone_and_two_do_not():
    assert ids([miss(1), miss(2)]) == ["planned"]
    grown = camp.with_emergent_milestones(BASE, [WALL], [miss(1), miss(2), miss(3)])
    assert grown.milestones[1].origin == "blocker" and grown.milestones[1].strikes == ("a1", "a2", "a3")
    assert camp.with_emergent_milestones(grown, [WALL], [miss(1), miss(2), miss(3), miss(4)]) == grown


@pytest.mark.parametrize("change", [
    {"committed": False}, {"completed": False}, {"vibeulon": "v"}, {"milestone_achieved": "planned"},
    {"stopped_by": "another"}, {"stopped_by": None}, {"campaign_id": "other"}, {"attempt_id": "a1"},
])
def test_what_is_not_a_third_strike(change):
    assert ids([miss(1), miss(2), miss(3, **change)]) == ["planned"]


def test_an_adventure_serves_several_milestones_the_campaign_has():
    two = BASE.model_dump() | {"milestones": [{"milestone_id": m, "done_when": f"{m} is true"} for m in ("one", "two")]}
    adventure = {"adventure_id": "a", "title": "A", "quests": ["q"], "milestones": ["one", "two"]}
    assert camp.Campaign.model_validate(two | {"adventures": [adventure]}).adventures[0].milestones == ("one", "two")
    with pytest.raises(ValidationError, match="does not have: three"):
        camp.Campaign.model_validate(two | {"adventures": [adventure | {"milestones": ["three"]}]})


def test_a_blocker_milestone_carries_its_strikes():
    with pytest.raises(ValidationError, match="needs 3 strikes"):
        camp.Milestone(milestone_id="m", done_when="true", origin="blocker", strikes=("a1", "a1", "a2"))
    with pytest.raises(ValidationError, match="only a milestone that came from a blocker"):
        camp.Milestone(milestone_id="m", done_when="true", strikes=("a1",))
