"""Card moves: the typed object behind every button on a Council Board card.

Wendell, 2026-12-24, on the card "Show me other ways", which asked its question with an open text box: "This needs to
be pydantically typed. We don't want free text like this. It breaks the game". And the same day: "You can have an
optional place where people can choose to use their own words but always as a last resort".

One strict model per move, joined by `move` into `CardPlay`. `python -m app.contracts.schema` writes the union to
schemas/moves/card-play.schema.json. The card draws its pickers from that file and the server refuses a save that does
not validate against it (src/lib/board/look-app/card-play.ts), so a choice is added here and nowhere else.

A value comes from one of two places:
  a table here    each value names the card whose note asked for it (record card-moves-1_2026-12-23), or None when no
                  quoted note did. The schema carries it as `x-choices[].note`.
  the card        `held("parts")` and its kin: the value must be one the card itself holds (its answers, its named parts,
                  the records, people and assets it links, the campaigns it can join). The schema carries `x-source`.

`own_words` is on every move, closed on the card until he opens it, and never required.
"""
from __future__ import annotations

from datetime import date
import json
from pathlib import Path
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, RootModel, model_validator

from .look import KEEP, STALLS

Source = Literal["ways", "parts", "lines", "records", "assets", "people", "campaigns"]
Table = dict[str, tuple[str, str | None]]


def one(ask: str, table: Table, extra: dict[str, Any] | None = None) -> Any:
    """One value from a table of value -> (label, the card whose note asked for it)."""
    choices = [{"v": v, "label": label, "note": note} for v, (label, note) in table.items()]
    return Annotated[Literal[tuple(table)], Field(json_schema_extra={"x-ask": ask, "x-choices": choices, **(extra or {})})]


def many(ask: str, table: Table) -> Any:
    return Annotated[tuple[one(ask, table), ...], Field(min_length=1, json_schema_extra={"x-ask": ask})]


def held(ask: str, source: Source) -> Any:
    """One value the card itself holds. The server checks it against the card."""
    return Annotated[str, Field(min_length=1, max_length=200, json_schema_extra={"x-ask": ask, "x-source": source})]


Ways = Annotated[tuple[held("Which way?", "ways"), ...], Field(min_length=1, json_schema_extra={"x-ask": "Which way?"})]
Day = Annotated[date, Field(json_schema_extra={"x-ask": "On which day?"})]

# Asked on the last card of a play, never as a question of their own, unless a move requires one.
SLOTS = ("lane", "campaign", "own_words")


def _order(schema: dict[str, Any]) -> None:
    """The questions in the order the card asks them. The committed file sorts its keys, so the order is kept here."""
    need = schema.get("required", [])
    props = [p for p in schema["properties"] if p != "move"]
    schema["x-order"] = [p for p in props if p in SLOTS and p in need] + [p for p in props if p not in SLOTS]


class Play(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, json_schema_extra=_order)


class Exit(Play):
    """A way to put the card down. It makes no work, so it goes to no lane."""
    own_words: Annotated[str, Field(max_length=2000)] | None = None


LANES: Table = {
    "claude": ("Claude", "ttv-cmvykjlie000fxpmg793m9w6r"), "freebuff": ("Freebuff", None), "freemilk": ("FreeMilk", None), "deepai": ("DeepAI", None),
    "zo": ("Zo", None), "calrunian": ("Calrunian box", "rs2-pod-uploads"), "chatgpt": ("ChatGPT", None),
    "claude-team": ("Claude Team", None), "gemini": ("Gemini", None),
}


class Work(Exit):
    """A move that makes work, so it can name who does it and the campaign it belongs to."""
    lane: one("Who does it?", LANES) | None = None
    campaign: held("Which campaign?", "campaigns") | None = None


# ── Wake Up ─────────────────────────────────────────────────────────────────────────────────────────────────────────

class Research(Work):
    move: Literal["research"]
    look_at: one("What should Claude look at?", {
        "real-movement": ("Real footage of someone doing it", "al-look-4"),
        "other-games": ("How other games do it", "bm-craft-look-1"),
        "the-craft": ("How the craft is done, and why ours failed", "wp-guandao-smooth-look-1"),
        "a-model-system": ("A known system to model it on", "q-slice-typechart-inferred"),
        "studies": ("What studies say", None),
    })
    about: held("For which part?", "parts") | None = None


class CheckOurs(Work):
    move: Literal["check-ours"]
    look_in: one("Where might we have it already?", {
        "other-threads": ("Another thread solved it", "anim-robe-look-4"),
        "what-went-live": ("Something that already went live", "pod6-thumb-look-1"),
        "the-reference": ("The reference this came from", "lsr-slice1-look-3"),
        "the-library": ("My Library", "hpb-polarity-source"),
        "the-code": ("Our code", None),
        "my-rulings": ("My earlier rulings", None),
    })
    record: held("Which record?", "records") | None = None


class Explain(Work):
    move: Literal["explain"]
    what: held("Which part makes no sense?", "parts")
    how: one("How should it be explained?", {
        "plain-words": ("In plain words", "pos-slice-rules"),
        "as-a-move": ("As a move in the game", "io-sit-needs-flame"),
        "more-context": ("With the context I am missing", "va-hair-skills-take"),
        "an-example": ("With a worked example", "pm-hatch-play-02"),
    })


class Purpose(Work):
    move: Literal["purpose"]
    unclear: one("What can you not tell from this?", {
        "impact": ("What the player's actions change", "pm-hatch-play-02"),
        "my-goal": ("How my goal fits in", "lh-brass-look-1"),
        "mechanics": ("How the game works", "pm-hatch-play-01"),
        "who-for": ("Who it is for", None),
    })


class WhyFailed(Work):
    move: Literal["why-failed"]
    miss: one("What went wrong?", {
        "nothing-to-see": ("There was nothing to look at", "place-generator-01"),
        "keeps-failing": ("The same thing keeps failing", "rjc-look-1"),
        "came-out-broken": ("It came out needing repair", "sect-village-look-2"),
        "missed-the-ask": ("It was not what I asked for", None),
    })
    then: one("What should come of it?", {
        "change-process": ("Change the process so we learn", "place-generator-01"),
        "three-tries": ("Three more tries, then a new approach", "rjc-look-1"),
        "list-repairs": ("A list of what needs repair", "sect-village-look-2"),
    })


# ── Open Up ─────────────────────────────────────────────────────────────────────────────────────────────────────────

# The fifteen feeling-states: five feelings, each dissatisfied, neutral or satisfied, keyed and named as
# src/lib/alchemy/alchemy-graph.ts does. Wendell picked this shape for the move on 2026-12-24: "A move from one state to
# another. The code already has dissatisfied, neutral and satisfied. You'd pick the feeling the current work gives you
# and where the new ways should take it." (option 2, answered "2" in chat). No quoted card names one of the states.
LEVELS = ("dissatisfied", "neutral", "satisfied")
FEELINGS = {
    "anger": ("Frustration", "Anger", "Triumph"), "sadness": ("Grief", "Sadness", "Poignance"),
    "fear": ("Anxiety", "Fear", "Excitement"), "joy": ("Restlessness", "Joy", "Bliss"),
    "neutrality": ("Apathy", "Neutral", "Peace"),
}
STATES: Table = {f"{f}:{level}": (names[n], None) for f, names in FEELINGS.items() for n, level in enumerate(LEVELS)}


def _level(state: str) -> int:
    return LEVELS.index(state.split(":")[1])


# Where each state can lead: any other state at its own level or higher. This is what the growth route planner in
# src/lib/alchemy/move-planner.ts can reach (it never steps down), and card-moves.test.ts holds the two equal.
LEADS_TO = {a: [b for b in STATES if b != a and _level(b) >= _level(a)] for a in STATES}


def state(ask: str, lead: str, **extra: Any) -> Any:
    """One feeling-state. `x-grid` names the columns the card lays the choices in; `x-lead` is the word it reads back with."""
    return one(ask, STATES, extra={"x-grid": [x.capitalize() for x in LEVELS], "x-lead": lead, **extra})


class OtherWays(Work):
    """A move from the feeling-state the work gives him now to the one the new ways should take it to."""
    move: Literal["other-ways"]
    from_state: state("How does this work feel now?", "From")
    to_state: state("Where should they take it?", "To", **{"x-legal": {"from_state": LEADS_TO}})
    like: one("What should they play like?", {
        "cards": ("Cards in the hand", "sp-unpack-look-3"),
        "a-game": ("A game, less like a dashboard", "wp-feature-map-look-1"),
        "a-place": ("A place I am inside", "lh-table-look-1"),
    }) | None = None

    @model_validator(mode="after")
    def _leads_there(self) -> "OtherWays":
        if self.to_state not in LEADS_TO[self.from_state]:
            raise ValueError(f"{self.from_state} does not lead to {self.to_state}")
        return self


class Unpack(Work):
    """Opens the six unpacking questions (unpacking.schema.json) at the one he picks."""
    move: Literal["unpack"]
    start: one("Where should the questions start?", {
        "q1": ("What do I want to create?", "place-generator-02"),
        "q2": ("How will I feel when I get it?", None),
        "q3": ("What is it like right now?", None),
        "q4": ("How does it feel to live here?", None),
        "q5": ("What would have to be true?", None),
        "q6": ("What reservations do I have?", None),
    })


class Faces(Work):
    move: Literal["faces"]
    faces: many("Who should weigh in?", {
        "shaman": ("Shaman", "bld-look-scope"), "challenger": ("Challenger", "wp-cult-hands-look-1"),
        "regent": ("Regent", "bld-look-scope"), "architect": ("Architect", "fo-vibeulons-slice-3"),
        "diplomat": ("Diplomat", "bld-look-scope"), "sage": ("Sage", "bld-look-scope"),
    })
    bring: one("What should they bring back?", {
        "recommendation": ("A recommendation and why", "bld-look-scope"),
        "research": ("Deeper research", "q-slice-typechart-inferred"),
        "a-reading": ("Their reading of this card", "wp-cult-hands-look-1"),
    })


class Person(Work):
    move: Literal["person"]
    role: one("Who should be asked?", {
        "level-designer": ("A level designer", "cc-heaven-r22"),
        "clinician": ("A clinician", "work-dbt-clinician-01"),
        "player": ("Someone who plays it", None),
        "artist": ("An artist", None),
        "editor": ("An editor", None),
        "community": ("Someone it affects", None),
    })
    person: held("Is it one of these people?", "people") | None = None
    about: held("About which part?", "parts")


# ── Clean Up ────────────────────────────────────────────────────────────────────────────────────────────────────────

class Fix(Work):
    move: Literal["fix"]
    where: held("Where is it wrong?", "parts")
    defect: one("What is wrong there?", {
        "passes-through": ("It passes through something", "tea-cult-look-2"),
        "misshapen": ("It is out of shape", "lsr-slice1-look-3"),
        "reads-as-other": ("It reads as the wrong thing", "fp-hearth-concept-look-1"),
        "stiff": ("It moves like a machine", "efx-sect-people-look-3"),
        "in-step": ("Everything moves at the same time", "efx-sect-people-look-3"),
        "leads-nowhere": ("It leads nowhere", "cc-heaven-r22"),
        "quality-drop": ("It looks worse than before", "pod6-thumb-look-1"),
        "freezes": ("It freezes or stops", "between-round3-try-01"),
        "missing": ("Something is missing", None),
        "wrong-size": ("It is the wrong size", None),
        "wrong-colour": ("It is the wrong colour", None),
    })


class CantSee(Work):
    move: Literal["cant-see"]
    got: one("What did you get instead?", {
        "nothing": ("Nothing to look at", "mb-return-build-look-2"),
        "wrong-page": ("The link went somewhere else", "mph004-farm-sim-look-4"),
        "cannot-read": ("I cannot read it from here", "waker-brief-rlxug39g"),
        "no-preview": ("No preview", "place-generator-01"),
        "sign-in": ("It asked me to sign in", None),
        "error": ("An error", None),
    })


class UseApproved(Work):
    move: Literal["use-approved"]
    what: one("Which approved thing should it use?", {
        "walk": ("The approved walk", "cc-rs-heaven-walk-look-1"),
        "run": ("The approved run", "robe-run-look-1"),
        "body": ("The approved figures", "wpn-strikes-dao-look-1"),
        "card-style": ("The approved card style", "sp-unpack-look-3"),
        "place": ("The approved place", None),
        "words": ("The approved words", None),
    })
    asset: held("Is it one of these?", "assets") | None = None


class WrongPlace(Work):
    move: Literal["wrong-place"]
    pane: one("Where should it be?", {
        "eyes": ("Your eyes", "ma-bodymap-look-02"), "open": ("Open", None), "morning": ("Morning", None),
        "steps": ("Your steps", None), "outreach": ("Outreach", None), "projects": ("Projects", None),
        "features": ("Features", None),
    })


class Words(Work):
    move: Literal["words"]
    line: held("Which line?", "lines")
    off: one("What is off about it?", {
        "says-nothing": ("It does not mean anything", "hdw-own-walk-look-1"),
        "dangling-and": ("A dangling \"and\"", "io-fragments-look-1"),
        "machine-voice": ("It reads like AI wrote it", "io-fragments-look-1"),
        "off-grammar": ("It strays from the grammar of the cards", "hdw-own-walk-look-1"),
        "jargon": ("It is mumbo jumbo", "pos-slice-rules"),
        "too-long": ("It is too long", None),
        "not-true": ("It is not true", None),
    })


class Blocked(Work):
    move: Literal["blocked"]
    stopped_by: one("What stopped you?", {
        "wrong-room": ("The link put me in the wrong place", "between-dais-freeze-look-01"),
        "freezes": ("It froze", "between-round3-try-01"),
        "no-next-step": ("I do not know the next step", "virtual-launch-restart-01"),
        "no-instructions": ("The steps are missing", "morning-menu-key-02"),
        "a-person": ("I am waiting on someone", None),
        "access": ("I have no key or access", None),
        "money": ("It costs money I have not approved", None),
    })


# ── Grow Up ─────────────────────────────────────────────────────────────────────────────────────────────────────────

THINGS: Table = {
    "player": ("The player", "ds-strategies"), "spirit": ("A spirit", "bmt-show-spirit"), "move": ("A move", "hj-moves"),
    "practice": ("Showing up to practice", "hj-moves"), "progress": ("Progress", "hj-moves"),
    "badge": ("A badge or proof", "bmt-show-spirit"), "gate": ("A gate to pass", "bmt-show-spirit"),
    "item": ("A crafted item", "bm-craft-look-1"), "bar": ("A BAR", "bm-craft-look-1"),
    "quest": ("A quest", "vg-321-villagers"), "goal": ("My goal", "lh-brass-look-1"), "card": ("A card", "sp-unpack-look-3"),
    "face": ("One of the six faces", "boat-grid-look-1"), "place": ("A place", "wa-own-first-1"),
}


class AddDesign(Work):
    """A design truth as one sentence: a thing, what it does, and to what."""
    move: Literal["add-design"]
    subject: one("What is this truth about?", THINGS)
    does: one("What does it do?", {
        "vouches-for": ("vouches for", "bmt-show-spirit"), "counts-as": ("counts as", "hj-moves"),
        "opposes": ("tries to defeat", "ds-strategies"), "rewards": ("rewards", "hj-moves"),
        "records": ("is kept on record, never punished, for", "hj-moves"), "opens": ("opens", "bmt-show-spirit"),
        "is-made-from": ("is made from", "bm-craft-look-1"), "helps": ("gives an advantage to", "bm-craft-look-1"),
        "teaches": ("teaches", "boat-grid-look-1"), "needs": ("needs", None), "never-touches": ("never touches", None),
    })
    object: one("To what?", THINGS)


class BuildTool(Work):
    move: Literal["build-tool"]
    does: one("What should the tool do?", {
        "press": ("Give me a button in place of typing", "wp-note-readback"),
        "turn-into": ("Turn one thing into another", "vg-321-villagers"),
        "connect": ("Connect another service", "qr-runner-bars-engine"),
        "upload": ("Let me send something in", "between-round3-try-01"),
        "check": ("Catch this before it reaches me", None),
    })
    works_on: one("What does it work on?", {
        "cards": ("Board cards", "wp-note-readback"), "321s": ("321s", "vg-321-villagers"),
        "quests": ("Quests", "vg-321-villagers"), "models": ("AI models and credits", "qr-runner-bars-engine"),
        "pictures": ("Pictures and screenshots", "between-round3-try-01"), "clips": ("Clips", "pod-clip-no-words"),
        "figures": ("Figures and animation", None), "money": ("Money", None),
    })


class MakeRule(Work):
    """A rule as one sentence: always or never, the thing, and how far it reaches."""
    move: Literal["make-rule"]
    force: one("Always or never?", {
        "always": ("Always", "retro2-weekly-retro"), "never": ("Never", "pod-clip-no-words"), "ask-first": ("Ask me first", None),
    })
    what: one("What does the rule cover?", {
        "words-on-screen": ("Words on the screen", "pod-clip-no-words"),
        "retro": ("A retro after the round", "retro2-weekly-retro"),
        "compost-round": ("A compost round for a dropped idea", "boat-grid-look-1"),
        "a-preview": ("Something to look at on the card", "ma-bodymap-look-02"),
        "right-link": ("A link that lands on the thing itself", "mph004-farm-sim-look-4"),
        "copy-paste-steps": ("Steps I can copy and paste", "morning-menu-key-02"),
        "approved-assets": ("The approved asset", "cc-rs-heaven-walk-look-1"),
        "editorial-pass": ("An editorial pass on the words", "sc-crops-build-look-1"),
    })
    reach: one("How far does it reach?", {
        "this-kind": ("This kind of work", "pod-clip-no-words"), "every-round": ("Every round", "retro2-weekly-retro"),
        "every-card": ("Every card", None),
    })


class WalkMe(Work):
    move: Literal["walk-me"]
    form: one("What helps you most?", {
        "copy-paste": ("Commands I can copy and paste", "morning-menu-key-02"),
        "links": ("A link for each step", "flirtcraft-own-database-06"),
        "together": ("Do it with me on my screen", "podcast-pipeline-03"),
    })
    start: one("Where should it start?", {
        "beginning": ("From the very beginning", None), "where-i-am": ("From where I am stuck", None),
    }) | None = None


# ── Show Up ─────────────────────────────────────────────────────────────────────────────────────────────────────────

class SeedCampaign(Work):
    """Offered on a card with no campaign to inherit (Wendell, 2026-12-25: "or for a Campaign seed intake move")."""
    move: Literal["seed-campaign"]
    shape: one("Does it finish?", {
        "finite": ("It finishes", None), "infinite": ("It keeps going", None),
    })


class Yes(Work):
    move: Literal["yes"]
    ways: Ways


class YesChange(Work):
    move: Literal["yes-change"]
    ways: Ways
    where: held("Which part changes?", "parts")
    change: one("What is the change?", {
        "easier-to-use": ("Make it easier to use", "oag-dig-deeper"),
        "other-subject": ("Show something else in it", "ar-recipe-process-look-3"),
        "no-collisions": ("Keep the look, fix the collisions", "practice-crouch-cloth-look-1"),
        "more-play": ("Make it more like a game", "wp-feature-map-look-1"),
        "more-alive": ("Make it more alive", "efx-sect-people-look-3"),
        "shorter": ("Make it shorter", None), "bigger": ("Make it bigger", None), "smaller": ("Make it smaller", None),
        "take-out": ("Take it out", None),
    })


class Done(Work):
    move: Literal["done"]
    happened: one("What happened?", {
        "published": ("It is submitted or published", "rs-paperback"),
        "sent": ("It is sent and confirmed", "replies-owed-20261008-1"),
        "permission": ("Permission is granted", "pof-ike-regis-permissions"),
        "someone-has-it": ("Someone has agreed to do it", "work-dbt-clinician-01"),
        "did-it": ("I did it", None), "paid": ("It is paid", None), "fell-through": ("It fell through", None),
    })
    ways: Ways | None = None
    on: Day | None = None


class SmallFirst(Work):
    move: Literal["small-first"]
    piece: one("Which small piece?", {
        "one-place": ("One place to walk in", "wa-own-first-1"), "one-battle": ("One battle", "battle-road-opens-face-off"),
        "test-ground": ("A test ground for the characters", "vg-spirits-look-2"),
        "one-move": ("One walk, run and jump", "ar-recipe-process-look-3"), "one-card": ("One card", None),
    })
    view: one("Drawn how?", {
        "2.5d": ("2.5D", "wa-own-first-1"), "snes": ("Like a SNES game", "battle-road-opens-face-off"),
        "3d": ("3D", "battle-road-opens-face-off"),
    }) | None = None


class HandOff(Work):
    move: Literal["hand-off"]
    lane: one("Who does it?", LANES)
    bring: one("What should they bring back?", {
        "a-prompt": ("A prompt I can run myself", "book-shipping-2a"),
        "the-finished-thing": ("The finished thing", "ttv-cmvykjlie000fxpmg793m9w6r"),
        "uploaded": ("It uploaded where it belongs", "rs2-pod-uploads"), "a-look": ("A look for me to judge", None),
    })


class When(Work):
    move: Literal["when"]
    limit: one("What is the limit?", {
        "a-month": ("A month from now", "rs-seattle-venue"), "january": ("By January", "gf-bars-merge"),
        "five-a-day": ("$5 a day", "sr-daily-cap-1"), "each-round": ("Every round", "retro2-weekly-retro"),
        "this-week": ("This week", None), "one-day": ("By a day I pick", None),
    })
    on: Annotated[date, Field(json_schema_extra={"x-ask": "By which day?", "x-when": {"limit": "one-day"}})] | None = None

    @model_validator(mode="after")
    def _day(self) -> "When":
        if (self.limit == "one-day") != (self.on is not None):
            raise ValueError("a day goes with \"By a day I pick\", and only with it")
        return self


# ── Ways to put it down ─────────────────────────────────────────────────────────────────────────────────────────────

# The stall reasons and what to keep are the board's own (spec council-board-v2 section 5), so only one
# matches a quoted note; the tables stay in look.py.
class Compost(Exit):
    move: Literal["compost"]
    stall: one("Why did it stall?", {
        k: (label, "boat-grid-grows-both-ways" if k == "superseded" else None) for k, label in STALLS.items()})
    keep: many("What is worth keeping?", {k: (label, None) for k, label in KEEP.items()}) | None = None


class NotNow(Exit):
    move: Literal["not-now"]
    back: one("When should it come back?", {
        "when-ready": ("When the work is ready for it", "bi-lines-are-faces"),
        "seed-library": ("Keep it as a seed I can draw", "ttv-fruit-is-his"),
        "a-month": ("In a month", "rs-seattle-venue"), "next-week": ("Next week", None),
    }) | None = None


class AestheticMark(Play):
    """One part of an exact visual candidate, kept or marked for adjustment."""
    part: str = Field(min_length=1, max_length=200)
    intent: Literal["keep", "adjust"]
    satisfaction: int = Field(ge=0, le=5)


# The charge card draws these ten names from the shared cultivation contract.
# Generate the Pydantic enum from that same source so a visible choice can seal.
_cultivation = json.loads((Path(__file__).resolve().parents[3] /
    "src/lib/cultivation/contract/bar-cultivation.json").read_text())
_aesthetic_feelings = tuple(
    element[side]["name"]
    for side in ("satisfied", "dissatisfied")
    for element in _cultivation["elements"]
)


class AestheticCharge(Play):
    """A felt report. Recording it does not award or mint a vibeulon."""
    feeling: Literal[_aesthetic_feelings]
    strength: int = Field(ge=1, le=5)


class AestheticFeedback(Play):
    """The owner's single answer to a Surveyor look; the server binds its visual source."""
    move: Literal["aesthetic-feedback"]
    marks: tuple[AestheticMark, ...] = Field(min_length=1, max_length=8)
    charges: tuple[AestheticCharge, ...] = Field(default=(), max_length=10)
    own_words: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _distinct(self) -> "AestheticFeedback":
        if len({m.part for m in self.marks}) != len(self.marks):
            raise ValueError("a visual part is marked only once in this answer")
        if len({c.feeling for c in self.charges}) != len(self.charges):
            raise ValueError("a feeling is charged only once in this answer")
        return self


class CardPlay(RootModel[Annotated[Union[
    Research, CheckOurs, Explain, Purpose, WhyFailed, OtherWays, Unpack, Faces, Person, Fix, CantSee, UseApproved,
    WrongPlace, Words, Blocked, AddDesign, BuildTool, MakeRule, WalkMe, Yes, YesChange, Done, SmallFirst, HandOff, When,
    Compost, NotNow, SeedCampaign, AestheticFeedback,
], Field(discriminator="move")]]):
    """What one press on a card saves as `play`."""

