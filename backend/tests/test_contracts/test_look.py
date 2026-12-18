import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.contracts import Look, MoveInput, answer_doc
from app.contracts.look import chat_ruling, surface_for

ROWS = json.loads((Path(__file__).parent / "fixtures" / "open_looks.json").read_text())
ROWS.pop("_note")
# Rows that are questions but not looks: no look flag, no -look-N id. The model refuses them and says why.
NOT_LOOKS = {"pg-targets-1", "sgp-001a-q2", "pl-announce-1"}
LOOKS = {k: v for k, v in ROWS.items() if k not in NOT_LOOKS}
NOW = datetime(2026, 12, 18, 17, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize("rid", LOOKS)
def test_open_look_round_trips_to_the_same_row(rid):
    assert Look.from_row(rid, LOOKS[rid]).to_row() == LOOKS[rid]


@pytest.mark.parametrize("rid", NOT_LOOKS)
def test_non_looks_are_refused_with_a_reason(rid):
    with pytest.raises(ValueError, match="not a look"):
        Look.from_row(rid, ROWS[rid])


def test_rows_with_only_an_id_marker_count_as_looks():
    row = {**LOOKS["vrc-lamp-keeper-look-1"]}
    row.pop("look")
    look = Look.from_row("vrc-lamp-keeper-look-1", row)
    assert not look.flagged_look and look.to_row() == row


def test_typed_edges_become_stakes_and_urls_stay_links():
    g = Look.from_row("global-ui-bible-look-2", LOOKS["global-ui-bible-look-2"])
    assert [e.kind for e in g.stakes] == ["serves", "serves"]
    w = Look.from_row("wpn-strikes-smooth-look-1", LOOKS["wpn-strikes-smooth-look-1"])
    assert not w.stakes and len(w.subject.more_links) == 3


def test_supersession_and_ids_survive():
    m = Look.from_row("ff-madi-card-look-2", LOOKS["ff-madi-card-look-2"])
    assert m.supersedes == ("fundraiser-madi-card-look-1", "money-w1-madi-card-look-1", "ff-madi-card-look-1")


def _row(**kw):
    return {**LOOKS["vsix-night-clips-look-3"], **kw}


def test_recommended_must_be_an_option():
    with pytest.raises(ValidationError):
        Look.from_row("x-look-1", _row(recommended="Z"))


def test_a_look_needs_a_subject():
    r = _row()
    r.pop("href"); r.pop("still")
    with pytest.raises(ValidationError):
        Look.from_row("x-look-1", r)


def test_silence_never_approves_money_or_posts():
    with pytest.raises(ValidationError, match="silence never approves"):
        Look.from_row("x-look-1", _row(sensitive=["public_post"], timeout={"on_timeout": "apply_recommended"}))
    ok = Look.from_row("x-look-1", _row(sensitive=["public_post"], timeout={"on_timeout": "ask_again"}))
    assert ok.to_row()["timeout"] == {"on_timeout": "ask_again"}


def test_timeout_default_is_hold_and_a_new_surface_round_trips():
    look = Look.from_row("x-look-1", _row(surface="game_hall", latency="days", timeout={"at": "2026-12-20T00:00:00Z", "on_timeout": "compost"}))
    assert look.timeout.on_timeout == "compost"
    assert Look.from_row("x-look-1", look.to_row()) == look
    assert Look.from_row("a-look-1", LOOKS["vsix-night-clips-look-3"]).timeout.on_timeout == "hold"
    with pytest.raises(ValidationError):
        Look.from_row("x-look-1", _row(surface="game_hall", latency="minutes"))


# The same vectors as src/lib/board/look-app/__tests__/look.test.ts: the answer document is the board's.
def _v():
    return Look.from_row("q-look-1", {
        "kind": "questions", "look": True, "q": "Q?", "still": "https://x/y.jpg", "recommended": "A",
        "options": [{"v": "A", "label": "Yes, the doors work (recommended)"}, {"v": "B", "label": "Rename a door"},
                    {"v": "C", "label": "Something else is off"}]})


def test_claude_takes_it_saves_the_recommended_option_with_no_note():
    d = answer_doc(_v(), MoveInput(move="claude_takes_it"), "x", NOW).doc()
    assert d == {"choice": "A", "steer": "", "savedAt": "2026-12-18T17:00:00.000Z", "via": "x"}


def test_steer_matches_the_board():
    v = _v()
    with pytest.raises(ValueError, match="Steer needs a way picked or a note"):
        answer_doc(v, MoveInput(move="steer"), "x", NOW)
    with pytest.raises(ValueError):
        answer_doc(v, MoveInput(move="steer", choice="Z"), "x", NOW)
    assert answer_doc(v, MoveInput(move="steer", choice="C"), "x", NOW).doc() == {
        "choice": "C", "steer": "Steer: Something else is off.", "savedAt": "2026-12-18T17:00:00.000Z", "via": "x"}


def test_compost_matches_the_board():
    v = _v()
    with pytest.raises(ValueError):
        answer_doc(v, MoveInput(move="compost"), "x", NOW)
    d = answer_doc(v, MoveInput(move="compost", stall="too_big", keep=("idea", "look"), note="later"), "x", NOW).doc()
    assert d["steer"] == "Compost. Stalled: Too big for one card. Keep: the idea, the look. Note: later" and d["choice"] == ""


def test_a_question_to_wendell_resolves_to_chat_unless_he_keeps_a_record():
    for latency in ("minutes", "hours", "days"):
        assert surface_for(latency) == "chat"
    assert surface_for("days", keep_record=True) == "ledger"
    assert _v().surface == "chat"


def test_a_chat_answer_is_his_ruling_in_the_same_answer_document():
    v = _v()
    words = "I can handle those questions here. Putting them on the board is not a deft use of my attention."
    d = chat_ruling(v, words, NOW).doc()
    assert d == {"choice": "", "steer": words, "savedAt": "2026-12-18T17:00:00.000Z", "via": "chat"}
    assert set(d) == set(answer_doc(v, MoveInput(move="claude_takes_it"), "x", NOW).doc())  # same keys as a board move
    assert chat_ruling(v, words, NOW, choice="C").doc()["choice"] == "C"
    with pytest.raises(ValueError):
        chat_ruling(v, "  ", NOW)
    with pytest.raises(ValueError):
        chat_ruling(v, words, NOW, choice="Z")
