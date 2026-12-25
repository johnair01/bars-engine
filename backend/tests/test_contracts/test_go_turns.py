"""The Go turn and the finished game's record (app/contracts/go_turns.py)."""
import json

import pytest
from pydantic import ValidationError

from app.contracts.go_turns import GoResult, GoTurn

PLACE = {"move": "place", "color": "black", "turn": 1, "at": "E5"}
RESULT = {
    "game": "go-seed-1", "size": 9, "komi": 6.5, "black": "a", "white": "b", "winner": "black",
    "score": {"black": 81, "white": 6.5}, "margin": 74.5, "moves": 3,
    "turns": [PLACE, {"move": "pass", "color": "white", "turn": 2}, {"move": "pass", "color": "black", "turn": 3}],
}


@pytest.mark.parametrize("turn", [PLACE, {"move": "pass", "color": "white", "turn": 2}])
def test_a_turn_round_trips(turn):
    assert GoTurn.model_validate(turn).model_dump(mode="json") == turn


@pytest.mark.parametrize("change", [
    {"note": "hi"}, {"move": "resign"}, {"at": "I5"}, {"at": "E10"}, {"at": "e5"}, {"at": None}, {"color": "red"},
    {"turn": 0}, {"turn": "1"}, {"move": "pass"},
])
def test_a_malformed_turn_is_refused(change):
    with pytest.raises(ValidationError):
        GoTurn.model_validate({**PLACE, **change})


def test_a_result_round_trips():
    assert GoResult.model_validate_json(GoResult.model_validate_json(json.dumps(RESULT)).model_dump_json())


@pytest.mark.parametrize("change", [
    {"winner": "white"}, {"margin": 1}, {"moves": 4}, {"komi": 7}, {"size": 19}, {"note": "hi"}, {"game": "Go 1"},
    {"turns": RESULT["turns"][:2] + [{**PLACE, "turn": 3}]}, {"turns": RESULT["turns"][::-1]},
])
def test_a_result_that_does_not_add_up_is_refused(change):
    with pytest.raises(ValidationError):
        GoResult.model_validate_json(json.dumps({**RESULT, **change}))
