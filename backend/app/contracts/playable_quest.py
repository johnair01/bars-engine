"""A playable quest: the typed shape of one story file (src/lib/story-quest/live/quest.json).

`python -m app.contracts.schema` writes `PlayableQuest` to schemas/moves/playable-quest.schema.json. These models hold
the shape. Whether every step can be reached is `check` in src/lib/story-quest/runner.ts, and what a farm act costs is
src/lib/between/farm.ts. The Player and the turns a polarity took are typed here too, so a saved run can be checked.
"""
from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True)
Id = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9@][A-Za-z0-9._-]*$")
FarmAct = Literal["till", "plant", "water", "reclear", "ripen", "pick", "give"]
Direction = Literal["up", "down", "recover"]
Id_ = Annotated[str, Id]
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


class PolarityMap(BaseModel):
    model_config = STRICT
    id: str = Id
    name: str = Field(min_length=1)
    purpose: str = Field(min_length=1, description="what both poles serve")
    poles: tuple[Pole, Pole]


MapPart = Annotated[str, Field(pattern=r"^(purpose|[A-Za-z0-9_-]+\.((upsides|downsides|warnings)\.\d+|practice|seed))$")]
SceneLine = Annotated[str, Field(min_length=1, max_length=150)]
Ask = Annotated[str, Field(min_length=1, max_length=60)]


class Said(BaseModel):
    """Wake Up: the person speaks first. `plays` names the part of the polarity map the line brings to life."""

    model_config = STRICT
    line: SceneLine
    plays: MapPart


class Asked(BaseModel):
    """Open Up, Clean Up or Grow Up: what the player asks and what the person answers."""

    model_config = STRICT
    ask: Ask
    line: SceneLine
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


class Scene(BaseModel):
    """The contract for meeting a person, made of the five basic moves (Wendell, 2026-12-26).

    `scenes.ts` turns one scene into the steps the player walks, so the pace is the same everywhere.
    """

    model_config = STRICT
    id: str = Id
    stop: str = Id
    kind: Literal["meet", "crossing"]
    pole: str | None = None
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
        if self.kind == "meet" and not (self.leave and self.pole):
            raise ValueError(f"{self.id} is a meeting: it names a pole and lets the player leave")
        return self


class PlayableQuest(BaseModel):
    model_config = STRICT
    schema_: Literal["playable-quest-0.3"] = Field(alias="schema")
    id: str = Id
    version: str = Field(pattern=r"^\d+\.\d+\.\d+$")
    title: str = Field(min_length=1)
    about: str = ""
    wording: str = Field(min_length=1, description="whose words the lines are")
    source: str = ""
    start: str = Id
    weeds: str | None = None
    seed: Seed | None = None
    polarity: PolarityMap | None = None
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
        if self.start not in nodes:
            raise ValueError("no start node")
        if self.polarity is None and any(c.turn for n in self.nodes for c in n.choices):
            raise ValueError("this quest turns a polarity without holding its map")
        return self


class PolarityTurn(BaseModel):
    """One turn a player's choice took on a polarity, kept in order on the Player."""

    model_config = STRICT
    quest: str = Id
    node: str = Id
    choice: str = Id
    dir: Direction
