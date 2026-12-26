"""What each game master has dominion over: six game masters by four allyship domains, 24 in all. No model calls.

Rulings (council store records): Domains are the four allyship domains (shared-bar-cultivation-contract-v0-2-allyship-domains,
2026-12-01). Dominion is those domains "scoped to the worldview of the game master and AQAL informed", and a player's own
goals are not in it (mcp-guides-players-goal-ruling-001 and game-master-dominion-001, 2026-12-26).

Worldview is altitude and the inner and outer sides are AQAL's left and right hand, both from FOUNDATIONS.md. The five
cards of a dominion are the allyship deck's, one for each basic move.

This checks shape, and one known fault in the words: a line that names a thing the player has not shown. It cannot tell
whether a line is wise. That is Wendell's read.
"""
from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)

Face = Literal["shaman", "challenger", "regent", "architect", "diplomat", "sage"]
Domain = Literal["GATHERING_RESOURCES", "RAISE_AWARENESS", "DIRECT_ACTION", "SKILLFUL_ORGANIZING"]
Side = Literal["inner", "outer"]

ALTITUDE: dict[str, str] = {
    "shaman": "magenta", "challenger": "red", "regent": "amber",
    "architect": "orange", "diplomat": "green", "sage": "teal",
}
QUADRANTS: dict[str, tuple[str, str]] = {"inner": ("UL", "LL"), "outer": ("UR", "LR")}
DOMAIN_CODE: dict[str, str] = {
    "GATHERING_RESOURCES": "GR", "RAISE_AWARENESS": "RA", "DIRECT_ACTION": "DA", "SKILLFUL_ORGANIZING": "SO",
}
MOVES: tuple[str, ...] = ("WAKE", "OPEN", "CLEAN", "GROW", "SHOW")

# A line opens with what the game master does. Add a verb here when Wendell approves a line that needs it.
OFFER_VERBS: tuple[str, ...] = ("helps", "dares")
WITH_WHOM = re.compile(r"^\w+ (?:you|people|a group)\b")
THE = re.compile(r"\bthe\b", re.IGNORECASE)


def cards_of(face: str, domain: str) -> tuple[str, ...]:
    """The five deck cards in one dominion, Wake Up to Show Up."""
    return tuple(f"{move}-{DOMAIN_CODE[domain]}-{face.upper()}" for move in MOVES)


class Dominion(BaseModel):
    """One game master in one allyship domain."""

    model_config = STRICT
    face: Face
    domain: Domain
    offer: str = Field(min_length=1, max_length=120, description="What this game master does with a player here.")

    @computed_field  # type: ignore[prop-decorator]
    @property
    def altitude(self) -> str:
        return ALTITUDE[self.face]

    @computed_field  # type: ignore[prop-decorator]
    @property
    def cards(self) -> tuple[str, ...]:
        return cards_of(self.face, self.domain)

    @field_validator("offer")
    @classmethod
    def _says_who_does_what(cls, v: str) -> str:
        if v.split(" ", 1)[0] not in OFFER_VERBS:
            raise ValueError(f"an offer opens with what the game master does: {', '.join(OFFER_VERBS)}")
        if not WITH_WHOM.match(v):
            raise ValueError("an offer names who it is done with: you, people or a group")
        if THE.search(v):
            raise ValueError('an offer never says "the": it names a thing the player has not shown')
        return v


class DominionBoard(BaseModel):
    """All 24, each once. A guide reads this and nothing else to know what it may offer."""

    model_config = STRICT
    dominions: tuple[Dominion, ...]

    @model_validator(mode="after")
    def _every_crossing_once(self) -> DominionBoard:
        want = {(f, d) for f in ALTITUDE for d in DOMAIN_CODE}
        got = [(x.face, x.domain) for x in self.dominions]
        missing, extra = sorted(want - set(got)), sorted({g for g in got if got.count(g) > 1})
        if missing or extra:
            raise ValueError(f"24 dominions, each once; missing {missing}, repeated {extra}")
        return self


class GuideOffer(BaseModel):
    """What a guide puts in front of a player: three to five cards from one dominion.

    There is no field for a goal. Extra fields are refused, so a guide cannot offer a player their own goal.
    """

    model_config = STRICT
    face: Face
    domain: Domain
    side: Side = Field(description="inner: about the player. outer: about someone or something they are helping.")
    cards: tuple[str, ...] = Field(min_length=3, max_length=5)

    @model_validator(mode="after")
    def _inside_its_dominion(self) -> GuideOffer:
        outside = [c for c in self.cards if c not in cards_of(self.face, self.domain)]
        if outside:
            raise ValueError(f"{self.face} has no dominion over {', '.join(outside)}")
        if len(set(self.cards)) != len(self.cards):
            raise ValueError("a card is offered once")
        return self


def deck_faults(deck: dict) -> list[str]:
    """Where the allyship deck and the 24 dominions disagree. Empty when every crossing holds its five written cards."""
    held = {c["id"]: c for c in deck["cards"] if c.get("kind") == "move"}
    faults: list[str] = []
    for face in ALTITUDE:
        for domain in DOMAIN_CODE:
            for card_id in cards_of(face, domain):
                card = held.pop(card_id, None)
                if card is None:
                    faults.append(f"{card_id}: not in the deck")
                    continue
                if (card["operation"], card["domain"]) != (face, domain):
                    faults.append(f"{card_id}: filed under {card['operation']} and {card['domain']}")
                if not card.get("primaryQuestion") or not card.get("campaignQuestion"):
                    faults.append(f"{card_id}: needs an inner and an outer question")
    return faults + [f"{card_id}: in no dominion" for card_id in held]


def titles_that_presume(deck: dict) -> list[str]:
    """Move cards whose title opens with "The", naming a thing before the player has shown it."""
    return [c["id"] for c in deck["cards"] if c.get("kind") == "move" and c["title"].startswith("The ")]
