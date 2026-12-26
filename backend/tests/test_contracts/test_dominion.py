import json
from pathlib import Path

import pytest
from app.contracts.dominion import Dominion, DominionBoard, GuideOffer, cards_of, deck_faults, titles_that_presume
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[3]
BOARD = json.loads((ROOT / "data" / "game-master-dominion.json").read_text())
DECK = json.loads((ROOT / "public" / "allyship-deck" / "allyship-deck.json").read_text())
# Titles that open with "The" on 2026-12-26. The deck ticket takes this to 0; it never goes up.
PRESUMING_TITLES = 35


def test_the_stored_board_holds_all_24():
    assert len(DominionBoard.model_validate(BOARD).dominions) == 24


def test_a_missing_or_repeated_dominion_is_refused():
    rows = BOARD["dominions"]
    with pytest.raises(ValidationError, match="missing"):
        DominionBoard.model_validate({"dominions": rows[1:]})
    with pytest.raises(ValidationError, match="repeated"):
        DominionBoard.model_validate({"dominions": [*rows, rows[0]]})


def test_every_dominion_holds_five_written_cards():
    assert deck_faults(DECK) == []


def test_deck_faults_names_a_card_that_moved():
    cards = [dict(c) for c in DECK["cards"]]
    card = next(c for c in cards if c["id"] == "WAKE-GR-SHAMAN")
    card["operation"] = "sage"
    assert deck_faults({"cards": cards}) == ["WAKE-GR-SHAMAN: filed under sage and GATHERING_RESOURCES"]


@pytest.mark.parametrize("line, why", [
    ("the ask you avoid", "opens with what the game master does"),
    ("helps you face the ask you avoid", 'never says "the"'),
    ("dares you to say the truth that doesn't want light", 'never says "the"'),
    ("helps design a structure", "names who it is done with"),
])
def test_the_lines_he_rejected_are_refused(line, why):
    with pytest.raises(ValidationError, match=why):
        Dominion(face="challenger", domain="GATHERING_RESOURCES", offer=line)


def test_an_unknown_domain_is_refused():
    with pytest.raises(ValidationError):
        Dominion(face="shaman", domain="BELONGING", offer="helps you rest")


OFFER = {"face": "architect", "domain": "SKILLFUL_ORGANIZING", "side": "outer"}


@pytest.mark.parametrize("count, ok", [(2, False), (3, True), (5, True)])
def test_a_guide_offers_three_to_five(count, ok):
    cards = cards_of("architect", "SKILLFUL_ORGANIZING")[:count]
    if ok:
        assert GuideOffer(**OFFER, cards=cards).cards == cards
    else:
        with pytest.raises(ValidationError):
            GuideOffer(**OFFER, cards=cards)


def test_a_guide_cannot_offer_outside_its_dominion():
    with pytest.raises(ValidationError, match="no dominion over"):
        GuideOffer(**OFFER, cards=cards_of("sage", "SKILLFUL_ORGANIZING")[:3])


def test_a_guide_cannot_offer_a_player_their_own_goal():
    with pytest.raises(ValidationError, match="Extra inputs"):
        GuideOffer(**OFFER, cards=cards_of("architect", "SKILLFUL_ORGANIZING"), goal="finish my book")


def test_presuming_titles_only_go_down():
    assert len(titles_that_presume(DECK)) <= PRESUMING_TITLES
