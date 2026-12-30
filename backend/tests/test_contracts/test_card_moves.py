"""The typed object behind each card button (app/contracts/card_moves.py)."""
import json

import pytest
from pydantic import ValidationError

from app.contracts.card_moves import CardPlay
from app.contracts.schema import render

SCHEMA = json.loads(render(CardPlay))
DEFS = {d["properties"]["move"]["const"]: d for d in SCHEMA["$defs"].values() if "move" in d["properties"]}

# Every card quoted in the record card-moves-1_2026-12-23. A value may cite only one of these.
QUOTED = set("""al-look-4 bm-craft-look-1 wp-guandao-smooth-look-1 anim-robe-look-4 pod6-thumb-look-1 lsr-slice1-look-3
pos-slice-rules io-sit-needs-flame va-hair-skills-take pm-hatch-play-02 lh-brass-look-1 pm-hatch-play-01 place-generator-01
rjc-look-1 sect-village-look-2 sp-unpack-look-3 wp-feature-map-look-1 lh-table-look-1 hdw-build-look-1 place-generator-02
hpb-polarity-source bld-look-scope q-slice-typechart-inferred wp-cult-hands-look-1 cc-heaven-r22 tea-cult-look-2
fp-hearth-concept-look-1 efx-sect-people-look-3 mph004-farm-sim-look-4 waker-brief-rlxug39g mb-return-build-look-2
cc-rs-heaven-walk-look-1 robe-run-look-1 wpn-strikes-dao-look-1 ma-bodymap-look-02 cp-daemons-ready pod6-thumb-pick
io-fragments-look-1 hdw-own-walk-look-1 sc-crops-build-look-1 virtual-launch-restart-01 between-dais-freeze-look-01
between-round3-try-01 bmt-show-spirit hj-moves ds-strategies wp-note-readback vg-321-villagers qr-runner-bars-engine
pod-clip-no-words retro2-weekly-retro boat-grid-look-1 morning-menu-key-02 flirtcraft-own-database-06 podcast-pipeline-03
pof-ike-regis-permissions fo-vibeulons-slice-3 fcp-cover-pick oag-dig-deeper ar-recipe-process-look-3
practice-crouch-cloth-look-1 rs-paperback work-dbt-clinician-01 replies-owed-20261008-1 wa-own-first-1
battle-road-opens-face-off vg-spirits-look-2 book-shipping-2a rs2-pod-uploads ttv-cmvykjlie000fxpmg793m9w6r rs-seattle-venue
sr-daily-cap-1 gf-bars-merge pm-hatch-stills-look-3 boat-grid-grows-both-ways ch1-route-pictures-look-1 bi-lines-are-faces
ttv-fruit-is-his""".split())


def nodes(x):
    if isinstance(x, dict):
        yield x
        for v in x.values():
            yield from nodes(v)
    elif isinstance(x, list):
        for v in x:
            yield from nodes(v)


def test_the_only_open_string_is_the_optional_own_words():
    for move, d in DEFS.items():
        assert d["additionalProperties"] is False, move
        assert "own_words" not in d["required"], move
        for name, prop in d["properties"].items():
            for n in nodes(prop):
                if n.get("type") == "string" and name != "own_words":
                    assert "enum" in n or "const" in n or "x-source" in n or n.get("format") == "date", (move, name)


def test_every_move_asks_at_least_one_typed_question():
    for move, d in DEFS.items():
        assert d["x-order"], move
        for name in d["x-order"]:
            assert any("x-ask" in n for n in nodes(d["properties"][name])), (move, name)


def test_every_value_cites_a_quoted_card_or_says_it_has_none():
    for d in DEFS.values():
        for n in nodes(d["properties"]):
            if "x-choices" in n:
                assert [c["v"] for c in n["x-choices"]] == n["enum"]
                assert all(c["note"] is None or c["note"] in QUOTED for c in n["x-choices"])


def test_every_state_leads_somewhere_and_never_down():
    legal = DEFS["other-ways"]["properties"]["to_state"]["x-legal"]["from_state"]
    assert len(legal) == 15 and sum(map(len, legal.values())) == 135
    for a in legal:
        for b in legal:
            play = {"move": "other-ways", "from_state": a, "to_state": b}
            if b in legal[a]:
                CardPlay.model_validate(play)
            else:
                with pytest.raises(ValidationError):
                    CardPlay.model_validate(play)


@pytest.mark.parametrize("bad", [
    {"move": "other-ways"},                                         # no state picked
    {"move": "other-ways", "own_words": "make it feel nice"},       # words never stand in for the choice
    {"move": "other-ways", "from_state": "anger:dissatisfied"},     # nowhere to go
    {"move": "other-ways", "from_state": "nice", "to_state": "anger:satisfied"},
    {"move": "other-ways", "from_state": "anger:dissatisfied", "to_state": "anger:satisfied", "note": "x"},  # unknown field
    {"move": "unmatched", "own_words": "x"},                        # a note with no move
    {"move": "yes", "ways": []},
    {"move": "when", "limit": "one-day"},                           # the day is missing
    {"move": "when", "limit": "january", "on": "2027-01-02"},
    {"move": "compost", "stall": "too_big", "lane": "zo"},          # an exit makes no work
])
def test_a_loose_play_is_refused(bad):
    with pytest.raises(ValidationError):
        CardPlay.model_validate(bad)


def test_a_typed_play_holds_with_or_without_his_own_words():
    for play in ({"move": "other-ways", "from_state": "anger:dissatisfied", "to_state": "anger:satisfied", "like": "cards"},
                 {"move": "other-ways", "from_state": "anger:dissatisfied", "to_state": "anger:satisfied", "own_words": "like the harbour at night"},
                 {"move": "add-design", "subject": "spirit", "does": "vouches-for", "object": "player"},
                 {"move": "when", "limit": "one-day", "on": "2027-01-02"}):
        assert CardPlay.model_validate(play).model_dump(mode="json", exclude_none=True) == play
