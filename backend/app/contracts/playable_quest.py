"""A playable quest: the typed shape of one story file (src/lib/story-quest/live/quest.json).

`python -m app.contracts.schema` writes `PlayableQuest` to schemas/moves/playable-quest.schema.json. These models hold
the shape. Whether every step can be reached is `check` in src/lib/story-quest/runner.ts, and what a farm act costs is
src/lib/between/farm.ts. The Player and the turns a polarity took are typed here too, so a saved run can be checked.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True)
Id = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9@][A-Za-z0-9._-]*$")
FarmAct = Literal["till", "plant", "water", "reclear", "ripen", "pick", "give"]
Direction = Literal["up", "down", "recover"]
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
    model_config = STRICT
    id: str = Id
    name: str = Field(min_length=1)
    cue: str = Field(min_length=1)
    place: str | None = None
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


class PlayableQuest(BaseModel):
    model_config = STRICT
    schema_: Literal["playable-quest-0.2"] = Field(alias="schema")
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

    @model_validator(mode="after")
    def _names_meet(self) -> "PlayableQuest":
        nodes, stops = {n.id for n in self.nodes}, {s.id for s in self.stops}
        for n in self.nodes:
            if n.stop not in stops:
                raise ValueError(f"{n.id} names no stop")
            for to in (n.to, *(t.to for t in n.toIf), *(c.to for c in n.choices)):
                if to and to != "@back" and to not in nodes:
                    raise ValueError(f"{n.id} leads to missing {to}")
        if self.start not in nodes:
            raise ValueError("no start node")
        if self.polarity is None and any(c.turn for n in self.nodes for c in n.choices):
            raise ValueError("a choice turns a polarity and the quest holds no polarity map")
        return self


class PolarityTurn(BaseModel):
    """One turn a player's choice took on a polarity, kept in order on the Player."""

    model_config = STRICT
    quest: str = Id
    node: str = Id
    choice: str = Id
    dir: Direction
