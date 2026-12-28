"""A playable quest: the typed shape of one story file (src/lib/story-quest/live/quest.json).

`python -m app.contracts.schema` writes `PlayableQuest` to schemas/moves/playable-quest.schema.json. These models hold
the shape. Whether every step can be reached is `check` in src/lib/story-quest/runner.ts, and what a farm act costs is
src/lib/between/farm.ts. What a player can do at all is player-deeds.json, beside this file. The Player and the turns a polarity took are typed here too, so a saved run can be checked.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True)
Id = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9@][A-Za-z0-9._-]*$")
FarmAct = Literal["till", "plant", "water", "reclear", "ripen", "pick", "give"]
Direction = Literal["up", "down", "recover", "around"]
Id_ = Annotated[str, Id]
DEEDS = json.loads((Path(__file__).parent / "player-deeds.json").read_text())["deeds"]


def deed_fault(label: str, runs: set[str]) -> str | None:
    """Why no player can do what a button says, or None. `runs` is what the button really does. deeds.ts asks the same."""
    deed = next((d for d in DEEDS if any(label == s or label.startswith(s + " ") for s in d["says"])), None)
    if deed is None:
        return f'says "{label}", and no player can do that'
    if deed["kind"] == "hands" and deed["quest"] not in runs:
        return f'says "{label}" and nothing in the game does it'
    return None


Effect_ = Literal["gives-more", "keeps-back", "asks-sooner", "works-alone"]
Line = Annotated[str, Field(min_length=1, max_length=150)]


class LifeFarm(BaseModel):
    """What a resident grows, what it is for, and the one thing they need from somebody else to finish it."""

    model_config = STRICT
    grows: str = Field(min_length=1)
    goal: str = Field(min_length=1)
    needs: str = Field(min_length=1)
    grower: str = Id
    tells: Line = Field(description="what they say to somebody new")


class LifeAsks(BaseModel):
    """How a resident asks for help. `silent` is why they will not ask the neighbour who grows it."""

    model_config = STRICT
    manner: str = Field(min_length=1)
    times: int = Field(ge=1, le=3, description="how often they ask the same person")
    neighbour: Line | None = None
    silent: str | None = None
    player: Line
    again: Line | None = None
    refused: Line
    helped: Line
    alone: Line

    @model_validator(mode="after")
    def _asks(self) -> "LifeAsks":
        if bool(self.neighbour) == bool(self.silent):
            raise ValueError("a resident either asks the neighbour or has a reason not to")
        if (self.times > 1) != bool(self.again):
            raise ValueError("a second ask needs its own words, and only a second ask does")
        return self


class LifeAnswers(BaseModel):
    model_config = STRICT
    yes: Line
    no: Line


class LifeSide(BaseModel):
    model_config = STRICT
    line: Line
    more: Line = Field(description="the second line, for the next day")
    gives: bool = Field(default=False, description="`line` hands the player some of the crop")
    sign: str = Field(min_length=1, description="a pattern this side has and the other side must not")
    longest: int | None = Field(default=None, ge=4, le=40)


class LifeLeans(BaseModel):
    """`over` is the pole held too hard. `whole` is both poles heard."""

    model_config = STRICT
    polarity: str = Id
    pole: str = Id
    over: LifeSide
    whole: LifeSide

    @model_validator(mode="after")
    def _shifts(self) -> "LifeLeans":
        def has(sign: str, line: str) -> bool:
            return re.search(sign, line, re.I) is not None

        if not has(self.over.sign, self.over.line) or not has(self.whole.sign, self.whole.line) or has(self.over.sign, self.whole.line) or has(self.whole.sign, self.over.line):
            raise ValueError(f"the voice does not change across {self.polarity}")
        return self


class LifeDay(BaseModel):
    model_config = STRICT
    line: Line
    more: Line
    gives: bool = False
    does: Effect_ = Field(description="what a day like this makes them do. village.ts plays each one")


class LifeWork(BaseModel):
    model_config = STRICT
    good: LifeDay
    poor: LifeDay

    @model_validator(mode="after")
    def _differs(self) -> "LifeWork":
        if self.good.does == self.poor.does:
            raise ValueError("a good day and a poor day leave them doing the same thing")
        return self


class LifeEnds(BaseModel):
    """What they say about the finished thing, with help and without."""

    model_config = STRICT
    helped: Line
    alone: Line


class Life(BaseModel):
    """How a resident asks for help, how their polarity shifts their speech, and how their work changes them (Wendell, 2026-12-27)."""

    model_config = STRICT
    farm: LifeFarm
    asks: LifeAsks
    answers: LifeAnswers
    leans: LifeLeans
    work: LifeWork
    ends: LifeEnds


MOVES = json.loads((Path(__file__).resolve().parents[3] / "src/lib/quest-grammar/move-table.json").read_text())
Channel = Literal["fear", "sadness", "joy", "anger", "neutrality"]


class PullTurn(BaseModel):
    """One line that moves the player, and the move in move-table.json it makes."""

    model_config = STRICT
    move: Literal[tuple(m["id"] for m in MOVES["moves"])]  # type: ignore[valid-type]
    line: str = Field(min_length=1, max_length=260)


class PullPlay(BaseModel):
    """The player holds something, and the villager takes two turns to move them out of it."""

    model_config = STRICT
    holds: Channel
    says: str = Field(min_length=1, max_length=120, description="what the player picks to say")
    turns: tuple[PullTurn, PullTurn]
    answers: str = Field(min_length=1, max_length=120, description="what the player says between the two")

    def lands(self) -> tuple[str, str]:
        channel, state = self.holds, "dissatisfied"
        for t in self.turns:
            m = next(x for x in MOVES["moves"] if x["id"] == t.move)
            after = MOVES["families"][m["family"]]["state"][state]
            if m["from"] != channel or after is None:
                raise ValueError(f"{t.move} cannot start from {state} {channel}")
            channel, state = m["to"], after
        return channel, state


class PullFavors(BaseModel):
    model_config = STRICT
    channel: Channel
    name: str

    @model_validator(mode="after")
    def _named(self) -> "PullFavors":
        full = next(c["satisfied_name"] for c in MOVES["channels"] if c["id"] == self.channel)
        if self.name not in {full, *full.split("-")}:
            raise ValueError(f"{self.name} is not the satisfied state of {self.channel}")
        return self


class PullFunny(BaseModel):
    model_config = STRICT
    how: str = Field(min_length=1)
    knows: bool = Field(description="whether they know they are funny")


class PullSpeech(BaseModel):
    model_config = STRICT
    shape: str = Field(min_length=1, description="a label scripts/copy-scan.py prints")
    proof: str = Field(min_length=1, description="a line Wendell passed that has the shape")


class PullAround(BaseModel):
    model_config = STRICT
    opens: Line
    declined: Line
    landed: Line
    missed: Line


class Pull(BaseModel):
    """The satisfied state a villager tries to bring out in the player, and how (Wendell, 2026-12-28). pull.ts reads the lines."""

    model_config = STRICT
    favors: PullFavors
    notices: str = Field(min_length=1)
    people: str = Field(min_length=1, description="what they think of people")
    funny: PullFunny
    dodges: str = Field(min_length=1)
    seasoning: str = Field(min_length=1, description="words that are theirs, capped at how often the passed lines use them")
    speech: tuple[PullSpeech, ...]
    plays: tuple[PullPlay, ...] = Field(description="empty until the villager is drafted, then one for every channel")
    around: PullAround | None = None

    @model_validator(mode="after")
    def _lands(self) -> "Pull":
        if self.plays and sorted(p.holds for p in self.plays) != sorted(c["id"] for c in MOVES["channels"]):
            raise ValueError("one play for every channel")
        if bool(self.plays) != (self.around is not None):
            raise ValueError("the plays and the lines round them come together")
        for p in self.plays:
            if p.lands() != (self.favors.channel, "satisfied"):
                raise ValueError(f"a player who holds {p.holds} is not left in {self.favors.name}")
        return self


class Voice(BaseModel):
    """How one resident talks (src/lib/story-quest/voices.json). `voices.ts` reads every line they say against it."""

    model_config = STRICT
    id: str = Id
    resident: str = Id
    name: str = Field(min_length=1)
    personality: str = Field(min_length=1)
    diction: str = Field(min_length=1)
    wants: str = Field(min_length=1)
    keepsBack: str = Field(min_length=1, description="what they do not say at the first ask")
    longest: int = Field(ge=4, le=40, description="the most words one sentence runs")
    never: tuple[str, ...] = Field(min_length=1, description="words this person does not use")
    records: tuple[str, ...] = Field(min_length=1, description="the voice and diction BARs on the board")
    passed: tuple[str, ...] = Field(min_length=3, description="lines Wendell passed, to put a new one beside")
    pull: Pull
    life: Life


VOICES = {k: Voice.model_validate(v) for k, v in json.loads((Path(__file__).resolve().parents[3] / "src/lib/story-quest/voices.json").read_text())["voices"].items()}
Move = Literal["wakeUp", "openUp", "cleanUp", "growUp", "showUp"]


class Effect(BaseModel):
    """One thing the world does: exactly one verb."""

    model_config = STRICT
    carry: int | None = Field(default=None, ge=1, le=2)
    drop: Literal[True] | None = None
    open: str | None = None
    kneel: Literal[True] | None = None
    ring: Literal[True] | None = None
    till: Literal[True] | None = None
    plant: Literal[True] | None = None
    water: Literal[True] | None = None
    weeds: bool | None = None
    ripen: Literal[True] | None = None
    pick: Literal[True] | None = None
    give: Literal[True] | None = None
    spirit: str | None = None
    rest: Literal[True] | None = None
    bonus: int | None = Field(default=None, ge=1, le=9)
    grove: Literal["green", "grey", "tree", "bench", "whole"] | None = None
    trail: Literal["lit", "shut", "dark", "belled"] | None = None
    gather: Literal["resin", "crystal"] | None = None
    repair: Literal[True] | None = None

    @model_validator(mode="after")
    def _one_verb(self) -> "Effect":
        if len(self.model_fields_set) != 1:
            raise ValueError("an effect names exactly one verb")
        return self


class When(BaseModel):
    """What a player must have before a choice is offered."""

    model_config = STRICT
    vars: dict[str, str] = {}
    harvest: bool = False
    unless: dict[str, str] = Field(default={}, description="any of these answers closes the choice")


class Choice(BaseModel):
    model_config = STRICT
    id: str = Id
    label: str = Field(min_length=1, max_length=60)
    to: str = Id
    set: dict[str, str] = {}
    do: tuple[Effect, ...] = ()
    when: When | None = None
    turn: Direction | None = None
    farm: Literal["give"] | None = Field(default=None, description="this choice hands over a harvest")

    @model_validator(mode="after")
    def _deed(self) -> "Choice":
        if self.farm and (why := deed_fault(self.label, {self.farm})):
            raise ValueError(f"{self.id} {why}")
        return self


class LineIf(BaseModel):
    model_config = STRICT
    when: dict[str, str]
    line: str = Field(min_length=1)


class CueIf(BaseModel):
    model_config = STRICT
    when: dict[str, str]
    cue: str = Field(min_length=1)


class Pick(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)
    from_: str = Field(alias="from", min_length=1)
    set: str = Field(min_length=1)
    ifEmpty: str | None = None


class ToIf(BaseModel):
    """A next step that depends on what the player chose before."""

    model_config = STRICT
    when: dict[str, str] = Field(min_length=1)
    to: str = Id


class Node(BaseModel):
    model_config = STRICT
    id: str = Id
    stop: str = Id
    act: str | None = None
    line: str | None = None
    lineIf: tuple[LineIf, ...] = ()
    choices: tuple[Choice, ...] = ()
    pick: Pick | None = None
    to: str | None = None
    toIf: tuple[ToIf, ...] = ()
    set: dict[str, str] = {}
    do: tuple[Effect, ...] = ()
    repeat: int | None = Field(default=None, ge=2, le=9)
    farm: FarmAct | None = None
    move: Move | None = None
    answers: Id_ | None = Field(default=None, description="the scene this short reply belongs to")
    end: bool = False
    recap: tuple[tuple[str, str] | tuple[str, str, dict[str, dict[str, str]]], ...] = ()

    @model_validator(mode="after")
    def _leads_on(self) -> "Node":
        if not self.end and not (self.to or self.choices):
            raise ValueError(f"{self.id} leads nowhere")
        if not (self.act or self.line):
            raise ValueError(f"{self.id} shows the player nothing")
        if self.act and not self.end:
            effects = (*self.do, *(e for c in self.choices for e in c.do))
            if why := deed_fault(self.act, {self.farm or "", *(v for e in effects for v in e.model_fields_set)}):
                raise ValueError(f"{self.id} {why}")
        return self


class Stop(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)
    id: str = Id
    name: str = Field(min_length=1)
    cue: str = Field(min_length=1)
    place: str | None = None
    with_: tuple[str, ...] = Field(default=(), alias="with", description="people who come and stand here")
    cueIf: tuple[CueIf, ...] = ()


class Entry(BaseModel):
    model_config = STRICT
    id: str = Id
    label: str = Field(min_length=1)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-f]{6}$")


class Seed(BaseModel):
    """The task the planted seed stands for. The plant ripens when the task is done."""

    model_config = STRICT
    id: str = Field(pattern=r"^bar-[a-z0-9-]{1,60}$")
    line: str = Field(min_length=1, max_length=280)


class Pole(BaseModel):
    """One side of a polarity. Every part is required: a tension missing one is refused (Wendell, interview answer 17)."""

    model_config = STRICT
    id: str = Id
    name: str = Field(min_length=1)
    resident: str = Id
    upsides: tuple[str, ...] = Field(min_length=1)
    downsides: tuple[str, ...] = Field(min_length=1)
    practice: str = Field(min_length=1, description="the act that lives this pole's upside")
    warnings: tuple[str, ...] = Field(min_length=1, description="early signs that this pole is being overdone")
    seed: Seed
    voice: Id_ | None = Field(default=None, description="a voice in voices.json. A 0.4 story needs one")


class PolarityMap(BaseModel):
    model_config = STRICT
    id: str = Id
    name: str = Field(min_length=1)
    purpose: str = Field(min_length=1, description="what both poles serve")
    poles: tuple[Pole, Pole]
    mend: Seed | None = Field(default=None, description="the seed grown to go back to the person left out")


MapPart = Annotated[str, Field(pattern=r"^(purpose|[A-Za-z0-9_-]+\.((upsides|downsides|warnings)\.\d+|practice|seed|wants|blocked|helps|tie))$")]
SceneLine = Annotated[str, Field(min_length=1, max_length=150)]
Ask = Annotated[str, Field(min_length=1, max_length=60)]


class SceneLineIf(BaseModel):
    model_config = STRICT
    when: dict[str, str]
    line: SceneLine


class Said(BaseModel):
    """Wake Up: the person speaks first. `plays` names the part of the polarity map, or of the person, the line brings to life."""

    model_config = STRICT
    line: SceneLine
    lineIf: tuple[SceneLineIf, ...] = ()
    plays: MapPart


class Asked(BaseModel):
    """Open Up, Clean Up or Grow Up: what the player asks and what the person answers."""

    model_config = STRICT
    ask: Ask
    line: SceneLine
    lineIf: tuple[SceneLineIf, ...] = Field(default=(), description="what they say instead to a player who did something else first")
    plays: MapPart
    needs: tuple[str, ...] = Field(default=(), description="beats played first, e.g. tea.showUp")
    do: tuple[Effect, ...] = ()


class Offer(BaseModel):
    """One way to Show Up. A meeting opens it after Grow Up unless `needs` says otherwise."""

    model_config = STRICT
    id: str = Id
    ask: Ask
    plays: MapPart
    line: SceneLine | None = None
    to: str = Id
    needs: tuple[str, ...] | None = None
    set: dict[str, str] = {}
    do: tuple[Effect, ...] = ()
    turn: Direction | None = None
    farm: Literal["give"] | None = Field(default=None, description="this choice hands over a harvest")

    @model_validator(mode="after")
    def _deed(self) -> "Offer":
        said = self.ask.endswith("?") or self.ask.startswith(("I ", "I'll ", "I'd ", "I'm "))
        if not said and (why := deed_fault(self.ask, {self.farm or ""})):
            raise ValueError(f"{self.id} {why}")
        if self.turn == "up" and not self.farm:
            raise ValueError(f"{self.id} opens the upward way with words alone")
        return self


class Shift(BaseModel):
    """What is different for the player when the scene ends."""

    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)
    from_: str = Field(alias="from", min_length=1)
    to: str = Field(min_length=1)

    @model_validator(mode="after")
    def _moves(self) -> "Shift":
        if self.from_ == self.to:
            raise ValueError("a scene that changes nothing is not a scene")
        return self


class Leave(BaseModel):
    model_config = STRICT
    ask: Ask
    to: str = Id
    set: dict[str, str] = {}


class Scene(BaseModel):
    """The contract for meeting a person, made of the five basic moves (Wendell, 2026-12-26).

    `scenes.ts` turns one scene into the steps the player walks, so the pace is the same everywhere.
    """

    model_config = STRICT
    id: str = Id
    stop: str = Id
    kind: Literal["meet", "crossing"]
    pole: str | None = None
    person: str | None = Field(default=None, description="who is met, in a story with no polarity")
    act: str = Field(min_length=1)
    shift: Shift
    wakeUp: Said
    openUp: Asked
    cleanUp: Asked
    growUp: Asked
    showUp: tuple[Offer, ...] = Field(min_length=1)
    leave: Leave | None = None

    @model_validator(mode="after")
    def _can_leave(self) -> "Scene":
        if self.kind == "meet" and not (self.leave and (self.pole or self.person)):
            raise ValueError(f"{self.id} is a meeting: it names a pole or a person and lets the player leave")
        return self


class Person(BaseModel):
    """Who a resident is, in a story with no polarity. Every part is required, so nobody is met as a signpost."""

    model_config = STRICT
    id: str = Id
    resident: str = Id
    voice: str = Field(min_length=1, description="how this person talks")
    wants: str = Field(min_length=1)
    blocked: str = Field(min_length=1, description="what stops them")
    helps: str = Field(min_length=1, description="what a player could do about it")
    tie: str = Field(min_length=1, description="where they stand with a neighbour")


class PlayableQuest(BaseModel):
    model_config = STRICT
    schema_: Literal["playable-quest-0.3", "playable-quest-0.4"] = Field(alias="schema")
    id: str = Id
    version: str = Field(pattern=r"^\d+\.\d+\.\d+$")
    title: str = Field(min_length=1)
    about: str = ""
    wording: str = Field(min_length=1, description="whose words the lines are")
    source: str = ""
    start: str = Id
    main: Id_ | None = Field(default=None, description="the step the wider story needs. No polarity may stand in its way")
    remembers: dict[str, Id_] = Field(default={}, description="other stories the residents speak of: a short name and the quest id")
    weeds: str | None = None
    seed: Seed | None = None
    polarity: PolarityMap | None = None
    people: tuple[Person, ...] = ()
    places: tuple[str, ...] = Field(min_length=1)
    stops: tuple[Stop, ...] = Field(min_length=1)
    content: dict[str, tuple[Entry | str, ...]]
    nodes: tuple[Node, ...] = Field(min_length=2)
    scenes: tuple[Scene, ...] = ()

    @model_validator(mode="after")
    def _names_meet(self) -> "PlayableQuest":
        nodes, stops = {n.id for n in self.nodes} | {s.id for s in self.scenes}, {s.id for s in self.stops}
        for n in self.nodes:
            if n.stop not in stops:
                raise ValueError(f"{n.id} names no stop")
            for to in (n.to, *(t.to for t in n.toIf), *(c.to for c in n.choices)):
                if to and to != "@back" and to not in nodes:
                    raise ValueError(f"{n.id} leads to missing {to}")
        for s in self.scenes:
            if s.stop not in stops:
                raise ValueError(f"{s.id} names no stop")
            for to in (*(o.to for o in s.showUp), *((s.leave.to,) if s.leave else ())):
                if to not in nodes:
                    raise ValueError(f"{s.id} leads to missing {to}")
        if self.polarity and {p.id for p in self.polarity.poles} - {s.pole for s in self.scenes}:
            raise ValueError("a polarity needs a scene with the person on each side")
        if {p.id for p in self.people} - {s.person for s in self.scenes}:
            raise ValueError("a person in this story is never met")
        if self.main and self.main not in nodes:
            raise ValueError("the main step is missing")
        if self.start not in nodes:
            raise ValueError("no start node")
        if self.polarity is None and any(c.turn for n in self.nodes for c in n.choices):
            raise ValueError("this quest turns a polarity without holding its map")
        acts = {n.farm for n in self.nodes} | {c.farm for n in self.nodes for c in n.choices} | {o.farm for s in self.scenes for o in s.showUp}
        if "pick" in acts and "give" not in acts:
            raise ValueError("a harvest is picked and never used")
        return self

    @model_validator(mode="after")
    def _answers_the_player(self) -> "PlayableQuest":
        """A 0.4 story: every person has a voice, and every meeting changes with what the player did."""
        if self.schema_ != "playable-quest-0.4":
            return self
        for p in (*(self.polarity.poles if self.polarity else ()), *self.people):
            if p.voice not in VOICES:
                raise ValueError(f"{p.id} has no voice")
        parts = {n.id: {k for x in n.lineIf for k in x.when} for n in self.nodes}
        for s in (s for s in self.scenes if s.kind == "meet"):
            if not s.wakeUp.lineIf:
                raise ValueError(f"{s.id} greets every player the same way")
            if not any(k.startswith(f"{s.id}.") for b in (s.openUp, s.cleanUp, s.growUp) for x in b.lineIf for k in x.when):
                raise ValueError(f"{s.id} answers the same whatever was asked first")
            if s.leave and f"{s.id}.showUp" not in parts.get(s.leave.to, set()):
                raise ValueError(f"{s.id} parts the same way from a player who agreed and one who walked off")
        return self


class PolarityTurn(BaseModel):
    """One turn a player's choice took on a polarity, kept in order on the Player."""

    model_config = STRICT
    quest: str = Id
    node: str = Id
    choice: str = Id
    dir: Direction
