import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.contracts.playable_quest import PlayableQuest, PolarityTurn

QUEST = json.loads((Path(__file__).resolve().parents[3] / "src/lib/story-quest/live/quest.json").read_text())


def test_the_first_walk_is_typed():
    q = PlayableQuest.model_validate(QUEST)
    assert [n.farm for n in q.nodes if n.farm] == ["till", "plant", "water", "reclear", "ripen", "pick", "give"]


@pytest.mark.parametrize("path, value", [
    (("nodes", 0, "choices", 0, "to"), "nowhere"),
    (("nodes", 0, "choices", 0, "turn"), "sideways"),
    (("nodes", 0, "choices", 0, "do"), [{"carry": 1, "drop": True}]),
    (("nodes", 0, "farm"), "dance"),
    (("nodes", 0, "note"), "free text"),
    (("nodes", 1, "to"), None),
])
def test_a_broken_story_is_refused(path, value):
    q = copy.deepcopy(QUEST)
    spot = q
    for key in path[:-1]:
        spot = spot[key]
    spot[path[-1]] = value
    with pytest.raises(ValidationError):
        PlayableQuest.model_validate(q)


def test_a_turn_has_one_of_three_directions():
    PolarityTurn(quest="grove", node="ask", choice="both", dir="up")
    with pytest.raises(ValidationError):
        PolarityTurn(quest="grove", node="ask", choice="both", dir="over")


GROVE = json.loads((Path(__file__).resolve().parents[3] / "src/lib/story-quest/grove/quest.json").read_text())


def test_the_grove_holds_a_whole_polarity_map():
    q = PlayableQuest.model_validate(GROVE)
    assert [p.id for p in q.polarity.poles] == ["keep", "build"]


@pytest.mark.parametrize("part", ["upsides", "downsides", "practice", "warnings", "seed"])
def test_a_map_missing_a_part_is_refused(part):
    q = copy.deepcopy(GROVE)
    del q["polarity"]["poles"][0][part]
    with pytest.raises(ValidationError):
        PlayableQuest.model_validate(q)


def test_turns_need_a_map():
    q = copy.deepcopy(GROVE)
    del q["polarity"]
    with pytest.raises(ValidationError):
        PlayableQuest.model_validate(q)


@pytest.mark.parametrize("change", [
    lambda s: s[0].pop("cleanUp"),
    lambda s: s[0].pop("leave"),
    lambda s: s[0]["openUp"].update(plays="keep.dreams.0"),
    lambda s: s[0]["wakeUp"].update(line="x" * 151),
    lambda s: s[0].update(shift={"from": "a", "to": "a"}),
    lambda s: s[0]["showUp"][0].update(to="nowhere"),
    lambda s: s.pop(0),
])
def test_a_scene_that_breaks_the_contract_is_refused(change):
    q = copy.deepcopy(GROVE)
    change(q["scenes"])
    with pytest.raises(ValidationError):
        PlayableQuest.model_validate(q)
