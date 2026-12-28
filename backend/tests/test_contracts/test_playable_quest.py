import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.contracts.playable_quest import VOICES, PlayableQuest, PolarityTurn, Voice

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


@pytest.mark.parametrize("act, why", [
    ("Measure between the roots", "no player can do that"),
    ("Water the oldest tree", "no player can do that"),
    ("Build one small bench", "no player can do that"),
    ("Water the seed", "nothing in the game does it"),
    ("Gather resin", "nothing in the game does it"),
])
def test_a_step_no_player_can_do_is_refused(act, why):
    q = copy.deepcopy(GROVE)
    step = next(n for n in q["nodes"] if n["id"] == "farm.till")
    del step["farm"]
    step.update(act=act, do=[{"kneel": True}])
    with pytest.raises(ValidationError, match=why):
        PlayableQuest.model_validate(q)


@pytest.mark.parametrize("change, why", [
    (lambda o: o.update(ask="Mark the trees for cutting"), "no player can do that"),
    (lambda o: o.pop("farm"), "nothing in the game does it"),
    (lambda o: (o.pop("farm"), o.update(ask="I'll share them")), "words alone"),
])
def test_the_way_both_accept_is_opened_by_a_deed(change, why):
    q = copy.deepcopy(GROVE)
    change(q["scenes"][2]["showUp"][0])
    with pytest.raises(ValidationError, match=why):
        PlayableQuest.model_validate(q)


TRAIL = json.loads((Path(__file__).resolve().parents[3] / "src/lib/story-quest/trail/quest.json").read_text())


def test_the_trail_holds_a_whole_polarity_map():
    q = PlayableQuest.model_validate(TRAIL)
    assert [p.id for p in q.polarity.poles] == ["watch", "venture"]


@pytest.mark.parametrize("change", [
    lambda q: q["people"][0].pop("blocked"),
    lambda q: q["scenes"][0].pop("person"),
    lambda q: q["scenes"][2].update(person="lamp"),
])
def test_a_person_nobody_meets_is_refused(change):
    q = copy.deepcopy(QUEST)
    change(q)
    with pytest.raises(ValidationError):
        PlayableQuest.model_validate(q)


def test_the_trail_names_the_step_no_polarity_may_block():
    assert PlayableQuest.model_validate(TRAIL).main == "mirror.repair"
    with pytest.raises(ValidationError, match="main step is missing"):
        PlayableQuest.model_validate({**TRAIL, "main": "nowhere"})


def _scene(q, id):
    return next(s for s in q["scenes"] if s["id"] == id)


@pytest.mark.parametrize("change, why", [
    (lambda q: q["polarity"]["poles"][0].pop("voice"), "watch has no voice"),
    (lambda q: q["polarity"]["poles"][1].update(voice="nobody"), "venture has no voice"),
    (lambda q: _scene(q, "gate")["wakeUp"].pop("lineIf"), "greets every player the same way"),
    (lambda q: [_scene(q, "road")[b].pop("lineIf", None) for b in ("openUp", "cleanUp", "growUp")], "whatever was asked first"),
    (lambda q: next(n for n in q["nodes"] if n["id"] == "gate.part").pop("lineIf"), "parts the same way"),
])
def test_a_resident_who_ignores_the_player_is_refused(change, why):
    q = copy.deepcopy(TRAIL)
    change(q)
    with pytest.raises(ValidationError, match=why):
        PlayableQuest.model_validate(q)


def _gate(**change):
    voice = VOICES["gate"].model_dump(mode="json", exclude_none=True)
    for path, value in change.items():
        *parts, last = path.split("__")
        at = voice["life"]
        for part in parts:
            at = at[part]
        if value is None:
            del at[last]
        else:
            at[last] = value
    return voice


def test_every_villager_needs_what_another_grows():
    for v in VOICES.values():
        assert VOICES[v.life.farm.grower].life.farm.grows == v.life.farm.needs


@pytest.mark.parametrize(
    "change",
    [
        {"asks": None},
        {"asks__neighbour": None},
        {"asks__again": None},
        {"leans__whole__line": "Stand there. Nobody goes out."},
        {"work__poor__does": "gives-more"},
        {"work__poor__does": "sulks"},
    ],
)
def test_a_villager_who_cannot_ask_shift_or_change_is_refused(change):
    Voice.model_validate(_gate())
    with pytest.raises(ValidationError):
        Voice.model_validate(_gate(**change))


def _pull(change):
    voice = VOICES["tea"].model_dump(mode="json", exclude_none=True)
    change(voice["pull"])
    return voice


def test_the_six_favor_the_states_wendell_confirmed():
    assert {k: v.pull.favors.name for k, v in VOICES.items()} == {
        "gate": "Poignance", "road": "Excitement", "tea": "Bliss", "joiner": "Triumph", "seed": "Wonder", "lamp": "Peace",
    }


@pytest.mark.parametrize(
    "change",
    [
        lambda p: p.pop("favors"),
        lambda p: p["favors"].update(name="Triumph"),
        lambda p: p["plays"][0]["turns"][0].update(move="cheer_up"),
        lambda p: p["plays"][0]["turns"][0].pop("move"),
        lambda p: p["plays"][0]["turns"][1].update(move="water_wood"),
        lambda p: p["plays"].pop(),
        lambda p: p.pop("around"),
    ],
)
def test_a_villager_with_no_state_or_a_line_with_no_move_is_refused(change):
    Voice.model_validate(_pull(lambda p: None))
    with pytest.raises(ValidationError):
        Voice.model_validate(_pull(change))
